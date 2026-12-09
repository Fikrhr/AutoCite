// Panel samping AutoCite. Keadaan terakhir (teks, hasil, pesan) disimpan, jadi tetap ada saat popup dibuka lagi.
import { FORMATS, formatReference, formatInText } from "./lib/formats.js";
import { isPremium, PAYWALL, getSubscription } from "./lib/plan.js";
const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STATE_KEY = "panelState";

let searchedText = ""; // teks yang dipakai pada pencarian terakhir
let lastResults = [];  // hasil pencarian terakhir (untuk dipulihkan)
let fmt = "apa";       // format sitasi aktif (UC-06)
let premium = false;

// ---------- Penyimpanan keadaan ----------
async function saveState() {
  try {
    await chrome.storage.local.set({
      [STATE_KEY]: { text: $("text").value, searchedText, results: lastResults, status: $("status").textContent },
    });
  } catch (_) {}
}

async function restoreState() {
  const { [STATE_KEY]: st } = await chrome.storage.local.get(STATE_KEY);
  if (!st) return false;
  $("text").value = st.text || "";
  searchedText = st.searchedText || "";
  lastResults = st.results || [];
  $("status").textContent = st.status || "";
  showResults(lastResults);
  return !!st.text;
}

function showResults(list) {
  $("results").innerHTML = "";
  list.forEach((r, i) => $("results").appendChild(card(r, i)));
  $("results-wrap").hidden = !list.length;
}

// ---------- Akun ----------
async function init() {
  const { user } = await chrome.storage.local.get("user");
  render(user);
  if (!user) return;
  syncPremium(); // perbarui status Premium dari server tanpa menunda tampilan
  const [hadText] = await Promise.all([restoreState(), loadPrefs(), renderHistory()]);
  showResults(lastResults); // tampilkan ulang dengan format pilihan
  const { searching, searchResult, insertResult } = await chrome.storage.local.get(["searching", "searchResult", "insertResult"]);
  if (searching) $("status").textContent = "Mencari referensi... (hasil akan muncul otomatis)";
  else if (searchResult) applySearchResult(searchResult);
  if (insertResult) applyInsertResult(insertResult);
  if (!hadText) await grabSelection(true);
}

function render(user) {
  $("login-section").hidden = !!user;
  $("main-section").hidden = !user;
  $("account").innerHTML = user ? `<span>${esc(user.email)}</span> <button id="btn-logout" class="btn outline small">Keluar</button>` : "";
  if (user) {
    $("btn-logout").onclick = async () => {
      await send({ type: "LOGOUT" });
      lastResults = []; searchedText = ""; $("text").value = ""; $("status").textContent = "";
      showResults([]); renderHistory();
      closePay();
      render(null);
    };
    refreshQuota();
  }
}

async function refreshQuota() {
  if (!PAYWALL) { $("quota").textContent = ""; $("btn-upgrade").hidden = true; return; } // tanpa kuota dan tanpa label Premium
  const q = await send({ type: "QUOTA" });
  const sub = await getSubscription();
  $("btn-upgrade").hidden = !!q.premium;
  $("quota").textContent = q.premium
    ? `Premium aktif sampai ${fmtDate(sub?.premiumUntil)}. Pencarian tanpa batas.`
    : `Kuota hari ini: ${q.limit - q.used} dari ${q.limit} pencarian tersisa (akun Free).`;
}

// ---------- Mengambil teks yang dipilih di Docs ----------
async function activeDocsTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.url?.startsWith("https://docs.google.com/document") ? tab : null;
}

