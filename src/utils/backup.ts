import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { db } from '../../database/db';

interface TransactionExportItem {
  id: number;
  invoice_number: string;
  total_amount: number;
  paid_amount: number;
  change_amount: number;
  payment_method?: string;
  discount_amount?: number;
  total_cost?: number;
  profit?: number;
  created_at: string;
}

interface ProductExportItem {
  id: number;
  code: string;
  name: string;
  category?: string;
  cost_price: number;
  price: number;
  stock: number;
}

interface ItemDetail {
  transaction_id: number;
  product_name: string;
  qty: number;
  price: number;
  subtotal: number;
}

// Helper untuk format tanggal aman
const parseDate = (dateStr: string) => {
  if (!dateStr) return new Date();
  const isoString = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T') + 'Z';
  const d = new Date(isoString);
  return isNaN(d.getTime()) ? new Date(dateStr) : d;
};

// Helper untuk escape kolom CSV (RFC-4180 standard)
const escapeCsv = (str: string | number | undefined | null): string => {
  if (str === undefined || str === null) return '""';
  const text = String(str).replace(/"/g, '""');
  return `"${text}"`;
};

// Helper universal simpan dan bagikan file
async function saveAndShareFile(filename: string, content: string, mimeType: string): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      const blob = new Blob([content], { type: `${mimeType};charset=utf-8;` });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return true;
    }

    // Menggunakan API modern Expo SDK 58 (File & Paths)
    const file = new File(Paths.cache, filename);
    await file.write(content);

    const isAvailable = await Sharing.isAvailableAsync();
    if (isAvailable) {
      await Sharing.shareAsync(file.uri, {
        mimeType,
        dialogTitle: `Ekspor ${filename}`,
        UTI: mimeType === 'text/csv' ? 'public.comma-separated-values-text' : 'public.json',
      });
      return true;
    } else {
      return false;
    }
  } catch (error) {
    console.error('Gagal menyimpan/membagikan file:', error);
    throw error;
  }
}

/**
 * 1. EKSPOR LAPORAN PENJUALAN KE EXCEL / CSV
 */
export async function exportSalesToCsv(
  transactions: TransactionExportItem[],
  periodLabel: string
): Promise<{ success: boolean; filename: string; totalRows: number }> {
  if (!transactions || transactions.length === 0) {
    throw new Error('Tidak ada transaksi untuk diekspor pada periode ini.');
  }

  // Ambil semua rincian item untuk transaksi terpilih
  const trxIds = transactions.map((t) => t.id);
  const placeholders = trxIds.map(() => '?').join(',');
  const allItems = db.getAllSync<ItemDetail>(
    `SELECT transaction_id, product_name, qty, price, subtotal FROM transaction_items WHERE transaction_id IN (${placeholders})`,
    trxIds
  );

  // Petakan item berdasarkan transaction_id
  const itemMap = new Map<number, string>();
  allItems.forEach((it) => {
    const prev = itemMap.get(it.transaction_id);
    const itemStr = `${it.product_name} (${it.qty}x)`;
    itemMap.set(it.transaction_id, prev ? `${prev}, ${itemStr}` : itemStr);
  });

  // Susun baris CSV dengan UTF-8 BOM agar rapi di Microsoft Excel
  const SEP = ';'; // Semicolon adalah pemisah standar Excel di regional Indonesia
  const headers = [
    'No',
    'No. Nota (Invoice)',
    'Tanggal Transaksi',
    'Waktu',
    'Metode Bayar',
    'Rincian Barang',
    'Total Belanja (Rp)',
    'Modal Beli (Rp)',
    'Diskon (Rp)',
    'Laba Bersih (Rp)',
  ];

  let csvContent = '\uFEFF'; // UTF-8 BOM
  csvContent += headers.map(escapeCsv).join(SEP) + '\r\n';

  let totalOmset = 0;
  let totalModal = 0;
  let totalDiskon = 0;
  let totalLaba = 0;

  transactions.forEach((trx, idx) => {
    const d = parseDate(trx.created_at);
    const tgl = d.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const jam = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const itemsSummary = itemMap.get(trx.id) || '-';
    const profit = trx.profit !== undefined ? trx.profit : trx.total_amount - (trx.total_cost || 0);

    totalOmset += trx.total_amount;
    totalModal += trx.total_cost || 0;
    totalDiskon += trx.discount_amount || 0;
    totalLaba += profit;

    const row = [
      idx + 1,
      trx.invoice_number,
      tgl,
      jam,
      trx.payment_method || 'TUNAI',
      itemsSummary,
      trx.total_amount,
      trx.total_cost || 0,
      trx.discount_amount || 0,
      profit,
    ];
    csvContent += row.map(escapeCsv).join(SEP) + '\r\n';
  });

  // Baris Total di paling bawah
  const summaryRow = [
    'TOTAL',
    `${transactions.length} Transaksi`,
    '',
    '',
    '',
    '',
    totalOmset,
    totalModal,
    totalDiskon,
    totalLaba,
  ];
  csvContent += summaryRow.map(escapeCsv).join(SEP) + '\r\n';

  const cleanLabel = periodLabel.replace(/[^a-zA-Z0-9]/g, '_');
  const filename = `Laporan_Penjualan_${cleanLabel}_${Date.now()}.csv`;

  await saveAndShareFile(filename, csvContent, 'text/csv');
  return { success: true, filename, totalRows: transactions.length };
}

