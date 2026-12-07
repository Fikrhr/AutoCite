# AutoCite

Ekstensi Chrome untuk merekomendasikan sumber referensi ilmiah di Google Docs berbasis AI dan pencarian semantik.

Pengguna memblok teks, AutoCite meringkas klaim utamanya dengan LLM (Gemini), mencari jurnal yang relevan lewat Semantic Scholar, Crossref, dan OpenAlex, lalu menyiapkan sitasi dalam teks dan entri daftar pustaka format APA. Hasil adalah rekomendasi; pengguna tetap perlu memeriksa kecocokan isi paper dengan klaimnya.

## Status pengembangan (target 50%)

| Use case | Status |
|---|---|
| UC-01 Login dengan Google | Selesai (termasuk keluar yang mencabut izin akun) |
| UC-02 Pilih teks di Google Docs | Selesai dengan cara cadangan (Docs merender teks di canvas, sehingga seleksi dibaca lewat perintah salin atau clipboard; bisa juga tempel manual) |
| UC-03 Cari sumber referensi (LLM + Semantic Scholar, Crossref, OpenAlex) | Selesai |
| UC-04 Lihat rekomendasi referensi | Selesai |
| UC-05 Sisipkan sitasi ke dokumen | Selesai: sitasi disisipkan lewat Google Docs API setelah kalimat yang dipilih pengguna (cadangan: salin ke clipboard) |
| UC-07 Daftar pustaka | Sebagian: salin entri APA per referensi; belum ada daftar otomatis di dokumen |
| Kuota harian akun Free | Selesai (10 pencarian/hari untuk akun Free; Premium tanpa batas) |
| UC-06 Pilih format sitasi (premium) | Selesai: APA 7 untuk akun Free; MLA 9, IEEE, dan Harvard khusus Premium. Premium didapat lewat pembayaran (UC-10) |
| UC-08 Riwayat pencarian | Selesai: 20 pencarian terakhir tersimpan, bisa dibuka lagi tanpa memakai kuota, bisa dihapus |
| UC-09 Preferensi sitasi | Selesai: format bawaan dan jumlah referensi per pencarian di Pengaturan |
| UC-04b Pratinjau jurnal | Selesai: tiap referensi menampilkan ringkasan "tentang jurnal ini" (TLDR Semantic Scholar atau kalimat awal abstrak), abstrak lengkap dengan kata kunci tersorot, jumlah kutipan, DOI, indikator kecocokan kata kunci, tombol "Cari abstrak" bila sumber tidak menyertakannya, dan ringkasan Bahasa Indonesia (butuh Gemini key) |
| UC-10 Upgrade premium + pembayaran | Selesai di sandbox Midtrans: bayar di panel (kartu, QRIS, e-wallet, transfer bank/VA, dll. sesuai yang diaktifkan di dashboard Midtrans), Premium tanpa batas 30 hari. Butuh backend di `backend/` (lihat `backend/README.md`) |

## Teknologi
Chrome Extension Manifest V3 (JavaScript, UI panel samping), Chrome Identity API (OAuth 2.0 Google), Google Docs API, Semantic Scholar API, Crossref API, OpenAlex API, Gemini API, Chrome Storage API.

## Cara mencoba
1. Clone repo ini atau unduh ZIP, lalu ekstrak.
2. Buka `chrome://extensions`, aktifkan Developer mode, klik Load unpacked, lalu pilih folder `extension/`. ID ekstensi tetap karena ada `key` di `manifest.json`, sehingga Client ID di repo langsung berlaku.
3. Klik ikon AutoCite, lalu Masuk dengan Google.
4. Di Google Docs: blok kalimat, klik Ambil teks terpilih, klik Cari Sumber Referensi, pilih kalimat tujuan, lalu klik Sisipkan Sitasi. Gunakan Salin Daftar Pustaka untuk entri daftar pustaka.

Catatan login:
- Jika aplikasi di Google Cloud sudah berstatus In production, siapa pun bisa login. Karena belum diverifikasi Google, akan muncul layar "Google hasn't verified this app": klik **Advanced**, lalu **Go to AutoCite (unsafe)**, lalu **Allow**. Batas sementara 100 pengguna.
- Jika masih berstatus Testing, hanya akun yang terdaftar sebagai penguji yang bisa login. Minta pemilik proyek menambahkan email Anda ke Test users.

### Tanpa API key di sisi pengguna
Pengguna tidak perlu mengisi API key apa pun. Gemini (kueri pencarian, ringkasan Indonesia, penentuan kalimat sitasi) dipanggil lewat backend dengan secret `GEMINI_API_KEY` di Cloudflare (lihat `backend/README.md`). Tanpa secret itu, AutoCite tetap berjalan memakai kata kunci sederhana, hanya tanpa fitur ringkasan. Semantic Scholar, OpenAlex, dan Crossref dipakai tanpa key.

