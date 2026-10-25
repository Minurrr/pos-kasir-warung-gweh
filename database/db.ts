import * as SQLite from 'expo-sqlite';

export const db = SQLite.openDatabaseSync('pos.db');

export const initDatabase = () => {
  // 1. Tabel Barang (Ada category & cost_price / harga modal)
  db.execSync(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      category TEXT DEFAULT 'Umum',
      cost_price INTEGER DEFAULT 0,
      price INTEGER NOT NULL,
      stock INTEGER NOT NULL
    );
  `);

  // Migrasi aman untuk tabel products jika kolom belum ada
  try {
    db.execSync("ALTER TABLE products ADD COLUMN cost_price INTEGER DEFAULT 0;");
  } catch (e) { }
  try {
    db.execSync("ALTER TABLE products ADD COLUMN category TEXT DEFAULT 'Umum';");
  } catch (e) { }

  // 2. Tabel Transaksi (Ada discount_amount, total_cost & profit)
  db.execSync(`
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT UNIQUE NOT NULL,
      total_amount INTEGER NOT NULL,
      paid_amount INTEGER NOT NULL,
      change_amount INTEGER NOT NULL,
      payment_method TEXT DEFAULT 'TUNAI',
      discount_amount INTEGER DEFAULT 0,
      total_cost INTEGER DEFAULT 0,
      profit INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  try {
    db.execSync("ALTER TABLE transactions ADD COLUMN payment_method TEXT DEFAULT 'TUNAI';");
  } catch (e) { }
  try {
    db.execSync("ALTER TABLE transactions ADD COLUMN discount_amount INTEGER DEFAULT 0;");
  } catch (e) { }
  try {
    db.execSync("ALTER TABLE transactions ADD COLUMN total_cost INTEGER DEFAULT 0;");
  } catch (e) { }
  try {
    db.execSync("ALTER TABLE transactions ADD COLUMN profit INTEGER DEFAULT 0;");
  } catch (e) { }

  // 3. Tabel Rincian Transaksi
  db.execSync(`
    CREATE TABLE IF NOT EXISTS transaction_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      cost_price INTEGER DEFAULT 0,
      price INTEGER NOT NULL,
      qty INTEGER NOT NULL,
      subtotal INTEGER NOT NULL,
      FOREIGN KEY (transaction_id) REFERENCES transactions (id)
    );
  `);

  try {
    db.execSync("ALTER TABLE transaction_items ADD COLUMN cost_price INTEGER DEFAULT 0;");
  } catch (e) { }

  console.log('Database siap dengan kategori, diskon, modal & laba!');
};