async function grabSelection(silent) {
  const tab = await activeDocsTab();
  if (!tab) { if (!silent) $("status").textContent = "Buka dokumen Google Docs di tab aktif."; return false; }

  // 1) Baca seleksi langsung dari halaman (sering kosong karena Docs memakai canvas).
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: "GET_SELECTION" });
    if (res?.text) return setText(res.text, "Teks diambil dari seleksi di Docs.");
  } catch (_) {}

  // 2) Picu perintah "salin" di Docs dan tangkap teksnya langsung (tanpa lewat clipboard).
  try {
    const [out] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      func: () => {
        try {
          const f = document.querySelector(".docs-texteventtarget-iframe");
          if (!f) return "";
          const w = f.contentWindow, d = f.contentDocument;
          const proto = w.DataTransfer.prototype, orig = proto.setData;
          let got = "";
          proto.setData = function (t, v) { if (t === "text/plain") got = v; return orig.call(this, t, v); };
          try { w.focus(); d.execCommand("copy"); } finally { proto.setData = orig; }
          return got;
        } catch (e) { return ""; }
      },
    });
    if (out?.result && out.result.trim().length >= 5) return setText(out.result, "Teks diambil dari seleksi di Docs.");
  } catch (_) {}

  // 3) Cadangan: isi dari clipboard (pengguna menekan Ctrl+C sendiri).
  try {
    const t = (await navigator.clipboard.readText()).trim();
    if (t.length >= 15) return setText(t, "Teks diambil dari clipboard.");
  } catch (_) {}

  if (!silent) $("status").textContent = "Belum ada teks terbaca. Blok teks di Docs, tekan Ctrl+C, lalu klik tombol ini lagi, atau tempel manual.";
  return false;
}

function setText(text, msg) {
  $("text").value = text.trim();
  $("status").textContent = msg;
  saveState();
  return true;
}

// ---------- Aksi ----------
$("btn-login").onclick = async () => {
  const btn = $("btn-login");
  btn.disabled = true; btn.textContent = "Memproses login...";
  let res;
  try { res = await send({ type: "LOGIN" }); } catch (e) { res = { error: String(e.message || e) }; }
  btn.disabled = false; btn.textContent = "Masuk dengan Google";
  if (!res || res.error) { alert(res?.error || "Login gagal. Coba lagi."); return; }
  render(res.user);
  loadPrefs(); renderHistory(); syncPremium(); // format, riwayat, dan status Premium langsung siap setelah login
  grabSelection(true);
};

$("btn-paste").onclick = () => grabSelection(false);
$("text").addEventListener("input", saveState);

let lastAppliedTs = 0;

function applySearchResult(sr) {
  if (!sr || sr.ts === lastAppliedTs) return;
  lastAppliedTs = sr.ts;
  if (sr.text) searchedText = sr.text;
  if (sr.error) { $("status").textContent = sr.error; saveState(); return; }
  const list = sr.results || [];
  const note = (sr.source ? ` [sumber: ${sr.source}]` : "") + (sr.llmError ? ` (${sr.llmError})` : "");
  $("status").textContent = (list.length ? `Kueri: "${sr.query}"` : `Tidak ada referensi untuk kueri "${sr.query}". Coba teks lain atau lebih umum.` + (sr.notes?.length ? ` Penyebab: ${sr.notes.join("; ")}.` : "")) + note;
  lastResults = list;
  showResults(lastResults);
  refreshQuota();
  saveState();
}

function insertMessage(res) {
  if (res.ok) return `Sitasi ${res.insertion} disisipkan setelah kalimat ${res.sentenceNo ?? "yang dipilih"}.`;
  const why = res.error;
  let msg;
  if (why === "OFFICE_FILE") msg = "Dokumen ini masih berformat Word (.docx) sehingga tidak bisa diubah lewat Google Docs API. Di Google Docs pilih File, lalu Simpan sebagai Google Dokumen (Save as Google Docs), buka salinannya, lalu sisipkan lagi.";
  else if (why === "API_DISABLED") msg = "Google Docs API belum aktif di Google Cloud (APIs & Services → Library → Google Docs API → Enable).";
  else if (why === "SCOPE" || why === "SCOPE_MISSING") msg = "Izin Google Docs belum diberikan. Klik Keluar, Masuk lagi, lalu CENTANG semua izin (terutama Google Docs) di jendela izin Google.";
  else if (why?.startsWith("NO_ACCESS")) msg = `Akun yang login (${$("account").textContent.trim().split(" ")[0]}) tidak punya akses edit ke dokumen ini. Buka dokumen dengan akun yang sama, atau minta akses edit. Detail: ${why}`;
  else if (why === "NOT_FOUND") msg = "Teks tidak ditemukan di dokumen (mungkin sudah diubah). Klik 'Ambil teks terpilih' lagi, cari ulang, lalu sisipkan.";
  else msg = `Gagal menyisipkan: ${why || "tanpa respons"}.`;
  return `${msg} Sitasi disalin ke clipboard, tempel dengan Ctrl+V.`;
}

