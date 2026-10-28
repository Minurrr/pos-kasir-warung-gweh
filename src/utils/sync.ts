import { db } from '../../database/db';
import { supabase } from './supabase';

export interface SyncStatus {
  connected: boolean;
  latencyMs?: number;
  error?: string;
}

export interface SyncResult {
  success: boolean;
  message: string;
  productsUploaded: number;
  transactionsUploaded: number;
  productsDownloaded: number;
  error?: string;
}

/**
 * 1. Menguji koneksi ke cloud Supabase secara real-time
 */
export async function checkCloudConnection(): Promise<SyncStatus> {
  const start = Date.now();
  try {
    const { error } = await supabase.from('products').select('id').limit(1);
    if (error) {
      return { connected: false, error: error.message };
    }
    return { connected: true, latencyMs: Date.now() - start };
  } catch (err: any) {
    return {
      connected: false,
      error: err?.message || 'Tidak dapat terhubung ke server Supabase.',
    };
  }
}

/**
 * 2. Unggah Produk dari SQLite Lokal ke Supabase Cloud
 */
export async function uploadProductsToCloud(): Promise<number> {
  const localProducts = db.getAllSync<{
    code: string;
    name: string;
    category: string;
    cost_price: number;
    price: number;
    stock: number;
  }>('SELECT code, name, category, cost_price, price, stock FROM products');

  if (localProducts.length === 0) return 0;

  const payload = localProducts.map((p) => ({
    code: p.code,
    name: p.name,
    category: p.category || 'Umum',
    cost_price: p.cost_price || 0,
    price: p.price,
    stock: p.stock,
    updated_at: new Date().toISOString(),
  }));

  const { error } = await supabase.from('products').upsert(payload, {
    onConflict: 'code',
  });

  if (error) {
    throw new Error(`Gagal mengunggah produk ke cloud: ${error.message}`);
  }

  return payload.length;
}

/**
 * 3. Unduh Produk dari Supabase Cloud ke SQLite Lokal
 */
export async function downloadProductsFromCloud(): Promise<number> {
  const { data, error } = await supabase
    .from('products')
    .select('code, name, category, cost_price, price, stock');

  if (error) {
    throw new Error(`Gagal mengunduh produk dari cloud: ${error.message}`);
  }

  if (!data || data.length === 0) return 0;

  db.withTransactionSync(() => {
    for (const p of data) {
      db.runSync(
        `INSERT INTO products (code, name, category, cost_price, price, stock)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           name = excluded.name,
           category = excluded.category,
           cost_price = excluded.cost_price,
           price = excluded.price,
           stock = excluded.stock;`,
        [p.code, p.name, p.category || 'Umum', p.cost_price || 0, p.price, p.stock]
      );
    }
  });

  return data.length;
}

/**
 * 4. Unggah Transaksi & Rincian Item dari SQLite ke Supabase Cloud
 */
export async function uploadTransactionsToCloud(): Promise<number> {
  const localTrx = db.getAllSync<{
    id: number;
    invoice_number: string;
    total_amount: number;
    paid_amount: number;
    change_amount: number;
    payment_method: string;
    discount_amount: number;
    total_cost: number;
    profit: number;
    created_at: string;
  }>('SELECT * FROM transactions');

  if (localTrx.length === 0) return 0;

  const trxPayload = localTrx.map((t) => ({
    invoice_number: t.invoice_number,
    total_amount: t.total_amount,
    paid_amount: t.paid_amount,
    change_amount: t.change_amount,
    payment_method: t.payment_method || 'TUNAI',
    discount_amount: t.discount_amount || 0,
    total_cost: t.total_cost || 0,
    profit: t.profit || 0,
    created_at: t.created_at || new Date().toISOString(),
  }));

  // Upsert transaksi utama
  const { error: trxError } = await supabase.from('transactions').upsert(trxPayload, {
    onConflict: 'invoice_number',
  });

  if (trxError) {
    throw new Error(`Gagal mengunggah nota transaksi: ${trxError.message}`);
  }

  // Ambil seluruh rincian item
  const localItems = db.getAllSync<{
    invoice_number: string;
    product_id: number;
    product_name: string;
    cost_price: number;
    price: number;
    qty: number;
    subtotal: number;
  }>(`
    SELECT t.invoice_number, ti.product_id, ti.product_name, ti.cost_price, ti.price, ti.qty, ti.subtotal
    FROM transaction_items ti
    JOIN transactions t ON ti.transaction_id = t.id
  `);

  if (localItems.length > 0) {
    const invoices = Array.from(new Set(localItems.map((i) => i.invoice_number)));

    // Hapus rincian item lama untuk nota-nota ini agar tidak duplikat
    await supabase.from('transaction_items').delete().in('invoice_number', invoices);

    const itemsPayload = localItems.map((item) => ({
      invoice_number: item.invoice_number,
      product_id: item.product_id,
      product_name: item.product_name,
      cost_price: item.cost_price || 0,
      price: item.price,
      qty: item.qty,
      subtotal: item.subtotal,
    }));

    const { error: itemsError } = await supabase
      .from('transaction_items')
      .insert(itemsPayload);

    if (itemsError) {
      throw new Error(`Gagal mengunggah rincian item: ${itemsError.message}`);
    }
  }

  return trxPayload.length;
}

/**
 * 5. Sinkronisasi Penuh Dua Arah (Full Cloud Sync)
 */
export async function syncAllData(): Promise<SyncResult> {
  const conn = await checkCloudConnection();
  if (!conn.connected) {
    return {
      success: false,
      message: 'Koneksi ke Supabase gagal atau perangkat Anda sedang offline.',
      productsUploaded: 0,
      transactionsUploaded: 0,
      productsDownloaded: 0,
      error: conn.error,
    };
  }

  try {
    const productsUploaded = await uploadProductsToCloud();
    const transactionsUploaded = await uploadTransactionsToCloud();
    const productsDownloaded = await downloadProductsFromCloud();

    return {
      success: true,
      message: 'Sinkronisasi berhasil! Data lokal dan cloud kini telah selaras.',
      productsUploaded,
      transactionsUploaded,
      productsDownloaded,
    };
  } catch (err: any) {
    return {
      success: false,
      message: 'Terjadi kendala saat melakukan sinkronisasi data.',
      productsUploaded: 0,
      transactionsUploaded: 0,
      productsDownloaded: 0,
      error: err?.message || 'Error tidak diketahui',
    };
  }
}

