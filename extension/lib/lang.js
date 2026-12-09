// Mendeteksi bahasa jurnal: "id" (Indonesia), "en" (Inggris), atau "" (tidak yakin).
// Memakai kolom language dari sumber bila ada (OpenAlex/Crossref), selain itu menghitung kata fungsi umum pada judul + abstrak.
const ID = new Set("yang dan di ke dari untuk dengan pada adalah ini itu dalam oleh karena sebagai dapat tidak akan serta atau antara terhadap tersebut penelitian hasil pengaruh analisis sistem berbasis menggunakan".split(" "));
const EN = new Set("the of and in for with to is are was were by on from that this which as an at be or using based study analysis effect results".split(" "));

export function paperLang(p) {
  const meta = String(p.language || "").toLowerCase();
  const metaLang = meta.startsWith("id") || meta === "in" ? "id" : meta.startsWith("en") ? "en" : "";

  const words = `${p.title || ""} ${(p.abstract || "").slice(0, 600)}`.toLowerCase().match(/[a-z]+/g) || [];
  let a = 0, b = 0;
  for (const w of words) { if (ID.has(w)) a++; if (EN.has(w)) b++; }
  // Isi teks yang JELAS (selisih minimal 1,5x) mengalahkan label metadata, karena label dari repositori kampus
  // kadang salah (mis. skripsi berbahasa Inggris diberi language "id"). Bila teks kurang jelas, pakai label.
  let textLang = "";
  if (a + b >= 4) textLang = a > b * 1.5 ? "id" : b > a * 1.5 ? "en" : "";
  else if (!metaLang && a + b >= 2) textLang = a > b ? "id" : "en"; // perilaku lama bila tanpa label
  return textLang || metaLang;
}

// mode: "all" | "id" | "en"
export function matchesLang(p, mode) {
  if (mode === "id") return paperLang(p) === "id";
  if (mode === "en") return paperLang(p) !== "id";
  return true;
}
