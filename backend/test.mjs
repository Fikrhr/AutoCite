// Uji logika backend tanpa jaringan: node backend/test.mjs
import worker, { premiumUntil, classify } from "./worker.js";
import { createHash } from "node:crypto";

const SERVER_KEY = "SB-Mid-server-UJI";
const CLIENT = "client-uji.apps.googleusercontent.com";
const store = new Map();
const DB = { get: async (k, t) => (store.has(k) ? (t === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v) };
const env = { DB, MIDTRANS_SERVER_KEY: SERVER_KEY, MIDTRANS_ENV: "sandbox", PRICE_IDR: "29000", PLAN_DAYS: "30", GOOGLE_CLIENT_ID: CLIENT, ALLOWED_ORIGIN: "chrome-extension://abc" };

const tokens = { GOOD: { aud: CLIENT, email: "Budi@Student.itk.ac.id", email_verified: "true" }, OTHERAPP: { aud: "app-lain", email: "x@x.com", email_verified: "true" } };
let midtransOrders = {};       // order_id -> data status yang "dimiliki" Midtrans
let snapCalls = [], failSnap = false, geminiCalls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes("tokeninfo")) { const t = tokens[decodeURIComponent(u.split("access_token=")[1])]; return t ? { ok: true, json: async () => t } : { ok: false, json: async () => ({}) }; }
  if (u.includes("/snap/v1/transactions")) {
    const body = JSON.parse(init.body); snapCalls.push({ body, auth: init.headers.Authorization });
    if (failSnap) return { ok: false, status: 400, json: async () => ({ error_messages: ["gagal"] }) };
    return { ok: true, json: async () => ({ token: "SNAPTOKEN", redirect_url: "https://app.sandbox.midtrans.com/snap/v4/redirection/SNAPTOKEN" }) };
  }
  const m = u.match(/\/v2\/([^/]+)\/status$/);
  if (m) { const d = midtransOrders[decodeURIComponent(m[1])]; return { ok: true, json: async () => d || { status_code: "404" } }; }
  if (u.includes("generativelanguage") && u.includes("/models?")) return { ok: true, json: async () => ({ models: [{ name: "models/gemini-3.1-flash", supportedGenerationMethods: ["generateContent"] }, { name: "models/gemini-3-image", supportedGenerationMethods: ["generateContent"] }] }) };
  if (u.includes("generativelanguage") && u.includes(":generateContent")) { geminiCalls.push({ u, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "kueri hasil gemini" }] } }] }) }; }
  throw new Error("fetch tak terduga: " + u);
};