/**
 * 2. EKSPOR KATALOG & SISA STOK BARANG KE EXCEL / CSV
 */
export async function exportInventoryToCsv(): Promise<{ success: boolean; filename: string; totalProducts: number }> {
  const products = db.getAllSync<ProductExportItem>(
    'SELECT * FROM products ORDER BY category ASC, name ASC'
  );

  if (!products || products.length === 0) {
    throw new Error('Belum ada data barang di inventaris.');
  }

  const SEP = ';';
  const headers = [
    'No',
    'Kode / Barcode',
    'Nama Barang',
    'Kategori',
    'Harga Modal (Rp)',
    'Harga Jual (Rp)',
    'Sisa Stok',
    'Status Stok',
    'Estimasi Laba per Biji (Rp)',
    'Nilai Total Aset Modal (Rp)',
  ];

  let csvContent = '\uFEFF';
  csvContent += headers.map(escapeCsv).join(SEP) + '\r\n';

  let totalUnitFisik = 0;
  let totalNilaiAset = 0;

  products.forEach((p, idx) => {
    const isFood = p.stock === -1;
    const labaPerBiji = p.price - (p.cost_price || 0);
    const totalAsetModal = isFood ? 0 : (p.cost_price || 0) * p.stock;

    if (!isFood) {
      totalUnitFisik += p.stock;
      totalNilaiAset += totalAsetModal;
    }

    let status = 'Aman';
    if (isFood) status = 'Siap Saji (Tanpa Stok)';
    else if (p.stock === 0) status = 'HABIS (0)';
    else if (p.stock <= 5) status = 'MENIPIS';

    const row = [
      idx + 1,
      p.code,
      p.name,
      p.category || 'Umum',
      p.cost_price || 0,
      p.price,
      isFood ? 'Tak Terbatas' : p.stock,
      status,
      labaPerBiji,
      isFood ? '-' : totalAsetModal,
    ];
    csvContent += row.map(escapeCsv).join(SEP) + '\r\n';
  });

  // Ringkasan Aset Inventaris
  const summaryRow = [
    'TOTAL',
    `${products.length} Produk`,
    '',
    '',
    '',
    '',
    `${totalUnitFisik} Unit`,
    '',
    '',
    totalNilaiAset,
  ];
  csvContent += summaryRow.map(escapeCsv).join(SEP) + '\r\n';

  const filename = `Katalog_Stok_Barang_${Date.now()}.csv`;
  await saveAndShareFile(filename, csvContent, 'text/csv');
  return { success: true, filename, totalProducts: products.length };
}

/**
 * 3. CADANGKAN SELURUH DATA SISTEM (BACKUP LENGKAP JSON)
 */
