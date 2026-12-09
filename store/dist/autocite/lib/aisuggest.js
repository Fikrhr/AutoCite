// Usulan jurnal dari Gemini, DIVERIFIKASI ke Crossref. Gemini hanya menyebut judul paper yang ia yakini ada;
// hanya usulan yang judulnya benar-benar ditemukan di database (kemiripan judul >= 0.75) yang dipakai.
// Judul karangan AI otomatis gugur, dan semua data (penulis, tahun, DOI) berasal dari Crossref, bukan dari AI.
// Seluruh fungsi tidak pernah melempar error: gagal = daftar kosong.
const MAX_SUGGEST = 5;
const TIMEOUT_MS = 9000;
const toks = (s) => new Set(String(s || "").toLowerCase().replace(/<[^>]+>/g, " ").match(/[a-z0-9]{2,}/g) || []);

export function titleSimilarity(a, b) {
  const A = toks(a), B = toks(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter); // Jaccard
}

export async function suggestTitles(text, call) {
  const prompt =
    "Kamu asisten riset akademik. Dari teks mahasiswa di bawah, sebutkan paper jurnal ilmiah ASLI dan terkenal yang paling relevan untuk dijadikan referensi, maksimal " + MAX_SUGGEST + ".\n" +
    "HANYA sebut paper yang kamu yakin benar-benar ada, lengkap dengan judul persisnya (bahasa Inggris). Jika tidak yakin, jangan menebak: kembalikan array lebih pendek atau [].\n" +
    'Jawab hanya JSON array berisi objek {"title":"...","author":"nama belakang penulis pertama","year":2020}.\n\n' +
    `Teks:\n${String(text).slice(0, 2000)}`;
  let r;
  try {
    r = await Promise.race([
      call({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }),
      new Promise((res) => setTimeout(() => res({ error: "timeout" }), TIMEOUT_MS)),
    ]);
  } catch (_) { return []; }
  if (!r || !r.text) return [];
  try {
    const arr = JSON.parse(r.text.replace(/```json|```/g, "").trim());
    if (!Array.isArray(arr)) return [];
    return arr.filter((x) => x && typeof x.title === "string" && x.title.length >= 8).slice(0, MAX_SUGGEST);
  } catch (_) { return []; }
}

// lookup(title) -> array paper (bentuk seragam dengan semantic scholar/crossref). Mengembalikan paper terverifikasi.
export async function verifySuggestions(sugs, lookup) {
  const out = await Promise.all(sugs.map(async (s) => {
    try {
      const hits = await lookup(s.title);
      let best = null, bs = 0;
      for (const p of hits) { const sim = titleSimilarity(s.title, p.title); if (sim > bs) { bs = sim; best = p; } }
      if (!best || bs < 0.75) return null;
      if (s.year && best.year && Math.abs(Number(s.year) - best.year) > 1) return null; // tahun beda jauh: kemungkinan paper lain
      return { ...best, src: "Crossref (usulan AI)" };
    } catch (_) { return null; }
  }));
  return out.filter(Boolean);
}

export async function aiSuggestedPapers(text, call, lookup) {
  const sugs = await suggestTitles(text, call);
  return sugs.length ? verifySuggestions(sugs, lookup) : [];
}
