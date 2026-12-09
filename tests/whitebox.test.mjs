// Unit test white box (basis path testing). Jalankan: node --test --experimental-test-coverage tests/
// Layanan luar (Google tokeninfo, Gemini) diganti objek palsu agar hasil selalu sama dan tanpa jaringan.
import test from "node:test";
import assert from "node:assert/strict";
import worker, { classify } from "../backend/worker.js";
import { rerankPapers } from "../extension/lib/rerank.js";
import { paperLang, matchesLang } from "../extension/lib/lang.js";

// ================= classify (backend/worker.js) =================
test("classify P1: settlement -> paid", () => assert.equal(classify({ transaction_status: "settlement" }), "paid"));
test("classify P2: capture dengan fraud challenge -> pending", () => assert.equal(classify({ transaction_status: "capture", fraud_status: "challenge" }), "pending"));
test("classify P2b: capture dengan fraud deny -> pending", () => assert.equal(classify({ transaction_status: "capture", fraud_status: "deny" }), "pending"));
test("classify P3: capture dengan fraud accept -> paid", () => assert.equal(classify({ transaction_status: "capture", fraud_status: "accept" }), "paid"));
for (const s of ["deny", "cancel", "expire", "failure"])
  test(`classify P4: ${s} -> failed`, () => assert.equal(classify({ transaction_status: s }), "failed"));
test("classify P5: pending -> pending", () => assert.equal(classify({ transaction_status: "pending" }), "pending"));
test("classify P5b: status tak dikenal -> pending", () => assert.equal(classify({ transaction_status: "apa-saja" }), "pending"));

