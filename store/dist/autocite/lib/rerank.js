// Rerank relevansi dengan Gemini. AI HANYA memberi nilai 0-3 pada kandidat yang sudah diambil dari
// database ilmiah, jadi judul/penulis/DOI tetap data asli (tidak ada jurnal karangan AI).
// Bila Gemini gagal, timeout, atau jawabannya tidak valid, fungsi mengembalikan null dan pemanggil
// memakai urutan dari penyaring lokal (lib/relevance.js).
const MAX_CANDIDATES = 12;
const TIMEOUT_MS = 8000;

// call(body) -> { text } | { error }. Diinjeksi supaya bisa diuji tanpa jaringan.
export async function rerankPapers(papers, text, call) {
  if (papers.length < 2) return null;
  const cand = papers.slice(0, MAX_CANDIDATES);
  const list = cand.map((p, i) => `${i}: ${String(p.title || "").slice(0, 160)}${p.abstract ? " | " + p.abstract.slice(0, 260) : ""}`).join("\n");
  const prompt =
    "Kamu menilai relevansi jurnal untuk teks seorang mahasiswa. Beri tiap paper nilai bulat:\n" +
    "3 = langsung mendukung klaim utama teks; 2 = berkaitan erat; 1 = hanya berkaitan sebagian; 0 = tidak nyambung.\n" +
    "Nilai HANYA dari judul dan abstrak yang diberikan. Jawab hanya JSON array angka, panjangnya sama dengan jumlah paper, urut sesuai nomor.\n\n" +
    `Teks pengguna:\n${String(text).slice(0, 1500)}\n\nPaper:\n${list}`;
  let r;
  try {
    r = await Promise.race([
      call({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }),
      new Promise((res) => setTimeout(() => res({ error: "timeout" }), TIMEOUT_MS)),
    ]);
  } catch (_) { return null; }
  if (!r || !r.text) return null;
  let scores;
  try { scores = JSON.parse(r.text.replace(/```json|```/g, "").trim()); } catch (_) { return null; }
  if (!Array.isArray(scores) || scores.length !== cand.length) return null;
  if (!scores.every((n) => Number.isInteger(n) && n >= 0 && n <= 3)) return null;

  const scored = cand.map((p, i) => ({ p, i, s: scores[i] }));
  let keep = scored.filter((x) => x.s > 0);
  if (!keep.length) keep = scored.slice(0, 2); // semua dinilai 0: tetap beri 2 teratas lokal sebagai titik awal
  keep.sort((a, b) => b.s - a.s || a.i - b.i);  // nilai AI dulu, seri mengikuti urutan lokal
  const rest = papers.slice(MAX_CANDIDATES);      // di luar 12 teratas tidak dinilai, ditaruh di belakang
  return [...keep.map((x) => x.p), ...rest];
}
