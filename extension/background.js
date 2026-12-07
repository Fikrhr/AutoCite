import { extractQuery, mapPapersToSentences, summarizeForUser, setGeminiTransport, callGemini, SERVER_AI } from "./lib/llm.js";
import { rerankPapers } from "./lib/rerank.js";
import { aiSuggestedPapers } from "./lib/aisuggest.js";
import { searchCrossref } from "./lib/crossref.js";
import { filterReachable } from "./lib/linkcheck.js";
import { rankByRelevance } from "./lib/relevance.js";
import { matchesLang, paperLang } from "./lib/lang.js";
import { enrichAbstract } from "./lib/abstracts.js";
import { findPapers } from "./lib/finder.js";
import { splitSentences } from "./lib/sentences.js";
import { formatReference, formatInText } from "./lib/apa.js";
import { insertCitation } from "./lib/docs.js";
import { canSearch, consume, getQuota, FREE_DAILY_LIMIT } from "./lib/quota.js";
import { isPremium } from "./lib/plan.js";
import { API_BASE, API_CONFIGURED } from "./lib/config.js";

// Klik ikon ekstensi membuka panel samping.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// Token disimpan sendiri selama ~50 menit (storage.session: hanya di memori, hilang saat browser ditutup).
// Chrome tidak selalu menyimpan token untuk profil yang tidak login ke Chrome, sehingga tanpa ini
// setiap aksi (mis. Sisipkan Sitasi) bisa meminta login lagi.
const TOKEN_KEY = "tokenCache";
async function readCache() {
  try { const { tokenCache } = await chrome.storage.session.get(TOKEN_KEY); if (tokenCache && tokenCache.exp > Date.now()) return tokenCache.token; } catch (_) {}
  return null;
}
const writeCache = (token) => chrome.storage.session.set({ [TOKEN_KEY]: { token, exp: Date.now() + 50 * 60 * 1000 } }).catch(() => {});
const clearCache = () => chrome.storage.session.remove(TOKEN_KEY).catch(() => {});

function rawToken(interactive) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, (token) => {
      if (chrome.runtime.lastError || !token) reject(new Error(chrome.runtime.lastError?.message || "Login gagal"));
      else resolve(token);
    });
  });
}

// Urutan: token tersimpan -> token diam-diam dari Chrome -> (hanya jika interactive) jendela login.
async function getToken(interactive) {
  const cached = await readCache();
  if (cached) return cached;
  let token;
  try { token = await rawToken(false); }
  catch (e) { if (!interactive) throw e; token = await rawToken(true); }
  await writeCache(token);
  return token;
}

async function revoke(token) {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST" }).catch(() => {});
  await new Promise((r) => chrome.identity.removeCachedAuthToken({ token }, r));
  await clearCache();
}

// Token baru dengan jendela izin (dipakai hanya jika izin Docs belum ada pada token lama).
async function freshToken() {
  const old = await readCache() || await rawToken(false).catch(() => null);
  if (old) await revoke(old);
  const token = await rawToken(true);
  await writeCache(token);
  return token;
}

// Apakah token punya izin Google Docs? (pengguna bisa tidak mencentangnya di jendela izin). Gagal cek = anggap ya.
async function hasDocsScope(token) {
  try {
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
    if (!r.ok) return true;
    return String((await r.json()).scope || "").includes("auth/documents");
  } catch (_) { return true; }
}

async function login() {
  const token = await getToken(true);
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const user = await res.json();
  await chrome.storage.local.set({ user: { email: user.email, name: user.name } });
  return { email: user.email, name: user.name };
}

async function logout() {
  try {
    // Cabut izin di Google (bukan hanya hapus cache), supaya login berikutnya tidak otomatis memakai akun lama.
    const token = await getToken(false);
    await revoke(token);
  } catch (_) {}
  await clearCache();
  await new Promise((r) => (chrome.identity.clearAllCachedAuthTokens ? chrome.identity.clearAllCachedAuthTokens(r) : r()));
  // Data milik akun sebelumnya (hasil, riwayat) dibersihkan agar tidak terlihat oleh akun berikutnya.
  await chrome.storage.local.remove(["user", "panelState", "searchResult", "searching", "insertResult", "history", "subscription"]);
}