// ================= authUser (diuji lewat GET /api/status) =================
const CLIENT = "client-uji.apps.googleusercontent.com";
const store = new Map();
const DB = { get: async (k, t) => (store.has(k) ? (t === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v) };
const baseEnv = { DB, MIDTRANS_SERVER_KEY: "SB-Mid-server-UJI", MIDTRANS_ENV: "sandbox", PRICE_IDR: "29000", PLAN_DAYS: "30", GOOGLE_CLIENT_ID: CLIENT, ALLOWED_ORIGIN: "" };
let tokeninfo; // jawaban palsu Google: { ok, body }
globalThis.fetch = async (url) => {
  if (String(url).includes("tokeninfo")) return { ok: tokeninfo.ok, json: async () => tokeninfo.body };
  throw new Error("fetch tak terduga: " + url);
};
const status = (headers = {}, env = baseEnv) => worker.fetch(new Request("https://api.test/api/status", { headers }), env);
const bearer = { Authorization: "Bearer token-uji" };

test("authUser P1: tanpa header Authorization -> 401", async () => { tokeninfo = { ok: true, body: {} }; assert.equal((await status()).status, 401); });
test("authUser P2: Google menolak token (tokeninfo tidak ok) -> 401", async () => { tokeninfo = { ok: false, body: {} }; assert.equal((await status(bearer)).status, 401); });
test("authUser P3: token milik aplikasi lain (aud dan azp berbeda) -> 401", async () => {
  tokeninfo = { ok: true, body: { aud: "app-lain", azp: "app-lain", email: "a@b.com", email_verified: "true" } };
  assert.equal((await status(bearer)).status, 401);
});
test("authUser P4: email tidak terverifikasi -> 401", async () => {
  tokeninfo = { ok: true, body: { aud: CLIENT, email: "a@b.com", email_verified: "false" } };
  assert.equal((await status(bearer)).status, 401);
});
test("authUser P4b: email kosong -> 401", async () => {
  tokeninfo = { ok: true, body: { aud: CLIENT, email_verified: "true" } };
  assert.equal((await status(bearer)).status, 401);
});
test("authUser P5: token sah untuk client kita -> 200", async () => {
  tokeninfo = { ok: true, body: { aud: CLIENT, email: "Budi@Student.itk.ac.id", email_verified: "true" } };
  const r = await status(bearer); assert.equal(r.status, 200);
  assert.equal((await r.json()).premium, false);
});
test("authUser P5b: aud berbeda tetapi azp cocok -> 200 (cabang azp)", async () => {
  tokeninfo = { ok: true, body: { aud: "lain", azp: CLIENT, email: "a@b.com", email_verified: "true" } };
  assert.equal((await status(bearer)).status, 200);
});
test("authUser P5c: GOOGLE_CLIENT_ID tidak diatur -> pemeriksaan aud dilewati -> 200", async () => {
  tokeninfo = { ok: true, body: { aud: "apa-saja", email: "a@b.com", email_verified: "true" } };
  assert.equal((await status(bearer, { ...baseEnv, GOOGLE_CLIENT_ID: "" })).status, 200);
});

// ================= rerankPapers (extension/lib/rerank.js) =================
const P = Array.from({ length: 5 }, (_, i) => ({ title: "T" + i, abstract: "abstrak " + i }));
const ok = (t) => async () => ({ text: t });
const names = (r) => r.map((p) => p.title).join(",");

test("rerank P1: kandidat kurang dari 2 -> null", async () => assert.equal(await rerankPapers([P[0]], "teks", ok("[3]")), null));
test("rerank P2: pemanggilan Gemini melempar error -> null", async () => assert.equal(await rerankPapers(P, "teks", async () => { throw new Error("boom"); }), null));
test("rerank P3: Gemini mengembalikan {error} -> null", async () => assert.equal(await rerankPapers(P, "teks", async () => ({ error: "x" })), null));
test("rerank P3b: jawaban tanpa teks -> null", async () => assert.equal(await rerankPapers(P, "teks", async () => ({})), null));
test("rerank P3c: tidak menjawab dalam 8 detik (timeout) -> null", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const p = rerankPapers(P, "teks", () => new Promise(() => {}));
  t.mock.timers.tick(8000);
  assert.equal(await p, null);
});
test("rerank P4: jawaban bukan JSON -> null", async () => assert.equal(await rerankPapers(P, "teks", ok("bukan json")), null));
test("rerank P5: bukan array -> null", async () => assert.equal(await rerankPapers(P, "teks", ok('{"a":1}')), null));
test("rerank P5b: panjang array tidak sama dengan jumlah kandidat -> null", async () => assert.equal(await rerankPapers(P, "teks", ok("[1,2]")), null));
test("rerank P6: nilai di luar 0-3 -> null", async () => assert.equal(await rerankPapers(P, "teks", ok("[1,2,9,0,1]")), null));
test("rerank P6b: nilai bukan bilangan bulat -> null", async () => assert.equal(await rerankPapers(P, "teks", ok("[1,2.5,3,0,1]")), null));
test("rerank P7: semua bernilai 0 -> 2 teratas urutan lokal", async () => assert.equal(names(await rerankPapers(P, "teks", ok("[0,0,0,0,0]"))), "T0,T1"));
test("rerank P8: urut nilai AI, nilai 0 dibuang, seri ikut urutan lokal", async () => assert.equal(names(await rerankPapers(P, "teks", ok("[1,3,0,3,2]"))), "T1,T3,T4,T0"));
test("rerank P8b: kandidat di luar 12 teratas ditaruh di belakang tanpa dinilai", async () => {
  const big = Array.from({ length: 15 }, (_, i) => ({ title: "B" + i }));
  const r = await rerankPapers(big, "teks", ok(JSON.stringify(Array(12).fill(2))));
  assert.equal(r.length, 15); assert.equal(r[12].title, "B12");
});
test("rerank P8c: JSON dibungkus ```json diterima", async () => assert.equal(names(await rerankPapers(P, "teks", ok("```json\n[3,2,1,0,0]\n```"))), "T0,T1,T2"));
test("rerank: kandidat tanpa judul dan abstrak tidak membuat error", async () => {
  const r = await rerankPapers([{}, { title: "B" }], "teks", ok("[1,2]"));
  assert.equal(r.length, 2); assert.equal(r[0].title, "B");
});

// ---------- Deteksi bahasa jurnal (lib/lang.js) ----------
const enText = { title: "Pre-service English teachers acceptance of AI-based writing tools in English academic writing", abstract: "In the current era of rapid technological advancement, a new phenomenon has emerged with the increasing integration of artificial intelligence in various educational contexts. This study aims to explore the factors that may influence acceptance." };
test("lang L1: label metadata 'id' tetapi isi jelas Inggris -> en (bug repositori kampus)", () => assert.equal(paperLang({ ...enText, language: "id" }), "en"));
test("lang L2: label 'id' dan isi Indonesia -> id", () => assert.equal(paperLang({ title: "Pengaruh penggunaan media pembelajaran terhadap hasil belajar siswa", abstract: "Penelitian ini bertujuan untuk mengetahui pengaruh yang signifikan dari media pembelajaran dan hasil belajar.", language: "id" }), "id"));
test("lang L3: judul pendek tanpa petunjuk, label 'id' -> tetap id", () => assert.equal(paperLang({ title: "Kajian Pustaka", language: "id" }), "id"));
test("lang L4: tanpa label, isi Inggris -> en", () => assert.equal(paperLang(enText), "en"));
test("lang L5: filter Indonesia membuang paper Inggris berlabel id", () => assert.equal(matchesLang({ ...enText, language: "id" }, "id"), false));
