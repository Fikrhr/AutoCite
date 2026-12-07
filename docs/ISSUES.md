# Daftar Issue (salin satu per satu ke GitHub Issues)

Label yang disarankan: `30%` (dikerjakan sekarang), `ditunda` (sisa 70%), `fitur`, `bug`, `dokumen`.

## Label 30% (dikerjakan)
1. **feat: login dengan Google (UC-01)**: chrome.identity, simpan email pengguna. Acceptance: tombol masuk/keluar berfungsi.
2. **feat: ambil teks terpilih (UC-02)**: content script membaca seleksi, fallback kolom tempel teks.
3. **feat: ekstraksi klaim dengan LLM (UC-03)**: Gemini menghasilkan kueri pencarian; fallback ke teks asli.
4. **feat: pencarian Semantic Scholar (UC-03)**: ambil 5 paper teratas beserta metadata.
5. **feat: tampilkan rekomendasi referensi (UC-04)**: daftar kartu di popup.
6. **feat: format sitasi APA dan salin (UC-05)**: sitasi dalam teks dan daftar pustaka.
7. **feat: kuota harian akun Free**: batas 10 pencarian per hari.
8. **docs: README, SRS, SDD ke folder docs/**

## Label 50% (dikerjakan pada tahap ini)
9. **feat: sisipkan sitasi ke dokumen via Google Docs API (UC-05)**: sitasi muncul setelah kalimat yang dipilih pengguna. Status: selesai, sudah diuji.
10. **feat: pilih format sitasi APA, MLA, IEEE, Harvard (UC-06)**: dropdown di panel, `lib/formats.js`; semua format terbuka selama mode pengembangan.
11. **feat: riwayat pencarian (UC-08)**: 20 pencarian terakhir, buka ulang tanpa memakai kuota, hapus satu atau semua.
12. **feat: preferensi sitasi (UC-09)**: format bawaan dan jumlah referensi per pencarian di halaman Pengaturan.

13. **fix: pencarian lambat dan sering kosong**: Semantic Scholar dan OpenAlex dicari paralel, kueri bertingkat, batas waktu 7 detik, terjemahan kata kunci ID ke EN, kuota tidak terpotong bila hasil kosong.
14. **fix: sitasi tidak lagi meminta login berulang**: token tersimpan dipakai ulang, token hanya dibuang saat 401; error 403 (tanpa akses edit) tidak lagi membuang token.
15. **fix: OpenAlex wajib API key sejak Feb 2026**: tambah kolom key, sumber Crossref tanpa key, pesan penyebab saat hasil kosong.
16. **fix: pembatasan akun Free**: akun Free hanya APA dan 10 pencarian/hari, baik di panel maupun di Pengaturan; status Premium dari langganan hasil pembayaran (`PAYWALL` di `lib/plan.js`).

## Label ditunda
17. Daftar pustaka otomatis di akhir dokumen (UC-07 penuh)
18. ~~Backend, Midtrans, dan status premium (UC-10)~~ dikerjakan, lihat nomor 25
19. Website promosi dan checkout
20. Penomoran IEEE otomatis lintas pencarian
21. **fix: logout benar-benar keluar**: token dicabut di Google dan semua cache dibersihkan; hasil dan riwayat akun lama dihapus.
22. **fix: Gemini 404**: model lama (1.5, 2.0, 2.5 untuk akun baru) tidak tersedia; model dicari otomatis lewat ListModels (termasuk model preview), dicoba berurutan sampai ada yang berhasil, dan pesan error menyebut model yang dicoba.
23. **fix: sisip sitasi minta login berulang dan gagal**: token disimpan sendiri ~50 menit (tidak bergantung cache Chrome), izin Google Docs dicek sebelum menyisipkan, perbaikan izin hanya sekali (tanpa loop), pesan error membedakan "izin Docs belum dicentang" dan "akun tanpa akses edit".
24. **fix: sisip sitasi gagal "teks tidak ditemukan"**: pencocokan memakai huruf dan angka saja (kebal beda spasi, bullet, tanda kutip), cadangan lewat ujung atau awal kalimat, dan dukungan dokumen dengan banyak Tab; sitasi diletakkan setelah kurung atau kutip penutup dan sebelum titik.
25. **feat: pembayaran Midtrans (UC-10)**: Cloudflare Worker (`backend/worker.js`) membuat transaksi Snap, memverifikasi token Google, menerima webhook dengan cek signature, dan memeriksa status ke Midtrans; panel menampilkan halaman bayar di dalam panel (iframe, cadangan tab baru) dengan polling status; Premium 30 hari tanpa batas, pembelian berikutnya menambah masa aktif. 21 tes offline di `backend/test.mjs`.
26. **feat: pratinjau isi jurnal**: abstrak dan TLDR dari Semantic Scholar, OpenAlex, dan Crossref; ambil abstrak susulan lewat DOI; sorot kata kunci; indikator kecocokan; ringkasan Bahasa Indonesia lewat Gemini.
27. **style: tema baru**: Plus Jakarta Sans lokal, kartu bulat dan bayangan lembut, hero maroon; halaman Pengaturan ikut bertema.
28. **fix: pembayaran Midtrans akun baru**: izin key hanya Snap Checkout (status API 403) dan signature memakai Signature Secret Key; notifikasi kini diterima lewat signature atau token URL (`NOTIFY_TOKEN`), URL dikirim per transaksi (`X-Override-Notification`).
29. **fix: jarak teks kartu login** dan **refactor: hapus kolom API key di Pengaturan**: Gemini dipanggil lewat `POST /api/gemini` di backend (secret `GEMINI_API_KEY`); Semantic Scholar dan OpenAlex tanpa key.
30. **feat: saring tautan jurnal yang tidak bisa dibuka**: `lib/linkcheck.js` mencek DOI (doi.org) dan status 404/410/tidak terjangkau; kandidat ekstra diminta agar jumlah hasil tetap. Izin host dibatasi ke doi.org (tanpa `https://*/*`) agar lolos review toko.

31. **chore: persiapan Chrome Web Store**: `store/build-store.sh` (paket tanpa `key`), `docs/PRIVACY.md`, `docs/STORE.md` (langkah, isian izin).
32. **fix: relevansi hasil**: `lib/relevance.js` mengurutkan dan membuang jurnal yang tidak nyambung dengan teks (skor kata kunci dari kueri atau teks pengguna); endpoint `/` melaporkan `gemini: true/false` untuk diagnosis.
33. **fix: dokumen Word (.docx) di Docs**: error "must not be an Office file" kini dijelaskan (Simpan sebagai Google Dokumen) alih-alih pesan mentah.
34. **feat: pilihan Bahasa jurnal (Semua / Indonesia / Internasional)**: `lib/lang.js` mendeteksi bahasa (kolom language OpenAlex/Crossref, cadangan hitung kata fungsi); mode Indonesia memakai kata kunci Indonesia + filter language:id di OpenAlex; kartu diberi chip ID/EN.
35. **chore: izin host backend dipersempit** dari `*.workers.dev` ke host AutoCite saja (mengurangi risiko peninjauan mendalam).

36. **Rerank Gemini (v0.9.0)**: setelah penyaring lokal, Gemini menilai 12 kandidat teratas (0-3) dari judul + abstrak. Jurnal tetap dari database; AI hanya mengurutkan/membuang. Bila Gemini gagal/timeout 8 dtk/jawaban tidak valid, dipakai urutan lokal (`lib/rerank.js`, fallback di `background.js`).
37. **Usulan jurnal dari Gemini (v0.9.0)**: Gemini menyebut sampai 5 judul paper, tiap judul diverifikasi ke Crossref (kemiripan judul >= 0.75, tahun selisih <= 1). Yang tidak ada di database gugur, jadi tidak ada jurnal karangan AI. Dilewati untuk mode Bahasa jurnal: Indonesia (`lib/aisuggest.js`).
