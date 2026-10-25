# 📜 ATURAN PENGEMBANGAN PROYEK (RULES.md)
## Aplikasi POS Kasir UMKM (Point of Sale Offline-First)

Dokumen ini adalah panduan standar dan aturan utama (source of truth) bagi pengembang maupun asisten AI dalam memelihara, memodifikasi, dan mengembangkan fitur pada repositori **POS Kasir**.

---

## 1. 🏗️ Tech Stack & Fondasi Arsitektur

- **Framework**: [Expo SDK 58](https://docs.expo.dev/) (React Native 0.88.0 & React 19.3.0)
- **Bahasa**: TypeScript (Strict type checking)
- **Database**: `expo-sqlite` (Penyimpanan lokal offline-first tanpa ketergantungan server/cloud)
- **Navigasi**: [Expo Router](https://docs.expo.dev/router/introduction) (File-based routing di `src/app/`)
- **Fitur Hardware**: `expo-camera` untuk pemindaian barcode / QR code barang
- **Struktur Halaman Utama**:
  - [`src/app/index.tsx`](file:///C:/Users/Tuna/pos-kasir/src/app/index.tsx): Layar Kasir, Katalog Cepat, Barcode Scanner, dan Laci Keranjang (*Cart Drawer*).
  - [`src/app/explore.tsx`](file:///C:/Users/Tuna/pos-kasir/src/app/explore.tsx): Inventaris & Manajemen Stok, Kalkulator Kulakan Bungkus (Pack-to-Pcs), Tambah/Edit Produk.
  - [`src/app/history.tsx`](file:///C:/Users/Tuna/pos-kasir/src/app/history.tsx): Riwayat Transaksi, Filter Penjualan, Cetak/Rincian Struk, dan Hapus Transaksi dengan Auto-Rollback Stok.
  - [`src/app/_layout.tsx`](file:///C:/Users/Tuna/pos-kasir/src/app/_layout.tsx): Root layout dan navigasi tab bar.

---

## 2. 🎨 Standar UI / UX (User Interface & Experience)

### A. Larangan Keras: Jangan Gunakan `Alert.alert` Bawaan OS
- **Aturan**: Seluruh notifikasi, konfirmasi penghapusan, dan umpan balik aksi **TIDAK BOLEH** menggunakan `Alert.alert` bawaan iOS/Android (tampak kaku dan tidak modern).
- **Standar Pengganti**: Selalu gunakan **Custom Modal Fintech**:
  - Memiliki overlay latar transparan gelap (`rgba(0, 0, 0, 0.5)`).
  - Kotak modal melengkung modern (`borderRadius: 20` - `24`).
  - Dilengkapi ikon lingkaran berwarna dengan border lembut.
  - Teks judul, pesan penjelasan, dan tombol aksi yang jelas & kontras.

### B. Palet Warna Status & Tema
Gunakan token warna yang konsisten di semua layar:
- **Sukses / Simpan / Bayar**: Hijau Emerald (`#16a34a` / `#15803d`), background badge `#dcfce7`, border `#bbf7d0`.
- **Bahaya / Hapus / Batal**: Rose / Crimson (`#e11d48` / `#dc2626`), background badge `#fff1f2`, border `#fecdd3`.
- **Fitur Tambahan / Info / Kalkulator**: Blue Sky (`#0284c7` / `#0369a1`), background badge `#f0f9ff`, border `#bae6fd`.
- **Peringatan / Warning**: Amber (`#d97706`), background badge `#fef3c7`, border `#fde68a`.
- **Netral / Teks**: Gelap `#0f172a`, Muted `#64748b`, Garis `#e2e8f0` / `#cbd5e1`, Latar `#f8fafc`.

### C. Format Angka Rupiah
- Setiap input nominal uang (Harga Beli/Modal, Harga Jual, Uang Pembayaran) wajib memiliki:
  1. Prefix statis `Rp` di sisi kiri (tidak ikut terhapus oleh kursor pengguna).
  2. Pemisah ribuan otomatis saat mengetik (`formatRupiahInput`).
  3. Format cetak tampilan menggunakan `.toLocaleString('id-ID')`.

### D. Interaksi Tombol & Ergonomi Layar Sentuh
- Seluruh elemen sentuh (`TouchableOpacity`) wajib menyertakan `activeOpacity={0.7}` atau `0.8` untuk feedback visual.
- Ukuran touch target minimal 44x44 dp agar mudah ditekan jari di layar handphone kecil.

---

## 3. 🧠 Logika Bisnis Kasir (Business Domain Rules)

### A. Produk Siap Saji / Stok Tak Terbatas (`stock = -1`)
- Makanan olahan siap saji (seperti Nasi Goreng, Kopi Seduh, Teh Manis) memiliki nilai `stock: -1`.
- **Aturan Transaksi**:
  - Jangan mengurangi stok barang jika `stock === -1`.
  - Jangan tampilkan peringatan "Stok Habis" pada barang dengan stok `-1`.
  - Pada halaman inventaris, tampilkan label badge `♾️ Tak Terbatas` alih-alih angka stok.

### B. Kalkulator Kulakan / Grosir (Pack ke Pcs / Biji)
- Produk yang dibeli per bungkus/pack tetapi dijual eceran per biji (contoh: sosis pack isi 20) menggunakan kalkulator terintegrasi:
  $$\text{Modal Eceran} = \left\lfloor \frac{\text{Harga Beli 1 Bungkus}}{\text{Isi per Bungkus}} \right\rceil$$
  $$\text{Total Stok Tambahan} = \text{Isi per Bungkus} \times \text{Jumlah Bungkus Dibeli}$$
- Pada **Tambah Barang Baru**: Modal eceran dan stok langsung mengisi form.
- Pada **Edit Barang / Restock**: Modal eceran baru diperbarui, dan stok diakumulasikan ke sisa stok lama (`stok_lama + total_stok_tambahan`).

### C. Integritas Transaksi & Rollback Stok Otomatis
- **Pengurangan Stok**: Saat transaksi checkout berhasil diselesaikan di Kasir, stok seluruh barang dengan stok $\ge 0$ wajib berkurang sesuai jumlah item yang dibeli.
- **Penghapusan Transaksi (Rollback)**: Jika transaksi dihapus pada menu Riwayat ([`history.tsx`](file:///C:/Users/Tuna/pos-kasir/src/app/history.tsx)):
  1. Wajib melalui konfirmasi 2 langkah (Modal Konfirmasi Hapus).
  2. Sistem **WAJIB** mengembalikan (*rollback*) jumlah stok barang yang pernah dibeli ke tabel `products` (kecuali barang `stock === -1`).
  3. Tampilkan modal notifikasi sukses setelah stok berhasil dikembalikan.

### D. Estimasi Laba Bersih (Margin Preview)
- Setiap kali pengguna memasukkan atau mengubah Modal dan Harga Jual, form wajib menampilkan preview keuntungan bersih secara real-time:
  $$\text{Untung} = \text{Harga Jual} - \text{Modal Beli}$$
  $$\text{Margin \%} = \left( \frac{\text{Untung}}{\text{Harga Jual}} \right) \times 100\%$$

---

## 4. 🗄️ Standar Database SQLite (`expo-sqlite`)

1. **Async & Non-Blocking**: Selalu gunakan API modern `expo-sqlite` (`runAsync`, `getAllAsync`, `getFirstAsync`). Hindari pemanggilan synchronous yang dapat membekukan UI thread.
2. **Keamanan Query**: Selalu gunakan parameterized queries (`?`) untuk mencegah SQL syntax injection atau karakter escape error.
3. **Integritas Barcode Unik**: Kode barcode harus unik antar produk. Jika terjadi error duplikasi SQLite (`UNIQUE constraint failed`), tangkap error secara spesifik dan beritahu pengguna melalui custom modal dengan pesan edukatif.

---

## 5. 💻 Panduan Menjalankan Project (Environment & CLI)

Proyek dijalankan pada sistem operasi Windows:

### A. Menjalankan Server Expo
```bash
# Menjalankan Expo development server
npx expo start

# Jika PowerShell memblokir script execution policy (PSSecurityException):
npx.cmd expo start
# Atau jalankan sekali di PowerShell:
# Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```

### B. Menambah / Memperbarui Dependensi
- **JANGAN** menggunakan `npm install <package>` atau `yarn add` sembarangan untuk paket Expo.
- **SELALU** gunakan:
  ```bash
  npx expo install <package-name>
  ```
  agar versi paket selalu kompatibel dengan versi Expo SDK yang aktif.

---

## 6. 🛡️ Kode & Kebersihan Repositori (Code Quality)

1. **Preservasi Dokumentasi & Komentar**: Pertahankan seluruh komentar berbahasa Indonesia yang sudah ada. Jangan menghapus fungsionalitas yang bekerja tanpa instruksi eksplisit.
2. **Kerapian JSX**: File layar utama memiliki jumlah baris yang cukup panjang karena modal dan styling terintegrasi. Pastikan setiap penutupan tag JSX seimbang dan tervalidasi sebelum menyetujui perubahan.
3. **Komunikasi & Bahasa**: Seluruh pesan kesalahan, label tombol, panduan di aplikasi, dan log komunikasi ke pengguna disajikan dalam **Bahasa Indonesia** yang santun, jelas, dan mudah dipahami oleh pemilik UMKM.