async function applyInsertResult(res) {
  if (!res) return;
  if (!res.ok) await navigator.clipboard.writeText(res.insertion || res.reference || "").catch(() => {});
  $("status").textContent = insertMessage(res);
  await chrome.storage.local.remove("insertResult");
  saveState();
}

// Hasil yang selesai di latar belakang (mis. popup sempat tertutup) langsung ditampilkan.
chrome.storage.onChanged.addListener((ch) => {
  if (ch.searchResult?.newValue) applySearchResult(ch.searchResult.newValue);
  if (ch.insertResult?.newValue) applyInsertResult(ch.insertResult.newValue);
  if (ch.history) renderHistory();
  if (ch.subscription || ch.prefs) loadPrefs().then(() => { showResults(lastResults); refreshQuota(); });
});

$("btn-search").onclick = async () => {
  const text = $("text").value.trim();
  if (text.length < 15) { $("status").textContent = "Teks terlalu pendek. Tulis atau tempel minimal satu kalimat."; return; }
  searchedText = text;
  $("status").textContent = "Mencari referensi...";
  showResults([]);
  let res;
  try { res = await send({ type: "SEARCH", text }); } catch (e) { res = { error: String(e.message || e) }; }
  if (!res) { $("status").textContent = "Tidak ada respons dari ekstensi. Reload ekstensi di chrome://extensions lalu coba lagi."; return; }
  const { searchResult } = await chrome.storage.local.get("searchResult");
  applySearchResult(searchResult && searchResult.text === text ? searchResult : { ...res, text, ts: Date.now() });
};

// ---------- Pembayaran Premium (Midtrans) ----------
const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" }) : "-");
let payTimer = null, payUrl = "", premiumBefore = 0;

async function syncPremium() {
  try { await send({ type: "SUB_STATUS" }); } catch (_) {}
  await loadPrefs(); refreshQuota(); showResults(lastResults);
}

function stopPolling() { if (payTimer) clearInterval(payTimer); payTimer = null; }

function closePay() {
  stopPolling();
  $("pay-overlay").hidden = true;
  $("pay-frame").hidden = true; $("pay-frame").src = "about:blank";
  $("pay-actions").hidden = true; $("pay-plan").hidden = false;
  $("pay-start").disabled = false; $("pay-status").textContent = "";
  if ($("login-section").hidden) $("main-section").hidden = false; // kembali ke layar utama bila sedang login
}

async function openPay() {
  $("main-section").hidden = true; $("pay-overlay").hidden = false;
  $("pay-price").textContent = "Memuat harga...";
  const s = await send({ type: "SUB_STATUS" }).catch(() => null);
  premiumBefore = s?.premiumUntil || 0;
  if (s?.price) $("pay-price").textContent = `Rp ${Number(s.price).toLocaleString("id-ID")} / ${s.days} hari`;
  else { $("pay-price").textContent = "Premium"; }
  $("pay-status").textContent = s?.error ? s.error : "";
  $("pay-start").disabled = !!s?.error && !s?.price;
}

async function checkPay(manual) {
  const s = await send({ type: "SUB_STATUS" }).catch(() => null);
  if (s && s.premiumUntil > Math.max(Date.now(), premiumBefore)) {
    stopPolling();
    $("pay-frame").hidden = true; $("pay-frame").src = "about:blank"; $("pay-actions").hidden = true;
    $("pay-status").textContent = `Pembayaran berhasil! Premium aktif sampai ${fmtDate(s.premiumUntil)}.`;
    await loadPrefs(); refreshQuota(); showResults(lastResults);
    setTimeout(closePay, 2500);
  } else if (manual) {
    $("pay-status").textContent = "Belum ada pembayaran terdeteksi. Jika sudah membayar, tunggu beberapa detik lalu coba lagi.";
  }
}

