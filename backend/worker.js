// Backend AutoCite (Cloudflare Workers): pembayaran Midtrans Snap + status Premium.
// Kunci rahasia (MIDTRANS_SERVER_KEY) hanya ada di sini sebagai secret Cloudflare, tidak pernah di ekstensi atau GitHub.
//
// Endpoint:
//   POST /api/checkout          (Bearer token Google)  -> buat transaksi Snap, kembalikan redirect_url
//   GET  /api/status            (Bearer token Google)  -> { premium, premiumUntil, price, days }
//   POST /api/midtrans/notify   (dipanggil Midtrans)   -> webhook pembayaran, diverifikasi tanda tangan
//   POST /api/gemini            (Bearer token Google)  -> proxy Gemini (key GEMINI_API_KEY ada di server)
//   GET  /pay/finish                                   -> halaman singkat setelah pembayaran

const DAY = 86400000;

const MIDTRANS = {
  sandbox: { snap: "https://app.sandbox.midtrans.com/snap/v1/transactions", api: "https://api.sandbox.midtrans.com/v2" },
  production: { snap: "https://app.midtrans.com/snap/v1/transactions", api: "https://api.midtrans.com/v2" },
};
const mt = (env) => (String(env.MIDTRANS_ENV).toLowerCase() === "production" ? MIDTRANS.production : MIDTRANS.sandbox);
const basic = (env) => "Basic " + btoa(env.MIDTRANS_SERVER_KEY + ":");
const price = (env) => Number(env.PRICE_IDR) || 29000;
const days = (env) => Number(env.PLAN_DAYS) || 30;

function corsHeaders(req, env) {
  const origin = req.headers.get("Origin") || "";
  const allowed = String(env.ALLOWED_ORIGIN || "").split(",").map((s) => s.trim()).filter(Boolean);
  return allowed.includes(origin)
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", Vary: "Origin" }
    : {};
}
const json = (obj, status = 200, cors = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...cors } });

// ---------- Autentikasi: token akses Google milik ekstensi ----------
async function authUser(req, env) {
  const m = (req.headers.get("Authorization") || "").match(/^Bearer (.+)$/);
  if (!m) return null;
  const r = await fetch("https://oauth2.googleapis.com/tokeninfo?access_token=" + encodeURIComponent(m[1]));
  if (!r.ok) return null;
  const t = await r.json();
  // Token harus untuk aplikasi AutoCite (bukan aplikasi lain) dan emailnya terverifikasi.
  if (env.GOOGLE_CLIENT_ID && t.aud !== env.GOOGLE_CLIENT_ID && t.azp !== env.GOOGLE_CLIENT_ID) return null;
  if (!t.email || String(t.email_verified) !== "true") return null;
  return { email: String(t.email).toLowerCase() };
}

// ---------- Data pengguna ----------
// user:{email} = { paid: { [order_id]: waktuBayarMs }, pending: [order_id, ...] }
// Masa Premium DIHITUNG dari daftar pembayaran (bukan disimpan), sehingga memproses pembayaran yang sama dua kali
// (webhook + pengecekan manual) tidak menambah masa aktif dua kali, dan pembelian beruntun saling menyambung.
const getUser = async (env, email) => (await env.DB.get("user:" + email, "json")) || { paid: {}, pending: [] };
const putUser = (env, email, u) => env.DB.put("user:" + email, JSON.stringify(u));

export function premiumUntil(user, planDays) {
  let until = 0;
  for (const t of Object.values(user.paid || {}).sort((a, b) => a - b)) until = Math.max(until, t) + planDays * DAY;
  return until;
}

// ---------- Status transaksi Midtrans ----------
export function classify(n) {
  const s = n.transaction_status;
  if (s === "settlement") return "paid";
  if (s === "capture") return n.fraud_status === "challenge" || n.fraud_status === "deny" ? "pending" : "paid";
  if (["deny", "cancel", "expire", "failure"].includes(s)) return "failed";
  return "pending";
}

