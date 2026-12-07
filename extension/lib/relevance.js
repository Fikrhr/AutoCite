// Penyaring relevansi: membuang jurnal yang tidak nyambung dengan teks pengguna.
// Skor = porsi kata kunci (dari kueri pencarian ATAU dari teks pengguna, mana yang lebih tinggi) yang ada di judul + abstrak.
// Judul diberi bobot ekstra karena lebih menggambarkan topik.
import { topWords } from "./llm.js";

const terms = (s) => topWords(String(s || ""), 10).split(" ").filter((t) => t.length >= 4);

export function relevance(p, { text, query }) {
  const title = String(p.title || "").toLowerCase();
  const body = `${title} ${p.abstract || ""} ${p.tldr || ""}`.toLowerCase();
  let best = 0, titleHits = 0;
  for (const set of [terms(query), terms(text)]) {
    if (!set.length) continue;
    const hit = set.filter((t) => body.includes(t)).length;
    const th = set.filter((t) => title.includes(t)).length;
    const score = (hit + th * 0.5) / set.length;
    if (score > best) { best = score; titleHits = th; }
  }
  return { score: best, titleHits };
}

// Urutkan dari paling relevan dan buang yang jelas tidak nyambung (skor < MIN dan judul tidak memuat kata kunci).
// Jika semuanya lemah, tetap simpan 2 teratas supaya pengguna masih punya titik awal (chip "sedikit cocok" akan tampil).
export function rankByRelevance(papers, ctx, MIN = 0.3) {
  const scored = papers.map((p, i) => ({ p, i, ...relevance(p, ctx) }));
  const ok = scored.filter((x) => x.score >= MIN || x.titleHits >= 2);
  const keep = ok.length ? ok : scored.sort((a, b) => b.score - a.score).slice(0, 2);
  return keep.sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.p);
}