async function startPay() {
  $("pay-start").disabled = true;
  $("pay-status").textContent = "Membuat transaksi...";
  const res = await send({ type: "CHECKOUT" }).catch((e) => ({ error: String(e.message || e) }));
  if (!res || res.error) { $("pay-status").textContent = res?.error || "Gagal membuat transaksi."; $("pay-start").disabled = false; return; }
  payUrl = res.redirect_url;
  $("pay-plan").hidden = true;
  $("pay-frame").src = payUrl; $("pay-frame").hidden = false; $("pay-actions").hidden = false;
  $("pay-status").textContent = "Pilih metode dan selesaikan pembayaran di bawah. Status Premium diperbarui otomatis.";
  stopPolling();
  const t0 = Date.now();
  payTimer = setInterval(() => { if (Date.now() - t0 > 15 * 60000) stopPolling(); else checkPay(false); }, 4000);
}

$("btn-upgrade").onclick = openPay;
$("pay-close").onclick = closePay;
$("pay-start").onclick = startPay;
$("pay-check").onclick = () => checkPay(true);
$("pay-newtab").onclick = () => { if (payUrl) chrome.tabs.create({ url: payUrl }); };

// ---------- Format sitasi (UC-06) dan preferensi (UC-09) ----------
async function loadPrefs() {
  premium = await isPremium();
  const { prefs } = await chrome.storage.local.get("prefs");
  fmt = prefs?.format && FORMATS[prefs.format] ? prefs.format : "apa";
  $("lang").value = ["id", "en"].includes(prefs?.lang) ? prefs.lang : "all";
  if (!premium && fmt !== "apa") fmt = "apa";
  const sel = $("format");
  sel.innerHTML = Object.entries(FORMATS)
    .map(([k, v]) => `<option value="${k}"${!premium && k !== "apa" ? " disabled" : ""}>${v}${!premium && k !== "apa" ? " (Premium)" : ""}</option>`)
    .join("");
  sel.value = fmt;
  sel.onchange = async () => {
    fmt = sel.value;
    const { prefs: p } = await chrome.storage.local.get("prefs");
    await chrome.storage.local.set({ prefs: { ...(p || {}), format: fmt } });
    showResults(lastResults);
  };
}

// ---------- Riwayat pencarian (UC-08) ----------
async function renderHistory() {
  const { history = [] } = await chrome.storage.local.get("history");
  const ul = $("history");
  ul.innerHTML = "";
  $("history-wrap").hidden = !history.length;
  history.forEach((h) => {
    const li = document.createElement("li");
    const open = document.createElement("button");
    open.className = "open";
    open.textContent = short(h.text, 10);
    const when = document.createElement("small");
    when.textContent = `${new Date(h.ts).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })} · ${h.results.length} referensi`;
    open.appendChild(when);
    open.onclick = () => {
      $("text").value = h.text;
      searchedText = h.text;
      lastResults = h.results;
      $("status").textContent = `Dari riwayat, kueri "${h.query}"${PAYWALL ? " (tidak memakai kuota)" : ""}.`;
      showResults(lastResults);
      saveState();
    };
    const del = document.createElement("button");
    del.className = "del";
    del.textContent = "×";
    del.title = "Hapus dari riwayat";
    del.setAttribute("aria-label", "Hapus dari riwayat");
    del.onclick = async () => {
      const { history: cur = [] } = await chrome.storage.local.get("history");
      await chrome.storage.local.set({ history: cur.filter((x) => x.ts !== h.ts) });
    };
    li.append(open, del);
    ul.appendChild(li);
  });
}

$("btn-clear-history").onclick = () => chrome.storage.local.set({ history: [] });

// ---------- Pratinjau isi jurnal (untuk validasi) ----------
const STOP = new Set(("the and for that with this from are was were has have been into their which using use used based study studies paper effect effects analysis " +
  "yang dan untuk dengan dari pada dalam adalah akan atau juga oleh para serta dapat telah sebagai karena bahwa dalam antara terhadap").split(" "));