async function midtransStatus(env, orderId) {
  const r = await fetch(`${mt(env).api}/${encodeURIComponent(orderId)}/status`, { headers: { Authorization: basic(env), Accept: "application/json" } });
  if (!r.ok) { console.log("midtransStatus gagal", orderId, r.status); return null; } // 401 = Server Key / izin Transaction Status salah
  const j = await r.json();
  // Midtrans membalas 200 dengan status_code 404 bila pelanggan belum memilih metode pembayaran.
  return String(j.status_code) === "404" ? null : j;
}

// Terapkan hasil dari Midtrans ke pesanan dan pengguna. Aman dipanggil berulang.
async function settle(env, orderId, n) {
  const order = await env.DB.get("order:" + orderId, "json");
  if (!order) return { ignored: true };
  if (Math.round(parseFloat(n.gross_amount)) !== order.amount) return { ignored: true, reason: "amount" }; // jumlah harus sama
  const state = classify(n);
  const user = await getUser(env, order.email);
  if (state === "paid") {
    if (!user.paid[orderId]) user.paid[orderId] = Date.now();
    user.pending = (user.pending || []).filter((x) => x !== orderId);
    order.status = "paid";
    await putUser(env, order.email, user);
  } else if (state === "failed") {
    user.pending = (user.pending || []).filter((x) => x !== orderId);
    order.status = "failed";
    await putUser(env, order.email, user);
  }
  await env.DB.put("order:" + orderId, JSON.stringify(order), { expirationTtl: 60 * 60 * 24 * 60 });
  return { state };
}

