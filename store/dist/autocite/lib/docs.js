// Menyisipkan sitasi ke Google Docs lewat Google Docs API (UC-05).
const API = "https://docs.googleapis.com/v1/documents";

// Kumpulkan semua teks beserta indeks aslinya di Docs (termasuk di dalam tabel).
function collect(elements, chars, idxs) {
  for (const el of elements || []) {
    if (el.paragraph) {
      for (const pe of el.paragraph.elements || []) {
        const t = pe.textRun?.content;
        if (!t) continue;
        for (let i = 0; i < t.length; i++) { chars.push(t[i]); idxs.push(pe.startIndex + i); }
      }
    } else if (el.table) {
      for (const row of el.table.tableRows || [])
        for (const cell of row.tableCells || []) collect(cell.content, chars, idxs);
    }
  }
}

// Dokumen bisa punya beberapa "Tab dokumen". Kembalikan daftar isi per tab ({ tabId, content }).
function bodies(doc) {
  if (doc.tabs?.length) {
    const out = [];
    const walk = (tabs) => (tabs || []).forEach((t) => {
      if (t.documentTab?.body?.content) out.push({ tabId: t.tabProperties?.tabId, content: t.documentTab.body.content });
      walk(t.childTabs);
    });
    walk(doc.tabs);
    return out;
  }
  return [{ tabId: undefined, content: doc.body?.content || [] }];
}

const ALNUM = /[\p{L}\p{N}]/u;
const CLOSERS = /[)"”’'»\]]/;
const TERMINAL = /[.!?…]/;

// Cari kalimat di satu tab dan kembalikan indeks sisip. Pencocokan hanya memakai huruf dan angka,
// jadi tidak terganggu beda spasi, baris baru, bullet, atau tanda kutip lurus/lengkung.
// Urutan: seluruh kalimat -> 40 huruf terakhir -> 40 huruf pertama (lalu maju sampai akhir kalimat).
export function findInTab(content, needle) {
  const chars = [], idxs = [];
  collect(content, chars, idxs);
  const pos = [];           // posisi (di chars) dari tiap huruf/angka
  let hay = "";
  chars.forEach((c, k) => { if (ALNUM.test(c)) { pos.push(k); hay += c.toLowerCase(); } });
  const nd = [...String(needle || "")].filter((c) => ALNUM.test(c)).join("").toLowerCase();
  if (!nd) return null;

  let endK = -1, how = "";
  let at = hay.indexOf(nd);
  if (at >= 0) { endK = pos[at + nd.length - 1]; how = "penuh"; }
  else if (nd.length >= 60 && (at = hay.indexOf(nd.slice(-40))) >= 0) { endK = pos[at + 39]; how = "ujung"; }
  else if (nd.length >= 60 && (at = hay.indexOf(nd.slice(0, 40))) >= 0) {
    // hanya awal kalimat yang cocok: maju sampai tanda akhir kalimat berikutnya
    let k = pos[at + 39];
    while (k + 1 < chars.length && !(TERMINAL.test(chars[k + 1]) && (k + 2 >= chars.length || /\s/.test(chars[k + 2])))) k++;
    endK = k; how = "awal";
  }
  if (endK < 0) return null;

  // Sisipkan setelah penutup (kurung/kutip) tetapi sebelum tanda akhir kalimat: "... teks (Penulis, 2024)."
  let j = endK + 1;
  while (j < chars.length && CLOSERS.test(chars[j])) j++;
  const index = j < chars.length && TERMINAL.test(chars[j]) ? idxs[j] : idxs[j - 1] + 1;
  return { index, how };
}

// Cari di semua tab; kembalikan { index, tabId, how } atau null.
export function findInsertIndex(doc, needle) {
  for (const b of bodies(doc)) {
    const r = findInTab(b.content, needle);
    if (r) return { ...r, tabId: b.tabId };
  }
  return null;
}

// Bedakan penyebab 401/403: API belum aktif, izin (scope) kurang, atau akun tidak punya akses ke dokumen.
async function apiError(res) {
  let msg = "", status = "";
  try { const j = await res.json(); msg = j.error?.message || ""; status = j.error?.status || ""; } catch (_) {}
  if (/has not been used|is disabled|SERVICE_DISABLED/i.test(msg + status)) return new Error("API_DISABLED");
  if (res.status === 401 || /insufficient|scope/i.test(msg)) return new Error("SCOPE");
  if (/must not be an Office file|Office file/i.test(msg)) return new Error("OFFICE_FILE");
  if (res.status === 403 || res.status === 404) return new Error("NO_ACCESS: " + msg);
  return new Error(`Docs API ${res.status}: ${msg}`);
}

export async function insertCitation(token, docId, needle, insertion) {
  const auth = { Authorization: `Bearer ${token}` };
  let r = await fetch(`${API}/${docId}?includeTabsContent=true`, { headers: auth });
  if (r.status === 400) r = await fetch(`${API}/${docId}`, { headers: auth }); // cadangan: tanpa dukungan tab
  if (!r.ok) throw await apiError(r);
  const doc = await r.json();
  const hit = findInsertIndex(doc, needle);
  if (!hit) throw new Error("NOT_FOUND");
  const location = { index: hit.index, ...(hit.tabId ? { tabId: hit.tabId } : {}) };
  const res = await fetch(`${API}/${docId}:batchUpdate`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ insertText: { location, text: " " + insertion } }] }),
  });
  if (!res.ok) throw await apiError(res);
  return true;
}
