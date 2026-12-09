// Ekstraksi klaim/kata kunci pencarian dari teks terpilih memakai Gemini (ada free tier).
// API key disimpan di chrome.storage (diisi lewat halaman Opsi), TIDAK ditulis di kode.
// Nama model Gemini berganti cepat (mis. 1.5 dan 2.0 sudah dimatikan), jadi model dicari otomatis
// lewat ListModels. Daftar di bawah hanya cadangan bila ListModels gagal.
const FALLBACK_MODELS = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.1-flash-lite", "gemini-flash-lite-latest"];
const API = "https://generativelanguage.googleapis.com/v1beta";
// Bukan model teks umum (gambar, suara, embedding, robotika, dll.). Model "preview" tetap boleh, tapi diutamakan paling akhir.
const SKIP = /image|tts|live|audio|embedding|robotics|computer|vision|learnlm|gemma|nano|custom|thinking|exp|native/i;

let cache = { key: "", models: null };

// Skor model: stabil > preview, flash biasa > lite, versi lebih baru > lama. null = tidak dipakai.
function rank(name) {
  if (!/^gemini-/.test(name) || !/flash/.test(name) || SKIP.test(name)) return null;
  const ver = parseFloat((name.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1]) || 0;
  return (/preview/.test(name) ? 0 : 10000) + (/lite/.test(name) ? 0 : 1000) + ver;
}