async function sha512hex(text) {
  const buf = await crypto.subtle.digest("SHA-512", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ---------- Handler ----------
async function checkout(req, env, cors) {
  const user = await authUser(req, env);
  if (!user) return json({ error: "Belum login atau token tidak valid" }, 401, cors);
  if (!env.MIDTRANS_SERVER_KEY) return json({ error: "Server belum dikonfigurasi (MIDTRANS_SERVER_KEY)" }, 500, cors);

  const orderId = `AC-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`.toUpperCase();
  const amount = price(env);
  const body = {
    transaction_details: { order_id: orderId, gross_amount: amount },
    item_details: [{ id: "autocite-premium", price: amount, quantity: 1, name: `AutoCite Premium ${days(env)} hari` }],
    customer_details: { email: user.email },
    credit_card: { secure: true },
    expiry: { unit: "hours", duration: 24 },
    callbacks: { finish: new URL("/pay/finish", req.url).toString() },
  };
  const r = await fetch(mt(env).snap, {
    method: "POST",
    headers: {
      Authorization: basic(env), "Content-Type": "application/json", Accept: "application/json",
      // URL notifikasi per transaksi (membawa token), jadi tidak bergantung pada pengaturan dashboard.
      ...(env.NOTIFY_TOKEN ? { "X-Override-Notification": new URL("/api/midtrans/notify?t=" + env.NOTIFY_TOKEN, req.url).toString() } : {}),
    },
    body: JSON.stringify(body),
  });
  const res = await r.json().catch(() => ({}));
  if (!r.ok || !res.redirect_url) return json({ error: "Midtrans menolak: " + (res.error_messages?.[0] || r.status) }, 502, cors);

  await env.DB.put("order:" + orderId, JSON.stringify({ email: user.email, amount, status: "pending", createdAt: Date.now() }), { expirationTtl: 60 * 60 * 24 * 60 });
  const u = await getUser(env, user.email);
  u.pending = [...(u.pending || []), orderId].slice(-5);
  await putUser(env, user.email, u);
  return json({ order_id: orderId, token: res.token, redirect_url: res.redirect_url, price: amount, days: days(env) }, 200, cors);
}

async function status(req, env, cors) {
  const user = await authUser(req, env);
  if (!user) return json({ error: "Belum login atau token tidak valid" }, 401, cors);
  // Pesanan yang masih menunggu dicek langsung ke Midtrans, jadi Premium aktif walau webhook terlambat.
  let u = await getUser(env, user.email);
  if (env.MIDTRANS_SERVER_KEY && (u.pending || []).length) {
    for (const id of u.pending) {
      const n = await midtransStatus(env, id).catch(() => null);
      if (n) await settle(env, id, n);
    }
    u = await getUser(env, user.email);
  }
  const until = premiumUntil(u, days(env));
  return json({ premium: until > Date.now(), premiumUntil: until, price: price(env), days: days(env), pending: (u.pending || []).length }, 200, cors);
}

// ---------- Gemini (proxy): pengguna tidak perlu punya API key ----------
const GEMINI = "https://generativelanguage.googleapis.com/v1beta";
const G_SKIP = /image|tts|live|audio|embedding|robotics|computer|vision|learnlm|gemma|nano|custom|thinking|exp|native/i;
const G_FALLBACK = ["gemini-flash-latest", "gemini-flash-lite-latest"];
const gRank = (n) => {
  if (!/^gemini-/.test(n) || !/flash/.test(n) || G_SKIP.test(n)) return null;
  const ver = parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1]) || 0;
  return (/lite/.test(n) ? 10000 : 0) + (/preview/.test(n) ? 0 : 1000) + ver; // lite dulu: cepat dan cukup untuk ringkasan pendek
};
let gCache = { at: 0, models: null };
async function geminiModels(env) {
  if (gCache.models && Date.now() - gCache.at < 6 * 3600 * 1000) return gCache.models;
  let found = [];
  try {
    const r = await fetch(`${GEMINI}/models?pageSize=200&key=${env.GEMINI_API_KEY}`);
    if (r.ok) found = ((await r.json()).models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m) => String(m.name).replace(/^models\//, "")).filter((n) => gRank(n) !== null).sort((a, b) => gRank(b) - gRank(a));
  } catch (_) {}
  gCache = { at: Date.now(), models: [...new Set([...found, ...G_FALLBACK])] };
  return gCache.models;
}
async function gemini(req, env, cors) {
  const user = await authUser(req, env);
  if (!user) return json({ error: "Belum login atau token tidak valid" }, 401, cors);
  if (!env.GEMINI_API_KEY) return json({ error: "Gemini belum diatur di server (GEMINI_API_KEY)" }, 503, cors);
  let body;
  try { body = await req.json(); } catch (_) { return json({ error: "bad json" }, 400, cors); }
  // Hanya isi percakapan yang diteruskan, dan ukurannya dibatasi (mencegah penyalahgunaan sebagai proxy bebas).
  if (!body || !Array.isArray(body.contents) || JSON.stringify(body.contents).length > 12000) return json({ error: "permintaan tidak valid" }, 400, cors);
  const payload = { contents: body.contents };
  if (body.generationConfig?.responseMimeType === "application/json") payload.generationConfig = { responseMimeType: "application/json" };
  const r = await runGemini(env, payload);
  return r.text ? json({ text: r.text, model: r.model, ms: r.ms }, 200, cors) : json({ error: r.error }, 502, cors);
}

// Mencoba model satu per satu dengan batas waktu per model, supaya satu model yang lambat tidak menghabiskan seluruh waktu.
async function runGemini(env, payload, only) {
  const t0 = Date.now();
  let last = "Gemini gagal", tried = [];
  for (const model of only ? [only] : (await geminiModels(env)).slice(0, 5)) {
    if (Date.now() - t0 > 22000) break;
    tried.push(model);
    try {
      const r = await fetch(`${GEMINI}/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(6000),
      });
      if (!r.ok) { let why = ""; try { why = (await r.json()).error?.message || ""; } catch (_) {} last = `Gemini ${r.status}${why ? ": " + why.slice(0, 90) : ""}`; if ([400, 401, 403].includes(r.status)) break; if (r.status === 404) gCache = { at: 0, models: null }; continue; }
      const text = (await r.json()).candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text) return { text, model, ms: Date.now() - t0 };
      last = "Gemini tidak mengembalikan teks";
    } catch (e) { last = e?.name === "TimeoutError" ? `Gemini terlalu lama (model ${model})` : String(e.message || e); }
  }
  return { error: `${last} (model dicoba: ${tried.join(", ") || "-"})` };
}

// Diagnosis: /api/gemini-ping?t=NOTIFY_TOKEN menjalankan satu panggilan kecil dan melaporkan model, waktu, dan galat.
async function geminiPing(req, env) {
  const t = new URL(req.url).searchParams.get("t") || "";
  if (!env.NOTIFY_TOKEN || !safeEqual(t, env.NOTIFY_TOKEN)) return json({ error: "forbidden" }, 403);
  if (!env.GEMINI_API_KEY) return json({ error: "GEMINI_API_KEY belum diatur" }, 503);
  const models = await geminiModels(env);
  const only = new URL(req.url).searchParams.get("m") || ""; // uji satu model: &m=gemini-2.5-flash
  const r = await runGemini(env, { contents: [{ parts: [{ text: "Balas satu kata: halo" }] }] }, only);
  return json({ models: models.slice(0, 8), ...r }, 200);
}

async function notify(req, env) {
  let n;
  try { n = await req.json(); } catch (_) { console.log("notify bukan JSON"); return json({ error: "bad json" }, 400); }
  console.log("notify masuk", n.order_id, n.transaction_status, n.status_code, n.gross_amount);
  // Akun Midtrans baru memakai "Signature Secret Key" terpisah; akun lama memakai Server Key. Terima keduanya.
  const keys = [env.MIDTRANS_SIGNATURE_KEY, env.MIDTRANS_SERVER_KEY].filter(Boolean);
  let okSig = false;
  for (const k of keys) {
    const expected = await sha512hex(`${n.order_id}${n.status_code}${n.gross_amount}${k}`);
    if (safeEqual(expected, n.signature_key)) okSig = true;
  }
  // Cadangan: token rahasia di URL notifikasi (?t=...) bila signature tidak bisa dicocokkan.
  const tokenOk = !!env.NOTIFY_TOKEN && safeEqual(new URL(req.url).searchParams.get("t") || "", env.NOTIFY_TOKEN);
  if (!okSig && !tokenOk) {
    console.log("notify DITOLAK signature", n.order_id, n.transaction_status, "kunci:", { signature: !!env.MIDTRANS_SIGNATURE_KEY, server: !!env.MIDTRANS_SERVER_KEY, token: !!env.NOTIFY_TOKEN });
    return json({ error: "signature" }, 403);
  }
  // Status yang dipakai diambil ulang dari Midtrans (server ke server), bukan dari isi notifikasi.
  // Bila API status gagal (mis. izin key), pakai isi notifikasi: signature sudah terverifikasi, jumlah dicek di settle().
  const confirmed = (await midtransStatus(env, n.order_id).catch(() => null)) || n;
  const r = await settle(env, n.order_id, confirmed);
  console.log("notify", n.order_id, n.transaction_status, JSON.stringify(r));
  return json({ ok: true });
}

const finishPage = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pembayaran</title><style>body{font-family:system-ui,sans-serif;text-align:center;padding:48px 20px;color:#222}h1{color:#6B1A15;font-size:20px}p{color:#666}</style></head>
<body><h1>Terima kasih</h1><p>Pembayaran sedang diproses. Kembali ke panel AutoCite, status Premium akan muncul otomatis.</p></body></html>`;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      if (url.pathname === "/api/checkout" && req.method === "POST") return await checkout(req, env, cors);
      if (url.pathname === "/api/gemini-ping" && req.method === "GET") return await geminiPing(req, env);
      if (url.pathname === "/api/gemini" && req.method === "POST") return await gemini(req, env, cors);
      if (url.pathname === "/api/status" && req.method === "GET") return await status(req, env, cors);
      if (url.pathname === "/api/midtrans/notify" && req.method === "POST") return await notify(req, env);
      if (url.pathname === "/pay/finish") return new Response(finishPage, { headers: { "Content-Type": "text/html; charset=utf-8" } });
      if (url.pathname === "/") return json({ name: "AutoCite API", ok: true, gemini: !!env.GEMINI_API_KEY }, 200, cors);
      return json({ error: "not found" }, 404, cors);
    } catch (e) {
      return json({ error: "Kesalahan server" }, 500, cors);
    }
  },
};
