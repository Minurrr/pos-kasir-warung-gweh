import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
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
import { uploadProductsToCloud } from '../utils/sync';

export const CATEGORIES = [
  'Umum',
  'Makanan',
  'Minuman',
  'Sembako',
  'Snack',
  'Rokok',
  'Kebutuhan Rumah',
  'Lainnya',
];

const formatRupiahInput = (value: string) => {
  const clean = value.replace(/[^0-9]/g, '');
  if (!clean) return '';
  const num = parseInt(clean, 10);
  return isNaN(num) ? '' : num.toLocaleString('id-ID');
};

const getCategoryEmoji = (cat?: string) => {
  switch (cat) {
    case 'Makanan': return '🍛';
    case 'Minuman': return '☕';
    case 'Sembako': return '🌾';
    case 'Snack': return '🍿';
    case 'Rokok': return '🚬';
    case 'Kebutuhan Rumah': return '🧼';
    default: return '🏷️';
  }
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

type SortOption = 'newest' | 'stock_asc' | 'name_asc' | 'price_desc' | 'price_asc';

export default function InventoryScreen() {
  const [products, setProducts] = useState<Product[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('newest');

  // Filter Stok: 'all' | 'low' | 'safe' | 'food'
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'safe' | 'food'>('all');
  const [shoppingListModalVisible, setShoppingListModalVisible] = useState(false);

  // State Modal Pop-up Tambah Barang
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Umum');
  const [costPrice, setCostPrice] = useState('');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('');
  const [isFood, setIsFood] = useState(false);

  const nameInputRef = useRef<any>(null);

  // State Modal Edit / Restock
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('Umum');
  const [editCostPrice, setEditCostPrice] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editStock, setEditStock] = useState('');

  // State Kalkulator Konversi Beli Grosir / Bungkus (Pack to Pcs)
  const [addCalcExpanded, setAddCalcExpanded] = useState(false);
  const [addPackPrice, setAddPackPrice] = useState('');
  const [addPackQty, setAddPackQty] = useState('');
  const [addPackCount, setAddPackCount] = useState('1');

  const [editCalcExpanded, setEditCalcExpanded] = useState(false);
  const [editPackPrice, setEditPackPrice] = useState('');
  const [editPackQty, setEditPackQty] = useState('');
  const [editPackCount, setEditPackCount] = useState('1');

  // State Modal Hapus Barang (Custom Fintech/Modern UI)
  const [deleteProductTarget, setDeleteProductTarget] = useState<Product | null>(null);
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [deleteSuccessModalVisible, setDeleteSuccessModalVisible] = useState(false);
  const [deletedProductName, setDeletedProductName] = useState('');

  // State Custom Feedback & Notice Modal (Pengganti Alert.alert)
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
    type: 'success',
    title: '',
    message: '',
  });

  // State Kamera Scanner & Senter
  const [permission, requestPermission] = useCameraPermissions();
  const [isScanning, setIsScanning] = useState(false);
  const [torch, setTorch] = useState(false);
  const isProcessingScan = useRef(false);

  const [scanStatus, setScanStatus] = useState<'idle' | 'searching' | 'found' | 'not_found' | 'existing'>('idle');
  const [statusMessage, setStatusMessage] = useState('');

  const loadProducts = () => {
    try {
      const allRows = db.getAllSync<Product>('SELECT * FROM products ORDER BY id DESC');
      setProducts(allRows);
    } catch (error) {
      console.error('Gagal mengambil produk:', error);
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadProducts();
      uploadProductsToCloud().catch((e) => console.log('Silent product cloud sync offline:', e.message));
    }, [])
  );

  // DAFTAR BARANG YANG PERLU DIBELANJAKAN (Stok Habis = 0 atau Stok Menipis <= 5)
  const lowStockItems = useMemo(() => {
    return products.filter((p) => p.stock >= 0 && p.stock <= 5);
  }, [products]);

  const outOfStockItems = useMemo(() => {
    return products.filter((p) => p.stock === 0);
  }, [products]);

  const warningStockItems = useMemo(() => {
    return products.filter((p) => p.stock > 0 && p.stock <= 5);
  }, [products]);

  const resetAddForm = () => {
    setIsFood(false);
    setCode('');
    setName('');
    setCategory('Umum');
    setCostPrice('');
    setPrice('');
    setStock('');
    setAddCalcExpanded(false);
    setAddPackPrice('');
    setAddPackQty('');
    setAddPackCount('1');
  };

  const generateRandomCode = (isFoodMode: boolean) => {
    const prefix = isFoodMode ? 'MNU' : 'BRG';
    const randomNumber = Math.floor(100000 + Math.random() * 900000);
    return `${prefix}-${randomNumber}`;
  };

  const handleSelectType = (foodMode: boolean) => {
    setIsFood(foodMode);
    setName('');
    if (foodMode) {
      setCode(generateRandomCode(true));
      setCategory('Makanan');
    } else {
      setCode('');
      setCategory('Umum');
    }
  };

  const handleOpenScanner = async () => {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        setNoticeModal({
          visible: true,
          type: 'warning',
          title: 'Izin Kamera Dibutuhkan',
          subtitle: 'Fitur Pemindai Barcode',
          message: 'Mohon izinkan akses kamera di pengaturan HP Anda untuk memindai barcode produk secara instan.',
          actionText: 'Mengerti',
        });
        return;
      }
    }

    setName('');
    setCode('');
    isProcessingScan.current = false;
    setScanStatus('idle');
    setStatusMessage('Arahkan barcode ke dalam kotak');
    setTorch(false);

    setAddModalVisible(false);
    setIsScanning(true);
  };

  const lookupProductNameFast = async (barcode: string): Promise<string> => {
    const endpoints = [
      `https://world.openfoodfacts.org/api/v2/product/${barcode}.json`,
      `https://world.openbeautyfacts.org/api/v2/product/${barcode}.json`,
      `https://world.openproductsfacts.org/api/v2/product/${barcode}.json`,
    ];

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000);

    try {
      const requests = endpoints.map((url) =>
        fetch(url, { signal: controller.signal })
          .then((res) => (res.ok ? res.json() : null))
          .then((json) => {
            if (json?.status === 1 && json?.product) {
              return (
                json.product.product_name_id ||
                json.product.product_name ||
                json.product.product_name_en ||
                ''
              );
            }
            return '';
          })
          .catch(() => '')
      );

      const results = await Promise.all(requests);
      clearTimeout(timeoutId);
      const foundName = results.find((n) => n && n.trim().length > 0);
      return foundName || '';
    } catch {
      clearTimeout(timeoutId);
      return '';
    }
  };

  const handleBarcodeScanned = async ({ data }: { data: string }) => {
    if (isProcessingScan.current) return;
    const barcodeData = data?.trim();
    if (!barcodeData) return;

    isProcessingScan.current = true;
    setCode(barcodeData);
    setName('');

    const existing = products.find((p) => p.code === barcodeData);
    if (existing) {
      setScanStatus('existing');
      setStatusMessage(`Barang ini sudah ada:\n"${existing.name}"`);
      setTimeout(() => {
        setIsScanning(false);
        setTorch(false);
        setAddModalVisible(true);
      }, 1500);
      return;
    }

    setScanStatus('searching');
    setStatusMessage(`Barcode ${barcodeData} terbaca!\n🔍 Memeriksa nama produk...`);

    const autoName = await lookupProductNameFast(barcodeData);

    if (autoName) {
      setScanStatus('found');
      setStatusMessage(`🎉 Ditemukan:\n"${autoName}"`);
      setName(autoName);
      setTimeout(() => {
        setIsScanning(false);
        setTorch(false);
        setAddModalVisible(true);
      }, 1000);
    } else {
      setScanStatus('not_found');
      setStatusMessage(`Barcode ${barcodeData} terbaca!\n⚠️ Belum ada online, silakan ketik nama.`);
      setTimeout(() => {
        setIsScanning(false);
        setTorch(false);
        setAddModalVisible(true);
        setTimeout(() => nameInputRef.current?.focus(), 300);
      }, 1200);
    }
  };

  const handleAddProduct = () => {
    if (!code || !name || !price || (!isFood && !stock)) {
      setNoticeModal({
        visible: true,
        type: 'warning',
        title: 'Data Belum Lengkap',
        subtitle: 'Harap lengkapi formulir',
        message: 'Kode barcode, nama barang, dan harga jual wajib diisi.',
        actionText: 'Oke, Saya Lengkapi',
      });
      return;
    }

    const finalStock = isFood ? -1 : parseInt(stock, 10);
    const finalCostPrice = parseInt(costPrice.replace(/[^0-9]/g, '') || '0', 10);
    const finalSellingPrice = parseInt(price.replace(/[^0-9]/g, '') || '0', 10);
    const finalCategory = category || (isFood ? 'Makanan' : 'Umum');

    try {
      db.runSync(
        'INSERT INTO products (code, name, category, cost_price, price, stock) VALUES (?, ?, ?, ?, ?, ?)',
        [code.trim(), name.trim(), finalCategory, finalCostPrice, finalSellingPrice, finalStock]
      );

      const savedName = name.trim();
      const savedCode = code.trim();
      resetAddForm();
      setAddModalVisible(false);
      loadProducts();
      uploadProductsToCloud().catch((e) => console.log('Silent product cloud sync offline:', e.message));

      setTimeout(() => {
        setNoticeModal({
          visible: true,
          type: 'success',
          title: `${isFood ? 'Menu Makanan' : 'Barang'} Berhasil Disimpan!`,
          subtitle: 'Produk telah terdaftar & siap dijual di kasir.',
          message: savedName,
          details: [
            { label: 'Kode / Barcode', value: savedCode },
            { label: 'Kategori', value: finalCategory },
            { label: 'Harga Jual', value: `Rp ${finalSellingPrice.toLocaleString('id-ID')}`, color: '#16a34a' },
            { label: 'Stok Awal', value: isFood ? 'Tak Terbatas (Menu)' : `${finalStock} unit` },
          ],
          actionText: 'Selesai ✓',
        });
      }, 150);
    } catch (error: any) {
      if (error.message.includes('UNIQUE')) {
        setNoticeModal({
          visible: true,
          type: 'warning',
          title: 'Barcode Sudah Dipakai',
          subtitle: 'Konflik kode produk unik',
          message: `Kode barcode "${code.trim()}" sudah digunakan oleh barang lain. Silakan ubah kodenya.`,
          actionText: 'Ganti Kode Barcode',
        });
      } else {
        setNoticeModal({
          visible: true,
          type: 'error',
          title: 'Gagal Menyimpan',
          subtitle: 'Terjadi kendala sistem',
          message: 'Silakan periksa kembali data Anda dan coba lagi.',
          actionText: 'Tutup',
        });
      }
    }
  };

  const openEditModal = (product: Product) => {
    setSelectedProduct(product);
    setEditName(product.name);
    setEditCategory(product.category || 'Umum');
    setEditCostPrice((product.cost_price || 0) > 0 ? (product.cost_price).toLocaleString('id-ID') : '');
    setEditPrice(product.price.toLocaleString('id-ID'));
    setEditStock(product.stock === -1 ? '0' : product.stock.toString());
    setEditCalcExpanded(false);
    setEditPackPrice('');
    setEditPackQty('');
    setEditPackCount('1');
    setEditModalVisible(true);
  };

  const applyAddPackCalculator = () => {
    const cleanPackPrice = parseInt(addPackPrice.replace(/[^0-9]/g, '') || '0', 10);
    const cleanPackQty = parseInt(addPackQty.replace(/[^0-9]/g, '') || '0', 10);
    const cleanPackCount = parseInt(addPackCount.replace(/[^0-9]/g, '') || '1', 10) || 1;

    if (cleanPackPrice === 0 || cleanPackQty === 0) {
      setNoticeModal({
        visible: true,
        type: 'warning',
        title: 'Data Kalkulator Kurang',
        subtitle: 'Kalkulator Kulakan',
        message: 'Mohon isi harga 1 bungkus dan jumlah isi per bungkus terlebih dahulu.',
        actionText: 'Oke',
      });
      return;
    }

    const costPerPiece = Math.round(cleanPackPrice / cleanPackQty);
    const totalAddedPieces = cleanPackQty * cleanPackCount;

    setCostPrice(formatRupiahInput(costPerPiece.toString()));
    if (!isFood) {
      setStock(totalAddedPieces.toString());
    }
    setAddCalcExpanded(false);
  };

  const applyEditPackCalculator = () => {
    const cleanPackPrice = parseInt(editPackPrice.replace(/[^0-9]/g, '') || '0', 10);
    const cleanPackQty = parseInt(editPackQty.replace(/[^0-9]/g, '') || '0', 10);
    const cleanPackCount = parseInt(editPackCount.replace(/[^0-9]/g, '') || '1', 10) || 1;

    if (cleanPackPrice === 0 || cleanPackQty === 0) {
      setNoticeModal({
        visible: true,
        type: 'warning',
        title: 'Data Kalkulator Kurang',
        subtitle: 'Kalkulator Kulakan',
        message: 'Mohon isi harga 1 bungkus dan jumlah isi per bungkus terlebih dahulu.',
        actionText: 'Oke',
      });
      return;
    }

    const costPerPiece = Math.round(cleanPackPrice / cleanPackQty);
    const totalAddedPieces = cleanPackQty * cleanPackCount;

    setEditCostPrice(formatRupiahInput(costPerPiece.toString()));
    if (selectedProduct && selectedProduct.stock !== -1) {
      const current = parseInt(editStock || '0', 10);
      setEditStock((current + totalAddedPieces).toString());
    }
    setEditCalcExpanded(false);
  };

  const handleQuickAddStock = (amount: number) => {
    const current = parseInt(editStock || '0', 10);
    setEditStock((current + amount).toString());
  };

  const handleSaveEdit = () => {
    if (!selectedProduct) return;
    if (!editName || !editPrice) {
      setNoticeModal({
        visible: true,
        type: 'warning',
        title: 'Data Belum Lengkap',
        subtitle: 'Periksa formulir edit',
        message: 'Nama produk dan harga jual tidak boleh dikosongkan.',
        actionText: 'Oke, Saya Lengkapi',
      });
      return;
    }

    const finalStock = selectedProduct.stock === -1 ? -1 : parseInt(editStock || '0', 10);
    const finalCostPrice = parseInt(editCostPrice.replace(/[^0-9]/g, '') || '0', 10);
    const finalSellingPrice = parseInt(editPrice.replace(/[^0-9]/g, '') || '0', 10);

    try {
      db.runSync(
        'UPDATE products SET name = ?, category = ?, cost_price = ?, price = ?, stock = ? WHERE id = ?',
        [editName.trim(), editCategory, finalCostPrice, finalSellingPrice, finalStock, selectedProduct.id]
      );

      const savedName = editName.trim();
      setEditModalVisible(false);
      loadProducts();
      uploadProductsToCloud().catch((e) => console.log('Silent product cloud sync offline:', e.message));

      setTimeout(() => {
        setNoticeModal({
          visible: true,
          type: 'success',
          title: 'Perubahan Disimpan!',
          subtitle: 'Data barang telah sukses diperbarui.',
          message: savedName,
          details: [
            { label: 'Kategori', value: editCategory },
            { label: 'Harga Modal', value: `Rp ${finalCostPrice.toLocaleString('id-ID')}` },
            { label: 'Harga Jual', value: `Rp ${finalSellingPrice.toLocaleString('id-ID')}`, color: '#16a34a' },
            { label: 'Sisa Stok', value: selectedProduct.stock === -1 ? 'Tak Terbatas' : `${finalStock} unit` },
          ],
          actionText: 'Selesai ✓',
        });
      }, 150);
    } catch (error) {
      console.error('Gagal memperbarui data barang:', error);
      setNoticeModal({
        visible: true,
        type: 'error',
        title: 'Gagal Memperbarui',
        subtitle: 'Terjadi kendala sistem',
        message: 'Gagal memperbarui data barang.',
        actionText: 'Tutup',
      });
    }
  };

  const openDeleteModal = (product: Product) => {
    setDeleteProductTarget(product);
    setDeleteModalVisible(true);
  };

  const executeDeleteProduct = () => {
    if (!deleteProductTarget) return;
    const pName = deleteProductTarget.name;
    try {
      db.runSync('DELETE FROM products WHERE id = ?', [deleteProductTarget.id]);
      setDeletedProductName(pName);
      setDeleteModalVisible(false);
      setDeleteProductTarget(null);
      loadProducts();
      uploadProductsToCloud().catch((e) => console.log('Silent product cloud sync offline:', e.message));
      setTimeout(() => {
        setDeleteSuccessModalVisible(true);
      }, 150);
    } catch (error) {
      console.error('Gagal menghapus produk:', error);
      setNoticeModal({
        visible: true,
        type: 'error',
        title: 'Gagal Menghapus',
        subtitle: 'Terjadi kendala sistem',
        message: 'Gagal menghapus produk dari inventaris.',
        actionText: 'Tutup',
      });
    }
  };

  const shareShoppingListToWhatsApp = () => {
    if (lowStockItems.length === 0) {
      setNoticeModal({
        visible: true,
        type: 'info',
        title: 'Semua Stok Aman! 🎉',
        subtitle: 'Kondisi barang mencukupi',
        message: 'Tidak ada barang yang habis (0) atau menipis (≤ 5) saat ini. Belum perlu kulakan grosir.',
        actionText: 'Bagus!',
      });
      return;
    }

    const todayStr = new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    let msg = `📝 *DAFTAR BELANJA GROSIR / AGEN*\n`;
    msg += `Tanggal: ${todayStr}\n`;
    msg += `--------------------------------\n`;

    if (outOfStockItems.length > 0) {
      msg += `🔴 *STOK HABIS (0 pcs):*\n`;
      outOfStockItems.forEach((p, idx) => {
        msg += `${idx + 1}. [${p.category || 'Umum'}] ${p.name} (Modal: Rp ${(p.cost_price || 0).toLocaleString('id-ID')})\n`;
      });
      msg += `\n`;
    }

    if (warningStockItems.length > 0) {
      msg += `🟠 *STOK MENIPIS (≤ 5 pcs):*\n`;
      warningStockItems.forEach((p, idx) => {
        msg += `${idx + 1}. [${p.category || 'Umum'}] ${p.name} (Sisa: ${p.stock} pcs | Modal: Rp ${(p.cost_price || 0).toLocaleString('id-ID')})\n`;
      });
      msg += `\n`;
    }

    msg += `--------------------------------\n`;
    msg += `*Total: ${lowStockItems.length} barang perlu dibelanjakan.*\n`;
    msg += `_Dibuat otomatis dari Aplikasi Kasir Warung_ 📱`;

    const url = `whatsapp://send?text=${encodeURIComponent(msg)}`;
    Linking.openURL(url).catch(() => {
      setNoticeModal({
        visible: true,
        type: 'warning',
        title: 'WhatsApp Tidak Ditemukan',
        subtitle: 'Gagal membuka aplikasi',
        message: 'Pastikan aplikasi WhatsApp sudah terpasang aktif di HP Anda.',
        actionText: 'Mengerti',
      });
    });
  };

  // Helper avatar kategori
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

  const filteredProducts = useMemo(() => {
    let result = products.filter((item) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch = item.name.toLowerCase().includes(q) || item.code.toLowerCase().includes(q);
      if (!matchesSearch) return false;

      if (stockFilter === 'low') {
        return item.stock >= 0 && item.stock <= 5;
      }
      if (stockFilter === 'safe') {
        return item.stock > 5;
      }
      if (stockFilter === 'food') {
        return item.stock === -1;
      }
      return true;
    });

    result.sort((a, b) => {
      if (sortBy === 'stock_asc') {
        const stockA = a.stock === -1 ? 999999 : a.stock;
        const stockB = b.stock === -1 ? 999999 : b.stock;
        return stockA - stockB;
      }
      if (sortBy === 'name_asc') {
        return a.name.localeCompare(b.name, 'id');
      }
      if (sortBy === 'price_desc') {
        return b.price - a.price;
      }
      if (sortBy === 'price_asc') {
        return a.price - b.price;
      }
      return b.id - a.id;
    });

    return result;
  }, [products, searchQuery, stockFilter, sortBy]);

  return (
    <View style={styles.container}>
      {/* HEADER: JUDUL & TOMBOL TAMBAH BARANG */}
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>📦 Inventaris & Stok</Text>
          <Text style={styles.headerSubtitle}>Total: {products.length} produk terdaftar</Text>
        </View>
        <TouchableOpacity
          style={styles.btnAddTop}
          onPress={() => {
            resetAddForm();
            setAddModalVisible(true);
          }}
          activeOpacity={0.8}
        >
          <Text style={styles.btnAddTopText}>➕ Tambah</Text>
        </TouchableOpacity>
      </View>

      {/* BANNER NOTIFIKASI STOK MENIPIS / HABIS (MODERN ALERT CARD) */}
      {lowStockItems.length > 0 && (
        <View style={styles.alertBanner}>
          <Text style={{ fontSize: 24, marginRight: 8 }}>🔔</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.alertBannerTitle}>
              {lowStockItems.length} Barang Perlu Dibelanjakan!
            </Text>
            <Text style={styles.alertBannerSub}>
              {outOfStockItems.length} habis, {warningStockItems.length} stok menipis (≤ 5 pcs)
            </Text>
          </View>
          <TouchableOpacity
            style={styles.alertBannerBtn}
            onPress={() => setShoppingListModalVisible(true)}
            activeOpacity={0.8}
          >
            <Text style={styles.alertBannerBtnText}>📋 Rekap Belanja</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* FILTER CHIPS STATUS STOK */}
      <View style={styles.stockFilterRow}>
        <TouchableOpacity
          style={[styles.stockFilterChip, stockFilter === 'all' && styles.stockFilterChipActive]}
          onPress={() => setStockFilter('all')}
        >
          <Text style={[styles.stockFilterText, stockFilter === 'all' && styles.stockFilterTextActive]}>
            Semua ({products.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.stockFilterChip,
            stockFilter === 'low' && styles.stockFilterChipActiveRed,
            lowStockItems.length > 0 && stockFilter !== 'low' && styles.stockFilterChipWarn,
          ]}
          onPress={() => setStockFilter('low')}
        >
          <Text
            style={[
              styles.stockFilterText,
              stockFilter === 'low' && styles.stockFilterTextActive,
              lowStockItems.length > 0 && stockFilter !== 'low' && { color: '#dc2626', fontWeight: 'bold' },
            ]}
          >
            ⚠️ Perlu Belanja ({lowStockItems.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.stockFilterChip, stockFilter === 'safe' && styles.stockFilterChipActive]}
          onPress={() => setStockFilter('safe')}
        >
          <Text style={[styles.stockFilterText, stockFilter === 'safe' && styles.stockFilterTextActive]}>
            📦 Aman
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.stockFilterChip, stockFilter === 'food' && styles.stockFilterChipActive]}
          onPress={() => setStockFilter('food')}
        >
          <Text style={[styles.stockFilterText, stockFilter === 'food' && styles.stockFilterTextActive]}>
            🍽️ Non-Stok
          </Text>
        </TouchableOpacity>
      </View>

      {/* SEARCH BAR */}
      <TextInput
        placeholder="🔍 Cari nama atau kode barang..."
        placeholderTextColor="#94a3b8"
        value={searchQuery}
        onChangeText={setSearchQuery}
        style={styles.searchBar}
      />

      {/* BARIS PILIHAN URUTKAN (SORT BY) */}
      <View style={{ marginBottom: 8, flexDirection: 'row', alignItems: 'center' }}>
        <Text style={{ fontSize: 11, fontWeight: 'bold', color: '#64748b', marginRight: 6 }}>
          Urutkan:
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <TouchableOpacity
              style={[styles.sortChip, sortBy === 'newest' && styles.sortChipActive]}
              onPress={() => setSortBy('newest')}
            >
              <Text style={[styles.sortChipText, sortBy === 'newest' && styles.sortChipTextActive]}>
                ✨ Terbaru
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.sortChip, sortBy === 'stock_asc' && styles.sortChipActive]}
              onPress={() => setSortBy('stock_asc')}
            >
              <Text style={[styles.sortChipText, sortBy === 'stock_asc' && styles.sortChipTextActive]}>
                ⚠️ Stok Sedikit
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.sortChip, sortBy === 'name_asc' && styles.sortChipActive]}
              onPress={() => setSortBy('name_asc')}
            >
              <Text style={[styles.sortChipText, sortBy === 'name_asc' && styles.sortChipTextActive]}>
                🔤 Nama (A-Z)
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.sortChip, sortBy === 'price_desc' && styles.sortChipActive]}
              onPress={() => setSortBy('price_desc')}
            >
              <Text style={[styles.sortChipText, sortBy === 'price_desc' && styles.sortChipTextActive]}>
                💰 Harga Tertinggi
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.sortChip, sortBy === 'price_asc' && styles.sortChipActive]}
              onPress={() => setSortBy('price_asc')}
            >
              <Text style={[styles.sortChipText, sortBy === 'price_asc' && styles.sortChipTextActive]}>
                🏷️ Harga Termurah
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>

      {/* DAFTAR INVENTARIS */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 4 }}>
        <Text style={styles.subtitle}>Daftar Barang ({filteredProducts.length})</Text>
      </View>

      <FlatList
        data={filteredProducts}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={{ paddingBottom: 40 }}
        renderItem={({ item }) => {
          const meta = getCategoryMeta(item.category);
          const profit = item.price - (item.cost_price || 0);

          return (
            <View style={styles.productCard}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                {/* AVATAR KATEGORI VISUAL */}
                <View style={[styles.categoryAvatar, { backgroundColor: meta.bg }]}>
                  <Text style={styles.categoryAvatarIcon}>{meta.icon}</Text>
                </View>

                {/* KONTEN TENGAH */}
                <View style={{ flex: 1, marginRight: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={styles.productCode}>[{item.code}]</Text>
                    <View style={styles.categoryBadge}>
                      <Text style={styles.categoryBadgeText}>{item.category || 'Umum'}</Text>
                    </View>
                  </View>

                  <Text style={styles.productName} numberOfLines={2}>
                    {item.name}
                  </Text>

                  <View style={styles.priceRow}>
                    <Text style={styles.productPrice}>
                      Rp {item.price.toLocaleString('id-ID')}
                    </Text>
                    <Text style={styles.productProfit}>
                      (+Rp {profit.toLocaleString('id-ID')})
                    </Text>
                  </View>

                  <Text style={styles.productCost}>
                    Modal: Rp {(item.cost_price || 0).toLocaleString('id-ID')}
                  </Text>
                </View>

                {/* SISI KANAN: BADGE STOK & TOMBOL AKSI */}
                <View style={{ alignItems: 'flex-end', justifyContent: 'space-between', minHeight: 75 }}>
                  {/* BADGE STATUS STOK */}
                  {item.stock === -1 ? (
                    <View style={[styles.stockBadge, { backgroundColor: '#fef3c7' }]}>
                      <Text style={[styles.stockText, { color: '#b45309' }]}>🍽️ Menu</Text>
                    </View>
                  ) : item.stock === 0 ? (
                    <View style={[styles.stockBadge, styles.badgeOutOfStock]}>
                      <Text style={styles.badgeOutOfStockText}>🔴 Habis (0)</Text>
                    </View>
                  ) : item.stock <= 5 ? (
                    <View style={[styles.stockBadge, styles.badgeLowStock]}>
                      <Text style={styles.badgeLowStockText}>⚠️ Sisa {item.stock}</Text>
                    </View>
                  ) : (
                    <View style={styles.stockBadge}>
                      <Text style={styles.stockText}>Stok: {item.stock}</Text>
                    </View>
                  )}

                  {/* TOMBOL EDIT & HAPUS */}
                  <View style={styles.actionButtonsRow}>
                    <TouchableOpacity
                      onPress={() => openEditModal(item)}
                      style={styles.editBtnRound}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.editBtnText}>✏️ Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => openDeleteModal(item)}
                      style={styles.deleteBtnRound}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.deleteBtnText}>🗑️</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          products.length === 0 ? (
            <View style={styles.emptyCardContainer}>
              <View style={styles.emptyIconCircle}>
                <Text style={{ fontSize: 36 }}>📦</Text>
              </View>
              <Text style={styles.emptyTitle}>Inventaris Masih Kosong</Text>
              <Text style={styles.emptySubtitle}>
                Mulai kelola tokomu dengan mendaftarkan barang dagangan atau menu makanan pertama!
              </Text>
              <TouchableOpacity
                style={styles.emptyActionBtn}
                onPress={() => setAddModalVisible(true)}
                activeOpacity={0.8}
              >
                <Text style={styles.emptyActionBtnText}>➕ Tambah Barang Sekarang</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.emptyCardContainer}>
              <View style={[styles.emptyIconCircle, { backgroundColor: '#f1f5f9', borderColor: '#e2e8f0' }]}>
                <Text style={{ fontSize: 32 }}>🔍</Text>
              </View>
              <Text style={styles.emptyTitle}>Barang Tidak Ditemukan</Text>
              <Text style={styles.emptySubtitle}>
                Tidak ada produk yang cocok dengan kata kunci &quot;{searchQuery}&quot; atau filter kategori ini.
              </Text>
              <TouchableOpacity
                style={styles.emptyResetBtn}
                onPress={() => {
                  setSearchQuery('');
                  setStockFilter('all');
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.emptyResetBtnText}>🔄 Reset Pencarian & Filter</Text>
              </TouchableOpacity>
            </View>
          )
        }
      />

      {/* MODAL TAMBAH BARANG BARU (BOTTOM SHEET STYLE) */}
      <Modal visible={addModalVisible} transparent animationType="slide">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlayBottom}
        >
          <View style={styles.bottomSheetContent}>
            <View style={styles.dragHandle} />

            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>
                {isFood ? '🍽️ Tambah Menu Makanan' : '📦 Tambah Barang Baru'}
              </Text>
              <TouchableOpacity
                onPress={() => setAddModalVisible(false)}
                style={styles.modalCloseBtn}
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* TYPE SELECTOR */}
              <View style={styles.typeSelector}>
                <TouchableOpacity
                  style={[styles.typeBtn, !isFood && styles.typeBtnActive]}
                  onPress={() => handleSelectType(false)}
                >
                  <Text style={[styles.typeBtnText, !isFood && styles.typeBtnTextActive]}>
                    📦 Barang Stok
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.typeBtn, isFood && styles.typeBtnActive]}
                  onPress={() => handleSelectType(true)}
                >
                  <Text style={[styles.typeBtnText, isFood && styles.typeBtnTextActive]}>
                    🍽️ Makanan (Non-Stok)
                  </Text>
                </TouchableOpacity>
              </View>

              {/* PILIHAN KATEGORI */}
              <Text style={styles.fieldLabel}>Kategori Produk:</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {CATEGORIES.map((cat) => (
                    <TouchableOpacity
                      key={cat}
                      style={[styles.catPickChip, category === cat && styles.catPickChipActive]}
                      onPress={() => setCategory(cat)}
                    >
                      <Text style={[styles.catPickText, category === cat && styles.catPickTextActive]}>
                        {cat}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>

              {/* BARIS KODE BARANG */}
              <Text style={styles.fieldLabel}>Kode Produk:</Text>
              <View style={styles.codeRow}>
                <TextInput
                  placeholder={isFood ? "Kode Otomatis" : "Pilih [🎲 Acak] atau [📷 Scan]"}
                  placeholderTextColor="#94a3b8"
                  value={code ? `🔒 ${code}` : ''}
                  editable={false}
                  style={styles.lockedInput}
                />

                {isFood ? (
                  <TouchableOpacity
                    style={styles.actionBtnSecondary}
                    onPress={() => setCode(generateRandomCode(true))}
                  >
                    <Text style={styles.actionBtnText}>🎲 Ganti</Text>
                  </TouchableOpacity>
                ) : (
                  <>
                    <TouchableOpacity
                      style={styles.actionBtnSecondary}
                      onPress={() => setCode(generateRandomCode(false))}
                    >
                      <Text style={styles.actionBtnText}>🎲 Acak</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.actionBtnCamera}
                      onPress={handleOpenScanner}
                    >
                      <Text style={styles.actionBtnText}>📷 Scan</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>

              {/* INPUT NAMA */}
              <Text style={styles.fieldLabel}>Nama Produk:</Text>
              <TextInput
                ref={nameInputRef}
                placeholder={isFood ? "Contoh: Ayam Geprek Sambal Bawang" : "Contoh: Kopi Kapal Api 25g"}
                placeholderTextColor="#94a3b8"
                value={name}
                onChangeText={setName}
                style={styles.modalInput}
              />

              {/* TOMBOL TOGGLE KALKULATOR GROSIR */}
              <TouchableOpacity
                style={[styles.calcToggleBtn, addCalcExpanded && styles.calcToggleBtnActive]}
                onPress={() => setAddCalcExpanded(!addCalcExpanded)}
                activeOpacity={0.8}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                  <Text style={{ fontSize: 16 }}>🧮</Text>
                  <Text style={[styles.calcToggleText, addCalcExpanded && styles.calcToggleTextActive]}>
                    {addCalcExpanded ? 'Tutup Kalkulator Kulakan' : 'Beli per Bungkus/Pack? Hitung di Sini'}
                  </Text>
                </View>
                <Text style={[styles.calcToggleArrow, addCalcExpanded && styles.calcToggleTextActive]}>
                  {addCalcExpanded ? '▲' : '▼'}
                </Text>
              </TouchableOpacity>

              {/* KARTU KALKULATOR GROSIR */}
              {addCalcExpanded && (
                <View style={styles.calcCardBox}>
                  <Text style={styles.calcCardTitle}>🧮 Kalkulator Kulakan (Bungkus ➔ Biji/Pcs)</Text>
                  <Text style={styles.calcCardSub}>
                    Masukkan harga beli bungkus & isinya, modal per biji & stok akan dihitung otomatis.
                  </Text>

                  <Text style={styles.calcFieldLabel}>1. Harga Beli 1 Bungkus / Pack (Rp):</Text>
                  <View style={styles.currencyInputRow}>
                    <View style={styles.currencyPrefixBadge}>
                      <Text style={styles.currencyPrefixText}>Rp</Text>
                    </View>
                    <TextInput
                      placeholder="Contoh: 18.000"
                      placeholderTextColor="#94a3b8"
                      value={addPackPrice}
                      onChangeText={(val) => setAddPackPrice(formatRupiahInput(val))}
                      keyboardType="numeric"
                      style={styles.currencyInput}
                    />
                  </View>

                  <View style={styles.row}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={styles.calcFieldLabel}>2. Isi per Bungkus:</Text>
                      <TextInput
                        placeholder="Contoh: 20 (biji)"
                        placeholderTextColor="#94a3b8"
                        value={addPackQty}
                        onChangeText={setAddPackQty}
                        keyboardType="numeric"
                        style={styles.modalInput}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.calcFieldLabel}>3. Beli Berapa Bungkus:</Text>
                      <TextInput
                        placeholder="Contoh: 1 (pack)"
                        placeholderTextColor="#94a3b8"
                        value={addPackCount}
                        onChangeText={setAddPackCount}
                        keyboardType="numeric"
                        style={styles.modalInput}
                      />
                    </View>
                  </View>

                  {(() => {
                    const priceNum = parseInt(addPackPrice.replace(/[^0-9]/g, '') || '0', 10);
                    const qtyNum = parseInt(addPackQty.replace(/[^0-9]/g, '') || '0', 10);
                    const countNum = parseInt(addPackCount.replace(/[^0-9]/g, '') || '1', 10) || 1;
                    const perPcs = qtyNum > 0 ? Math.round(priceNum / qtyNum) : 0;
                    const totalPcs = qtyNum * countNum;

                    return (
                      <View style={styles.calcResultBox}>
                        <View style={styles.calcResultRow}>
                          <Text style={styles.calcResultLabel}>🏷️ Modal Eceran:</Text>
                          <Text style={styles.calcResultVal}>Rp {perPcs.toLocaleString('id-ID')} / pcs</Text>
                        </View>
                        {!isFood && (
                          <View style={styles.calcResultRow}>
                            <Text style={styles.calcResultLabel}>📦 Total Stok Masuk:</Text>
                            <Text style={styles.calcResultVal}>+{totalPcs} biji</Text>
                          </View>
                        )}
                        <TouchableOpacity
                          style={styles.btnApplyCalc}
                          onPress={applyAddPackCalculator}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.btnApplyCalcText}>
                            ✓ Terapkan ke Form (Rp {perPcs.toLocaleString('id-ID')}/pcs{!isFood ? ` • +${totalPcs} pcs` : ''})
                          </Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })()}
                </View>
              )}

              {/* INPUT MODAL & JUAL */}
              <View style={styles.row}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.fieldLabel}>Modal / Beli (Rp):</Text>
                  <View style={styles.currencyInputRow}>
                    <View style={styles.currencyPrefixBadge}>
                      <Text style={styles.currencyPrefixText}>Rp</Text>
                    </View>
                    <TextInput
                      placeholder="0"
                      placeholderTextColor="#94a3b8"
                      value={costPrice}
                      onChangeText={(val) => setCostPrice(formatRupiahInput(val))}
                      keyboardType="numeric"
                      style={styles.currencyInput}
                    />
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Harga Jual (Rp) *:</Text>
                  <View style={styles.currencyInputRow}>
                    <View style={[styles.currencyPrefixBadge, { backgroundColor: '#dcfce7', borderRightColor: '#bbf7d0' }]}>
                      <Text style={[styles.currencyPrefixText, { color: '#15803d', fontWeight: 'bold' }]}>Rp</Text>
                    </View>
                    <TextInput
                      placeholder="0"
                      placeholderTextColor="#94a3b8"
                      value={price}
                      onChangeText={(val) => setPrice(formatRupiahInput(val))}
                      keyboardType="numeric"
                      style={[styles.currencyInput, { fontWeight: 'bold', color: '#15803d' }]}
                    />
                  </View>
                </View>
              </View>

              {/* ESTIMASI UNTUNG BERSIH PER PCS */}
              {(() => {
                const c = parseInt(costPrice.replace(/[^0-9]/g, '') || '0', 10);
                const s = parseInt(price.replace(/[^0-9]/g, '') || '0', 10);
                const diff = s - c;
                const margin = s > 0 ? Math.round((diff / s) * 100) : 0;
                if (s === 0) return null;
                return (
                  <View style={styles.profitPreviewBadge}>
                    <Text style={styles.profitPreviewText}>
                      💰 Estimasi Untung / Pcs: <Text style={{ fontWeight: 'bold', color: diff >= 0 ? '#15803d' : '#dc2626' }}>
                        {diff >= 0 ? `+Rp ${diff.toLocaleString('id-ID')}` : `-Rp ${Math.abs(diff).toLocaleString('id-ID')}`}
                      </Text>{s > 0 ? ` (Margin ~${margin}%)` : ''}
                    </Text>
                  </View>
                );
              })()}

              {!isFood && (
                <>
                  <Text style={styles.fieldLabel}>Jumlah Stok Awal *:</Text>
                  <TextInput
                    placeholder="Contoh: 24"
                    placeholderTextColor="#94a3b8"
                    value={stock}
                    onChangeText={setStock}
                    keyboardType="numeric"
                    style={styles.modalInput}
                  />
                </>
              )}

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setAddModalVisible(false)}
                >
                  <Text style={styles.cancelBtnText}>Batal</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.confirmBtn}
                  onPress={handleAddProduct}
                >
                  <Text style={styles.confirmBtnText}>💾 Simpan Barang</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* MODAL EDIT & RESTOCK (BOTTOM SHEET STYLE) */}
      <Modal visible={editModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlayBottom}>
          <View style={styles.bottomSheetContent}>
            <View style={styles.dragHandle} />

            <View style={styles.modalHeaderRow}>
              <View>
                <Text style={styles.modalTitle}>✏️ Edit & Restock</Text>
                <Text style={styles.modalCode}>Kode: [{selectedProduct?.code}]</Text>
              </View>
              <TouchableOpacity
                onPress={() => setEditModalVisible(false)}
                style={styles.modalCloseBtn}
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.fieldLabel}>Nama Produk:</Text>
              <TextInput
                value={editName}
                onChangeText={setEditName}
                style={styles.modalInput}
              />

              <Text style={styles.fieldLabel}>Kategori:</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {CATEGORIES.map((cat) => (
                    <TouchableOpacity
                      key={cat}
                      style={[styles.catPickChip, editCategory === cat && styles.catPickChipActive]}
                      onPress={() => setEditCategory(cat)}
                    >
                      <Text style={[styles.catPickText, editCategory === cat && styles.catPickTextActive]}>
                        {getCategoryEmoji(cat)} {cat}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>

              {/* TOMBOL TOGGLE KALKULATOR GROSIR (EDIT / RESTOCK) */}
              <TouchableOpacity
                style={[styles.calcToggleBtn, editCalcExpanded && styles.calcToggleBtnActive]}
                onPress={() => setEditCalcExpanded(!editCalcExpanded)}
                activeOpacity={0.8}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                  <Text style={{ fontSize: 16 }}>🧮</Text>
                  <Text style={[styles.calcToggleText, editCalcExpanded && styles.calcToggleTextActive]}>
                    {editCalcExpanded ? 'Tutup Kalkulator Kulakan' : 'Beli Kulakan / Restock Bungkus? Hitung di Sini'}
                  </Text>
                </View>
                <Text style={[styles.calcToggleArrow, editCalcExpanded && styles.calcToggleTextActive]}>
                  {editCalcExpanded ? '▲' : '▼'}
                </Text>
              </TouchableOpacity>

              {/* KARTU KALKULATOR GROSIR (EDIT) */}
              {editCalcExpanded && (
                <View style={styles.calcCardBox}>
                  <Text style={styles.calcCardTitle}>🧮 Kalkulator Kulakan / Restock Bungkus</Text>
                  <Text style={styles.calcCardSub}>
                    Hitung modal baru per biji dan tambahkan stok langsung ke sisa stok saat ini.
                  </Text>

                  <Text style={styles.calcFieldLabel}>1. Harga Beli 1 Bungkus / Pack (Rp):</Text>
                  <View style={styles.currencyInputRow}>
                    <View style={styles.currencyPrefixBadge}>
                      <Text style={styles.currencyPrefixText}>Rp</Text>
                    </View>
                    <TextInput
                      placeholder="Contoh: 18.000"
                      placeholderTextColor="#94a3b8"
                      value={editPackPrice}
                      onChangeText={(val) => setEditPackPrice(formatRupiahInput(val))}
                      keyboardType="numeric"
                      style={styles.currencyInput}
                    />
                  </View>

                  <View style={styles.row}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <Text style={styles.calcFieldLabel}>2. Isi per Bungkus:</Text>
                      <TextInput
                        placeholder="Contoh: 20 (biji)"
                        placeholderTextColor="#94a3b8"
                        value={editPackQty}
                        onChangeText={setEditPackQty}
                        keyboardType="numeric"
                        style={styles.modalInput}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.calcFieldLabel}>3. Beli Berapa Bungkus:</Text>
                      <TextInput
                        placeholder="Contoh: 1 (pack)"
                        placeholderTextColor="#94a3b8"
                        value={editPackCount}
                        onChangeText={setEditPackCount}
                        keyboardType="numeric"
                        style={styles.modalInput}
                      />
                    </View>
                  </View>

                  {(() => {
                    const priceNum = parseInt(editPackPrice.replace(/[^0-9]/g, '') || '0', 10);
                    const qtyNum = parseInt(editPackQty.replace(/[^0-9]/g, '') || '0', 10);
                    const countNum = parseInt(editPackCount.replace(/[^0-9]/g, '') || '1', 10) || 1;
                    const perPcs = qtyNum > 0 ? Math.round(priceNum / qtyNum) : 0;
                    const totalPcs = qtyNum * countNum;

                    return (
                      <View style={styles.calcResultBox}>
                        <View style={styles.calcResultRow}>
                          <Text style={styles.calcResultLabel}>🏷️ Modal Eceran Baru:</Text>
                          <Text style={styles.calcResultVal}>Rp {perPcs.toLocaleString('id-ID')} / pcs</Text>
                        </View>
                        {selectedProduct?.stock !== -1 && (
                          <View style={styles.calcResultRow}>
                            <Text style={styles.calcResultLabel}>📦 Tambah ke Stok:</Text>
                            <Text style={styles.calcResultVal}>+{totalPcs} biji (akan di-akumulasikan)</Text>
                          </View>
                        )}
                        <TouchableOpacity
                          style={styles.btnApplyCalc}
                          onPress={applyEditPackCalculator}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.btnApplyCalcText}>
                            ✓ Terapkan ke Form (Rp {perPcs.toLocaleString('id-ID')}/pcs{selectedProduct?.stock !== -1 ? ` • +${totalPcs} pcs` : ''})
                          </Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })()}
                </View>
              )}

              <View style={styles.row}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.fieldLabel}>Modal / Beli (Rp):</Text>
                  <View style={styles.currencyInputRow}>
                    <View style={styles.currencyPrefixBadge}>
                      <Text style={styles.currencyPrefixText}>Rp</Text>
                    </View>
                    <TextInput
                      placeholder="0"
                      placeholderTextColor="#94a3b8"
                      value={editCostPrice}
                      onChangeText={(val) => setEditCostPrice(formatRupiahInput(val))}
                      keyboardType="numeric"
                      style={styles.currencyInput}
                    />
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Harga Jual (Rp) *:</Text>
                  <View style={styles.currencyInputRow}>
                    <View style={[styles.currencyPrefixBadge, { backgroundColor: '#dcfce7', borderRightColor: '#bbf7d0' }]}>
                      <Text style={[styles.currencyPrefixText, { color: '#15803d', fontWeight: 'bold' }]}>Rp</Text>
                    </View>
                    <TextInput
                      placeholder="0"
                      placeholderTextColor="#94a3b8"
                      value={editPrice}
                      onChangeText={(val) => setEditPrice(formatRupiahInput(val))}
                      keyboardType="numeric"
                      style={[styles.currencyInput, { fontWeight: 'bold', color: '#15803d' }]}
                    />
                  </View>
                </View>
              </View>

              {/* ESTIMASI UNTUNG BERSIH PER PCS */}
              {(() => {
                const c = parseInt(editCostPrice.replace(/[^0-9]/g, '') || '0', 10);
                const s = parseInt(editPrice.replace(/[^0-9]/g, '') || '0', 10);
                const diff = s - c;
                const margin = s > 0 ? Math.round((diff / s) * 100) : 0;
                if (s === 0) return null;
                return (
                  <View style={styles.profitPreviewBadge}>
                    <Text style={styles.profitPreviewText}>
                      💰 Estimasi Untung / Pcs: <Text style={{ fontWeight: 'bold', color: diff >= 0 ? '#15803d' : '#dc2626' }}>
                        {diff >= 0 ? `+Rp ${diff.toLocaleString('id-ID')}` : `-Rp ${Math.abs(diff).toLocaleString('id-ID')}`}
                      </Text>{s > 0 ? ` (Margin ~${margin}%)` : ''}
                    </Text>
                  </View>
                );
              })()}

              {selectedProduct?.stock !== -1 && (
                <View style={styles.restockSection}>
                  <Text style={styles.fieldLabel}>Jumlah Stok Tersedia:</Text>
                  <TextInput
                    value={editStock}
                    onChangeText={setEditStock}
                    keyboardType="numeric"
                    style={[styles.modalInput, { fontWeight: 'bold', fontSize: 16 }]}
                  />

                  <Text style={styles.quickAddLabel}>⚡ Tambah Cepat Stok (+Restock):</Text>
                  <View style={styles.quickAddRow}>
                    <TouchableOpacity style={styles.quickAddBtn} onPress={() => handleQuickAddStock(5)}>
                      <Text style={styles.quickAddText}>+5</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.quickAddBtn} onPress={() => handleQuickAddStock(10)}>
                      <Text style={styles.quickAddText}>+10</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.quickAddBtn} onPress={() => handleQuickAddStock(25)}>
                      <Text style={styles.quickAddText}>+25</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.quickAddBtn} onPress={() => handleQuickAddStock(50)}>
                      <Text style={styles.quickAddText}>+50</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              <View style={styles.editActionRow}>
                <TouchableOpacity
                  style={styles.editDeleteBtn}
                  onPress={() => {
                    if (selectedProduct) {
                      const prod = selectedProduct;
                      setEditModalVisible(false);
                      setTimeout(() => openDeleteModal(prod), 150);
                    }
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={styles.editDeleteBtnText}>🗑️ Hapus</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setEditModalVisible(false)}
                >
                  <Text style={styles.cancelBtnText}>Batal</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.confirmBtn, { flex: 1 }]}
                  onPress={handleSaveEdit}
                  activeOpacity={0.8}
                >
                  <Text style={styles.confirmBtnText}>💾 Simpan Perubahan</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL DAFTAR REKAP BELANJA GROSIR (BOTTOM SHEET STYLE) */}
      <Modal visible={shoppingListModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlayBottom}>
          <View style={styles.bottomSheetContent}>
            <View style={styles.dragHandle} />

            <View style={styles.shoppingListHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>📝 Daftar Belanja Grosir</Text>
                <Text style={styles.shoppingListSubtitle}>
                  Barang habis & stok menipis (≤ 5 pcs)
                </Text>
              </View>
              <View style={styles.badgeTotalBelanja}>
                <Text style={styles.badgeTotalBelanjaText}>
                  {lowStockItems.length} Item
                </Text>
              </View>
            </View>

            <View style={styles.divider} />

            {lowStockItems.length === 0 ? (
              <View style={{ paddingVertical: 25, alignItems: 'center' }}>
                <Text style={{ fontSize: 32 }}>🎉</Text>
                <Text style={{ fontSize: 15, fontWeight: 'bold', color: '#16a34a', marginTop: 8 }}>
                  Semua Stok Barang Aman!
                </Text>
                <Text style={{ fontSize: 12, color: '#64748b', textAlign: 'center', marginTop: 4 }}>
                  Tidak ada barang yang habis atau di bawah 5 pcs.
                </Text>
              </View>
            ) : (
              <FlatList
                data={lowStockItems}
                keyExtractor={(item) => item.id.toString()}
                style={{ maxHeight: 280 }}
                renderItem={({ item, index }) => (
                  <View style={styles.shoppingItemRow}>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={styles.shoppingItemIndex}>{index + 1}.</Text>
                        <Text style={styles.shoppingItemName}>{item.name}</Text>
                      </View>
                      <Text style={styles.shoppingItemSub}>
                        [{item.category || 'Umum'}] • Modal: Rp {(item.cost_price || 0).toLocaleString('id-ID')} | Jual: Rp {item.price.toLocaleString('id-ID')}
                      </Text>
                    </View>

                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      {item.stock === 0 ? (
                        <View style={[styles.stockPillSmall, { backgroundColor: '#fee2e2' }]}>
                          <Text style={{ color: '#dc2626', fontWeight: 'bold', fontSize: 11 }}>
                            🔴 Habis (0)
                          </Text>
                        </View>
                      ) : (
                        <View style={[styles.stockPillSmall, { backgroundColor: '#ffedd5' }]}>
                          <Text style={{ color: '#ea580c', fontWeight: 'bold', fontSize: 11 }}>
                            ⚠️ Sisa {item.stock}
                          </Text>
                        </View>
                      )}

                      <TouchableOpacity
                        style={styles.btnRestockSmall}
                        onPress={() => {
                          setShoppingListModalVisible(false);
                          openEditModal(item);
                        }}
                      >
                        <Text style={styles.btnRestockSmallText}>+ Restock</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              />
            )}

            <View style={styles.divider} />

            {lowStockItems.length > 0 && (
              <TouchableOpacity
                style={styles.waShoppingBtn}
                onPress={shareShoppingListToWhatsApp}
                activeOpacity={0.8}
              >
                <Text style={styles.waShoppingBtnText}>📲 Kirim Daftar Belanja ke WhatsApp</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => setShoppingListModalVisible(false)}
            >
              <Text style={styles.closeBtnText}>Tutup</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* KAMERA SCANNER (FULL SCREEN) */}
      {isScanning && (
        <View style={styles.scannerFullScreen}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{
              barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr'],
            }}
            onBarcodeScanned={handleBarcodeScanned}
          >
            <View style={styles.scannerOverlay}>
              <View style={styles.scannerTopBar}>
                <View
                  style={[
                    styles.statusPill,
                    scanStatus === 'searching' && { backgroundColor: 'rgba(234, 179, 8, 0.9)' },
                    scanStatus === 'found' && { backgroundColor: 'rgba(22, 163, 74, 0.9)' },
                    scanStatus === 'not_found' && { backgroundColor: 'rgba(234, 88, 12, 0.9)' },
                    scanStatus === 'existing' && { backgroundColor: 'rgba(2, 132, 199, 0.9)' },
                  ]}
                >
                  <Text style={styles.statusPillText}>{statusMessage}</Text>
                </View>

                <TouchableOpacity
                  style={[styles.torchBtn, torch && styles.torchBtnActive]}
                  onPress={() => setTorch(!torch)}
                >
                  <Text style={styles.torchBtnText}>{torch ? '💡 Senter ON' : '🔦 Senter OFF'}</Text>
                </TouchableOpacity>
              </View>

              <View
                style={[
                  styles.scannerReticle,
                  scanStatus === 'searching' && { borderColor: '#eab308' },
                  scanStatus === 'found' && { borderColor: '#16a34a', borderWidth: 4 },
                  scanStatus === 'not_found' && { borderColor: '#ea580c', borderWidth: 3 },
                  scanStatus === 'existing' && { borderColor: '#0284c7', borderWidth: 3 },
                ]}
              />

              <TouchableOpacity
                style={styles.closeScannerBtn}
                onPress={() => {
                  setIsScanning(false);
                  setTorch(false);
                  setAddModalVisible(true);
                }}
              >
                <Text style={styles.closeScannerText}>✕ Batal</Text>
              </TouchableOpacity>
            </View>
          </CameraView>
        </View>
      )}

      {/* MODAL KONFIRMASI HAPUS PRODUK (CUSTOM UI/UX FINTECH STYLE) */}
      <Modal visible={deleteModalVisible} transparent animationType="fade">
        <View style={styles.confirmOverlay}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIconCircle}>
              <Text style={{ fontSize: 32 }}>🗑️</Text>
            </View>

            <Text style={styles.confirmTitle}>Hapus Barang Ini?</Text>
            <Text style={styles.confirmSubtitle}>
              Barang akan dihapus permanen dari inventaris toko.
            </Text>

            {/* KARTU INFO PRODUK */}
            <View style={styles.confirmInfoCard}>
              <View style={styles.confirmInfoRow}>
                <Text style={styles.confirmInfoLabel}>Nama Produk:</Text>
                <Text style={styles.confirmInfoName}>{deleteProductTarget?.name}</Text>
              </View>

              <View style={styles.confirmInfoRow}>
                <Text style={styles.confirmInfoLabel}>Kode Barcode:</Text>
                <Text style={styles.confirmInfoCode}>{deleteProductTarget?.code}</Text>
              </View>

              <View style={styles.confirmInfoRow}>
                <Text style={styles.confirmInfoLabel}>Kategori:</Text>
                <View style={styles.confirmBadge}>
                  <Text style={styles.confirmBadgeText}>{deleteProductTarget?.category || 'Umum'}</Text>
                </View>
              </View>

              <View style={[styles.confirmInfoRow, styles.confirmInfoTotalRow]}>
                <Text style={styles.confirmInfoTotalLabel}>Harga Jual:</Text>
                <Text style={styles.confirmInfoPriceVal}>
                  Rp {(deleteProductTarget?.price || 0).toLocaleString('id-ID')}
                </Text>
              </View>
            </View>

            <View style={styles.confirmWarningBox}>
              <Text style={{ fontSize: 18 }}>⚠️</Text>
              <Text style={styles.confirmWarningText}>
                Barang yang dihapus tidak akan muncul lagi di daftar transaksi kasir.
              </Text>
            </View>

            {/* TOMBOL AKSI */}
            <View style={styles.confirmActionCol}>
              <TouchableOpacity
                style={styles.btnExecuteDelete}
                onPress={executeDeleteProduct}
                activeOpacity={0.8}
              >
                <Text style={styles.btnExecuteDeleteText}>🗑️ Ya, Hapus Produk</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.btnCancelDelete}
                onPress={() => {
                  setDeleteModalVisible(false);
                  setDeleteProductTarget(null);
                }}
                activeOpacity={0.7}
              >
                <Text style={styles.btnCancelDeleteText}>Batal</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL NOTIFIKASI SUKSES HAPUS PRODUK (CUSTOM UI/UX FINTECH STYLE) */}
      <Modal visible={deleteSuccessModalVisible} transparent animationType="fade">
        <View style={styles.confirmOverlay}>
          <View style={styles.successCard}>
            <View style={styles.successIconCircle}>
              <Text style={{ fontSize: 32 }}>✅</Text>
            </View>

            <Text style={styles.successTitle}>Barang Berhasil Dihapus!</Text>
            <Text style={styles.successSubtitle}>
              Produk <Text style={{ fontWeight: 'bold', color: '#0f172a' }}>&ldquo;{deletedProductName}&rdquo;</Text> telah dihapus dari inventaris toko Anda.
            </Text>

            <TouchableOpacity
              style={styles.btnSuccessDone}
              onPress={() => setDeleteSuccessModalVisible(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.btnSuccessDoneText}>Selesai ✓</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL NOTIFIKASI & FEEDBACK CUSTOM (PENGGANTI ALERT SISTEM) */}
      <Modal visible={noticeModal.visible} transparent animationType="fade">
        <View style={styles.confirmOverlay}>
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
              <Text style={{ fontSize: 32 }}>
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

            {/* KARTU RINCIAN (JIKA ADA DETAILS) */}
            {noticeModal.details && noticeModal.details.length > 0 ? (
              <View style={styles.noticeDetailCard}>
                {noticeModal.details.map((d, idx) => (
                  <View
                    key={idx}
                    style={[
                      styles.confirmInfoRow,
                      idx === (noticeModal.details?.length || 0) - 1 && styles.confirmInfoTotalRow,
                    ]}
                  >
                    <Text style={styles.confirmInfoLabel}>{d.label}:</Text>
                    <Text
                      style={[
                        styles.confirmInfoName,
                        d.color ? { color: d.color, fontWeight: 'bold' } : {},
                      ]}
                    >
                      {d.value}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {/* TOMBOL AKSI */}
            <TouchableOpacity
              style={[
                styles.btnNoticeAction,
                noticeModal.type === 'warning' && { backgroundColor: '#ea580c' },
                noticeModal.type === 'error' && { backgroundColor: '#e11d48' },
                noticeModal.type === 'info' && { backgroundColor: '#2563eb' },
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#f8fafc', paddingTop: 48 },

  // Header
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  title: { fontSize: 20, fontWeight: 'bold', color: '#0f172a' },
  headerSubtitle: { fontSize: 11, color: '#64748b', marginTop: 1 },
  btnAddTop: {
    backgroundColor: '#2563eb',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
    elevation: 2,
  },
  btnAddTopText: { color: '#ffffff', fontWeight: 'bold', fontSize: 13 },
  subtitle: { fontSize: 14, fontWeight: 'bold', color: '#334155' },

  // Banner Notifikasi Stok Menipis
  alertBanner: {
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 14,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    elevation: 1,
  },
  alertBannerTitle: { fontSize: 13, fontWeight: 'bold', color: '#c2410c' },
  alertBannerSub: { fontSize: 11, color: '#9a3412', marginTop: 2 },
  alertBannerBtn: {
    backgroundColor: '#ea580c',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
  },
  alertBannerBtnText: { color: '#ffffff', fontWeight: 'bold', fontSize: 11 },

  // Filter Chips Stok
  stockFilterRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  stockFilterChip: { paddingVertical: 5, paddingHorizontal: 10, borderRadius: 16, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0' },
  stockFilterChipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  stockFilterChipActiveRed: { backgroundColor: '#dc2626', borderColor: '#dc2626' },
  stockFilterChipWarn: { backgroundColor: '#fee2e2', borderWidth: 1, borderColor: '#fca5a5' },
  stockFilterText: { fontSize: 11, fontWeight: '600', color: '#475569' },
  stockFilterTextActive: { color: '#ffffff', fontWeight: 'bold' },

  searchBar: { backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 12, padding: 10, fontSize: 13, marginBottom: 6, elevation: 1 },

  // Chips Urutkan
  sortChip: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sortChipActive: {
    backgroundColor: '#0f172a',
    borderColor: '#0f172a',
  },
  sortChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748b',
  },
  sortChipTextActive: {
    color: '#ffffff',
    fontWeight: 'bold',
  },

  // Kartu Produk Modern
  productCard: {
    backgroundColor: '#ffffff',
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
  productCode: { fontSize: 11, color: '#64748b', fontWeight: '600' },
  categoryBadge: { backgroundColor: '#f1f5f9', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4 },
  categoryBadgeText: { fontSize: 10, color: '#475569', fontWeight: 'bold' },
  productName: { fontSize: 15, fontWeight: 'bold', color: '#1e293b', marginTop: 2 },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  productPrice: { fontSize: 14, color: '#16a34a', fontWeight: 'bold' },
  productProfit: { fontSize: 11, color: '#059669', fontWeight: '600' },
  productCost: { fontSize: 11, color: '#64748b', marginTop: 2 },

  // Badge Stok
  stockBadge: { backgroundColor: '#f1f5f9', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  stockText: { fontSize: 11, fontWeight: '600', color: '#475569' },
  badgeOutOfStock: { backgroundColor: '#fee2e2', borderColor: '#fca5a5', borderWidth: 1 },
  badgeOutOfStockText: { color: '#dc2626', fontWeight: 'bold', fontSize: 11 },
  badgeLowStock: { backgroundColor: '#ffedd5', borderColor: '#fdba74', borderWidth: 1 },
  badgeLowStockText: { color: '#ea580c', fontWeight: 'bold', fontSize: 11 },

  // Tombol Aksi Edit & Hapus
  actionButtonsRow: { flexDirection: 'row', gap: 6, marginTop: 6 },
  editBtnRound: { backgroundColor: '#e0f2fe', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 6 },
  editBtnText: { color: '#0284c7', fontSize: 11, fontWeight: 'bold' },
  deleteBtnRound: { backgroundColor: '#fee2e2', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 },
  deleteBtnText: { color: '#dc2626', fontSize: 11, fontWeight: 'bold' },
  emptyText: { textAlign: 'center', color: '#94a3b8', marginTop: 30 },

  // Bottom Sheet Modal
  modalOverlayBottom: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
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
  modalTitle: { fontSize: 17, fontWeight: 'bold', color: '#0f172a' },
  modalCode: { fontSize: 12, color: '#64748b', marginTop: 1 },
  modalCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: { fontSize: 13, fontWeight: 'bold', color: '#64748b' },

  typeSelector: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  typeBtn: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8, backgroundColor: '#f1f5f9' },
  typeBtnActive: { backgroundColor: '#2563eb' },
  typeBtnText: { fontSize: 12, fontWeight: 'bold', color: '#64748b' },
  typeBtnTextActive: { color: '#ffffff' },

  catPickChip: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, backgroundColor: '#f1f5f9', borderWidth: 1, borderColor: '#cbd5e1' },
  catPickChipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  catPickText: { fontSize: 11, color: '#475569', fontWeight: '600' },
  catPickTextActive: { color: '#ffffff', fontWeight: 'bold' },

  codeRow: { flexDirection: 'row', gap: 6, alignItems: 'center', marginBottom: 10 },
  lockedInput: { flex: 1, height: 42, borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, paddingHorizontal: 10, backgroundColor: '#f8fafc', color: '#334155', fontWeight: 'bold', fontSize: 13 },
  actionBtnSecondary: { backgroundColor: '#475569', paddingHorizontal: 12, height: 42, justifyContent: 'center', borderRadius: 8 },
  actionBtnCamera: { backgroundColor: '#059669', paddingHorizontal: 12, height: 42, justifyContent: 'center', borderRadius: 8 },
  actionBtnText: { color: '#ffffff', fontWeight: 'bold', fontSize: 13 },

  fieldLabel: { fontSize: 12, fontWeight: 'bold', color: '#475569', marginBottom: 4 },
  modalInput: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, padding: 9, fontSize: 14, color: '#0f172a', marginBottom: 10 },
  row: { flexDirection: 'row' },

  restockSection: { backgroundColor: '#f8fafc', padding: 12, borderRadius: 12, marginBottom: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  quickAddLabel: { fontSize: 11, fontWeight: 'bold', color: '#64748b', marginBottom: 6 },
  quickAddRow: { flexDirection: 'row', gap: 6 },
  quickAddBtn: { flex: 1, backgroundColor: '#0284c7', paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  quickAddText: { color: '#ffffff', fontWeight: 'bold', fontSize: 12 },

  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 8 },
  cancelBtn: { paddingVertical: 10, paddingHorizontal: 14 },
  cancelBtnText: { color: '#64748b', fontWeight: 'bold' },
  confirmBtn: { backgroundColor: '#16a34a', paddingHorizontal: 18, paddingVertical: 10, borderRadius: 8 },
  confirmBtnText: { color: '#ffffff', fontWeight: 'bold' },
  divider: { height: 1, backgroundColor: '#e2e8f0', marginVertical: 10 },
  closeBtn: { backgroundColor: '#0f172a', padding: 12, borderRadius: 10, alignItems: 'center' },
  closeBtnText: { color: '#ffffff', fontWeight: 'bold' },

  // Modal Rekap Belanja
  shoppingListHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  shoppingListSubtitle: { fontSize: 11, color: '#64748b', marginTop: 2 },
  badgeTotalBelanja: { backgroundColor: '#dc2626', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
  badgeTotalBelanjaText: { color: '#ffffff', fontSize: 11, fontWeight: 'bold' },
  shoppingItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  shoppingItemIndex: { fontSize: 13, fontWeight: 'bold', color: '#64748b' },
  shoppingItemName: { fontSize: 14, fontWeight: 'bold', color: '#0f172a' },
  shoppingItemSub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  stockPillSmall: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  btnRestockSmall: { backgroundColor: '#e0f2fe', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4 },
  btnRestockSmallText: { color: '#0284c7', fontSize: 10, fontWeight: 'bold' },
  waShoppingBtn: {
    backgroundColor: '#16a34a',
    padding: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 8,
  },
  waShoppingBtnText: { color: '#ffffff', fontWeight: 'bold', fontSize: 14 },

  // Scanner Kamera
  scannerFullScreen: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 999, backgroundColor: '#000000' },
  scannerOverlay: { flex: 1, justifyContent: 'space-between', alignItems: 'center', paddingVertical: 50, paddingHorizontal: 20 },
  scannerTopBar: { alignItems: 'center', gap: 10, width: '100%' },
  statusPill: { backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, maxWidth: '90%' },
  statusPillText: { color: '#ffffff', fontSize: 13, fontWeight: 'bold', textAlign: 'center' },
  torchBtn: { backgroundColor: 'rgba(255,255,255,0.25)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: '#ffffff' },
  torchBtnActive: { backgroundColor: '#eab308' },
  torchBtnText: { color: '#ffffff', fontWeight: 'bold', fontSize: 12 },
  scannerReticle: { width: 240, height: 160, borderWidth: 2, borderColor: '#38bdf8', borderRadius: 12, backgroundColor: 'transparent' },
  closeScannerBtn: { backgroundColor: '#ef4444', paddingHorizontal: 24, paddingVertical: 12, borderRadius: 25 },
  closeScannerText: { color: '#ffffff', fontWeight: 'bold', fontSize: 15 },

  // Empty State Styles
  emptyCardContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    marginTop: 16,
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
  emptyActionBtn: {
    backgroundColor: '#2563eb',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 20,
    elevation: 2,
  },
  emptyActionBtnText: {
    color: '#ffffff',
    fontWeight: 'bold',
    fontSize: 13,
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

  // Custom Delete & Success Confirmation Modals
  confirmOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  confirmCard: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 20,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    borderWidth: 1,
    borderColor: '#fecdd3',
  },
  confirmIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#ffe4e6',
    borderWidth: 2,
    borderColor: '#fecdd3',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  confirmTitle: {
    fontSize: 19,
    fontWeight: 'bold',
    color: '#0f172a',
    textAlign: 'center',
  },
  confirmSubtitle: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 14,
  },
  confirmInfoCard: {
    width: '100%',
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 10,
  },
  confirmInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 3,
  },
  confirmInfoLabel: {
    fontSize: 12,
    color: '#64748b',
  },
  confirmInfoName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
    flex: 1,
    textAlign: 'right',
  },
  confirmInfoCode: {
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: '#475569',
  },
  confirmBadge: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  confirmBadgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#334155',
  },
  confirmInfoTotalRow: {
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingTop: 8,
    marginTop: 4,
  },
  confirmInfoTotalLabel: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  confirmInfoPriceVal: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#16a34a',
  },
  confirmWarningBox: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    borderRadius: 12,
    padding: 10,
    marginBottom: 14,
  },
  confirmWarningText: {
    flex: 1,
    fontSize: 11,
    color: '#e11d48',
    lineHeight: 16,
  },
  confirmActionCol: {
    width: '100%',
    gap: 8,
  },
  btnExecuteDelete: {
    backgroundColor: '#e11d48',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    elevation: 2,
  },
  btnExecuteDeleteText: {
    color: '#ffffff',
    fontWeight: 'bold',
    fontSize: 13,
  },
  btnCancelDelete: {
    backgroundColor: '#f1f5f9',
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  btnCancelDeleteText: {
    color: '#475569',
    fontWeight: '600',
    fontSize: 13,
  },
  successCard: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 22,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  successIconCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#dcfce7',
    borderWidth: 2,
    borderColor: '#bbf7d0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  successTitle: {
    fontSize: 19,
    fontWeight: 'bold',
    color: '#0f172a',
    textAlign: 'center',
  },
  successSubtitle: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 16,
    paddingHorizontal: 8,
  },
  btnSuccessDone: {
    width: '100%',
    backgroundColor: '#16a34a',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    elevation: 2,
  },
  btnSuccessDoneText: {
    color: '#ffffff',
    fontWeight: 'bold',
    fontSize: 14,
  },

  // Input Prefix & Profit Preview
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
    fontSize: 14,
    color: '#0f172a',
    backgroundColor: '#ffffff',
  },
  profitPreviewBadge: {
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginBottom: 10,
    alignSelf: 'flex-start',
  },
  profitPreviewText: {
    fontSize: 12,
    color: '#166534',
    fontWeight: '500',
  },

  // Edit Modal Actions
  editActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
  },
  editDeleteBtn: {
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editDeleteBtnText: {
    color: '#e11d48',
    fontWeight: 'bold',
    fontSize: 13,
  },

  // Custom Notice & Feedback Modal
  noticeCard: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 22,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  noticeIconCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  noticeTitle: {
    fontSize: 19,
    fontWeight: 'bold',
    color: '#0f172a',
    textAlign: 'center',
  },
  noticeSubtitle: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 8,
  },
  noticeMessage: {
    fontSize: 13,
    color: '#334155',
    textAlign: 'center',
    marginBottom: 14,
    lineHeight: 19,
    paddingHorizontal: 6,
  },
  noticeDetailCard: {
    width: '100%',
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 14,
  },
  btnNoticeAction: {
    width: '100%',
    backgroundColor: '#16a34a',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    elevation: 2,
  },
  btnNoticeActionText: {
    color: '#ffffff',
    fontWeight: 'bold',
    fontSize: 14,
  },

  // Pack to Pcs Calculator Styles
  calcToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f0f9ff',
    borderWidth: 1,
    borderColor: '#bae6fd',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  calcToggleBtnActive: {
    backgroundColor: '#e0f2fe',
    borderColor: '#7dd3fc',
  },
  calcToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0369a1',
  },
  calcToggleTextActive: {
    color: '#0284c7',
  },
  calcToggleArrow: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#0284c7',
  },
  calcCardBox: {
    backgroundColor: '#f0f9ff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#bae6fd',
    marginBottom: 12,
  },
  calcCardTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#0369a1',
    marginBottom: 2,
  },
  calcCardSub: {
    fontSize: 11,
    color: '#64748b',
    marginBottom: 8,
  },
  calcFieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 4,
    marginTop: 4,
  },
  calcResultBox: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#bae6fd',
    marginTop: 8,
  },
  calcResultRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 2,
  },
  calcResultLabel: {
    fontSize: 12,
    color: '#475569',
  },
  calcResultVal: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#0284c7',
  },
  btnApplyCalc: {
    backgroundColor: '#0284c7',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 8,
  },
  btnApplyCalcText: {
    color: '#ffffff',
    fontWeight: 'bold',
    fontSize: 12,
  },
});