const stem = (w) => w.replace(/(ations|ation|ings|ing|ies|ed|es|s)$/, "");
function termsOf(text) {
  const out = new Set();
  for (const w of String(text || "").toLowerCase().match(/[a-z]{4,}/g) || []) if (!STOP.has(w)) out.add(stem(w));
  return [...out].filter((t) => t.length >= 4);
}
// Sorot kata kunci pencarian di dalam teks (aman dari HTML).
function highlight(text, terms) {
  const safe = esc(text);
  if (!terms.length) return safe;
  const re = new RegExp("\\b(" + terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")[a-z]*", "gi");
  return safe.replace(re, (m) => `<mark>${m}</mark>`);
}
function snippet(r, max = 260) {
  if (r.tldr) return r.tldr;
  const abs = (r.abstract || "").trim();
  if (!abs) return "";
  const sent = abs.match(/[^.!?]+[.!?]+/g) || [abs];
  let out = "";
  for (const t of sent) { if ((out + t).length > max && out) break; out += t; }
  return out.trim().slice(0, max + 40) + (out.length < abs.length ? "…" : "");
}
function matchChip(r) {
  const body = `${r.title} ${r.abstract || ""}`.toLowerCase();
  if (!r.abstract) return `<span class="chip" title="Abstrak belum diambil dari sumber">Abstrak belum tersedia</span>`;
  // Jurnal bisa berbahasa Inggris atau Indonesia: nilai kecocokan dari kueri pencarian DAN dari teks pengguna, ambil yang terbaik.
  const sets = [termsOf(r.q), termsOf(searchedText || $("text").value)].filter((x) => x.length);
  if (!sets.length) return "";
  let hit = 0, ts = sets[0], ratio = -1;
  for (const set of sets) { const h = set.filter((t) => body.includes(t)).length; if (h / set.length > ratio) { ratio = h / set.length; hit = h; ts = set; } }
  const cls = ratio >= 0.6 ? "match" : ratio >= 0.3 ? "part" : "low";
  const label = ratio >= 0.6 ? "Kata kunci banyak cocok" : ratio >= 0.3 ? "Kata kunci sebagian cocok" : "Kata kunci sedikit cocok";
  return `<span class="chip ${cls}" title="Hanya kecocokan kata kunci pada judul dan abstrak, bukan jaminan isinya mendukung kalimatmu. Baca abstrak untuk memastikan.">${label} (${hit}/${ts.length})</span>`;
}
function aiHtml(text) {
  return esc(text).replace(/^(Isi|Relevansi):/gm, "<b>$1:</b>");
}