### Hanya jurnal yang bisa dibuka
Sebelum ditampilkan, tautan tiap referensi dicek (`lib/linkcheck.js`): DOI harus terdaftar di doi.org, dan tautan tanpa DOI harus terjangkau. Jurnal yang gagal dicek (waktu habis, dll.) tetap ditampilkan. Keterbatasan: status 404 pada halaman penerbit tidak bisa dibaca tanpa izin ke semua situs, jadi DOI terdaftar yang halaman tujuannya rusak tidak tersaring. AutoCite meminta kandidat ekstra supaya jumlah hasil tetap terpenuhi. Panduan publish ke Chrome Web Store ada di `docs/STORE.md`, kebijakan privasi di `docs/PRIVACY.md`.

### Cara pencarian bekerja
Semantic Scholar, OpenAlex, dan Crossref (tanpa key, jurnal termasuk jurnal Indonesia) dicari bersamaan dengan kueri bertingkat dari panjang ke pendek, lalu hasilnya digabung tanpa duplikat. Batas waktu tiap permintaan 7 sampai 8 detik. Tanpa Gemini API key, kata kunci teks berbahasa Indonesia diterjemahkan ke Inggris lewat layanan gratis MyMemory (hanya kata kunci pendek yang dikirim, bukan seluruh teks). Label "sumber" di hasil menunjukkan sumber yang dipakai, dan bila hasil kosong, alasannya ditampilkan (misalnya sumber membatasi permintaan). Pada akun Free, kuota harian hanya berkurang bila pencarian menghasilkan referensi.

## Setup pengembang (hanya jika membuat Client ID sendiri)
1. Di Google Cloud Console, buat OAuth Client ID tipe Chrome Extension dengan Item ID sama dengan ID ekstensi, lalu isi `oauth2.client_id` di `extension/manifest.json`.
2. Aktifkan Google Docs API.
3. Tambahkan scope `https://www.googleapis.com/auth/documents` di Data Access.
4. Selama pengembangan, daftarkan akun penguji di Audience (Test users). Agar pengguna baru bisa login tanpa didaftarkan, klik **Publish app** di Audience (status In production; layar peringatan "unverified" tetap muncul sampai aplikasi diverifikasi Google).
5. Pastikan Branding terisi (nama aplikasi, email dukungan, email kontak pengembang).

## Struktur
```
extension/   kode ekstensi (manifest, background, panel, lib)
backend/     Cloudflare Worker: checkout Midtrans, webhook, status Premium (lihat backend/README.md)
docs/        SRS, SDD, diagram, daftar issue
```

## Tampilan
Font Plus Jakarta Sans (disimpan lokal di `extension/fonts/`, lisensi OFL), kartu bulat dengan bayangan lembut; warna merek maroon dan sand tidak berubah.

## Batasan saat ini
- Indikator kecocokan hanya membandingkan kata kunci dengan judul dan abstrak; ringkasan AI hanya membaca abstrak. Keduanya alat bantu validasi, bukan pengganti membaca jurnal. Tidak semua jurnal punya abstrak di sumbernya.
- Google Docs merender teks di canvas, sehingga pembacaan seleksi memakai cara cadangan dan belum stabil di semua kondisi.
- Kecocokan paper dengan kalimat hanya perkiraan dari judul dan abstrak; pengguna perlu memverifikasi sumber sebelum mengutip.
- Penyisipan sitasi membutuhkan akun yang punya akses edit ke dokumen.
- Backend hanya menangani pembayaran dan status Premium. Pencarian masih langsung dari ekstensi (Gemini lewat proxy backend), sehingga kuota Free dan penanda Premium masih dicek di sisi browser; penegakan penuh butuh pencarian lewat backend.
- Pembayaran baru diuji dengan simulasi lokal; uji dengan Midtrans sandbox sungguhan perlu dilakukan setelah deploy. Mode production Midtrans butuh verifikasi bisnis.
- Format IEEE memakai nomor urut kartu hasil (`[1]`, `[2]`, ...); penomoran antar pencarian belum otomatis, jadi pengguna perlu menyesuaikan urutannya.

## Rencana pengembangan
- Backend (mis. Cloudflare Workers atau Vercel) sebagai perantara: menyimpan API key di server, memanggil Gemini dan sumber referensi, sehingga pengguna tidak perlu mengisi key.
- Verifikasi token Google di server, kuota harian dan status Premium disimpan di database server.
- Daftar pustaka otomatis di akhir dokumen (UC-07 penuh) dan penomoran IEEE lintas pencarian.
- Verifikasi aplikasi di Google agar peringatan "unverified" hilang.

## Lisensi
MIT