const call = (method, path, { token, body, origin } = {}) => worker.fetch(new Request("https://api.test" + path, {
  method, headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(origin ? { Origin: origin } : {}), "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), env);
const sign = (o) => createHash("sha512").update(`${o.order_id}${o.status_code}${o.gross_amount}${SERVER_KEY}`).digest("hex");
const notif = (orderId, status, extra = {}) => { const o = { order_id: orderId, status_code: "200", gross_amount: "29000.00", transaction_status: status, fraud_status: "accept", ...extra }; return { ...o, signature_key: extra.signature_key ?? sign(o) }; };
const ok = (name, cond, info = "") => { console.log((cond ? "LULUS  " : "GAGAL  ") + name + (info ? "  " + info : "")); if (!cond) process.exitCode = 1; };
const DAY = 86400000;

// ---- checkout ----
let r = await call("POST", "/api/checkout"); ok("checkout tanpa login ditolak (401)", r.status === 401);
r = await call("POST", "/api/checkout", { token: "OTHERAPP" }); ok("token aplikasi lain ditolak (401)", r.status === 401);
r = await call("POST", "/api/checkout", { token: "GOOD", origin: "chrome-extension://abc" }); const co = await r.json();
ok("checkout berhasil, ada redirect_url Snap", r.status === 200 && co.redirect_url.includes("snap") && co.price === 29000 && co.days === 30);
ok("header CORS hanya untuk origin ekstensi", r.headers.get("Access-Control-Allow-Origin") === "chrome-extension://abc");
ok("Snap dipanggil dengan Basic auth Server Key", snapCalls[0].auth === "Basic " + btoa(SERVER_KEY + ":"));
ok("jumlah & email benar di permintaan Snap", snapCalls[0].body.transaction_details.gross_amount === 29000 && snapCalls[0].body.customer_details.email === "budi@student.itk.ac.id");
r = await call("POST", "/api/checkout", { token: "GOOD" }); ok("origin lain tidak mendapat header CORS", !(await Promise.resolve(r.headers.get("Access-Control-Allow-Origin"))));
const ORDER = co.order_id;

// ---- status awal ----
r = await call("GET", "/api/status", { token: "GOOD" }); let st = await r.json();
ok("belum bayar: bukan Premium", st.premium === false && st.pending >= 1);

// ---- webhook ----
r = await call("POST", "/api/midtrans/notify", { body: notif(ORDER, "settlement", { signature_key: "palsu" }) }); ok("webhook tanda tangan palsu ditolak (403)", r.status === 403);
midtransOrders[ORDER] = { order_id: ORDER, status_code: "200", gross_amount: "29000.00", transaction_status: "pending" };
r = await call("POST", "/api/midtrans/notify", { body: notif(ORDER, "pending") }); r = await call("GET", "/api/status", { token: "GOOD" }); st = await r.json();
ok("status pending tidak mengaktifkan Premium", st.premium === false);
midtransOrders[ORDER].transaction_status = "settlement";
r = await call("POST", "/api/midtrans/notify", { body: notif(ORDER, "settlement") }); ok("webhook settlement valid diterima (200)", r.status === 200);
r = await call("GET", "/api/status", { token: "GOOD" }); st = await r.json();
const until1 = st.premiumUntil;
ok("setelah bayar: Premium aktif ±30 hari", st.premium === true && Math.abs(until1 - (Date.now() + 30 * DAY)) < 60000);
r = await call("POST", "/api/midtrans/notify", { body: notif(ORDER, "settlement") }); r = await call("GET", "/api/status", { token: "GOOD" }); st = await r.json();
ok("webhook diulang tidak menambah masa aktif (idempoten)", st.premiumUntil === until1);

// ---- pembelian kedua menyambung ----
r = await call("POST", "/api/checkout", { token: "GOOD" }); const co2 = await r.json();
midtransOrders[co2.order_id] = { order_id: co2.order_id, status_code: "200", gross_amount: "29000.00", transaction_status: "settlement" };
r = await call("GET", "/api/status", { token: "GOOD" }); st = await r.json();   // tanpa webhook: terdeteksi lewat pengecekan status
ok("tanpa webhook pun terdeteksi lewat cek status Midtrans", st.premium === true);
ok("pembelian kedua menyambung (±60 hari)", Math.abs(st.premiumUntil - (until1 + 30 * DAY)) < 60000, `(${Math.round((st.premiumUntil - Date.now()) / DAY)} hari)`);

// ---- keamanan jumlah, kartu, gagal ----
r = await call("POST", "/api/checkout", { token: "GOOD" }); const co3 = await r.json();
midtransOrders[co3.order_id] = { order_id: co3.order_id, status_code: "200", gross_amount: "1000.00", transaction_status: "settlement" };
const before = (await (await call("GET", "/api/status", { token: "GOOD" })).json()).premiumUntil;
ok("jumlah bayar tidak sesuai harga diabaikan", before === st.premiumUntil);
ok("klasifikasi: capture+accept=paid, capture+challenge=pending, expire=failed, pending=pending",
  classify({ transaction_status: "capture", fraud_status: "accept" }) === "paid" && classify({ transaction_status: "capture", fraud_status: "challenge" }) === "pending" &&
  classify({ transaction_status: "expire" }) === "failed" && classify({ transaction_status: "pending" }) === "pending");
ok("masa aktif habis: tidak Premium lagi", premiumUntil({ paid: { a: Date.now() - 31 * DAY } }, 30) < Date.now());
r = await call("POST", "/api/midtrans/notify", { body: notif("ORDER-TAK-DIKENAL", "settlement") }); ok("notifikasi order asing dijawab 200 (agar Midtrans tidak mengulang)", r.status === 200);

// ---- Midtrans menolak ----
failSnap = true; r = await call("POST", "/api/checkout", { token: "GOOD" }); ok("Snap gagal dilaporkan jelas (502)", r.status === 502);
r = await call("GET", "/pay/finish"); ok("halaman /pay/finish tersedia", r.status === 200 && (await r.text()).includes("Pembayaran"));

// ---- Gemini proxy ----
const gbody = { contents: [{ parts: [{ text: "halo" }] }] };
r = await call("POST", "/api/gemini", { body: gbody }); ok("gemini tanpa login ditolak (401)", r.status === 401);
r = await call("POST", "/api/gemini", { token: "GOOD", body: gbody }); ok("gemini tanpa GEMINI_API_KEY di server dijawab 503", r.status === 503);
env.GEMINI_API_KEY = "KUNCI-UJI";
r = await call("POST", "/api/gemini", { token: "GOOD", body: gbody }); const gj = await r.json();
ok("gemini berhasil dan memakai model teks (bukan model gambar)", r.status === 200 && gj.text === "kueri hasil gemini" && geminiCalls[0].u.includes("gemini-3.1-flash") && !geminiCalls[0].u.includes("image"));
r = await call("POST", "/api/gemini", { token: "GOOD", body: { contents: [{ parts: [{ text: "x".repeat(13000) }] }] } }); ok("gemini menolak permintaan terlalu besar (400)", r.status === 400);
r = await call("POST", "/api/gemini", { token: "GOOD", body: { model: "x", systemInstruction: "bocor" } }); ok("gemini menolak isi tanpa contents (400)", r.status === 400);
ok("kunci Gemini tidak ikut ke respons", !JSON.stringify(gj).includes("KUNCI-UJI"));
