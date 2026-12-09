# AutoCite

![Versi](https://img.shields.io/badge/versi-0.9.0-800000) ![Lisensi](https://img.shields.io/badge/lisensi-MIT-blue)

Ekstensi Chrome untuk merekomendasikan sumber referensi ilmiah di Google Docs berbasis AI dan pencarian semantik.

Pengguna memblok teks, AutoCite meringkas klaim utamanya dengan LLM (Gemini), mencari jurnal yang relevan lewat Semantic Scholar, Crossref, dan OpenAlex, menilai kecocokannya dengan AI, lalu menyiapkan sitasi dalam teks dan entri daftar pustaka. Hasil adalah rekomendasi; pengguna tetap perlu memeriksa kecocokan isi paper dengan klaimnya.

Situs: [autociteapp.my.id](https://autociteapp.my.id)

## Status pengembangan (v0.9.0)

| Use case | Status |
|---|---|
| UC-01 Login dengan Google | Selesai (termasuk keluar yang mencabut izin akun) |
| UC-02 Pilih teks di Google Docs | Selesai dengan cara cadangan (Docs merender teks di canvas, sehingga seleksi dibaca lewat perintah salin atau clipboard; bisa juga tempel manual) |
| UC-03 Cari sumber referensi (LLM + Semantic Scholar, Crossref, OpenAlex) | Selesai, termasuk rerank Gemini dan usulan referensi AI (lihat di bawah) |
| UC-04 Lihat rekomendasi referensi | Selesai |
| UC-04b Pratinjau jurnal | Selesai: ringkasan "tentang jurnal ini" (TLDR Semantic Scholar atau kalimat awal abstrak), abstrak dengan kata kunci tersorot, jumlah kutipan, DOI, indikator kecocokan, tombol "Cari abstrak", dan ringkasan Bahasa Indonesia |
| UC-05 Sisipkan sitasi ke dokumen | Selesai: disisipkan lewat Google Docs API setelah kalimat yang dipilih (cadangan: salin ke clipboard) |
| UC-06 Pilih format sitasi | Selesai: APA 7 untuk akun Free; MLA 9, IEEE, dan Harvard khusus Premium |
| UC-07 Daftar pustaka | Sebagian: salin entri per referensi; belum ada daftar otomatis di dokumen |
| UC-08 Riwayat pencarian | Selesai: 20 pencarian terakhir, bisa dibuka lagi tanpa memakai kuota, bisa dihapus |
| UC-09 Preferensi sitasi | Selesai: format bawaan dan jumlah referensi per pencarian di Pengaturan |
| UC-10 Upgrade premium + pembayaran | Selesai di sandbox Midtrans: bayar di panel (kartu, QRIS, e-wallet, VA bank, dll. sesuai yang diaktifkan di dashboard Midtrans), Premium tanpa batas 30 hari. Butuh backend di `backend/` |
| Kuota harian akun Free | Selesai: 10 pencarian/hari (hanya berkurang bila hasil ada); Premium tanpa batas |
| Pilihan Bahasa jurnal | Selesai: Semua / Indonesia / Internasional, kartu diberi chip ID/EN |
| Rerank Gemini + usulan referensi AI | Selesai (v0.9.0) |
| Tes otomatis | 33 tes whitebox + 27 tes backend, semuanya lulus |

## Teknologi
Chrome Extension Manifest V3 (JavaScript, UI panel samping), Chrome Identity API (OAuth 2.0 Google), Google Docs API, Semantic Scholar API, Crossref API, OpenAlex API, Gemini API (lewat backend), Cloudflare Workers + KV, Midtrans Snap, Chrome Storage API.

## Cara mencoba
1. Clone repo ini atau unduh ZIP, lalu ekstrak.
2. Buka `chrome://extensions`, aktifkan Developer mode, klik Load unpacked, lalu pilih folder `extension/`. ID ekstensi tetap karena ada `key` di `manifest.json`, sehingga Client ID di repo langsung berlaku.
3. Klik ikon AutoCite, lalu Masuk dengan Google.
4. Di Google Docs: blok kalimat, klik Ambil teks terpilih, klik Cari Sumber Referensi, pilih kalimat tujuan, lalu klik Sisipkan Sitasi. Gunakan Salin Daftar Pustaka untuk entri daftar pustaka.

Catatan login:
- Jika aplikasi di Google Cloud sudah berstatus In production, siapa pun bisa login. Karena belum diverifikasi Google, akan muncul layar "Google hasn't verified this app": klik **Advanced**, lalu **Go to AutoCite (unsafe)**, lalu **Allow**. Batas sementara 100 pengguna.
- Jika masih berstatus Testing, hanya akun yang terdaftar sebagai penguji yang bisa login. Minta pemilik proyek menambahkan email Anda ke Test users.

### Tanpa API key di sisi pengguna
Pengguna tidak perlu mengisi API key apa pun. Gemini dipanggil lewat backend (`POST /api/gemini`) dengan secret `GEMINI_API_KEY` di Cloudflare (lihat `backend/README.md`). Endpoint ini hanya menerima pengguna yang sudah login. Tanpa secret itu, AutoCite tetap berjalan memakai kata kunci sederhana, hanya tanpa fitur AI. Semantic Scholar, OpenAlex, dan Crossref dipakai tanpa key.

## Cara pencarian bekerja
1. **Ekstraksi klaim.** Gemini mengubah teks yang diblok menjadi kueri pencarian. Tanpa Gemini, kata kunci teks Indonesia diterjemahkan ke Inggris lewat MyMemory (hanya kata kunci pendek yang dikirim, bukan seluruh teks).
2. **Pencarian paralel.** Semantic Scholar, OpenAlex, dan Crossref dicari bersamaan dengan kueri bertingkat dari panjang ke pendek, lalu digabung tanpa duplikat. Batas waktu tiap permintaan 7 sampai 8 detik.
3. **Usulan referensi AI (v0.9.0).** Gemini menyebut sampai 5 judul paper yang ia yakini ada. Tiap judul diverifikasi ke Crossref (kemiripan judul minimal 0,75, selisih tahun maksimal 1). Yang tidak ditemukan di database gugur, sehingga tidak ada jurnal karangan AI; penulis, tahun, dan DOI selalu dari Crossref. Dilewati pada mode Bahasa jurnal: Indonesia (`lib/aisuggest.js`).
4. **Penyaring relevansi lokal.** `lib/relevance.js` mengurutkan dan membuang jurnal yang tidak nyambung berdasarkan kata kunci.
5. **Rerank Gemini (v0.9.0).** Gemini menilai 12 kandidat teratas (0 sampai 3) dari judul dan abstrak. AI hanya mengurutkan atau membuang, data jurnal tetap dari database. Bila Gemini gagal, timeout 8 detik, atau jawabannya tidak valid, dipakai urutan dari penyaring lokal (`lib/rerank.js`).
6. **Cek tautan.** Hanya jurnal yang bisa dibuka (lihat di bawah).

Label "sumber" di hasil menunjukkan sumber yang dipakai, dan bila hasil kosong, alasannya ditampilkan (misalnya sumber membatasi permintaan). Pada akun Free, kuota harian hanya berkurang bila pencarian menghasilkan referensi.

### Hanya jurnal yang bisa dibuka
Sebelum ditampilkan, tautan tiap referensi dicek (`lib/linkcheck.js`): DOI harus terdaftar di doi.org, dan tautan tanpa DOI harus terjangkau. Jurnal yang gagal dicek (waktu habis, dll.) tetap ditampilkan. Keterbatasan: status 404 pada halaman penerbit tidak bisa dibaca tanpa izin ke semua situs, jadi DOI terdaftar yang halaman tujuannya rusak tidak tersaring. AutoCite meminta kandidat ekstra supaya jumlah hasil tetap terpenuhi.

## Pengujian
Butuh Node.js 20 atau lebih baru. Semua tes berjalan offline (layanan luar diganti objek palsu).

```
node --test --experimental-test-coverage tests/whitebox.test.mjs   # 33 tes whitebox (basis path)
node backend/test.mjs                                               # 27 tes backend (Midtrans, auth, Gemini)
```

Hasil pengujian manual ada di `docs/Testing_AutoCite.xlsx`.

## Setup pengembang (hanya jika membuat Client ID sendiri)
1. Di Google Cloud Console, buat OAuth Client ID tipe Chrome Extension dengan Item ID sama dengan ID ekstensi, lalu isi `oauth2.client_id` di `extension/manifest.json`.
2. Aktifkan Google Docs API.
3. Tambahkan scope `https://www.googleapis.com/auth/documents` di Data Access.
4. Selama pengembangan, daftarkan akun penguji di Audience (Test users). Agar pengguna baru bisa login tanpa didaftarkan, klik **Publish app** di Audience (status In production; layar peringatan "unverified" tetap muncul sampai aplikasi diverifikasi Google).
5. Pastikan Branding terisi (nama aplikasi, email dukungan, email kontak pengembang).
6. Deploy backend: ikuti `backend/README.md` (Cloudflare Worker, secret `MIDTRANS_SERVER_KEY`, `MIDTRANS_SIGNATURE_KEY`, `GEMINI_API_KEY`), lalu isi `API_BASE` di `extension/lib/config.js`.
7. Untuk publish ke Chrome Web Store: `bash store/build-store.sh`, panduan lengkap di `docs/STORE.md`.

## Struktur
```
extension/   kode ekstensi (manifest, background, panel samping, pengaturan)
  lib/       modul: finder, semanticscholar, openalex, crossref, relevance, rerank,
             aisuggest, linkcheck, lang, formats, apa, plan, quota, dll.
backend/     Cloudflare Worker: checkout Midtrans, webhook, status Premium, proxy Gemini
tests/       tes whitebox (rerank, backend)
docs/        daftar issue, kebijakan privasi, panduan Chrome Web Store, hasil pengujian
store/       skrip pembuat paket Chrome Web Store
index.html, terms.html, privacy.html, CNAME   situs web (GitHub Pages)
```

## Tampilan
Font Plus Jakarta Sans (disimpan lokal di `extension/fonts/`, lisensi OFL), kartu bulat dengan bayangan lembut; warna merek maroon dan sand.

## Batasan saat ini
- Indikator kecocokan membandingkan kata kunci dengan judul dan abstrak; rerank dan ringkasan AI juga hanya membaca judul dan abstrak. Semuanya alat bantu validasi, bukan pengganti membaca jurnal. Tidak semua jurnal punya abstrak di sumbernya.
- Usulan referensi AI hanya memakai paper yang terverifikasi di Crossref, tetapi kecocokannya dengan klaim tetap perkiraan. Verifikasi sumber sebelum mengutip.
- Jatah gratis Gemini dipakai bersama semua pengguna; bila habis, AutoCite otomatis memakai kata kunci sederhana dan urutan lokal.
- Google Docs merender teks di canvas, sehingga pembacaan seleksi memakai cara cadangan dan belum stabil di semua kondisi.
- Penyisipan sitasi membutuhkan akun yang punya akses edit ke dokumen. File .docx harus disimpan dulu sebagai Google Dokumen.
- Backend menangani pembayaran, status Premium, dan proxy Gemini. Pencarian jurnal masih langsung dari ekstensi, sehingga kuota Free dan penanda Premium masih dicek di sisi browser; penegakan penuh butuh pencarian lewat backend.
- Pembayaran masih mode sandbox Midtrans (tidak ada uang sungguhan). Mode production butuh verifikasi bisnis.
- Format IEEE memakai nomor urut kartu hasil (`[1]`, `[2]`, ...); penomoran antar pencarian belum otomatis.

## Rencana pengembangan
- Daftar pustaka otomatis di akhir dokumen (UC-07 penuh) dan penomoran IEEE lintas pencarian.
- Pencarian lewat backend, dengan verifikasi token Google di server serta kuota dan status Premium di database server.
- Verifikasi aplikasi di Google agar peringatan "unverified" hilang.
- Pembayaran Midtrans mode production.

## Lisensi
MIT
