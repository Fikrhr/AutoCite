# Kebijakan Privasi AutoCite

Terakhir diperbarui: 2 Desember 2026. AutoCite adalah ekstensi Chrome untuk merekomendasikan referensi ilmiah di Google Docs, dibuat sebagai proyek mata kuliah.

## Data yang diproses
- **Akun Google**: alamat email dan nama, untuk login, status Premium, dan identitas pembayaran.
- **Teks yang kamu blok di Google Docs**: hanya saat kamu menekan Cari. Teks dikirim ke layanan pencarian dan AI (lihat di bawah). Teks tidak disimpan di server kami.
- **Dokumen Google Docs**: AutoCite hanya menambahkan teks sitasi di posisi yang kamu pilih lewat Google Docs API. Isi dokumen tidak dibaca di luar kalimat yang dicocokkan di browser kamu dan tidak dikirim ke server kami.
- **Pembayaran**: diproses Midtrans. Kami tidak menerima atau menyimpan nomor kartu; backend hanya menyimpan email, nomor pesanan, dan waktu pembayaran.

## Disimpan di mana
- **Di browser kamu** (chrome.storage): hasil dan riwayat pencarian (20 terakhir), preferensi, kuota harian, dan status langganan. Dihapus saat kamu menekan Keluar (kecuali preferensi dan kuota).
- **Di server kami** (Cloudflare Workers KV): email, nomor pesanan, dan waktu pembayaran untuk menentukan masa Premium.

## Layanan pihak ketiga yang menerima data
| Layanan | Data | Tujuan |
|---|---|---|
| Google Gemini (lewat server kami) | Teks yang diblok dan judul/abstrak jurnal | Membuat kueri pencarian, ringkasan, dan penentuan kalimat sitasi |
| Semantic Scholar, OpenAlex, Crossref | Kata kunci pencarian | Mencari jurnal |
| MyMemory | Kata kunci pendek | Menerjemahkan kata kunci Indonesia ke Inggris |
| doi.org | DOI jurnal | Memeriksa tautan jurnal |
| Midtrans | Email dan jumlah pembayaran | Memproses pembayaran Premium |

## Yang tidak kami lakukan
Kami tidak menjual data, tidak memakainya untuk iklan, dan tidak melacak aktivitas browsing di luar Google Docs. Ekstensi hanya aktif pada dokumen Google Docs.

## Hak kamu
Hapus data lokal dengan menekan Keluar atau menghapus ekstensi. Untuk menghapus data pembayaran di server, hubungi kami lewat kontak di bawah.

## Kontak
Fikhar Riyazul Islam, 11241031@student.itk.ac.id