function card(r, i) {
  const li = document.createElement("li");
  li.className = "ref-card";
  const ts = [...new Set([...termsOf(r.q), ...termsOf(searchedText || $("text").value)])];
  const snip = snippet(r);
  const venue = r.venue ? ` · ${esc(r.venue)}` : "";
  const chips = [
    matchChip(r),
    r.citations != null ? `<span class="chip">Dikutip ${Number(r.citations).toLocaleString("id-ID")}×</span>` : "",
    r.lang ? `<span class="chip lang-${r.lang}" title="Bahasa jurnal (perkiraan)">${r.lang === "id" ? "ID" : "EN"}</span>` : "",
    r.doi ? `<span class="chip">DOI ${esc(r.doi)}</span>` : "",
  ].join("");
  li.innerHTML = `<span class="num">${i + 1}</span>
    <div class="t">${esc(r.title)}</div>
    <div class="m">${esc(r.authors[0] ?? "Anonim")}${r.authors.length > 1 ? " et al." : ""} · ${r.year ?? "n.d."}${venue}</div>
    <div class="chips">${chips}</div>
    <div class="about"><span class="label">Tentang jurnal ini</span>${snip
      ? `<p class="txt">${highlight(snip, ts)}</p>`
      : `<p class="none">Sumber ini tidak menyertakan abstrak.</p>`}
      ${r.abstract ? "" : `<div class="actions" style="margin-top:8px"><button class="btn outline small" data-k="enrich">Cari abstrak</button></div><span class="src" data-k="note"></span>`}</div>
${r.abstract ? `
    <details class="abs"><summary>Lihat abstrak lengkap</summary>
      <div class="abs-body">${highlight(r.abstract, ts)}</div>
      <div class="abs-tools">
        ${r.aiSummary ? `<div class="ai-box">${aiHtml(r.aiSummary)}</div>` : ""}
        <div class="actions"><button class="btn outline small" data-k="sum">${r.aiSummary ? "Ringkas ulang" : "Ringkas dalam Bahasa Indonesia"}</button></div>
        <span class="src" data-k="note">Abstrak dari ${esc(r.absSource || r.src || "sumber jurnal")}. Ringkasan AI hanya membaca judul dan abstrak, jadi tetap periksa jurnalnya.</span>
      </div>
    </details>` : ""}
    <label class="pos">Sisipkan setelah<select data-k="pos">${(r.sentences || []).map((s, i) => `<option value="${i}"${i === r.suggest ? " selected" : ""}>Kalimat ${i + 1}: ${esc(short(s))}</option>`).join("")}</select></label>
    <div class="actions"><button class="btn filled" data-k="in">Sisipkan Sitasi</button><button class="btn filled" data-k="ref">Salin Daftar Pustaka</button></div>
    <div class="actions second"><button class="btn outline" data-k="open">Buka Sumber Referensi</button></div>`;
  const note = (t) => { const n = li.querySelector('[data-k="note"]'); if (n) n.textContent = t; };
  const refresh = () => { const nl = card(r, i); const d = nl.querySelector("details.abs"); if (d) d.open = true; li.replaceWith(nl); saveState(); };
  li.querySelector('[data-k="in"]').onclick = () => {
    const sel = li.querySelector('[data-k="pos"]');
    const idx = sel ? Number(sel.value) : 0;
    insertIntoDoc(formatInText(r, fmt, i + 1), r.sentences?.[idx] || searchedText, idx + 1);
  };
  li.querySelector('[data-k="ref"]').onclick = () => copy(formatReference(r, fmt, i + 1));
  li.querySelector('[data-k="open"]').onclick = () => { if (r.url) chrome.tabs.create({ url: r.url }); };
  const en = li.querySelector('[data-k="enrich"]');
  if (en) en.onclick = async () => {
    en.disabled = true; note("Mencari abstrak...");
    const e = await send({ type: "ENRICH", doi: r.doi, title: r.title }).catch(() => null);
    if (e?.abstract || e?.tldr) { Object.assign(r, { abstract: e.abstract || r.abstract, tldr: r.tldr || e.tldr, absSource: e.absSource, citations: r.citations ?? e.citationCount }); refresh(); }
    else { en.disabled = false; note("Abstrak tidak ditemukan di Semantic Scholar maupun OpenAlex. Buka jurnalnya untuk memeriksa isinya."); }
  };
  const sm = li.querySelector('[data-k="sum"]');
  if (sm) sm.onclick = async () => {
    sm.disabled = true; note("Meringkas...");
    const x = await send({ type: "SUMMARIZE", title: r.title, abstract: r.abstract, claim: searchedText || $("text").value }).catch((e) => ({ error: String(e.message || e) }));
    if (x?.summary) { r.aiSummary = x.summary; refresh(); }
    else { sm.disabled = false; note(x?.error || "Gagal meringkas."); }
  };
  return li;
}

async function insertIntoDoc(inText, needle, sentenceNo) {
  const tab = await activeDocsTab();
  const m = tab?.url?.match(/^https:\/\/docs\.google\.com\/document\/d\/([\w-]+)/);
  if (!m) { await copy(inText); return; }
  $("status").textContent = "Menyisipkan sitasi... (jika muncul jendela izin Google, setujui dulu)";
  // Hasilnya juga disimpan di storage oleh background, jadi tetap muncul walau popup tertutup oleh jendela izin.
  const res = await send({ type: "INSERT", docId: m[1], needle, insertion: inText });
  if (res) await applyInsertResult({ ...res, insertion: inText, sentenceNo });
}

async function copy(text) {
  await navigator.clipboard.writeText(text);
  $("status").textContent = "Disalin. Tempel (Ctrl+V) di bagian Daftar Pustaka.";
}

function short(s, n = 6) { const w = String(s).split(/\s+/); return w.slice(0, n).join(" ") + (w.length > n ? "…" : ""); }

function esc(s) { return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

init();

$("lang").onchange = async () => {
  const { prefs } = await chrome.storage.local.get("prefs");
  await chrome.storage.local.set({ prefs: { ...(prefs || {}), lang: $("lang").value } });
};