// ---------- Pembayaran (backend Cloudflare Workers + Midtrans) ----------
async function api(path, { method = "GET", interactive = false, body } = {}) {
  if (!API_CONFIGURED) throw new Error("Backend pembayaran belum diatur (isi API_BASE di lib/config.js).");
  const token = await getToken(interactive);
  const headers = { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) };
  const r = await fetch(API_BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(path === "/api/gemini" ? 30000 : 20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Server ${r.status}`);
  return j;
}

// Ambil status Premium dari server lalu simpan. Tanpa jendela login; bila gagal, status tersimpan dipakai.
// Gemini lewat backend: { text } atau { error }.
// Dipicu aksi pengguna (cari/ringkas), jadi boleh meminta login bila token Chrome hilang.
setGeminiTransport(async (body) => {
  try { const r = await api("/api/gemini", { method: "POST", body, interactive: true }); return r.text ? { text: r.text } : { error: "Gemini tidak mengembalikan teks" }; }
  catch (e) { return { error: e.message }; }
});
const aiKey = () => (API_CONFIGURED ? SERVER_AI : "");

async function syncSubscription() {
  const s = await api("/api/status");
  const subscription = { premiumUntil: s.premiumUntil, price: s.price, days: s.days, checkedAt: Date.now() };
  await chrome.storage.local.set({ subscription });
  return { ...subscription, premium: s.premium, pending: s.pending };
}

async function search(text) {
  const premium = await isPremium();
  if (!premium && !(await canSearch())) {
    return { error: `Kuota harian (${FREE_DAILY_LIMIT} pencarian) habis. Upgrade ke Premium untuk tanpa batas.` };
  }
  const { prefs } = await chrome.storage.local.get("prefs");
  const geminiKey = aiKey(), s2Key = "", oaKey = "";
  const count = Math.min(Math.max(Number(prefs?.count) || 5, 1), 10); // jumlah hasil (UC-09)
  const lang = ["id", "en"].includes(prefs?.lang) ? prefs.lang : "all"; // bahasa jurnal yang diminta pengguna
  const { query: q1, error: llmError } = lang === "id" ? { query: "" } : await extractQuery(text, geminiKey);

  // Semantic Scholar dan OpenAlex dicari bersamaan, dengan kueri bertingkat (lihat lib/finder.js).
  // Ambil beberapa kandidat ekstra, lalu buang yang linknya tidak bisa dibuka (404 / situs mati).
  // Bersamaan: Gemini mengusulkan judul paper, diverifikasi ke Crossref (judul yang tidak ada di database gugur).
  const wantAi = geminiKey && !llmError && lang !== "id" && text.length >= 40;
  const [found, aiPapers] = await Promise.all([
    findPapers({ text, llmQuery: geminiKey && !llmError ? q1 : "", count: count + (lang === "all" ? 4 : 10), s2Key, oaKey, lang }),
    wantAi ? aiSuggestedPapers(text, (body) => callGemini(geminiKey, body), (t) => searchCrossref(t, 3)).catch(() => []) : [],
  ]);
  const { query } = found;
  const seen = new Set(found.papers.map((p) => String(p.title).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()));
  const extra = aiPapers.filter((p) => !seen.has(String(p.title).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()));
  found.papers = [...found.papers, ...extra]; // usulan AI ikut dinilai relevansi + dicek link-nya seperti yang lain
  const source = extra.length ? `${found.source}${found.source && found.source !== "-" ? " + " : ""}usulan AI` : found.source;
  const byLang = found.papers.filter((p) => matchesLang(p, lang)); // sesuai pilihan bahasa jurnal
  const reachable = await filterReachable(byLang);
  // Buang jurnal yang tidak nyambung dengan teks, urut dari yang paling relevan.
  // Urutan lokal dulu (cadangan). Lalu Gemini menilai kandidat teratas; bila gagal, urutan lokal dipakai.
  const ctx = { text, query };
  const local = rankByRelevance(reachable, ctx);
  let ordered = local;
  if (geminiKey && reachable.length > 1) {
    const wide = rankByRelevance(reachable, ctx, 0.12); // lebih longgar agar AI bisa menyelamatkan jurnal yang katanya beda tapi maknanya cocok
    ordered = (await rerankPapers(wide, text, (body) => callGemini(geminiKey, body))) || local;
  }
  const papers = ordered.slice(0, count);
  const notes = papers.length ? [] : (found.papers.length && !byLang.length ? [lang === "id" ? "Tidak ada jurnal berbahasa Indonesia yang cocok. Coba pilih Bahasa jurnal: Semua." : "Tidak ada jurnal berbahasa Inggris yang cocok."] : found.papers.length ? ["Jurnal yang ditemukan tidak bisa dibuka atau tidak nyambung dengan teksmu, coba teks lain"] : found.notes);

  // Kuota hanya terpakai bila pencarian benar-benar menghasilkan referensi.
  if (papers.length && !premium) await consume(); // Premium: tanpa batas
  const { used, limit } = { ...(await getQuota()), limit: FREE_DAILY_LIMIT };
  const remaining = limit - used;
  const sentences = splitSentences(text);
  // Posisi sitasi: kalimat yang paling didukung tiap paper (Gemini); bawaan: kalimat terakhir.
  const mapping = await mapPapersToSentences(sentences, papers, geminiKey);
  const results = papers.map((p, i) => ({
    q: query,
    abstract: (p.abstract || "").slice(0, 4000),
    absSource: p.abstract ? p.src || "" : "",
    tldr: p.tldr || "",
    citations: p.citationCount ?? null,
    src: p.src || "",
    lang: paperLang(p),
    paperId: p.paperId,
    title: p.title,
    year: p.year,
    venue: p.venue,
    url: p.url,
    authors: (p.authors || []).map((a) => a.name),
    doi: p.externalIds?.DOI || "",
    reference: formatReference(p),
    inText: formatInText(p),
    sentences,
    suggest: mapping ? mapping[i] : Math.max(sentences.length - 1, 0),
  }));
  return { query, results, remaining, llmError, source, notes };
}

// Riwayat pencarian (UC-08): 20 terakhir, yang terbaru di atas; teks yang sama tidak digandakan.
async function pushHistory(entry) {
  const { history = [] } = await chrome.storage.local.get("history");
  const next = [entry, ...history.filter((h) => h.text !== entry.text)].slice(0, 20);
  await chrome.storage.local.set({ history: next });
}

// Hasil pencarian selalu disimpan, sehingga tetap ada walau popup ditutup sebelum selesai.
async function searchAndStore(text) {
  await chrome.storage.local.set({ searching: true });
  try {
    const r = await search(text);
    const ts = Date.now();
    await chrome.storage.local.set({ searching: false, searchResult: { text, ...r, ts } });
    if (r.results?.length) await pushHistory({ ts, text, query: r.query, source: r.source, results: r.results });
    return r;
  } catch (e) {
    await chrome.storage.local.set({ searching: false, searchResult: { text, error: e.message, ts: Date.now() } });
    throw e;
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === "LOGIN") sendResponse({ user: await login() });
      else if (msg.type === "LOGOUT") { await logout(); sendResponse({ ok: true }); }
      else if (msg.type === "SEARCH") sendResponse(await searchAndStore(msg.text));
      else if (msg.type === "INSERT") {
        try {
          // Token tersimpan dipakai ulang tanpa jendela login. Jendela hanya muncul bila memang belum ada token.
          let token = await getToken(true);
          // Izin Docs bisa tidak tercentang saat login: perbaiki sekali (jendela izin), jangan mengulang tanpa henti.
          if (!(await hasDocsScope(token))) {
            token = await freshToken();
            if (!(await hasDocsScope(token))) throw new Error("SCOPE_MISSING");
          }
          try {
            await insertCitation(token, msg.docId, msg.needle, msg.insertion);
          } catch (e) {
            if (e.message !== "SCOPE") throw e; // 401: token kedaluwarsa/ditolak, coba sekali lagi dengan token baru
            token = await freshToken();
            await insertCitation(token, msg.docId, msg.needle, msg.insertion).catch((e2) => { throw new Error(e2.message === "SCOPE" ? "SCOPE_MISSING" : e2.message); });
          }
          await chrome.storage.local.set({ insertResult: { ok: true, insertion: msg.insertion, ts: Date.now() } });
          sendResponse({ ok: true });
        } catch (e) {
          // NO_ACCESS (403/404) = akun tidak punya akses edit ke dokumen, BUKAN masalah token: token tidak disentuh.
          await chrome.storage.local.set({ insertResult: { error: e.message, insertion: msg.insertion, ts: Date.now() } });
          sendResponse({ error: e.message });
        }
      }
      else if (msg.type === "SUB_STATUS") {
        try { sendResponse(await syncSubscription()); }
        catch (e) { const { subscription } = await chrome.storage.local.get("subscription"); sendResponse({ ...(subscription || {}), error: e.message }); }
      }
      else if (msg.type === "CHECKOUT") sendResponse(await api("/api/checkout", { method: "POST", interactive: true }));
      else if (msg.type === "ENRICH") {
        sendResponse(await enrichAbstract({ doi: msg.doi, title: msg.title }));
      }
      else if (msg.type === "SUMMARIZE") {
        sendResponse(await summarizeForUser(aiKey(), { title: msg.title, abstract: msg.abstract, claim: msg.claim }));
      }
      else if (msg.type === "QUOTA") sendResponse({ ...(await getQuota()), limit: FREE_DAILY_LIMIT, premium: await isPremium() });
    } catch (e) {
      sendResponse({ error: e.message });
    }
  })();
  return true; // respons asinkron
});
