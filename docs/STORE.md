# Panduan publish ke Chrome Web Store (untuk tugas kuliah)

## Pilihan visibilitas
- **Unlisted** (disarankan untuk tugas): tidak muncul di pencarian, bisa dipasang lewat link. Dosen cukup diberi link. Tetap melewati review.
- **Private**: hanya untuk daftar email tester.
- **Public**: butuh verifikasi OAuth Google (scope Docs sensitif); lama.
Tanpa publish pun, tugas bisa dikumpulkan sebagai zip/GitHub dan didemokan lewat "Load unpacked".

## Langkah
1. Daftar developer di chrome.google.com/webstore/devconsole (biaya sekali US$5).
2. `bash store/build-store.sh` lalu unggah `store/dist/autocite-store.zip` (tanpa field `key`).
3. Setelah item dibuat, salin **ID ekstensi** dari dashboard. Lalu:
   - Google Cloud > Credentials > OAuth Client ID (tipe Chrome extension): ganti Item ID dengan ID baru.
   - `backend/wrangler.toml`: `ALLOWED_ORIGIN = "chrome-extension://<ID-BARU>"`, lalu `npx wrangler deploy`.
   - Hal yang sama bila ingin tetap memakai ID lama: di dashboard tab Package, unggah kunci publik lama.
4. Google Cloud > OAuth consent screen: isi nama, email, link kebijakan privasi, lalu **tambahkan email dosen/tester** sebagai Test users (maks. 100) selama berstatus Testing. Untuk umum, klik Publish dan ajukan verifikasi.
5. Kebijakan privasi: pakai `docs/PRIVACY.md` di repo GitHub (link raw/blob), atau aktifkan GitHub Pages. Masukkan URL-nya di kolom Privacy policy.
6. Midtrans masih **sandbox**: pembayaran uji tidak mengeluarkan uang. Untuk tugas ini cukup dijelaskan sebagai mode demo (jangan tulis di listing bahwa pembayaran sungguhan sudah aktif).

## Isian dashboard
**Single purpose**: Merekomendasikan referensi ilmiah dari teks yang dipilih di Google Docs dan menyisipkan sitasinya.

**Alasan izin**
- `identity` dan `oauth2`: login Google dan izin menulis sitasi ke dokumen pengguna.
- `storage`: menyimpan riwayat pencarian, preferensi, kuota, dan status langganan.
- `activeTab` dan `scripting`: membaca teks yang diblok pada tab Google Docs yang aktif atas perintah pengguna.
- `clipboardRead` dan `clipboardWrite`: cadangan membaca teks yang disalin (Docs merender teks di canvas) dan menyalin sitasi.
- `sidePanel`: tampilan AutoCite di panel samping.
- Host `docs.google.com`, `docs.googleapis.com`, `www.googleapis.com`, `oauth2.googleapis.com`: dokumen dan login Google.
- Host `api.semanticscholar.org`, `api.openalex.org`, `api.crossref.org`, `api.mymemory.translated.net`, `doi.org`: pencarian jurnal, terjemah kata kunci, pengecekan DOI.
- Host `autocite-api.autocite2222.workers.dev`: backend AutoCite (pembayaran dan proxy Gemini).
- Host `generativelanguage.googleapis.com`: tidak lagi dipakai langsung (dapat dihapus).

**Penggunaan data (centang)**: informasi identitas pribadi (email), konten situs web (teks yang dipilih pengguna). Pernyataan: data tidak dijual, tidak dipakai di luar fungsi utama, dan tidak dipakai untuk kelayakan kredit.

**Deskripsi singkat**: Blok teks di Google Docs, AutoCite mencarikan jurnal yang relevan, menampilkan pratinjau isinya, dan menyisipkan sitasi APA/MLA/IEEE/Harvard.
