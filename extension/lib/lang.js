// Mendeteksi bahasa jurnal: "id" (Indonesia), "en" (Inggris), atau "" (tidak yakin).
// Memakai kolom language dari sumber bila ada (OpenAlex/Crossref), selain itu menghitung kata fungsi umum pada judul + abstrak.
const ID = new Set("yang dan di ke dari untuk dengan pada adalah ini itu dalam oleh karena sebagai dapat tidak akan serta atau antara terhadap tersebut penelitian hasil pengaruh analisis sistem berbasis menggunakan".split(" "));
const EN = new Set("the of and in for with to is are was were by on from that this which as an at be or using based study analysis effect results".split(" "));

export function paperLang(p) {
  const l = String(p.language || "").toLowerCase();
  if (l.startsWith("id") || l === "in") return "id";
  if (l.startsWith("en")) return "en";
  const words = `${p.title || ""} ${(p.abstract || "").slice(0, 600)}`.toLowerCase().match(/[a-z]+/g) || [];
  let a = 0, b = 0;
  for (const w of words) { if (ID.has(w)) a++; if (EN.has(w)) b++; }
  if (a + b < 2) return "";
  return a > b ? "id" : "en";
}

// mode: "all" | "id" | "en"
export function matchesLang(p, mode) {
  if (mode === "id") return paperLang(p) === "id";
  if (mode === "en") return paperLang(p) !== "id";
  return true;
}
