# 🏪 POS Kasir Warung Gweh

> **Aplikasi Kasir Point of Sale (POS) Modern, Cepat, dan Ramah untuk Warung Kelontong & UMKM Indonesia.**  
> Bekerja 100% secara **Offline-First** dengan database lokal SQLite, serta dilengkapi **Sinkronisasi Cloud Otomatis** ke Supabase!

[![Release Version](https://img.shields.io/badge/Release-v1.0.0_(Build_1)-16a34a?style=for-the-badge&logo=android)](https://expo.dev/artifacts/eas/VurE7UF4U01BSVlyClj4tNc2Za22WS7OwyT6iVy1mwE.apk)
[![Expo SDK 58](https://img.shields.io/badge/Expo-SDK_58-000000?style=for-the-badge&logo=expo)](https://expo.dev)
[![React Native](https://img.shields.io/badge/React_Native-0.88-61DAFB?style=for-the-badge&logo=react)](https://reactnative.dev)
[![Supabase](https://img.shields.io/badge/Cloud-Supabase-3ECF8E?style=for-the-badge&logo=supabase)](https://supabase.com)
[![License MIT](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)

---

## 📲 Unduh & Pasang di HP Android (APK Langsung)

Aplikasi ini sudah siap pakai dan dapat langsung Anda pasang di ponsel Android tanpa perlu laptop atau komputer:

👉 **[⬇️ Klik di Sini untuk Mengunduh File APK (v1.0.0)](https://expo.dev/artifacts/eas/VurE7UF4U01BSVlyClj4tNc2Za22WS7OwyT6iVy1mwE.apk)**

### 💡 Cara Pasang di HP:
1. Unduh file `.apk` melalui tautan di atas dari browser HP Anda (Google Chrome).
2. Begitu selesai diunduh, klik file untuk menginstalnya.
3. Jika muncul notifikasi keamanan *"Aplikasi dari sumber tidak dikenal"*, pilih **Izinkan dari sumber ini** / **Tetap Install**.
4. Ikon **POS Kasir Warung** akan langsung muncul di menu HP Anda! Siap melayani pembeli! 🚀

---

## ✨ Fitur-Fitur Unggulan

### 1. ⚡ Layar Kasir Cepat & Pemindai Barcode
- **Scan Barcode Cepat**: Pindai barcode barang menggunakan kamera HP secara real-time.
- **Katalog Visual & Pencarian Instan**: Pilih barang berdasarkan kategori (Makanan, Minuman, Sembako, Snack, Rokok, dll).
- **Laci Keranjang (Cart Drawer)**: Penyesuaian jumlah barang, perhitungan diskon belanja, dan kembalian otomatis.
- **Kirim Struk WhatsApp**: Kirim rincian nota belanja yang rapi langsung ke nomor WhatsApp pelanggan.

### 2. 📦 Inventaris & Kalkulator Kulakan Grosir (Pack ke Pcs)
- **Kalkulator Kulakan Cerdas**: Beli sosis atau rokok 1 slop/pack isi 20 biji? Masukkan harga beli 1 pack dan isinya, sistem otomatis menghitung **harga modal per biji** dan menambahkan total stok ecerannya!
- **Menu Siap Saji / Stok Tak Terbatas**: Menu makanan olahan (seperti Es Teh, Kopi Seduh, Nasi Goreng) didukung dengan mode `♾️ Stok Tak Terbatas` sehingga tidak membatasi transaksi.
- **Peringatan Stok Menipis**: Indikator otomatis untuk barang yang sudah habis (`0`) atau menipis (`≤ 5`).

### 3. 📊 Laporan Keuangan & Laba Bersih (Fintech Style)
- **Hero Card Laba Bersih**: Menampilkan keuntungan bersih riil (Omset dikurangi Harga Pokok Penjualan/Modal).
- **Filter Fleksibel**: Pantau keuangan toko per **Hari Ini**, per **Bulan** tertentu, atau **Semua Periode**.
- **Rollback Stok Otomatis**: Jika transaksi keliru dan dihapus dari riwayat, stok seluruh barang otomatis bertambah kembali ke inventaris toko!

### 4. 📥 Pusat Ekspor Dokumen & Cadangan (Backup / Restore)
- **Ekspor ke Excel / CSV**: Unduh laporan penjualan dan rekap stok barang untuk stock opname.
- **Full Database JSON Backup**: Simpan 100% data toko ke satu file cadangan aman ke Google Drive atau WhatsApp.
- **Pemulihan Data (Restore)**: Pindah ke HP baru? Cukup pilih file cadangan JSON dan seluruh data langsung kembali seperti semula!

### 5. ☁️ Sinkronisasi Cloud Supabase (Hybrid Offline-First)
- **Keamanan Operasional Warung**: Tetap bisa transaksi cepat meski internet atau Wi-Fi warung sedang mati total (data disimpan aman di SQLite lokal).
- **Silent Background Sync**: Begitu HP tersambung ke internet, nota penjualan dan perubahan stok otomatis tersinkronkan ke server cloud Supabase di Singapura!
- **Tombol Sinkron Manual**: Tersedia opsi *Sinkronkan ke Cloud* di menu laporan untuk sinkronisasi dua arah kapan saja.

---

## 🛠️ Teknologi yang Digunakan

| Komponen | Teknologi |
| :--- | :--- |
| **Framework Mobile** | [Expo SDK 58](https://docs.expo.dev/) (React Native 0.88, React 19.3) |
| **Navigasi** | [Expo Router](https://docs.expo.dev/router/introduction/) (File-based Routing) |
| **Database Lokal** | [`expo-sqlite`](https://docs.expo.dev/versions/latest/sdk/sqlite/) (Modern SQLite async non-blocking) |
| **Database Cloud** | [Supabase](https://supabase.com/) (PostgreSQL & RESTful API) |
| **Hardware Access** | [`expo-camera`](https://docs.expo.dev/versions/latest/sdk/camera/) untuk barcode scanner |
| **Ekspor File** | [`expo-file-system`](https://docs.expo.dev/versions/latest/sdk/filesystem/) & [`expo-sharing`](https://docs.expo.dev/versions/latest/sdk/sharing/) |
| **Build Pipeline** | EAS Cloud Build (EAS CLI) |

---

## 💻 Panduan Pengembangan (Untuk Developer)

Jika Anda ingin menjalankan atau mengembangkan aplikasi ini di laptop:

### 1. Kloning Repositori
```bash
git clone https://github.com/Minurrr/pos-kasir-warung-gweh.git
cd pos-kasir-warung-gweh
```

### 2. Pasang Dependensi
```bash
npm install
```

### 3. Jalankan Server Pengembangan
```bash
npx expo start
```
* Buka aplikasi **Expo Go** di HP Android, lalu pindai QR code yang tampil di terminal.

### 4. Kompilasi APK Sendiri (EAS Build)
```bash
npx eas-cli build -p android --profile preview
```

---

## 📄 Lisensi

Proyek ini didistribusikan di bawah lisensi **MIT License**. Bebas digunakan, dimodifikasi, dan dikembangkan untuk membantu kemajuan UMKM dan warung di seluruh Indonesia.

Dibuat dengan ❤️ untuk kemudahan para pemilik warung kelontong & pelaku usaha mikro.
