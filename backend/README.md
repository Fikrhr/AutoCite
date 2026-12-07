# Backend AutoCite (pembayaran Midtrans)

Cloudflare Worker + KV. Gratis untuk skala tugas kuliah.

## Alur
Panel -> `POST /api/checkout` (token Google) -> Worker membuat transaksi Snap Midtrans -> panel menampilkan `redirect_url` -> pengguna bayar -> Midtrans memanggil `/api/midtrans/notify` (dan panel juga polling `/api/status`) -> Premium aktif 30 hari.

## Langkah deploy
1. Daftar di cloudflare.com (gratis). Pasang Node.js.
2. Di folder `backend/`:
   ```
   npx wrangler login
   npx wrangler kv namespace create DB
   ```
   Salin `id` yang muncul ke `wrangler.toml` (gantikan `GANTI_DENGAN_ID_KV`).
3. Daftar di dashboard.sandbox.midtrans.com. Menu Settings > Access Keys, salin **Server Key** (jangan dikirim ke siapa pun / chat / GitHub), lalu:
   ```
   npx wrangler secret put MIDTRANS_SERVER_KEY
   ```
   Tempel Server Key saat diminta.
4. `npx wrangler deploy`. Catat URL-nya (`https://autocite-api.<akun>.workers.dev`).
5. Isi `API_BASE` di `extension/lib/config.js` dengan URL itu, lalu Reload ekstensi di `chrome://extensions`.
6. Di dashboard Midtrans:
   - Settings > Configuration > Payment Notification URL: `https://<url-worker>/api/midtrans/notify`
   - Settings > Snap Preferences > Payment Channels: aktifkan metode yang diinginkan (kartu, QRIS/GoPay, ShopeePay, VA bank, dll.).
7. Uji: klik Upgrade di panel, bayar dengan simulator sandbox (docs.midtrans.com > Testing Payment). Setelah sukses, panel menampilkan "Premium aktif sampai ...".

## Pengaturan (`wrangler.toml`)
`PRICE_IDR` (harga, default 29000), `PLAN_DAYS` (30), `MIDTRANS_ENV` (`sandbox` atau `production`), `ALLOWED_ORIGIN` (ID ekstensi).

## Ke production
Ganti `MIDTRANS_ENV="production"` dan Server Key production (`wrangler secret put` lagi) setelah akun Midtrans diverifikasi, lalu deploy ulang.

## Tes offline
`node backend/test.mjs` (21 tes, tanpa jaringan).

## Signature Secret Key (akun Midtrans baru)
Midtrans baru menandatangani notifikasi dengan **Signature Secret Key** (Settings > Access Keys), bukan Server Key. Simpan juga:
```
npx wrangler secret put MIDTRANS_SIGNATURE_KEY
```
Backend menerima signature dari Signature Secret Key maupun Server Key.

## Token notifikasi (cadangan)
Bila signature Midtrans tidak cocok, pakai token rahasia di URL notifikasi:
```
openssl rand -hex 16
npx wrangler secret put NOTIFY_TOKEN
```
Lalu isi Payment Notification URL di Midtrans: `https://<worker>/api/midtrans/notify?t=<token>`.


## Gemini (agar pengguna tidak perlu API key)
Buat API key gratis di aistudio.google.com, lalu simpan sebagai secret dan deploy ulang:
```
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```
Endpoint `POST /api/gemini` hanya menerima pengguna yang login (token Google AutoCite), membatasi ukuran permintaan, dan hanya meneruskan isi percakapan ke model teks Gemini. Key tidak pernah dikirim ke ekstensi. Jatah gratis Gemini dipakai bersama semua pengguna; bila habis, AutoCite otomatis memakai kata kunci sederhana.
