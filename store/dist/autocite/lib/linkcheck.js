// Menyaring referensi yang tautannya tidak bisa dibuka, supaya pengguna tidak disuguhi jurnal "mati".
// Dianggap MATI hanya bila pasti: DOI tidak terdaftar, status 404/410, atau situs tidak terjangkau (DNS/koneksi gagal).
// Dianggap HIDUP bila ragu: 403/429/5xx (banyak penerbit menolak bot padahal bisa dibuka di browser) atau waktu habis.
const TIMEOUT = 5000;

// Tanpa izin ke semua situs, status HTTP halaman penerbit tidak bisa dibaca. Yang bisa dipastikan:
//  - DOI harus terdaftar di doi.org (API doi.org mengizinkan CORS dan ada izin host-nya): DOI palsu/salah = tautan mati.
//  - Untuk tautan tanpa DOI, mode no-cors hanya gagal bila situs benar-benar tidak terjangkau (DNS/sambungan).
// Halaman penerbit yang 404 tetapi DOI-nya terdaftar tidak terdeteksi (keterbatasan yang dicatat di README).
async function reachable(url) {
  try {
    await fetch(url, { method: "GET", mode: "no-cors", redirect: "follow", signal: AbortSignal.timeout(TIMEOUT) });
    return true;
  } catch (e) {
    return e?.name === "TimeoutError"; // waktu habis = tidak pasti, anggap hidup; selain itu gagal jaringan = tidak bisa dibuka
  }
}

export async function isReachable(p) {
  const doi = p.externalIds?.DOI || p.doi || "";
  if (doi) {
    try {
      const r = await fetch(`https://doi.org/api/handles/${encodeURIComponent(doi)}`, { signal: AbortSignal.timeout(TIMEOUT) });
      if (r.status === 404) return false; // DOI tidak terdaftar
    } catch (_) {}                         // pengecekan sendiri gagal: jangan menghukum jurnalnya
    return true;
  }
  const url = p.url || "";
  return /^https?:\/\//.test(url) ? reachable(url) : false;
}

export async function filterReachable(papers) {
  const ok = await Promise.all(papers.map((p) => isReachable(p).catch(() => true)));
  return papers.filter((_, i) => ok[i]);
}