// Daftar model yang bisa dipakai untuk generateContent, urut dari yang paling diutamakan.
export async function discoverModels(apiKey) {
  if (cache.key === apiKey && cache.models) return cache.models;
  let found = [];
  try {
    const res = await fetch(`${API}/models?pageSize=200&key=${apiKey}`, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const json = await res.json();
      found = (json.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
        .map((m) => String(m.name).replace(/^models\//, ""))
        .filter((n) => rank(n) !== null)
        .sort((a, b) => rank(b) - rank(a));
    }
  } catch (_) {}
  const models = [...new Set([...found, ...FALLBACK_MODELS])];
  cache = { key: apiKey, models };
  return models;
}

// Gemini dipanggil lewat backend (key ada di server, pengguna tidak perlu mengisi apa pun).
// background.js memasang pengirimnya; apiKey "@server" berarti pakai pengirim itu.
export const SERVER_AI = "@server";
let transport = null;
export function setGeminiTransport(fn) { transport = fn; }

// Panggil Gemini dengan model pertama yang berhasil. Mengembalikan { text } atau { error }.
export async function callGemini(apiKey, body) {
  if (apiKey === SERVER_AI) return transport ? transport(body) : { error: "Gemini belum tersambung" };
  let lastErr = "";
  const tried = [];
  for (const model of await discoverModels(apiKey)) {
    tried.push(model);
    try {
      const res = await fetch(`${API}/models/${model}:generateContent?key=${apiKey}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(8000), body: JSON.stringify(body),
      });
      if (!res.ok) {
        let why = "";
        try { why = (await res.json()).error?.message || ""; } catch (_) {}
        lastErr = `Gemini ${res.status}${why ? `: ${why.slice(0, 90)}` : ""}`;
        if (res.status === 400 || res.status === 401 || res.status === 403) break; // key salah/ditolak: model lain tidak akan membantu
        if (res.status === 404) cache = { key: "", models: null };                  // model hilang: cari ulang di pencarian berikutnya
        continue;
      }
      const json = await res.json();
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text) return { text };
      lastErr = "Gemini tidak mengembalikan teks";
    } catch (e) {
      lastErr = String(e.message || e);
    }
  }
  return { error: (lastErr || "Gemini gagal") + (tried.length > 1 ? ` (model dicoba: ${tried.slice(0, 4).join(", ")})` : "") };
}

const STOP = new Set(("yang dan di ke dari untuk pada dengan dalam adalah ini itu atau sebuah tidak juga akan agar serta oleh " +
  "karena sehingga dapat bisa para saat sebagai lebih telah sudah mereka kami kita nya meski demikian namun tetapi " +
  "sampai artinya berlaku sesuai lama masa berbagai semua setiap hanya masih pun lah kah antara terhadap tentang secara " +
  "menjadi melalui bagi ada tersebut yaitu yakni kemudian setelah sebelum hingga bahwa jika apabila ketika sedang harus " +
  "perlu mampu hal lain lainnya mendukung akan telah belum sangat sekali banyak beberapa suatu tiap bagaimana mengapa " +
  "the a an of in on for to and or is are was were be by with as at from that this it its").split(" "));

// Kueri cadangan tanpa LLM: 10 kata bermakna pertama sesuai urutan kalimat (urutan dipertahankan
// agar frasa tetap terbaca, mis. "media sosial kecemasan remaja").
export function keywordQuery(text) {
  const words = (text.toLowerCase().match(/[a-zà-ÿ0-9-]{3,}/g) || []).filter((w) => !STOP.has(w));
  return [...new Set(words)].slice(0, 10).join(" ");
}

// Kueri lebih pendek: n kata terpanjang (biasanya paling bermakna), urutan asli dipertahankan.
export function topWords(text, n) {
  const words = [...new Set((text.toLowerCase().match(/[a-zà-ÿ0-9-]{3,}/g) || []).filter((w) => !STOP.has(w)))];
  const keep = new Set([...words].sort((a, b) => b.length - a.length).slice(0, n));
  return words.filter((w) => keep.has(w)).join(" ");
}

// Mengembalikan { query, error }. error terisi bila Gemini gagal (kueri tetap dikembalikan lewat cadangan).
export async function extractQuery(text, apiKey) {
  const fallback = keywordQuery(text) || text.slice(0, 120);
  if (!apiKey) return { query: fallback, error: "Gemini belum aktif (backend belum diatur), memakai kata kunci sederhana." };
  const prompt =
    "Dari teks akademik berikut, tulis SATU kueri pencarian jurnal dalam bahasa Inggris " +
    "(maksimal 12 kata) yang menangkap klaim utamanya. Jawab hanya kueri, tanpa tanda kutip.\n\nTeks:\n" + text.slice(0, 3000);
  const r = await callGemini(apiKey, { contents: [{ parts: [{ text: prompt }] }] });
  if (r.text) return { query: r.text.replace(/["\n]/g, " ").trim() };
  return { query: fallback, error: `${r.error}. Memakai kata kunci sederhana.` };
}

// Tentukan, untuk setiap paper, nomor kalimat (mulai 0) yang paling didukung paper tersebut.
// Mengembalikan array angka atau null jika gagal (pemanggil memakai nilai bawaan).
export async function mapPapersToSentences(sentences, papers, apiKey) {
  if (!apiKey || sentences.length < 2 || !papers.length) return null;
  const sList = sentences.map((s, i) => `${i}: ${s}`).join("\n");
  const pList = papers.map((p, i) => `${i}: ${p.title}${p.abstract ? " | " + p.abstract.slice(0, 300) : ""}`).join("\n");
  const prompt =
    "Berikut kalimat-kalimat dari sebuah paragraf (bernomor dari 0) dan daftar paper (bernomor dari 0).\n" +
    "Untuk setiap paper, pilih nomor SATU kalimat yang paling didukung oleh isi paper tersebut.\n" +
    "Jawab hanya JSON array angka dengan panjang sama dengan jumlah paper, urut sesuai nomor paper.\n\n" +
    `Kalimat:\n${sList}\n\nPaper:\n${pList}`;
  const r = await callGemini(apiKey, { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json" } });
  if (!r.text) return null;
  try {
    const arr = JSON.parse(r.text.replace(/```json|```/g, "").trim());
    if (Array.isArray(arr) && arr.length === papers.length)
      return arr.map((n) => (Number.isInteger(n) && n >= 0 && n < sentences.length ? n : sentences.length - 1));
  } catch (_) {}
  return null;
}

// Ringkasan Bahasa Indonesia sebuah paper dan cek singkat apakah relevan dengan klaim pengguna.
// Hanya berdasarkan judul dan abstrak yang diberikan; hasilnya bantuan, bukan pengganti membaca paper.
export async function summarizeForUser(apiKey, { title, abstract, claim }) {
  if (!apiKey) return { error: "Ringkasan belum tersedia (Gemini di backend belum aktif)." };
  if (!abstract) return { error: "Abstrak tidak tersedia, jadi tidak bisa diringkas." };
  const prompt =
    "Kamu membantu mahasiswa memvalidasi referensi. Berdasarkan HANYA judul dan abstrak di bawah, jawab dalam Bahasa Indonesia, maksimal 90 kata, dengan dua bagian:\n" +
    "Isi: 2 kalimat tentang apa paper ini (tujuan, metode, temuan utama).\n" +
    "Relevansi: 1 kalimat apakah paper ini mendukung teks pengguna, dan bila hanya berkaitan sebagian, katakan apa yang tidak dibahas. Jangan mengarang di luar abstrak.\n\n" +
    `Judul: ${title}\nAbstrak: ${abstract.slice(0, 2500)}\n\nTeks pengguna: ${String(claim || "").slice(0, 800)}`;
  const r = await callGemini(apiKey, { contents: [{ parts: [{ text: prompt }] }] });
  return r.text ? { summary: r.text.trim() } : { error: r.error || "Gemini gagal merespons." };
}