export async function exportFullDatabaseBackup(): Promise<{
  success: boolean;
  filename: string;
  stats: { products: number; transactions: number; items: number };
}> {
  const products = db.getAllSync<ProductExportItem>('SELECT * FROM products ORDER BY id ASC');
  const transactions = db.getAllSync<TransactionExportItem>('SELECT * FROM transactions ORDER BY id ASC');
  const items = db.getAllSync<any>('SELECT * FROM transaction_items ORDER BY id ASC');

  const backupData = {
    appName: 'POS Kasir Warung UMKM',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    stats: {
      products: products.length,
      transactions: transactions.length,
      items: items.length,
    },
    data: {
      products,
      transactions,
      items,
    },
  };

  const jsonString = JSON.stringify(backupData, null, 2);
  const filename = `Backup_POS_Kasir_${new Date().toISOString().slice(0, 10)}_${Date.now().toString().slice(-4)}.json`;

  await saveAndShareFile(filename, jsonString, 'application/json');
  return {
    success: true,
    filename,
    stats: backupData.stats,
  };
}

/**
 * 4. PULIHKAN DATA DARI FILE CADANGAN JSON (RESTORE)
 */
export async function restoreDatabaseFromFile(): Promise<{
  success: boolean;
  stats?: { products: number; transactions: number; items: number };
  message: string;
}> {
  try {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['application/json', 'text/*', '*/*'],
      copyToCacheDirectory: true,
    });

    if (res.canceled || !res.assets || res.assets.length === 0) {
      return { success: false, message: 'Pemilihan file dibatalkan.' };
    }

    const fileAsset = res.assets[0];
    const file = new File(fileAsset.uri);
    const fileContent = await file.text();

    let parsed: any;
    try {
      parsed = JSON.parse(fileContent);
    } catch {
      throw new Error('File yang dipilih bukan file JSON yang valid.');
    }

    if (!parsed || !parsed.data || !Array.isArray(parsed.data.products) || !Array.isArray(parsed.data.transactions)) {
      throw new Error('Format file cadangan tidak cocok dengan standar POS Kasir.');
    }

    const { products, transactions, items } = parsed.data;

    // Pulihkan ke database dengan transaksi ACID
    db.withTransactionSync(() => {
      // 1. Pulihkan produk (INSERT OR REPLACE)
      for (const p of products) {
        db.runSync(
          `INSERT OR REPLACE INTO products (id, code, name, category, cost_price, price, stock) 
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [p.id, p.code, p.name, p.category || 'Umum', p.cost_price || 0, p.price, p.stock]
        );
      }

      // 2. Pulihkan master transaksi
      for (const t of transactions) {
        db.runSync(
          `INSERT OR REPLACE INTO transactions (id, invoice_number, total_amount, paid_amount, change_amount, payment_method, discount_amount, total_cost, profit, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            t.id,
            t.invoice_number,
            t.total_amount,
            t.paid_amount,
            t.change_amount,
            t.payment_method || 'TUNAI',
            t.discount_amount || 0,
            t.total_cost || 0,
            t.profit || 0,
            t.created_at,
          ]
        );
      }

      // 3. Pulihkan rincian transaksi jika ada
      if (Array.isArray(items)) {
        for (const it of items) {
          db.runSync(
            `INSERT OR REPLACE INTO transaction_items (id, transaction_id, product_id, product_name, cost_price, price, qty, subtotal)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              it.id,
              it.transaction_id,
              it.product_id,
              it.product_name,
              it.cost_price || 0,
              it.price,
              it.qty,
              it.subtotal,
            ]
          );
        }
      }
    });

    return {
      success: true,
      message: 'Data berhasil dipulihkan secara utuh!',
      stats: {
        products: products.length,
        transactions: transactions.length,
        items: Array.isArray(items) ? items.length : 0,
      },
    };
  } catch (error: any) {
    console.error('Gagal restore database:', error);
    return {
      success: false,
      message: error?.message || 'Terjadi kesalahan saat memulihkan file cadangan.',
    };
  }
}
