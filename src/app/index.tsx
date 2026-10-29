import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { db } from '../../database/db';
import { uploadTransactionsToCloud } from '../utils/sync';

const CATEGORIES = [
  'Semua',
  'Makanan',
  'Minuman',
  'Sembako',
  'Snack',
  'Rokok',
  'Kebutuhan Rumah',
  'Lainnya',
];

export const formatRupiahInput = (value: string) => {
  const clean = value.replace(/[^0-9]/g, '');
  if (!clean) return '';
  const num = parseInt(clean, 10);
  return isNaN(num) ? '' : num.toLocaleString('id-ID');
};

interface Product {
  id: number;
  code: string;
  name: string;
  category?: string;
  cost_price: number;
  price: number;
  stock: number;
}

interface CartItem {
  product: Product;
  qty: number;
}

export default function CashierScreen() {
  const [products, setProducts] = useState<Product[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Semua');
  const [cart, setCart] = useState<CartItem[]>([]);
  
  // State Ringkasan Hari Ini
  const [todayStats, setTodayStats] = useState({ count: 0, revenue: 0 });

  // State Modal Pembayaran & Modal Sukses
  const [modalVisible, setModalVisible] = useState(false);
  const [cartDrawerVisible, setCartDrawerVisible] = useState(false);
  const [successModalVisible, setSuccessModalVisible] = useState(false);

  // State Custom Modal Fintech (Notice & Konfirmasi Hapus/Kosongkan Keranjang)
  const [noticeModal, setNoticeModal] = useState<{
    visible: boolean;
    type: 'success' | 'warning' | 'error' | 'info';
    title: string;
    subtitle?: string;
    message: string;
    details?: { label: string; value: string; color?: string }[];
    actionText?: string;
    onAction?: () => void;
  }>({
    visible: false,
    type: 'warning',
    title: '',
    message: '',
  });

  const [confirmModal, setConfirmModal] = useState<{
    visible: boolean;
    title: string;
    subtitle?: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    onConfirm: () => void;
  }>({
    visible: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const [lastTransaction, setLastTransaction] = useState<{
    invoice: string;
    items: CartItem[];
    subtotal: number;
    discount: number;
    total: number;
    paid: number;
    change: number;
    method: string;
    phone: string;
  } | null>(null);

  const [paymentMethod, setPaymentMethod] = useState<'TUNAI' | 'QRIS'>('TUNAI');
  const [paidAmount, setPaidAmount] = useState('');
  const [discount, setDiscount] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  const parseTrxDate = (dateStr: string) => {
    if (!dateStr) return new Date();
    const isoString = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T') + 'Z';
    const date = new Date(isoString);
    return isNaN(date.getTime()) ? new Date(dateStr) : date;
  };

  const loadProducts = useCallback(() => {
    try {
      const rows = db.getAllSync<Product>(
        'SELECT * FROM products ORDER BY name ASC'
      );
      setProducts(rows);
    } catch (error) {
      console.error('Gagal memuat barang kasir:', error);
    }
  }, []);

  const loadTodayStats = useCallback(() => {
    try {
      const rows = db.getAllSync<{ total_amount: number; created_at: string }>(
        'SELECT total_amount, created_at FROM transactions ORDER BY id DESC'
      );
      const now = new Date();
      const todayRows = rows.filter((r) => {
        const d = parseTrxDate(r.created_at);
        return (
          d.getFullYear() === now.getFullYear() &&
          d.getMonth() === now.getMonth() &&
          d.getDate() === now.getDate()
        );
      });
      setTodayStats({
        count: todayRows.length,
        revenue: todayRows.reduce((sum, r) => sum + r.total_amount, 0),
      });
    } catch (error) {
      console.error('Gagal memuat statistik kasir hari ini:', error);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadProducts();
      loadTodayStats();
    }, [loadProducts, loadTodayStats])
  );

  // Filter gabungan Nama / Kode dan Kategori
  const filteredProducts = products.filter((item) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch = item.name.toLowerCase().includes(q) || item.code.toLowerCase().includes(q);
    const matchesCategory =
      selectedCategory === 'Semua' || (item.category || 'Umum') === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  const getItemQtyInCart = (productId: number) => {
    const found = cart.find((item) => item.product.id === productId);
    return found ? found.qty : 0;
  };

  const addToCart = (product: Product) => {
    if (product.stock !== -1 && product.stock <= 0) {
      setNoticeModal({
        visible: true,
        type: 'warning',
        title: 'Stok Habis',
        subtitle: 'Barang Tidak Tersedia',
        message: `Produk "${product.name}" sedang kosong/habis. Silakan lakukan restock di menu Inventaris.`,
        actionText: 'Tutup',
      });
      return;
    }

    const existing = cart.find((item) => item.product.id === product.id);
    if (product.stock !== -1 && existing && existing.qty >= product.stock) {
      setNoticeModal({
        visible: true,
        type: 'warning',
        title: 'Stok Maksimal',
        subtitle: 'Batas Stok Tercapai',
        message: `Stok "${product.name}" hanya tersisa ${product.stock} unit. Jumlah di keranjang tidak dapat melebihi stok yang ada.`,
        actionText: 'Mengerti',
      });
      return;
    }

    setCart((prevCart) => {
      const found = prevCart.find((item) => item.product.id === product.id);
      if (found) {
        return prevCart.map((item) =>
          item.product.id === product.id ? { ...item, qty: item.qty + 1 } : item
        );
      } else {
        return [...prevCart, { product, qty: 1 }];
      }
    });
  };

  const removeFromCart = (productId: number) => {
    setCart((prevCart) => {
      return prevCart
        .map((item) => {
          if (item.product.id === productId) {
            return { ...item, qty: item.qty - 1 };
          }
          return item;
        })
        .filter((item) => item.qty > 0);
    });
  };

  const handleClearCart = () => {
    setConfirmModal({
      visible: true,
      title: 'Kosongkan Keranjang?',
      subtitle: 'Konfirmasi Pembatalan Belanja',
      message: 'Apakah Anda yakin ingin membatalkan dan menghapus seluruh daftar belanjaan di keranjang?',
      confirmText: 'Ya, Kosongkan 🗑️',
      cancelText: 'Kembali',
      onConfirm: () => {
        setCart([]);
        setConfirmModal((prev) => ({ ...prev, visible: false }));
      },
    });
  };

  const updateCustomQty = (product: Product, rawValue: string) => {
    if (rawValue === '') {
      setCart((prevCart) =>
        prevCart.map((item) =>
          item.product.id === product.id ? { ...item, qty: 0 } : item
        )
      );
      return;
    }

    const parsed = parseInt(rawValue.replace(/[^0-9]/g, ''), 10);
    if (isNaN(parsed) || parsed <= 0) {
      setCart((prevCart) => prevCart.filter((item) => item.product.id !== product.id));
      return;
    }

    if (product.stock !== -1 && parsed > product.stock) {
      setNoticeModal({
        visible: true,
        type: 'warning',
        title: 'Stok Kurang',
        subtitle: 'Batas Maksimum Barang',
        message: `Maksimal stok tersedia untuk "${product.name}" hanya ${product.stock} unit.`,
        actionText: 'Sesuaikan',
      });
      setCart((prevCart) =>
        prevCart.map((item) =>
          item.product.id === product.id ? { ...item, qty: product.stock } : item
        )
      );
      return;
    }

    setCart((prevCart) => {
      const existing = prevCart.find((item) => item.product.id === product.id);
      if (existing) {
        return prevCart.map((item) =>
          item.product.id === product.id ? { ...item, qty: parsed } : item
        );
      } else {
        return [...prevCart, { product, qty: parsed }];
      }
    });
  };

  const handleQtyBlur = (productId: number) => {
    setCart((prevCart) =>
      prevCart.filter((item) => item.product.id !== productId || item.qty > 0)
    );
  };

  const activeCart = cart.filter((item) => item.qty > 0);
  const subtotalAmount = activeCart.reduce((sum, item) => sum + item.product.price * item.qty, 0);
  const totalItems = activeCart.reduce((sum, item) => sum + item.qty, 0);

  // Perhitungan Diskon
  const parsedDiscount = parseInt(discount.replace(/[^0-9]/g, '') || '0', 10) || 0;
  const finalTotalAmount = Math.max(0, subtotalAmount - parsedDiscount);
  const cleanPaidAmount = parseInt(paidAmount.replace(/[^0-9]/g, '') || '0', 10);

  // Hitung Total Modal & Laba Bersih
  const totalCost = activeCart.reduce(
    (sum, item) => sum + (item.product.cost_price || 0) * item.qty,
    0
  );
  const profit = finalTotalAmount - totalCost;

  const sendReceiptToWhatsApp = (
    phone: string,
    invoice: string,
    items: CartItem[],
    subtotal: number,
    disc: number,
    finalTotal: number,
    paid: number,
    change: number,
    method: string
  ) => {
    let msg = `🧾 *STRUK BELANJA WARUNG*\n`;
    msg += `No. Nota: ${invoice}\n`;
    msg += `Metode  : *${method}*\n`;
    msg += `--------------------------------\n`;

    items.forEach((item) => {
      msg += `• ${item.product.name} x${item.qty} = Rp ${(item.product.price * item.qty).toLocaleString('id-ID')}\n`;
    });

    msg += `--------------------------------\n`;
    if (disc > 0) {
      msg += `Subtotal  : Rp ${subtotal.toLocaleString('id-ID')}\n`;
      msg += `Diskon    : -Rp ${disc.toLocaleString('id-ID')}\n`;
    }
    msg += `*Total Bayar : Rp ${finalTotal.toLocaleString('id-ID')}*\n`;
    msg += `Bayar : Rp ${paid.toLocaleString('id-ID')}\n`;
    msg += `Kembalian : Rp ${change.toLocaleString('id-ID')}\n`;
    msg += `--------------------------------\n`;
    msg += `_Terima kasih telah berbelanja di Warung Kami!_ 🙏`;

    let cleanPhone = phone.replace(/[^0-9]/g, '');
    if (cleanPhone.startsWith('0')) {
      cleanPhone = '62' + cleanPhone.slice(1);
    }

    const url = cleanPhone.length > 5
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`
      : `whatsapp://send?text=${encodeURIComponent(msg)}`;

    Linking.openURL(url).catch(() => {
      setNoticeModal({
        visible: true,
        type: 'warning',
        title: 'Gagal Membuka WhatsApp',
        message: 'Pastikan aplikasi WhatsApp sudah terpasang dan aktif di HP Anda.',
        actionText: 'Tutup',
      });
    });
  };

  const handleCheckout = () => {
    const isQris = paymentMethod === 'QRIS';
    const cash = isQris ? finalTotalAmount : cleanPaidAmount;

    if (!isQris && (cleanPaidAmount === 0 || cleanPaidAmount < finalTotalAmount)) {
      setNoticeModal({
        visible: true,
        type: 'warning',
        title: 'Uang Kurang',
        subtitle: 'Periksa Nominal Pembayaran',
        message: 'Nominal uang pembayaran kurang dari total belanja pelanggan!',
        details: [
          { label: 'Total Belanja', value: `Rp ${finalTotalAmount.toLocaleString('id-ID')}` },
          { label: 'Uang Diterima', value: `Rp ${cleanPaidAmount.toLocaleString('id-ID')}`, color: '#ea580c' },
          { label: 'Kekurangan', value: `- Rp ${(finalTotalAmount - cleanPaidAmount).toLocaleString('id-ID')}`, color: '#e11d48' },
        ],
        actionText: 'Sesuaikan Uang',
      });
      return;
    }

    const changeAmount = isQris ? 0 : cash - finalTotalAmount;
    // eslint-disable-next-line react-hooks/purity
    const invoiceNumber = `INV-${Date.now()}`;
    const itemsPurchased = [...activeCart];

    try {
      db.withTransactionSync(() => {
        const res = db.runSync(
          'INSERT INTO transactions (invoice_number, total_amount, paid_amount, change_amount, payment_method, discount_amount, total_cost, profit) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [invoiceNumber, finalTotalAmount, cash, changeAmount, paymentMethod, parsedDiscount, totalCost, profit]
        );

        const transactionId = res.lastInsertRowId;

        for (const item of activeCart) {
          const subtotal = item.product.price * item.qty;
          const itemCost = item.product.cost_price || 0;

          db.runSync(
            'INSERT INTO transaction_items (transaction_id, product_id, product_name, cost_price, price, qty, subtotal) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [transactionId, item.product.id, item.product.name, itemCost, item.product.price, item.qty, subtotal]
          );

          if (item.product.stock !== -1) {
            db.runSync(
              'UPDATE products SET stock = stock - ? WHERE id = ?',
              [item.qty, item.product.id]
            );
          }
        }
      });

      // Simpan data transaksi terakhir untuk Modal Sukses
      setLastTransaction({
        invoice: invoiceNumber,
        items: itemsPurchased,
        subtotal: subtotalAmount,
        discount: parsedDiscount,
        total: finalTotalAmount,
        paid: cash,
        change: changeAmount,
        method: paymentMethod,
        phone: customerPhone,
      });

      // Reset form belanja kasir
      setCart([]);
      setPaidAmount('');
      setDiscount('');
      setCustomerPhone('');
      setModalVisible(false);
      loadProducts();
      loadTodayStats();

      // Buka Modal Sukses Transaksi Modern
      setSuccessModalVisible(true);

      // Sinkronisasi background ke Supabase Cloud jika online
      uploadTransactionsToCloud().catch((e) => console.log('Silent cloud sync offline:', e.message));
    } catch (error) {
      console.error('Gagal memproses transaksi:', error);
      setNoticeModal({
        visible: true,
        type: 'error',
        title: 'Transaksi Gagal',
        subtitle: 'Terjadi Kesalahan Sistem',
        message: 'Gagal memproses dan menyimpan transaksi ke database lokal.',
        actionText: 'Tutup',
      });
    }
  };

  const getCategoryMeta = (cat?: string) => {
    switch (cat) {
      case 'Makanan':
        return { icon: '🍛', bg: '#ffedd5', color: '#c2410c' };
      case 'Minuman':
        return { icon: '☕', bg: '#e0f2fe', color: '#0369a1' };
      case 'Sembako':
        return { icon: '🌾', bg: '#dcfce7', color: '#15803d' };
      case 'Snack':
        return { icon: '🍿', bg: '#fef3c7', color: '#b45309' };
      case 'Rokok':
        return { icon: '🚬', bg: '#f1f5f9', color: '#475569' };
      case 'Kebutuhan Rumah':
        return { icon: '🧼', bg: '#ede9fe', color: '#6d28d9' };
      case 'Lainnya':
        return { icon: '🏷️', bg: '#f1f5f9', color: '#64748b' };
      default:
        return { icon: '📦', bg: '#f8fafc', color: '#475569' };
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.container}
    >
      {/* HEADER KASIR & RINGKASAN HARI INI */}
      <View style={styles.headerBox}>
        <View>
          <Text style={styles.title}>🛒 Mesin Kasir</Text>
          <Text style={styles.headerSubtitle}>Pilih barang untuk transaksi cepat</Text>
        </View>

        {/* BADGE MINI PENJUALAN HARI INI */}
        <View style={styles.todayBadge}>
          <Text style={styles.todayBadgeLabel}>Hari Ini:</Text>
          <Text style={styles.todayBadgeValue}>
            {todayStats.count} Nota • Rp {todayStats.revenue.toLocaleString('id-ID')}
          </Text>
        </View>
      </View>

      {/* SEARCH BAR */}
      <View style={styles.searchContainer}>
        <TextInput
          placeholder="🔍 Cari nama atau kode barang..."
          placeholderTextColor="#94a3b8"
          value={searchQuery}
          onChangeText={setSearchQuery}
          style={styles.searchInput}
          clearButtonMode="while-editing"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')} style={styles.clearBtn}>
            <Text style={styles.clearBtnText}>✕</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* PILIHAN KATEGORI HORIZONTAL */}
      <View style={{ marginBottom: 10 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {CATEGORIES.map((cat) => (
              <TouchableOpacity
                key={cat}
                style={[
                  styles.categoryChip,
                  selectedCategory === cat && styles.categoryChipActive,
                ]}
                onPress={() => setSelectedCategory(cat)}
              >
                <Text
                  style={[
                    styles.categoryChipText,
                    selectedCategory === cat && styles.categoryChipTextActive,
                  ]}
                >
                  {cat}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>
      </View>

      {/* LIST BARANG */}
      <FlatList
        data={filteredProducts}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={{ paddingBottom: 110 }}
        renderItem={({ item }) => {
          const qtyInCart = getItemQtyInCart(item.id);
          const meta = getCategoryMeta(item.category);

          return (
            <View style={styles.listItem}>
              <View style={[styles.categoryAvatar, { backgroundColor: meta.bg }]}>
                <Text style={styles.categoryAvatarIcon}>{meta.icon}</Text>
              </View>

              <View style={{ flex: 1, marginRight: 8 }}>
                <View style={styles.nameRow}>
                  <Text style={styles.itemName} numberOfLines={1}>{item.name}</Text>
                </View>

                <View style={styles.detailRow}>
                  <Text style={styles.itemPrice}>
                    Rp {item.price.toLocaleString('id-ID')}
                  </Text>
                  
                  {item.stock === -1 ? (
                    <View style={[styles.stockPill, { backgroundColor: '#fef3c7' }]}>
                      <Text style={[styles.stockPillText, { color: '#b45309' }]}>🍽️ Menu</Text>
                    </View>
                  ) : item.stock === 0 ? (
                    <View style={[styles.stockPill, { backgroundColor: '#fee2e2' }]}>
                      <Text style={[styles.stockPillText, { color: '#dc2626' }]}>🔴 Habis (0)</Text>
                    </View>
                  ) : item.stock <= 5 ? (
                    <View style={[styles.stockPill, { backgroundColor: '#ffedd5' }]}>
                      <Text style={[styles.stockPillText, { color: '#ea580c' }]}>⚠️ Sisa {item.stock}</Text>
                    </View>
                  ) : (
                    <View style={styles.stockPill}>
                      <Text style={styles.stockPillText}>Stok: {item.stock}</Text>
                    </View>
                  )}
                </View>
              </View>

              {item.stock === 0 ? (
                <TouchableOpacity
                  style={[styles.addBtn, { backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#cbd5e1' }]}
                  onPress={() => addToCart(item)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.addBtnText, { color: '#94a3b8' }]}>Habis</Text>
                </TouchableOpacity>
              ) : qtyInCart === 0 ? (
                <TouchableOpacity
                  style={styles.addBtn}
                  onPress={() => addToCart(item)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.addBtnText}>+ Beli</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.qtyBox}>
                  <TouchableOpacity
                    style={styles.qtyActionBtn}
                    onPress={() => removeFromCart(item.id)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.qtyActionText}>-</Text>
                  </TouchableOpacity>

                  <TextInput
                    style={styles.qtyInput}
                    value={qtyInCart === 0 ? '' : qtyInCart.toString()}
                    onChangeText={(val) => updateCustomQty(item, val)}
                    onBlur={() => handleQtyBlur(item.id)}
                    keyboardType="number-pad"
                    selectTextOnFocus
                    maxLength={4}
                  />

                  <TouchableOpacity
                    style={styles.qtyActionBtn}
                    onPress={() => addToCart(item)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.qtyActionText}>+</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        }}
        ListEmptyComponent={
          products.length === 0 ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Text style={{ fontSize: 36 }}>🛒</Text>
              </View>
              <Text style={styles.emptyTitle}>Belum Ada Barang di Kasir</Text>
              <Text style={styles.emptySubtitle}>
                Daftarkan barang dagangan Anda terlebih dahulu di tab Inventaris agar bisa melakukan transaksi kasir.
              </Text>
            </View>
          ) : (
            <View style={styles.emptyContainer}>
              <View style={[styles.emptyIconCircle, { backgroundColor: '#f1f5f9', borderColor: '#e2e8f0' }]}>
                <Text style={{ fontSize: 32 }}>🔍</Text>
              </View>
              <Text style={styles.emptyTitle}>Barang Tidak Ditemukan</Text>
              <Text style={styles.emptySubtitle}>
                Tidak ada produk dengan kata kunci &quot;{searchQuery}&quot; pada kategori {selectedCategory}.
              </Text>
              <TouchableOpacity
                style={styles.emptyResetBtn}
                onPress={() => {
                  setSearchQuery('');
                  setSelectedCategory('Semua');
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.emptyResetBtnText}>🔄 Tampilkan Semua Barang</Text>
              </TouchableOpacity>
            </View>
          )
        }
      />

      {/* FLOATING CART BAR (DENGAN TOMBOL BUKA RINCIAN & KOSONGKAN KERANJANG) */}
      {activeCart.length > 0 && (
        <View style={styles.floatingCart}>
          <TouchableOpacity
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}
            onPress={() => setCartDrawerVisible(true)}
            activeOpacity={0.7}
          >
            <View style={styles.cartIconBadgeContainer}>
              <Text style={{ fontSize: 22 }}>🛍️</Text>
              <View style={styles.cartCountBadge}>
                <Text style={styles.cartCountBadgeText}>{totalItems}</Text>
              </View>
            </View>
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text style={styles.floatingCartItems}>{totalItems} Item Dipilih</Text>
                <Text style={styles.floatingCartDetailHint}>▲ Rincian</Text>
              </View>
              <Text style={styles.floatingCartTotal}>
                Rp {subtotalAmount.toLocaleString('id-ID')}
              </Text>
            </View>
          </TouchableOpacity>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {/* TOMBOL KOSONGKAN KERANJANG */}
            <TouchableOpacity
              style={styles.clearCartBtn}
              onPress={handleClearCart}
              activeOpacity={0.7}
            >
              <Text style={styles.clearCartBtnText}>🗑️</Text>
            </TouchableOpacity>

            {/* TOMBOL BAYAR */}
            <TouchableOpacity
              style={styles.checkoutBtn}
              onPress={() => setModalVisible(true)}
              activeOpacity={0.8}
            >
              <Text style={styles.checkoutBtnText}>Bayar ➔</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* MODAL LEMBAR RINCIAN KERANJANG (CART SHEET DRAWER) */}
      <Modal visible={cartDrawerVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.bottomSheetContent, { maxHeight: '85%' }]}>
            <View style={styles.dragHandle} />

            <View style={styles.modalHeaderRow}>
              <View>
                <Text style={styles.modalTitle}>🛍️ Rincian Keranjang</Text>
                <Text style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                  {totalItems} barang dipilih • Subtotal: Rp {subtotalAmount.toLocaleString('id-ID')}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setCartDrawerVisible(false)}
                style={styles.modalCloseBtn}
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            {activeCart.length === 0 ? (
              <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                <Text style={{ fontSize: 36, marginBottom: 8 }}>🛒</Text>
                <Text style={{ fontSize: 16, fontWeight: 'bold', color: '#0f172a' }}>Keranjang Kosong</Text>
                <Text style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>Semua barang telah dihapus dari keranjang.</Text>
              </View>
            ) : (
              <>
                <FlatList
                  data={activeCart}
                  keyExtractor={(item) => item.product.id.toString()}
                  style={{ maxHeight: 320, marginVertical: 8 }}
                  showsVerticalScrollIndicator={false}
                  renderItem={({ item }) => {
                    const itemTotal = item.product.price * item.qty;
                    return (
                      <View style={styles.drawerItemRow}>
                        <View style={styles.drawerItemAvatar}>
                          <Text style={{ fontSize: 20 }}>
                            {item.product.category === 'Makanan' ? '🍛' :
                             item.product.category === 'Minuman' ? '☕' :
                             item.product.category === 'Sembako' ? '🌾' :
                             item.product.category === 'Snack' ? '🍿' :
                             item.product.category === 'Rokok' ? '🚬' :
                             item.product.category === 'Kebutuhan Rumah' ? '🧼' : '🏷️'}
                          </Text>
                        </View>

                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={styles.drawerItemName} numberOfLines={1}>{item.product.name}</Text>
                          <Text style={styles.drawerItemPrice}>
                            Rp {item.product.price.toLocaleString('id-ID')} / pcs
                          </Text>
                          <Text style={styles.drawerItemSubtotal}>
                            Total: Rp {itemTotal.toLocaleString('id-ID')}
                          </Text>
                        </View>

                        {/* STEPPER DALAM DRAWER */}
                        <View style={styles.drawerStepperBox}>
                          <TouchableOpacity
                            style={styles.drawerStepperBtn}
                            onPress={() => removeFromCart(item.product.id)}
                            activeOpacity={0.7}
                          >
                            <Text style={styles.drawerStepperBtnText}>-</Text>
                          </TouchableOpacity>

                          <TextInput
                            value={item.qty.toString()}
                            onChangeText={(val) => updateCustomQty(item.product, val)}
                            onBlur={() => handleQtyBlur(item.product.id)}
                            keyboardType="numeric"
                            style={styles.drawerStepperInput}
                          />

                          <TouchableOpacity
                            style={styles.drawerStepperBtn}
                            onPress={() => addToCart(item.product)}
                            activeOpacity={0.7}
                          >
                            <Text style={styles.drawerStepperBtnText}>+</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  }}
                />

                <View style={styles.divider} />

                {/* RINGKASAN & AKSI DI BAWAH DRAWER */}
                <View style={styles.drawerSummaryRow}>
                  <Text style={styles.drawerSummaryLabel}>Total Tagihan:</Text>
                  <Text style={styles.drawerSummaryTotal}>
                    Rp {subtotalAmount.toLocaleString('id-ID')}
                  </Text>
                </View>

                <View style={styles.drawerActionRow}>
                  <TouchableOpacity
                    style={styles.drawerClearBtn}
                    onPress={() => {
                      setCartDrawerVisible(false);
                      setTimeout(handleClearCart, 200);
                    }}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.drawerClearBtnText}>🗑️ Kosongkan</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.drawerPayBtn}
                    onPress={() => {
                      setCartDrawerVisible(false);
                      setTimeout(() => setModalVisible(true), 200);
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.drawerPayBtnText}>Lanjut ke Pembayaran ➔</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* MODAL PEMBAYARAN (GAYA BOTTOM SHEET MODERN) */}
      <Modal visible={modalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.bottomSheetContent}>
            <View style={styles.dragHandle} />

            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>🧾 Rincian Pembayaran</Text>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                style={styles.modalCloseBtn}
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.billCard}>
                <View style={styles.billRow}>
                  <Text style={styles.billLabel}>Subtotal Belanja ({totalItems} item):</Text>
                  <Text style={styles.billVal}>Rp {subtotalAmount.toLocaleString('id-ID')}</Text>
                </View>

                {parsedDiscount > 0 && (
                  <View style={styles.billRow}>
                    <Text style={[styles.billLabel, { color: '#ea580c', fontWeight: 'bold' }]}>
                      🏷️ Potongan Diskon:
                    </Text>
                    <Text style={[styles.billVal, { color: '#ea580c', fontWeight: 'bold' }]}>
                      -Rp {parsedDiscount.toLocaleString('id-ID')}
                    </Text>
                  </View>
                )}

                <View style={[styles.billRow, styles.billRowTotal]}>
                  <Text style={styles.billLabelTotal}>Total Bayar:</Text>
                  <Text style={styles.billValTotal}>Rp {finalTotalAmount.toLocaleString('id-ID')}</Text>
                </View>
              </View>

              <Text style={styles.sectionLabel}>Diskon / Potongan Harga:</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                <View style={[styles.currencyInputRow, { flex: 1, marginBottom: 0 }]}>
                  <View style={styles.currencyPrefixBadge}>
                    <Text style={styles.currencyPrefixText}>Rp</Text>
                  </View>
                  <TextInput
                    placeholder="0 (misal: 2.000)"
                    placeholderTextColor="#94a3b8"
                    value={discount}
                    onChangeText={(val) => setDiscount(formatRupiahInput(val))}
                    keyboardType="numeric"
                    style={styles.currencyInput}
                  />
                </View>
                {parsedDiscount > 0 && (
                  <TouchableOpacity
                    style={styles.resetDiscountBtn}
                    onPress={() => setDiscount('')}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.resetDiscountText}>✕ Hapus</Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.quickDiscountRow}>
                <TouchableOpacity style={styles.quickDiscChip} onPress={() => setDiscount(formatRupiahInput('1000'))} activeOpacity={0.7}>
                  <Text style={styles.quickDiscText}>-1.000</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.quickDiscChip} onPress={() => setDiscount(formatRupiahInput('2000'))} activeOpacity={0.7}>
                  <Text style={styles.quickDiscText}>-2.000</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.quickDiscChip} onPress={() => setDiscount(formatRupiahInput('5000'))} activeOpacity={0.7}>
                  <Text style={styles.quickDiscText}>-5.000</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.quickDiscChip} onPress={() => setDiscount(formatRupiahInput('10000'))} activeOpacity={0.7}>
                  <Text style={styles.quickDiscText}>-10.000</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.sectionLabel}>Metode Pembayaran:</Text>
              <View style={styles.methodRow}>
                <TouchableOpacity
                  style={[styles.methodBtn, paymentMethod === 'TUNAI' && styles.methodBtnActive]}
                  onPress={() => setPaymentMethod('TUNAI')}
                  activeOpacity={0.7}
                >
                  <Text style={{ fontSize: 16 }}>💵</Text>
                  <Text style={[styles.methodText, paymentMethod === 'TUNAI' && styles.methodTextActive]}>
                    Tunai
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.methodBtn, paymentMethod === 'QRIS' && styles.methodBtnActive]}
                  onPress={() => setPaymentMethod('QRIS')}
                  activeOpacity={0.7}
                >
                  <Text style={{ fontSize: 16 }}>📱</Text>
                  <Text style={[styles.methodText, paymentMethod === 'QRIS' && styles.methodTextActive]}>
                    QRIS
                  </Text>
                </TouchableOpacity>
              </View>

              {paymentMethod === 'TUNAI' ? (
                <>
                  <Text style={styles.sectionLabel}>Uang Diterima dari Pembeli:</Text>
                  <View style={styles.currencyInputRow}>
                    <View style={[styles.currencyPrefixBadge, { backgroundColor: '#dcfce7', borderRightColor: '#bbf7d0' }]}>
                      <Text style={[styles.currencyPrefixText, { color: '#15803d', fontWeight: 'bold' }]}>Rp</Text>
                    </View>
                    <TextInput
                      placeholder="0"
                      placeholderTextColor="#94a3b8"
                      value={paidAmount}
                      onChangeText={(val) => setPaidAmount(formatRupiahInput(val))}
                      keyboardType="numeric"
                      style={[styles.currencyInput, { fontSize: 18, fontWeight: 'bold', color: '#0f172a' }]}
                    />
                  </View>

                  <View style={styles.quickCashRow}>
                    <TouchableOpacity
                      style={[styles.quickCashBtn, { backgroundColor: '#e0f2fe', borderColor: '#bae6fd' }]}
                      onPress={() => setPaidAmount(formatRupiahInput(finalTotalAmount.toString()))}
                      activeOpacity={0.7}
                    >
                      <Text style={[styles.quickCashText, { color: '#0369a1' }]}>⚡ Uang Pas</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.quickCashBtn}
                      onPress={() => setPaidAmount(formatRupiahInput('50000'))}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.quickCashText}>Rp 50.000</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.quickCashBtn}
                      onPress={() => setPaidAmount(formatRupiahInput('100000'))}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.quickCashText}>Rp 100.000</Text>
                    </TouchableOpacity>
                  </View>

                  {paidAmount !== '' && cleanPaidAmount < finalTotalAmount && (
                    <Text style={styles.cashShortageText}>
                      ⚠️ Masih kurang Rp {(finalTotalAmount - cleanPaidAmount).toLocaleString('id-ID')}
                    </Text>
                  )}

                  {cleanPaidAmount >= finalTotalAmount && paidAmount !== '' && (
                    <View style={styles.changeBox}>
                      <View>
                        <Text style={styles.changeLabel}>Kembalian Pembeli:</Text>
                        <Text style={styles.changeSub}>Pastikan nominal uang pas</Text>
                      </View>
                      <Text style={styles.changeValue}>
                        Rp {(cleanPaidAmount - finalTotalAmount).toLocaleString('id-ID')}
                      </Text>
                    </View>
                  )}
                </>
              ) : (
                <View style={styles.qrisNotice}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={{ fontSize: 16 }}>✅</Text>
                    <Text style={styles.qrisNoticeTitle}>Pembayaran via QRIS Berhasil</Text>
                  </View>
                  <Text style={styles.qrisNoticeDesc}>
                    Total tagihan pas Rp {finalTotalAmount.toLocaleString('id-ID')} (Lunas otomatis tanpa kembalian).
                  </Text>
                </View>
              )}

              <Text style={styles.sectionLabel}>No. WhatsApp Pelanggan (Struk Digital):</Text>
              <TextInput
                placeholder="Contoh: 08123456789 (opsional)"
                placeholderTextColor="#94a3b8"
                value={customerPhone}
                onChangeText={setCustomerPhone}
                keyboardType="phone-pad"
                style={styles.modalInput}
              />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setModalVisible(false)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.cancelBtnText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.confirmBtn}
                  onPress={handleCheckout}
                  activeOpacity={0.8}
                >
                  <Text style={styles.confirmBtnText}>Selesaikan Transaksi ✓</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL SUKSES PEMBAYARAN (DESAIN STRUK MODERN) */}
      <Modal visible={successModalVisible} transparent animationType="fade">
        <View style={styles.successModalOverlay}>
          <View style={styles.successModalContent}>
            <View style={styles.successIconCircle}>
              <Text style={{ fontSize: 36 }}>✅</Text>
            </View>

            <Text style={styles.successTitle}>Transaksi Berhasil!</Text>
            <Text style={styles.successInvoice}>
              {lastTransaction?.invoice} • {lastTransaction?.method}
            </Text>

            <View style={styles.divider} />

            {/* KOTAK KEMBALIAN BESAR & KONTRAS */}
            <View style={styles.successChangeBox}>
              <Text style={styles.successChangeLabel}>Uang Kembalian:</Text>
              <Text style={styles.successChangeValue}>
                Rp {(lastTransaction?.change || 0).toLocaleString('id-ID')}
              </Text>
            </View>

            {/* RINCIAN SINGKAT TRANSAKSI */}
            <View style={styles.successDetailBox}>
              <View style={styles.successDetailRow}>
                <Text style={styles.successDetailText}>Total Belanja:</Text>
                <Text style={styles.successDetailBold}>
                  Rp {(lastTransaction?.total || 0).toLocaleString('id-ID')}
                </Text>
              </View>
              {(lastTransaction?.discount || 0) > 0 && (
                <View style={styles.successDetailRow}>
                  <Text style={[styles.successDetailText, { color: '#ea580c' }]}>Diskon Terpotong:</Text>
                  <Text style={[styles.successDetailBold, { color: '#ea580c' }]}>
                    -Rp {(lastTransaction?.discount || 0).toLocaleString('id-ID')}
                  </Text>
                </View>
              )}
              <View style={styles.successDetailRow}>
                <Text style={styles.successDetailText}>Uang Diterima:</Text>
                <Text style={styles.successDetailBold}>
                  Rp {(lastTransaction?.paid || 0).toLocaleString('id-ID')}
                </Text>
              </View>
            </View>

            {/* TOMBOL AKSI */}
            <TouchableOpacity
              style={styles.successWaBtn}
              onPress={() => {
                if (lastTransaction) {
                  sendReceiptToWhatsApp(
                    lastTransaction.phone,
                    lastTransaction.invoice,
                    lastTransaction.items,
                    lastTransaction.subtotal,
                    lastTransaction.discount,
                    lastTransaction.total,
                    lastTransaction.paid,
                    lastTransaction.change,
                    lastTransaction.method
                  );
                }
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.successWaBtnText}>📲 Kirim Struk ke WhatsApp</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.newTrxBtn}
              onPress={() => setSuccessModalVisible(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.newTrxBtnText}>Transaksi Baru ➔</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* CUSTOM MODAL KONFIRMASI (KOSONGKAN KERANJANG) */}
      <Modal visible={confirmModal.visible} transparent animationType="fade">
        <View style={styles.modalCenterOverlay}>
          <View style={styles.noticeCard}>
            <View style={[styles.noticeIconCircle, { backgroundColor: '#ffe4e6', borderColor: '#fecdd3' }]}>
              <Text style={{ fontSize: 32 }}>🗑️</Text>
            </View>

            <Text style={styles.noticeTitle}>{confirmModal.title}</Text>
            {confirmModal.subtitle ? (
              <Text style={styles.noticeSubtitle}>{confirmModal.subtitle}</Text>
            ) : null}
            <Text style={styles.noticeMessage}>{confirmModal.message}</Text>

            <View style={styles.confirmActionsRow}>
              <TouchableOpacity
                style={styles.confirmCancelBtn}
                onPress={() => setConfirmModal((prev) => ({ ...prev, visible: false }))}
                activeOpacity={0.7}
              >
                <Text style={styles.confirmCancelText}>{confirmModal.cancelText || 'Batal'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.confirmSubmitBtn}
                onPress={confirmModal.onConfirm}
                activeOpacity={0.8}
              >
                <Text style={styles.confirmSubmitText}>{confirmModal.confirmText || 'Ya, Lanjutkan'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* CUSTOM MODAL NOTICE & VALIDASI FINTECH (STOK, UANG KURANG, ERROR, INFO) */}
      <Modal visible={noticeModal.visible} transparent animationType="fade">
        <View style={styles.modalCenterOverlay}>
          <View style={styles.noticeCard}>
            <View
              style={[
                styles.noticeIconCircle,
                noticeModal.type === 'success' && { backgroundColor: '#dcfce7', borderColor: '#bbf7d0' },
                noticeModal.type === 'warning' && { backgroundColor: '#fff7ed', borderColor: '#fed7aa' },
                noticeModal.type === 'info' && { backgroundColor: '#eff6ff', borderColor: '#bfdbfe' },
                noticeModal.type === 'error' && { backgroundColor: '#ffe4e6', borderColor: '#fecdd3' },
              ]}
            >
              <Text style={{ fontSize: 30 }}>
                {noticeModal.type === 'success' ? '✅' :
                 noticeModal.type === 'warning' ? '⚠️' :
                 noticeModal.type === 'info' ? 'ℹ️' : '❌'}
              </Text>
            </View>

            <Text style={styles.noticeTitle}>{noticeModal.title}</Text>
            {noticeModal.subtitle ? (
              <Text style={styles.noticeSubtitle}>{noticeModal.subtitle}</Text>
            ) : null}

            {noticeModal.message ? (
              <Text style={styles.noticeMessage}>{noticeModal.message}</Text>
            ) : null}

            {/* RINCIAN MODAL JIKA ADA */}
            {noticeModal.details && noticeModal.details.length > 0 ? (
              <View style={styles.noticeDetailCard}>
                {noticeModal.details.map((d, idx) => (
                  <View key={idx} style={styles.noticeDetailRow}>
                    <Text style={styles.noticeDetailLabel}>{d.label}:</Text>
                    <Text
                      style={[
                        styles.noticeDetailValue,
                        d.color ? { color: d.color, fontWeight: 'bold' } : {},
                      ]}
                    >
                      {d.value}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            <TouchableOpacity
              style={[
                styles.btnNoticeAction,
                noticeModal.type === 'warning' && { backgroundColor: '#ea580c' },
                noticeModal.type === 'error' && { backgroundColor: '#e11d48' },
                noticeModal.type === 'info' && { backgroundColor: '#0284c7' },
              ]}
              onPress={() => {
                const action = noticeModal.onAction;
                setNoticeModal((prev) => ({ ...prev, visible: false }));
                if (action) action();
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.btnNoticeActionText}>
                {noticeModal.actionText || 'Mengerti ✓'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#f8fafc', paddingTop: 48 },
  
  // Header
  headerBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  title: { fontSize: 22, fontWeight: 'bold', color: '#0f172a' },
  headerSubtitle: { fontSize: 11, color: '#64748b', marginTop: 1 },
  
  todayBadge: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 12,
    paddingVertical: 5,
    paddingHorizontal: 10,
    alignItems: 'flex-end',
  },
  todayBadgeLabel: { fontSize: 10, color: '#1e40af', fontWeight: 'bold' },
  todayBadgeValue: { fontSize: 11, color: '#1d4ed8', fontWeight: 'bold' },

  // Search Bar
  searchContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#ffffff', borderRadius: 12, borderWidth: 1, borderColor: '#e2e8f0', paddingHorizontal: 12, marginBottom: 8, elevation: 1 },
  searchInput: { flex: 1, height: 44, fontSize: 14, color: '#0f172a' },
  clearBtn: { padding: 4 },
  clearBtnText: { color: '#94a3b8', fontSize: 16, fontWeight: 'bold' },

  // Chips Kategori
  categoryChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 18, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0' },
  categoryChipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  categoryChipText: { fontSize: 12, fontWeight: '600', color: '#64748b' },
  categoryChipTextActive: { color: '#ffffff', fontWeight: 'bold' },

  // Kartu Barang
  listItem: {
    backgroundColor: '#ffffff',
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#f1f5f9',
    elevation: 1,
    shadowColor: '#000000',
    shadowOpacity: 0.03,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  categoryAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  categoryAvatarIcon: { fontSize: 20 },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  itemName: { fontSize: 15, fontWeight: 'bold', color: '#1e293b' },
  detailRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4, gap: 8 },
  itemPrice: { fontSize: 14, color: '#16a34a', fontWeight: 'bold' },
  stockPill: { backgroundColor: '#f1f5f9', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  stockPillText: { fontSize: 11, fontWeight: '600', color: '#64748b' },

  // Tombol Beli & Stepper
  addBtn: {
    backgroundColor: '#2563eb',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    elevation: 1,
  },
  addBtnText: { color: '#ffffff', fontWeight: 'bold', fontSize: 13 },
  qtyBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 20,
    padding: 3,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  qtyActionBtn: {
    width: 30,
    height: 30,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 15,
    elevation: 1,
  },
  qtyActionText: { fontSize: 16, fontWeight: 'bold', color: '#0f172a' },
  qtyInput: {
    width: 36,
    height: 30,
    textAlign: 'center',
    fontWeight: 'bold',
    fontSize: 14,
    color: '#0f172a',
    padding: 0,
  },

  // Floating Cart Bar
  floatingCart: {
    position: 'absolute',
    bottom: 12,
    left: 14,
    right: 14,
    backgroundColor: '#0f172a',
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  cartIconBadgeContainer: { position: 'relative', marginRight: 4 },
  cartCountBadge: {
    position: 'absolute',
    top: -4,
    right: -6,
    backgroundColor: '#ef4444',
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  cartCountBadgeText: { color: '#ffffff', fontSize: 10, fontWeight: 'bold' },
  floatingCartItems: { color: '#94a3b8', fontSize: 11, fontWeight: '500' },
  floatingCartTotal: { color: '#38bdf8', fontSize: 17, fontWeight: 'bold' },
  
  clearCartBtn: {
    backgroundColor: '#334155',
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearCartBtnText: { fontSize: 16 },

  checkoutBtn: {
    backgroundColor: '#16a34a',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 22,
    elevation: 2,
  },
  checkoutBtnText: { color: '#ffffff', fontWeight: 'bold', fontSize: 14 },
  emptyText: { textAlign: 'center', color: '#94a3b8', marginTop: 40 },

  // Bottom Sheet Modal Pembayaran
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  bottomSheetContent: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 24,
    maxHeight: '90%',
  },
  dragHandle: {
    width: 40,
    height: 4,
    backgroundColor: '#cbd5e1',
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#0f172a' },
  modalCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: { fontSize: 13, fontWeight: 'bold', color: '#64748b' },

  billCard: {
    backgroundColor: '#f8fafc',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 10,
  },
  billRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  billLabel: { fontSize: 13, color: '#64748b' },
  billVal: { fontSize: 13, fontWeight: '600', color: '#0f172a' },
  billRowTotal: { borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8, marginTop: 4 },
  billLabelTotal: { fontSize: 15, fontWeight: 'bold', color: '#0f172a' },
  billValTotal: { fontSize: 17, fontWeight: 'bold', color: '#16a34a' },

  sectionLabel: { fontSize: 12, fontWeight: 'bold', color: '#475569', marginBottom: 4, marginTop: 6 },
  modalInput: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    padding: 10,
    fontSize: 14,
    color: '#0f172a',
    backgroundColor: '#ffffff',
    marginBottom: 8,
  },
  currencyInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    backgroundColor: '#ffffff',
    overflow: 'hidden',
    marginBottom: 8,
  },
  currencyPrefixBadge: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRightWidth: 1,
    borderRightColor: '#e2e8f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  currencyPrefixText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#475569',
  },
  currencyInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#0f172a',
    backgroundColor: '#ffffff',
  },
  cashShortageText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#dc2626',
    marginTop: -2,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  resetDiscountBtn: { backgroundColor: '#fee2e2', paddingHorizontal: 12, justifyContent: 'center', borderRadius: 10 },
  resetDiscountText: { color: '#dc2626', fontWeight: 'bold', fontSize: 11 },

  quickDiscountRow: { flexDirection: 'row', gap: 6, marginBottom: 10 },
  quickDiscChip: { backgroundColor: '#fff7ed', paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: '#ffedd5' },
  quickDiscText: { fontSize: 11, fontWeight: 'bold', color: '#ea580c' },

  methodRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  methodBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  methodBtnActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  methodText: { fontWeight: 'bold', color: '#475569', fontSize: 13 },
  methodTextActive: { color: '#ffffff' },

  quickCashRow: { flexDirection: 'row', gap: 6, marginBottom: 10 },
  quickCashBtn: {
    flex: 1,
    backgroundColor: '#f8fafc',
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  quickCashText: { fontSize: 12, fontWeight: 'bold', color: '#334155' },

  changeBox: {
    backgroundColor: '#eff6ff',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#bfdbfe',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  changeLabel: { color: '#1e40af', fontWeight: 'bold', fontSize: 13 },
  changeSub: { color: '#3b82f6', fontSize: 10, marginTop: 1 },
  changeValue: { color: '#1d4ed8', fontWeight: 'bold', fontSize: 18 },

  qrisNotice: { backgroundColor: '#f0fdf4', borderWidth: 1, borderColor: '#bbf7d0', padding: 12, borderRadius: 10, marginBottom: 10 },
  qrisNoticeTitle: { fontWeight: 'bold', color: '#15803d', fontSize: 13 },
  qrisNoticeDesc: { fontSize: 11, color: '#166534', marginTop: 2 },

  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
  cancelBtn: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10 },
  cancelBtnText: { color: '#64748b', fontWeight: 'bold', fontSize: 14 },
  confirmBtn: {
    backgroundColor: '#16a34a',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
    elevation: 2,
  },
  confirmBtnText: { color: '#ffffff', fontWeight: 'bold', fontSize: 14 },

  // Styling Modal Sukses
  successModalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 24 },
  successModalContent: { backgroundColor: '#ffffff', borderRadius: 20, padding: 24, alignItems: 'center' },
  successIconCircle: { width: 70, height: 70, borderRadius: 35, backgroundColor: '#dcfce7', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  successTitle: { fontSize: 20, fontWeight: 'bold', color: '#0f172a' },
  successInvoice: { fontSize: 12, color: '#64748b', marginTop: 2 },
  divider: { width: '100%', height: 1, backgroundColor: '#f1f5f9', marginVertical: 12 },
  
  successChangeBox: {
    width: '100%',
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 14,
    padding: 14,
    alignItems: 'center',
    marginBottom: 12,
  },
  successChangeLabel: { fontSize: 12, color: '#166534', fontWeight: '600' },
  successChangeValue: { fontSize: 26, fontWeight: 'bold', color: '#15803d', marginTop: 2 },

  successDetailBox: { width: '100%', backgroundColor: '#f8fafc', padding: 12, borderRadius: 12, marginBottom: 16 },
  successDetailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  successDetailText: { fontSize: 12, color: '#64748b' },
  successDetailBold: { fontSize: 13, fontWeight: 'bold', color: '#0f172a' },

  successWaBtn: { width: '100%', backgroundColor: '#16a34a', paddingVertical: 13, borderRadius: 12, alignItems: 'center', marginBottom: 10, elevation: 2 },
  successWaBtnText: { color: '#ffffff', fontWeight: 'bold', fontSize: 14 },
  newTrxBtn: { width: '100%', backgroundColor: '#0f172a', paddingVertical: 13, borderRadius: 12, alignItems: 'center' },
  newTrxBtnText: { color: '#ffffff', fontWeight: 'bold', fontSize: 14 },

  floatingCartDetailHint: {
    fontSize: 10,
    color: '#38bdf8',
    backgroundColor: 'rgba(56, 189, 248, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 8,
    fontWeight: 'bold',
  },

  // Empty State Kasir
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    marginTop: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#eff6ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: '#bfdbfe',
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: 'bold',
    color: '#0f172a',
    textAlign: 'center',
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    marginBottom: 16,
    paddingHorizontal: 12,
    lineHeight: 18,
  },
  emptyResetBtn: {
    backgroundColor: '#f1f5f9',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  emptyResetBtnText: {
    color: '#334155',
    fontWeight: '600',
    fontSize: 12,
  },

  // Cart Sheet Drawer Styles
  drawerItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  drawerItemAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  drawerItemName: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  drawerItemPrice: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 1,
  },
  drawerItemSubtotal: {
    fontSize: 12,
    fontWeight: '700',
    color: '#16a34a',
    marginTop: 1,
  },
  drawerStepperBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    padding: 2,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  drawerStepperBtn: {
    width: 28,
    height: 28,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    elevation: 1,
  },
  drawerStepperBtnText: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  drawerStepperInput: {
    width: 32,
    height: 28,
    textAlign: 'center',
    fontWeight: 'bold',
    fontSize: 13,
    color: '#0f172a',
    padding: 0,
  },
  drawerSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    marginBottom: 8,
  },
  drawerSummaryLabel: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#334155',
  },
  drawerSummaryTotal: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#16a34a',
  },
  drawerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  drawerClearBtn: {
    backgroundColor: '#fee2e2',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fecdd3',
  },
  drawerClearBtnText: {
    color: '#dc2626',
    fontWeight: 'bold',
    fontSize: 13,
  },
  drawerPayBtn: {
    flex: 1,
    backgroundColor: '#16a34a',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    elevation: 2,
  },
  drawerPayBtnText: {
    color: '#ffffff',
    fontWeight: 'bold',
    fontSize: 14,
  },

  // Notice & Confirm Modal Styles (Fintech Modern)
  modalCenterOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  noticeCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  noticeIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    borderWidth: 2,
  },
  noticeTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#0f172a',
    textAlign: 'center',
    marginBottom: 4,
  },
  noticeSubtitle: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    marginBottom: 8,
  },
  noticeMessage: {
    fontSize: 13,
    color: '#475569',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 16,
  },
  noticeDetailCard: {
    width: '100%',
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  noticeDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  noticeDetailLabel: {
    fontSize: 12,
    color: '#64748b',
  },
  noticeDetailValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0f172a',
  },
  btnNoticeAction: {
    width: '100%',
    backgroundColor: '#16a34a',
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  btnNoticeActionText: {
    color: '#ffffff',
    fontWeight: 'bold',
    fontSize: 14,
  },
  confirmActionsRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 4,
  },
  confirmCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  confirmCancelText: {
    color: '#475569',
    fontWeight: 'bold',
    fontSize: 13,
  },
  confirmSubmitBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: '#e11d48',
  },
  confirmSubmitText: {
    color: '#ffffff',
    fontWeight: 'bold',
    fontSize: 13,
  },
});
