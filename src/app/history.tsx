import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { db } from '../../database/db';
import {
  exportSalesToCsv,
  exportInventoryToCsv,
  exportFullDatabaseBackup,
  restoreDatabaseFromFile,
} from '../utils/backup';
import { syncAllData } from '../utils/sync';

interface Transaction {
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

interface TransactionItem {
  id: number;
  product_id?: number;
  product_name: string;
  cost_price: number;
  price: number;
  qty: number;
  subtotal: number;
}

export default function HistoryScreen() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const [selectedItems, setSelectedItems] = useState<TransactionItem[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [deleteModalVisible, setDeleteModalVisible] = useState(false);
  const [deleteSuccessModalVisible, setDeleteSuccessModalVisible] = useState(false);
  const [deletedInfo, setDeletedInfo] = useState<{
    invoice: string;
    total: number;
    itemCount: number;
  } | null>(null);

  // State Ekspor & Backup
  const [backupModalVisible, setBackupModalVisible] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [feedbackModal, setFeedbackModal] = useState<{
    visible: boolean;
    type: 'success' | 'warning' | 'error' | 'info';
    title: string;
    subtitle?: string;
    message: string;
    details?: { label: string; value: string; color?: string }[];
  }>({
    visible: false,
    type: 'success',
    title: '',
    message: '',
  });

  // State Filter & Pemilih Bulan
  const [filterType, setFilterType] = useState<'today' | 'month' | 'all'>('today');
  const [monthPickerVisible, setMonthPickerVisible] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });

  const loadHistory = () => {
    try {
      const rows = db.getAllSync<Transaction>(
        'SELECT * FROM transactions ORDER BY id DESC'
      );
      setTransactions(rows);
    } catch (error) {
      console.error('Gagal mengambil riwayat transaksi:', error);
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadHistory();
    }, [])
  );

  const parseTrxDate = (dateStr: string) => {
    if (!dateStr) return new Date();
    const isoString = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T') + 'Z';
    const date = new Date(isoString);
    return isNaN(date.getTime()) ? new Date(dateStr) : date;
  };

  const now = new Date();

  // Deteksi semua bulan transaksi di database
  const availableMonths = useMemo(() => {
    const nowDate = new Date();
    const map = new Map<string, { count: number; totalOmset: number; date: Date }>();

    const currentKey = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
    map.set(currentKey, {
      count: 0,
      totalOmset: 0,
      date: new Date(nowDate.getFullYear(), nowDate.getMonth(), 1),
    });

    transactions.forEach((t) => {
      const d = parseTrxDate(t.created_at);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const existing = map.get(key) || {
        count: 0,
        totalOmset: 0,
        date: new Date(d.getFullYear(), d.getMonth(), 1),
      };
      existing.count += 1;
      existing.totalOmset += t.total_amount;
      map.set(key, existing);
    });

    return Array.from(map.entries())
      .map(([key, data]) => ({
        key,
        label: data.date.toLocaleString('id-ID', { month: 'long', year: 'numeric' }),
        count: data.count,
        totalOmset: data.totalOmset,
      }))
      .sort((a, b) => b.key.localeCompare(a.key));
  }, [transactions]);

  const todayTransactions = transactions.filter((t) => {
    const d = parseTrxDate(t.created_at);
    return (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  });

  const monthTransactions = transactions.filter((t) => {
    const d = parseTrxDate(t.created_at);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return key === selectedMonth;
  });

  const displayedTransactions =
    filterType === 'today'
      ? todayTransactions
      : filterType === 'month'
        ? monthTransactions
        : transactions;

  const currentMonthLabel =
    availableMonths.find((m) => m.key === selectedMonth)?.label || 'Bulan Terpilih';

  // Hitung 3 Indikator Keuangan
  const totalOmset = displayedTransactions.reduce((sum, item) => sum + item.total_amount, 0);
  const totalModal = displayedTransactions.reduce((sum, item) => sum + (item.total_cost || 0), 0);
  const totalProfit = displayedTransactions.reduce(
    (sum, item) => sum + (item.profit !== undefined ? item.profit : item.total_amount - (item.total_cost || 0)),
    0
  );

  // Hitung Persentase Margin Keuntungan
  const profitMargin = totalOmset > 0 ? Math.round((totalProfit / totalOmset) * 100) : 0;

  const openDetail = (transaction: Transaction) => {
    try {
      const items = db.getAllSync<TransactionItem>(
        'SELECT * FROM transaction_items WHERE transaction_id = ?',
        [transaction.id]
      );
      setSelectedTransaction(transaction);
      setSelectedItems(items);
      setModalVisible(true);
    } catch (error) {
      console.error('Gagal mengambil rincian nota:', error);
    }
  };

  const shareReceiptToWhatsApp = () => {
    if (!selectedTransaction) return;

    let msg = `🧾 *STRUK BELANJA WARUNG*\n`;
    msg += `No. Nota: ${selectedTransaction.invoice_number}\n`;
    msg += `Metode  : *${selectedTransaction.payment_method || 'TUNAI'}*\n`;
    msg += `--------------------------------\n`;

    let subtotalItems = 0;
    selectedItems.forEach((item) => {
      subtotalItems += item.subtotal;
      msg += `• ${item.product_name} x${item.qty} = Rp ${item.subtotal.toLocaleString('id-ID')}\n`;
    });

    msg += `--------------------------------\n`;
    if ((selectedTransaction.discount_amount || 0) > 0) {
      msg += `Subtotal  : Rp ${subtotalItems.toLocaleString('id-ID')}\n`;
      msg += `Diskon    : -Rp ${(selectedTransaction.discount_amount || 0).toLocaleString('id-ID')}\n`;
    }
    msg += `*Total Belanja : Rp ${selectedTransaction.total_amount.toLocaleString('id-ID')}*\n`;
    msg += `Bayar : Rp ${selectedTransaction.paid_amount.toLocaleString('id-ID')}\n`;
    msg += `Kembalian : Rp ${selectedTransaction.change_amount.toLocaleString('id-ID')}\n`;
    msg += `--------------------------------\n`;
    msg += `_Terima kasih telah berbelanja di Warung Kami!_ 🙏`;

    const url = `whatsapp://send?text=${encodeURIComponent(msg)}`;
    Linking.openURL(url).catch(() => {
      setFeedbackModal({
        visible: true,
        type: 'warning',
        title: 'Gagal Membuka WhatsApp',
        message: 'Pastikan aplikasi WhatsApp sudah terpasang dan aktif di HP Anda.',
      });
    });
  };

  const openDeleteConfirmation = () => {
    setModalVisible(false);
    setTimeout(() => {
      setDeleteModalVisible(true);
    }, 150);
  };

  const cancelDeleteConfirmation = () => {
    setDeleteModalVisible(false);
    setTimeout(() => {
      setModalVisible(true);
    }, 150);
  };

  const executeDeleteTransaction = () => {
    if (!selectedTransaction) return;
    const transactionId = selectedTransaction.id;
    try {
      db.withTransactionSync(() => {
        // 1. Ambil semua item dari transaksi ini untuk pengembalian stok
        const items = db.getAllSync<{ product_id: number; qty: number }>(
          'SELECT product_id, qty FROM transaction_items WHERE transaction_id = ?',
          [transactionId]
        );

        // 2. Kembalikan stok untuk setiap produk (kecuali menu makanan unmetered stock = -1)
        for (const it of items) {
          db.runSync(
            'UPDATE products SET stock = stock + ? WHERE id = ? AND stock != -1',
            [it.qty, it.product_id]
          );
        }

        // 3. Hapus rincian item transaksi
        db.runSync('DELETE FROM transaction_items WHERE transaction_id = ?', [transactionId]);

        // 4. Hapus data transaksi utama
        db.runSync('DELETE FROM transactions WHERE id = ?', [transactionId]);
      });

      const info = {
        invoice: selectedTransaction.invoice_number,
        total: selectedTransaction.total_amount,
        itemCount: selectedItems.length,
      };
      setDeletedInfo(info);

      setDeleteModalVisible(false);
      setSelectedTransaction(null);
      setSelectedItems([]);
      loadHistory();

      setTimeout(() => {
        setDeleteSuccessModalVisible(true);
      }, 150);
    } catch (error) {
      console.error('Gagal menghapus transaksi:', error);
      setFeedbackModal({
        visible: true,
        type: 'error',
        title: 'Gagal Menghapus Transaksi',
        message: 'Terjadi kesalahan sistem saat mencoba menghapus transaksi dan mengembalikan stok.',
      });
    }
  };

  const handleExportSales = async () => {
    if (displayedTransactions.length === 0) {
      setFeedbackModal({
        visible: true,
        type: 'warning',
        title: 'Tidak Ada Transaksi',
        subtitle: 'Laporan Penjualan',
        message: 'Tidak ada data transaksi pada periode yang dipilih untuk diekspor.',
      });
      return;
    }

    try {
      setIsExporting(true);
      const periodName =
        filterType === 'today'
          ? 'Hari_Ini'
          : filterType === 'month'
          ? selectedMonth
          : 'Semua_Periode';

      const res = await exportSalesToCsv(displayedTransactions, periodName);
      setBackupModalVisible(false);

      setTimeout(() => {
        setFeedbackModal({
          visible: true,
          type: 'success',
          title: 'Laporan Penjualan Berhasil Diekspor!',
          subtitle: 'File Excel / CSV siap dibuka atau dibagikan.',
          message: res.filename,
          details: [
            { label: 'Jumlah Transaksi', value: `${res.totalRows} nota` },
            { label: 'Total Omset', value: `Rp ${totalOmset.toLocaleString('id-ID')}`, color: '#16a34a' },
            { label: 'Total Laba Bersih', value: `+Rp ${totalProfit.toLocaleString('id-ID')}`, color: '#2563eb' },
          ],
        });
      }, 300);
    } catch (err: any) {
      setFeedbackModal({
        visible: true,
        type: 'error',
        title: 'Gagal Ekspor Laporan',
        subtitle: 'Terjadi kendala sistem',
        message: err?.message || 'Tidak dapat membuat file laporan.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportInventory = async () => {
    try {
      setIsExporting(true);
      const res = await exportInventoryToCsv();
      setBackupModalVisible(false);

      setTimeout(() => {
        setFeedbackModal({
          visible: true,
          type: 'success',
          title: 'Katalog Stok Berhasil Diekspor!',
          subtitle: 'Daftar stok siap dicetak untuk audit / stock opname toko.',
          message: res.filename,
          details: [
            { label: 'Total Barang Terdaftar', value: `${res.totalProducts} produk` },
            { label: 'Format Dokumen', value: 'Excel / CSV UTF-8' },
          ],
        });
      }, 300);
    } catch (err: any) {
      setFeedbackModal({
        visible: true,
        type: 'error',
        title: 'Gagal Ekspor Stok',
        subtitle: 'Terjadi kendala sistem',
        message: err?.message || 'Tidak dapat membuat katalog stok.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleFullBackup = async () => {
    try {
      setIsExporting(true);
      const res = await exportFullDatabaseBackup();
      setBackupModalVisible(false);

      setTimeout(() => {
        setFeedbackModal({
          visible: true,
          type: 'success',
          title: 'Cadangan Penuh Berhasil Dibuat!',
          subtitle: 'Simpan file ini di Google Drive atau kirim ke WhatsApp Anda.',
          message: res.filename,
          details: [
            { label: 'Master Produk', value: `${res.stats.products} barang` },
            { label: 'Nota Transaksi', value: `${res.stats.transactions} transaksi` },
            { label: 'Rincian Penjualan', value: `${res.stats.items} item` },
          ],
        });
      }, 300);
    } catch (err: any) {
      setFeedbackModal({
        visible: true,
        type: 'error',
        title: 'Gagal Cadangkan Database',
        subtitle: 'Terjadi kendala sistem',
        message: err?.message || 'Tidak dapat membuat file cadangan JSON.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleRestoreDatabase = async () => {
    setBackupModalVisible(false);
    try {
      setIsExporting(true);
      const res = await restoreDatabaseFromFile();

      if (res.success && res.stats) {
        loadHistory();
        setTimeout(() => {
          setFeedbackModal({
            visible: true,
            type: 'success',
            title: 'Data Berhasil Dipulihkan!',
            subtitle: 'Seluruh database telah diperbarui dari file cadangan.',
            message: 'Database lokal telah tersinkronisasi.',
            details: [
              { label: 'Produk Dipulihkan', value: `${res.stats?.products} barang` },
              { label: 'Transaksi Masuk', value: `${res.stats?.transactions} nota` },
              { label: 'Rincian Item', value: `${res.stats?.items} baris` },
            ],
          });
        }, 300);
      } else if (!res.success && res.message !== 'Pemilihan file dibatalkan.') {
        setTimeout(() => {
          setFeedbackModal({
            visible: true,
            type: 'error',
            title: 'Gagal Memulihkan Data',
            subtitle: 'Format file tidak sesuai',
            message: res.message,
          });
        }, 300);
      }
    } catch (err: any) {
      setTimeout(() => {
        setFeedbackModal({
          visible: true,
          type: 'error',
          title: 'Gagal Restore',
          subtitle: 'Terjadi kendala sistem',
          message: err?.message || 'Tidak dapat membaca file cadangan.',
        });
      }, 300);
    } finally {
      setIsExporting(false);
    }
  };

  const handleCloudSync = async () => {
    try {
      setIsExporting(true);
      const res = await syncAllData();
      setBackupModalVisible(false);

      setTimeout(() => {
        if (res.success) {
          loadHistory();
          setFeedbackModal({
            visible: true,
            type: 'success',
            title: 'Sinkronisasi Cloud Berhasil!',
            subtitle: 'Data warung tersimpan di Supabase',
            message: res.message,
            details: [
              { label: 'Produk Terunggah', value: `${res.productsUploaded} barang`, color: '#16a34a' },
              { label: 'Nota Terunggah', value: `${res.transactionsUploaded} nota`, color: '#16a34a' },
              { label: 'Produk Disinkronkan', value: `${res.productsDownloaded} barang`, color: '#0284c7' },
              { label: 'Server Cloud', value: 'Singapore (Online)', color: '#16a34a' },
            ],
          });
        } else {
          setFeedbackModal({
            visible: true,
            type: 'error',
            title: 'Gagal Sinkronisasi Cloud',
            subtitle: 'Kendala koneksi internet',
            message: res.error || res.message,
          });
        }
      }, 300);
    } catch (err: any) {
      setBackupModalVisible(false);
      setTimeout(() => {
        setFeedbackModal({
          visible: true,
          type: 'error',
          title: 'Gagal Sinkronisasi',
          subtitle: 'Terjadi kendala jaringan',
          message: err?.message || 'Tidak dapat terhubung ke Supabase.',
        });
      }, 300);
    } finally {
      setIsExporting(false);
    }
  };

  const formatDateTime = (dateStr: string) => {
    const d = parseTrxDate(dateStr);
    return d.toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <View style={styles.container}>
      {/* HEADER & TOMBOL EKSPOR / BACKUP */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={styles.title}>📊 Laporan Keuangan & Riwayat</Text>
          <Text style={styles.headerSubtitle}>Pembukuan & cadangan data warung</Text>
        </View>

        <TouchableOpacity
          style={styles.backupHeaderBtn}
          onPress={() => setBackupModalVisible(true)}
          activeOpacity={0.8}
        >
          <Text style={styles.backupHeaderIcon}>📥</Text>
          <Text style={styles.backupHeaderBtnText}>Ekspor / Backup</Text>
        </TouchableOpacity>
      </View>

      {/* FILTER TOMBOL HARI INI / BULAN / SEMUA */}
      <View style={styles.filterRow}>
        <TouchableOpacity
          style={[styles.filterBtn, filterType === 'today' && styles.filterBtnActive]}
          onPress={() => setFilterType('today')}
        >
          <Text style={[styles.filterText, filterType === 'today' && styles.filterTextActive]}>
            📅 Hari Ini ({todayTransactions.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.filterBtn, filterType === 'month' && styles.filterBtnActive]}
          onPress={() => {
            setFilterType('month');
            if (filterType === 'month') {
              setMonthPickerVisible(true);
            }
          }}
        >
          <Text style={[styles.filterText, filterType === 'month' && styles.filterTextActive]}>
            📆 Bulanan ({monthTransactions.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.filterBtn, filterType === 'all' && styles.filterBtnActive]}
          onPress={() => setFilterType('all')}
        >
          <Text style={[styles.filterText, filterType === 'all' && styles.filterTextActive]}>
            Semua ({transactions.length})
          </Text>
        </TouchableOpacity>
      </View>

      {/* BAR PILIH BULAN (Hanya muncul jika Bulanan aktif) */}
      {filterType === 'month' && (
        <TouchableOpacity
          style={styles.monthSelectorBar}
          onPress={() => setMonthPickerVisible(true)}
          activeOpacity={0.8}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={styles.monthSelectorIcon}>🗓️</Text>
            <View>
              <Text style={styles.monthSelectorSubtitle}>Melihat Laporan Bulan:</Text>
              <Text style={styles.monthSelectorTitle}>{currentMonthLabel}</Text>
            </View>
          </View>
          <View style={styles.changeMonthBadge}>
            <Text style={styles.changeMonthText}>Ganti Bulan ▾</Text>
          </View>
        </TouchableOpacity>
      )}

      {/* 3 KARTU KEUANGAN BERGAYA FINTECH (HERO CARD LABA BERSIH) */}
      <View style={styles.financialContainer}>
        {/* KARTU UTAMA: LABA BERSIH */}
        <View style={styles.heroCard}>
          <View style={styles.heroTopRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 16 }}>💰</Text>
              <Text style={styles.heroLabel}>Laba Bersih (Keuntungan)</Text>
            </View>
            <View style={styles.marginBadge}>
              <Text style={styles.marginBadgeText}>Margin {profitMargin}%</Text>
            </View>
          </View>
          <Text style={styles.heroValue}>+Rp {totalProfit.toLocaleString('id-ID')}</Text>
          <Text style={styles.heroSub}>Hasil bersih setelah dikurangi modal barang</Text>
        </View>

        {/* 2 KARTU PENDUKUNG: OMSET & MODAL */}
        <View style={styles.subCardsRow}>
          {/* Kartu Omset */}
          <View style={[styles.subCard, { borderColor: '#bfdbfe' }]}>
            <View style={styles.subCardHeader}>
              <Text style={{ fontSize: 14 }}>📈</Text>
              <Text style={styles.subCardLabel}>Total Omset</Text>
            </View>
            <Text style={styles.subCardValueBlue}>Rp {totalOmset.toLocaleString('id-ID')}</Text>
            <Text style={styles.subCardCount}>{displayedTransactions.length} Transaksi</Text>
          </View>

          {/* Kartu Modal */}
          <View style={[styles.subCard, { borderColor: '#fed7aa' }]}>
            <View style={styles.subCardHeader}>
              <Text style={{ fontSize: 14 }}>📦</Text>
              <Text style={styles.subCardLabel}>Modal Belanja</Text>
            </View>
            <Text style={styles.subCardValueOrange}>Rp {totalModal.toLocaleString('id-ID')}</Text>
            <Text style={styles.subCardCount}>HPP Barang Terjual</Text>
          </View>
        </View>
      </View>

      {/* DAFTAR NOTA PENJUALAN */}
      <Text style={styles.subtitle}>Daftar Nota Penjualan:</Text>
      <FlatList
        data={displayedTransactions}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={{ paddingBottom: 30 }}
        renderItem={({ item }) => {
          const itemProfit =
            item.profit !== undefined
              ? item.profit
              : item.total_amount - (item.total_cost || 0);

          return (
            <TouchableOpacity
              style={styles.trxCard}
              onPress={() => openDetail(item)}
              activeOpacity={0.7}
            >
              <View style={styles.trxIconBox}>
                <Text style={{ fontSize: 20 }}>🧾</Text>
              </View>

              <View style={{ flex: 1, marginRight: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={styles.invoiceNumber}>{item.invoice_number}</Text>

                  <View
                    style={[
                      styles.methodBadge,
                      item.payment_method === 'QRIS'
                        ? { backgroundColor: '#dcfce7' }
                        : { backgroundColor: '#e0f2fe' },
                    ]}
                  >
                    <Text
                      style={[
                        styles.methodBadgeText,
                        item.payment_method === 'QRIS'
                          ? { color: '#15803d' }
                          : { color: '#0369a1' },
                      ]}
                    >
                      {item.payment_method === 'QRIS' ? '📱 QRIS' : '💵 Tunai'}
                    </Text>
                  </View>

                  {(item.discount_amount || 0) > 0 ? (
                    <View style={styles.discBadge}>
                      <Text style={styles.discBadgeText}>
                        Disc -{(item.discount_amount || 0).toLocaleString('id-ID')}
                      </Text>
                    </View>
                  ) : null}
                </View>

                <Text style={styles.trxDate}>{formatDateTime(item.created_at)}</Text>

                <Text style={styles.trxProfitText}>
                  Untung Bersih: +Rp {itemProfit.toLocaleString('id-ID')}
                </Text>
              </View>

              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.trxTotal}>
                  Rp {item.total_amount.toLocaleString('id-ID')}
                </Text>
                <Text style={styles.detailLink}>Lihat Nota ➔</Text>
              </View>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={{ fontSize: 32 }}>📂</Text>
            <Text style={styles.emptyText}>Tidak ada transaksi pada periode ini.</Text>
          </View>
        }
      />

      {/* MODAL PILIH BULAN */}
      <Modal visible={monthPickerVisible} transparent animationType="fade">
        <View style={styles.modalOverlayCenter}>
          <View style={styles.pickerModalContent}>
            <View style={styles.pickerHeader}>
              <Text style={styles.modalTitle}>📆 Riwayat Per Bulan</Text>
              <Text style={styles.pickerSubtitle}>
                Pilih bulan untuk melihat transaksi & keuntungannya:
              </Text>
            </View>

            <View style={styles.divider} />

            <FlatList
              data={availableMonths}
              keyExtractor={(item) => item.key}
              style={{ maxHeight: 320 }}
              renderItem={({ item }) => {
                const isSelected = item.key === selectedMonth;
                return (
                  <TouchableOpacity
                    style={[
                      styles.monthItem,
                      isSelected && styles.monthItemActive,
                    ]}
                    onPress={() => {
                      setSelectedMonth(item.key);
                      setFilterType('month');
                      setMonthPickerVisible(false);
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.monthItemLabel,
                          isSelected && styles.monthItemLabelActive,
                        ]}
                      >
                        {item.label}
                      </Text>
                      <Text style={styles.monthItemDetail}>
                        {item.count} Transaksi • Omset: Rp {item.totalOmset.toLocaleString('id-ID')}
                      </Text>
                    </View>
                    {isSelected ? (
                      <View style={styles.selectedBadge}>
                        <Text style={styles.selectedBadgeText}>✓ Aktif</Text>
                      </View>
                    ) : (
                      <Text style={styles.arrowSelect}>➔</Text>
                    )}
                  </TouchableOpacity>
                );
              }}
            />

            <View style={styles.divider} />

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => setMonthPickerVisible(false)}
            >
              <Text style={styles.closeBtnText}>Tutup</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL RINCIAN NOTA (BOTTOM SHEET STYLE) */}
      <Modal visible={modalVisible} transparent animationType="slide">
        <View style={styles.modalOverlayBottom}>
          <View style={styles.bottomSheetContent}>
            <View style={styles.dragHandle} />

            <View style={styles.modalHeaderRow}>
              <View>
                <Text style={styles.modalTitle}>🧾 Rincian Nota Penjualan</Text>
                <Text style={styles.modalInvoice}>No: {selectedTransaction?.invoice_number}</Text>
              </View>
              <TouchableOpacity
                onPress={() => setModalVisible(false)}
                style={styles.modalCloseBtn}
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.methodInfoRow}>
              <Text style={styles.methodInfoText}>
                Metode: <Text style={{ fontWeight: 'bold', color: '#0f172a' }}>{selectedTransaction?.payment_method || 'TUNAI'}</Text>
              </Text>
              <Text style={styles.methodInfoDate}>
                {selectedTransaction ? formatDateTime(selectedTransaction.created_at) : ''}
              </Text>
            </View>

            <View style={styles.divider} />

            <Text style={styles.itemsListTitle}>Barang Belanja:</Text>
            <FlatList
              data={selectedItems}
              keyExtractor={(item) => item.id.toString()}
              style={{ maxHeight: 180 }}
              renderItem={({ item }) => (
                <View style={styles.itemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName}>{item.product_name}</Text>
                    <Text style={styles.itemSub}>
                      Rp {item.price.toLocaleString('id-ID')} x {item.qty} (Modal: Rp {(item.cost_price || 0).toLocaleString('id-ID')})
                    </Text>
                  </View>
                  <Text style={styles.itemTotal}>
                    Rp {item.subtotal.toLocaleString('id-ID')}
                  </Text>
                </View>
              )}
            />

            <View style={styles.divider} />

            {/* RINGKASAN PEMBAYARAN */}
            <View style={styles.notaSummaryBox}>
              {(selectedTransaction?.discount_amount || 0) > 0 ? (
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabelOrange}>🏷️ Potongan Diskon:</Text>
                  <Text style={styles.summaryValOrange}>
                    -Rp {(selectedTransaction?.discount_amount || 0).toLocaleString('id-ID')}
                  </Text>
                </View>
              ) : null}

              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabelBold}>Total Belanja:</Text>
                <Text style={styles.summaryValBold}>
                  Rp {(selectedTransaction?.total_amount || 0).toLocaleString('id-ID')}
                </Text>
              </View>
            </View>

            {/* KOTAK UNTUNG BERSIH NOTA */}
            <View style={styles.modalProfitBox}>
              <Text style={{ fontSize: 20 }}>💰</Text>
              <View>
                <Text style={styles.modalProfitLabel}>Keuntungan Bersih Nota Ini:</Text>
                <Text style={styles.modalProfitText}>
                  +Rp {(selectedTransaction?.profit || 0).toLocaleString('id-ID')}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={styles.waBtn}
              onPress={shareReceiptToWhatsApp}
              activeOpacity={0.8}
            >
              <Text style={styles.waBtnText}>📲 Kirim Struk ke WhatsApp</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.deleteBtn}
              onPress={openDeleteConfirmation}
              activeOpacity={0.8}
            >
              <Text style={styles.deleteBtnText}>🗑️ Hapus Transaksi (Kembalikan Stok)</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => setModalVisible(false)}
            >
              <Text style={styles.closeBtnText}>Tutup</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL KONFIRMASI HAPUS TRANSAKSI (CUSTOM UI/UX FINTECH STYLE) */}
      <Modal visible={deleteModalVisible} transparent animationType="fade">
        <View style={styles.confirmOverlay}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIconCircle}>
              <Text style={{ fontSize: 32 }}>🗑️</Text>
            </View>

            <Text style={styles.confirmTitle}>Hapus Transaksi?</Text>
            <Text style={styles.confirmSubtitle}>
              Tindakan ini permanen & tidak dapat dibatalkan.
            </Text>

            {/* KARTU INFO TRANSAKSI */}
            <View style={styles.confirmInfoCard}>
              <View style={styles.confirmInfoRow}>
                <Text style={styles.confirmInfoLabel}>No. Nota:</Text>
                <Text style={styles.confirmInfoInvoice}>
                  {selectedTransaction?.invoice_number}
                </Text>
              </View>

              <View style={styles.confirmInfoRow}>
                <Text style={styles.confirmInfoLabel}>Metode Bayar:</Text>
                <View style={styles.confirmMethodBadge}>
                  <Text style={styles.confirmMethodBadgeText}>
                    {selectedTransaction?.payment_method || 'TUNAI'}
                  </Text>
                </View>
              </View>

              <View style={[styles.confirmInfoRow, styles.confirmInfoTotalRow]}>
                <Text style={styles.confirmInfoTotalLabel}>Total Belanja:</Text>
                <Text style={styles.confirmInfoTotalVal}>
                  Rp {(selectedTransaction?.total_amount || 0).toLocaleString('id-ID')}
                </Text>
              </View>
            </View>

            {/* KOTAK INFORMASI PENGEMBALIAN STOK */}
            <View style={styles.confirmStockNotice}>
              <Text style={{ fontSize: 20 }}>📦</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.confirmStockTitle}>Stok Otomatis Dikembalikan</Text>
                <Text style={styles.confirmStockDesc}>
                  Sebanyak <Text style={{ fontWeight: 'bold', color: '#166534' }}>{selectedItems.length} jenis barang</Text> akan otomatis dikembalikan ke inventaris toko.
                </Text>
              </View>
            </View>

            {/* TOMBOL AKSI */}
            <View style={styles.confirmActionCol}>
              <TouchableOpacity
                style={styles.btnExecuteDelete}
                onPress={executeDeleteTransaction}
                activeOpacity={0.8}
              >
                <Text style={styles.btnExecuteDeleteText}>🗑️ Ya, Hapus & Kembalikan Stok</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.btnCancelDelete}
                onPress={cancelDeleteConfirmation}
                activeOpacity={0.7}
              >
                <Text style={styles.btnCancelDeleteText}>Batal, Jangan Hapus</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL NOTIFIKASI SUKSES HAPUS TRANSAKSI (CUSTOM UI/UX FINTECH STYLE) */}
      <Modal visible={deleteSuccessModalVisible} transparent animationType="fade">
        <View style={styles.confirmOverlay}>
          <View style={styles.successCard}>
            <View style={styles.successIconCircle}>
              <Text style={{ fontSize: 32 }}>✅</Text>
            </View>

            <Text style={styles.successTitle}>Transaksi Berhasil Dihapus!</Text>
            <Text style={styles.successSubtitle}>
              Data keuangan & stok barang telah diperbarui secara otomatis.
            </Text>

            {/* RINGKASAN NOTA YANG DIHAPUS */}
            <View style={styles.successInfoCard}>
              <View style={styles.confirmInfoRow}>
                <Text style={styles.confirmInfoLabel}>No. Nota:</Text>
                <Text style={styles.confirmInfoInvoice}>{deletedInfo?.invoice}</Text>
              </View>

              <View style={styles.confirmInfoRow}>
                <Text style={styles.confirmInfoLabel}>Nominal Terkoreksi:</Text>
                <Text style={[styles.confirmInfoTotalVal, { color: '#dc2626', textDecorationLine: 'line-through' }]}>
                  Rp {(deletedInfo?.total || 0).toLocaleString('id-ID')}
                </Text>
              </View>

              <View style={[styles.confirmInfoRow, styles.confirmInfoTotalRow]}>
                <Text style={styles.confirmInfoTotalLabel}>Laporan Keuangan:</Text>
                <View style={styles.successKoreksiBadge}>
                  <Text style={styles.successKoreksiBadgeText}>✓ Omset Terpotong</Text>
                </View>
              </View>
            </View>

            {/* KOTAK STATUS PENGEMBALIAN STOK */}
            <View style={styles.successStockBox}>
              <Text style={{ fontSize: 22 }}>📦</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.successStockTitle}>Stok Telah Dikembalikan</Text>
                <Text style={styles.successStockDesc}>
                  Sebanyak <Text style={{ fontWeight: 'bold', color: '#166534' }}>{deletedInfo?.itemCount} jenis barang</Text> telah bertambah kembali ke inventaris toko.
                </Text>
              </View>
            </View>

            {/* TOMBOL TUTUP / SELESAI */}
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

      {/* ============================================================== */}
      {/* MODAL PUSAT EKSPOR & BACKUP DATABASE (FINTECH STYLE)           */}
      {/* ============================================================== */}
      <Modal visible={backupModalVisible} transparent animationType="fade">
        <View style={styles.confirmOverlay}>
          <View style={styles.backupCard}>
            <View style={styles.backupHeaderRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={styles.backupIconCircle}>
                  <Text style={{ fontSize: 24 }}>📥</Text>
                </View>
                <View>
                  <Text style={styles.backupTitle}>Pusat Ekspor & Cadangan</Text>
                  <Text style={styles.backupSubtitle}>Simpan ke Excel atau cadangkan ke Google Drive</Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => setBackupModalVisible(false)}
                style={styles.backupCloseBtn}
              >
                <Text style={styles.backupCloseBtnText}>✕</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.divider} />

            {isExporting ? (
              <View style={styles.loadingBox}>
                <ActivityIndicator size="large" color="#16a34a" />
                <Text style={styles.loadingText}>Sedang menyiapkan file dokumen...</Text>
              </View>
            ) : (
              <View style={styles.backupOptionsList}>
                {/* Opsi Unggulan: Sinkronisasi Cloud (Supabase) */}
                <TouchableOpacity
                  style={[styles.backupOptionCard, { borderColor: '#86efac', backgroundColor: '#f0fdf4' }]}
                  onPress={handleCloudSync}
                  activeOpacity={0.7}
                >
                  <View style={[styles.backupOptionIconBox, { backgroundColor: '#dcfce7' }]}>
                    <Text style={{ fontSize: 24 }}>☁️</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={[styles.backupOptionTitle, { color: '#15803d' }]}>Sinkronkan ke Cloud</Text>
                      <View style={[styles.formatBadge, { backgroundColor: '#bbf7d0' }]}>
                        <Text style={[styles.formatBadgeText, { color: '#166534' }]}>Supabase Online</Text>
                      </View>
                    </View>
                    <Text style={styles.backupOptionDesc}>
                      Unggah produk & transaksi lokal ke database Supabase agar tersimpan aman di cloud & sinkron online.
                    </Text>
                  </View>
                  <Text style={[styles.backupChevron, { color: '#16a34a' }]}>➔</Text>
                </TouchableOpacity>

                {/* Opsi 1: Laporan Penjualan Excel / CSV */}
                <TouchableOpacity
                  style={styles.backupOptionCard}
                  onPress={handleExportSales}
                  activeOpacity={0.7}
                >
                  <View style={[styles.backupOptionIconBox, { backgroundColor: '#dcfce7' }]}>
                    <Text style={{ fontSize: 22 }}>📊</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={styles.backupOptionTitle}>Laporan Penjualan</Text>
                      <View style={[styles.formatBadge, { backgroundColor: '#dcfce7' }]}>
                        <Text style={[styles.formatBadgeText, { color: '#166534' }]}>Excel / CSV</Text>
                      </View>
                    </View>
                    <Text style={styles.backupOptionDesc}>
                      Ekspor {displayedTransactions.length} nota ({filterType === 'today' ? 'Hari Ini' : filterType === 'month' ? currentMonthLabel : 'Semua Periode'}) lengkap dengan omset, modal & laba.
                    </Text>
                  </View>
                  <Text style={styles.backupChevron}>➔</Text>
                </TouchableOpacity>

                {/* Opsi 2: Katalog & Sisa Stok Excel / CSV */}
                <TouchableOpacity
                  style={styles.backupOptionCard}
                  onPress={handleExportInventory}
                  activeOpacity={0.7}
                >
                  <View style={[styles.backupOptionIconBox, { backgroundColor: '#e0f2fe' }]}>
                    <Text style={{ fontSize: 22 }}>📦</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={styles.backupOptionTitle}>Katalog & Sisa Stok</Text>
                      <View style={[styles.formatBadge, { backgroundColor: '#e0f2fe' }]}>
                        <Text style={[styles.formatBadgeText, { color: '#0369a1' }]}>Excel / CSV</Text>
                      </View>
                    </View>
                    <Text style={styles.backupOptionDesc}>
                      Daftar semua barang toko, modal, harga jual, dan total aset inventaris untuk stock opname.
                    </Text>
                  </View>
                  <Text style={styles.backupChevron}>➔</Text>
                </TouchableOpacity>

                {/* Opsi 3: Cadangkan Database Penuh (JSON) */}
                <TouchableOpacity
                  style={styles.backupOptionCard}
                  onPress={handleFullBackup}
                  activeOpacity={0.7}
                >
                  <View style={[styles.backupOptionIconBox, { backgroundColor: '#fef3c7' }]}>
                    <Text style={{ fontSize: 22 }}>🛡️</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={styles.backupOptionTitle}>Cadangan Penuh Database</Text>
                      <View style={[styles.formatBadge, { backgroundColor: '#fef3c7' }]}>
                        <Text style={[styles.formatBadgeText, { color: '#b45309' }]}>JSON Backup</Text>
                      </View>
                    </View>
                    <Text style={styles.backupOptionDesc}>
                      Simpan 100% data barang & riwayat ke satu file cadangan aman. Cocok untuk backup berkala.
                    </Text>
                  </View>
                  <Text style={styles.backupChevron}>➔</Text>
                </TouchableOpacity>

                {/* Opsi 4: Pulihkan Data dari Cadangan (Restore) */}
                <TouchableOpacity
                  style={[styles.backupOptionCard, styles.restoreOptionCard]}
                  onPress={handleRestoreDatabase}
                  activeOpacity={0.7}
                >
                  <View style={[styles.backupOptionIconBox, { backgroundColor: '#f1f5f9' }]}>
                    <Text style={{ fontSize: 22 }}>♻️</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={styles.backupOptionTitle}>Pulihkan Data (Restore)</Text>
                      <View style={[styles.formatBadge, { backgroundColor: '#f1f5f9' }]}>
                        <Text style={[styles.formatBadgeText, { color: '#475569' }]}>Impor JSON</Text>
                      </View>
                    </View>
                    <Text style={styles.backupOptionDesc}>
                      Pulihkan data barang & nota penjualan jika Anda berganti HP atau baru menginstal ulang.
                    </Text>
                  </View>
                  <Text style={styles.backupChevron}>➔</Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              style={styles.backupCancelBtn}
              onPress={() => setBackupModalVisible(false)}
            >
              <Text style={styles.backupCancelBtnText}>Tutup</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* ============================================================== */}
      {/* MODAL HASIL FEEDBACK EKSPOR / RESTORE (FINTECH UI)             */}
      {/* ============================================================== */}
      <Modal visible={feedbackModal.visible} transparent animationType="fade">
        <View style={styles.confirmOverlay}>
          <View style={styles.successCard}>
            <View
              style={[
                styles.successIconCircle,
                feedbackModal.type === 'error' && { backgroundColor: '#fee2e2' },
                feedbackModal.type === 'warning' && { backgroundColor: '#fef3c7' },
              ]}
            >
              <Text style={{ fontSize: 32 }}>
                {feedbackModal.type === 'success'
                  ? '✅'
                  : feedbackModal.type === 'warning'
                  ? '⚠️'
                  : feedbackModal.type === 'error'
                  ? '❌'
                  : 'ℹ️'}
              </Text>
            </View>

            <Text style={styles.successTitle}>{feedbackModal.title}</Text>
            {feedbackModal.subtitle ? (
              <Text style={styles.successSubtitle}>{feedbackModal.subtitle}</Text>
            ) : null}

            {feedbackModal.message ? (
              <View style={styles.feedbackMessageBox}>
                <Text style={styles.feedbackMessageText}>{feedbackModal.message}</Text>
              </View>
            ) : null}

            {feedbackModal.details && feedbackModal.details.length > 0 ? (
              <View style={styles.successInfoCard}>
                {feedbackModal.details.map((d, i) => (
                  <View key={i} style={styles.confirmInfoRow}>
                    <Text style={styles.confirmInfoLabel}>{d.label}:</Text>
                    <Text
                      style={[
                        styles.confirmInfoInvoice,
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
                styles.btnSuccessDone,
                feedbackModal.type === 'error' && { backgroundColor: '#dc2626' },
                feedbackModal.type === 'warning' && { backgroundColor: '#d97706' },
              ]}
              onPress={() => setFeedbackModal((prev) => ({ ...prev, visible: false }))}
              activeOpacity={0.8}
            >
              <Text style={styles.btnSuccessDoneText}>Mengerti ✓</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#f8fafc', paddingTop: 48 },
  title: { fontSize: 20, fontWeight: 'bold', color: '#0f172a', marginBottom: 12 },
  subtitle: { fontSize: 15, fontWeight: 'bold', color: '#334155', marginVertical: 8 },

  // Filter Buttons
  filterRow: { flexDirection: 'row', gap: 6, marginBottom: 10 },
  filterBtn: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 20, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e2e8f0' },
  filterBtnActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  filterText: { fontSize: 11, fontWeight: '600', color: '#64748b' },
  filterTextActive: { color: '#ffffff', fontWeight: 'bold' },

  // Month Selector Bar
  monthSelectorBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 10,
  },
  monthSelectorIcon: { fontSize: 20 },
  monthSelectorSubtitle: { fontSize: 10, color: '#1e40af', fontWeight: '500' },
  monthSelectorTitle: { fontSize: 14, fontWeight: 'bold', color: '#1d4ed8' },
  changeMonthBadge: {
    backgroundColor: '#2563eb',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  changeMonthText: { color: '#ffffff', fontSize: 11, fontWeight: 'bold' },

  // Financial Container (Fintech Style)
  financialContainer: { marginBottom: 10 },

  // Hero Card: Laba Bersih
  heroCard: {
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 14,
    padding: 14,
    marginBottom: 8,
    elevation: 1,
    shadowColor: '#16a34a',
    shadowOpacity: 0.05,
    shadowRadius: 6,
  },
  heroTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroLabel: { fontSize: 13, fontWeight: 'bold', color: '#166534' },
  marginBadge: { backgroundColor: '#dcfce7', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, borderWidth: 1, borderColor: '#86efac' },
  marginBadgeText: { fontSize: 11, fontWeight: 'bold', color: '#15803d' },
  heroValue: { fontSize: 24, fontWeight: 'bold', color: '#15803d', marginVertical: 4 },
  heroSub: { fontSize: 11, color: '#4ade80', fontWeight: '600' },

  // Sub Cards: Omset & Modal
  subCardsRow: { flexDirection: 'row', gap: 8 },
  subCard: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    elevation: 1,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 4,
  },
  subCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 },
  subCardLabel: { fontSize: 11, fontWeight: 'bold', color: '#64748b' },
  subCardValueBlue: { fontSize: 15, fontWeight: 'bold', color: '#0284c7' },
  subCardValueOrange: { fontSize: 15, fontWeight: 'bold', color: '#ea580c' },
  subCardCount: { fontSize: 10, color: '#94a3b8', marginTop: 2 },

  // Transaction Card
  trxCard: {
    backgroundColor: '#ffffff',
    padding: 12,
    borderRadius: 14,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#f1f5f9',
    elevation: 1,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 4,
  },
  trxIconBox: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#f8fafc',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  invoiceNumber: { fontSize: 13, fontWeight: 'bold', color: '#0f172a' },
  methodBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  methodBadgeText: { fontSize: 10, fontWeight: 'bold' },
  discBadge: { backgroundColor: '#ffedd5', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  discBadgeText: { fontSize: 10, fontWeight: 'bold', color: '#ea580c' },
  trxDate: { fontSize: 11, color: '#64748b', marginTop: 2 },
  trxProfitText: { fontSize: 11, color: '#059669', fontWeight: 'bold', marginTop: 2 },
  trxTotal: { fontSize: 15, fontWeight: 'bold', color: '#0f172a' },
  detailLink: { fontSize: 11, color: '#2563eb', marginTop: 2, fontWeight: '600' },
  emptyContainer: { alignItems: 'center', paddingVertical: 40 },
  emptyText: { textAlign: 'center', color: '#94a3b8', marginTop: 8, fontSize: 13 },

  // Bottom Sheet Modal Rincian Nota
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
    marginBottom: 6,
  },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#0f172a' },
  modalInvoice: { fontSize: 12, color: '#64748b', marginTop: 1 },
  modalCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: { fontSize: 13, fontWeight: 'bold', color: '#64748b' },

  methodInfoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  methodInfoText: { fontSize: 12, color: '#475569' },
  methodInfoDate: { fontSize: 11, color: '#64748b' },
  divider: { height: 1, backgroundColor: '#e2e8f0', marginVertical: 10 },
  itemsListTitle: { fontSize: 12, fontWeight: 'bold', color: '#475569', marginBottom: 6 },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  itemName: { fontSize: 13, fontWeight: '600', color: '#1e293b' },
  itemSub: { fontSize: 11, color: '#64748b' },
  itemTotal: { fontSize: 13, fontWeight: 'bold', color: '#0f172a' },

  notaSummaryBox: { backgroundColor: '#f8fafc', padding: 10, borderRadius: 8, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 8 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  summaryLabelOrange: { fontSize: 12, fontWeight: 'bold', color: '#ea580c' },
  summaryValOrange: { fontSize: 12, fontWeight: 'bold', color: '#ea580c' },
  summaryLabelBold: { fontSize: 14, fontWeight: 'bold', color: '#0f172a' },
  summaryValBold: { fontSize: 15, fontWeight: 'bold', color: '#16a34a' },

  modalProfitBox: {
    backgroundColor: '#f0fdf4',
    padding: 10,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  modalProfitLabel: { fontSize: 11, color: '#166534' },
  modalProfitText: { color: '#166534', fontWeight: 'bold', fontSize: 14 },
  waBtn: { backgroundColor: '#16a34a', padding: 12, borderRadius: 10, alignItems: 'center', marginBottom: 8 },
  waBtnText: { color: '#ffffff', fontWeight: 'bold', fontSize: 14 },
  deleteBtn: {
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    padding: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 8,
  },
  deleteBtnText: { color: '#e11d48', fontWeight: 'bold', fontSize: 13 },
  closeBtn: { backgroundColor: '#0f172a', padding: 12, borderRadius: 10, alignItems: 'center' },
  closeBtnText: { color: '#ffffff', fontWeight: 'bold' },

  // Center Modal (Pilih Bulan)
  modalOverlayCenter: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 20 },
  pickerModalContent: { backgroundColor: '#ffffff', borderRadius: 16, padding: 20 },
  pickerHeader: { marginBottom: 4 },
  pickerSubtitle: { fontSize: 12, color: '#64748b', marginTop: 2 },
  monthItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 8,
    backgroundColor: '#f8fafc',
  },
  monthItemActive: { borderColor: '#2563eb', backgroundColor: '#eff6ff' },
  monthItemLabel: { fontSize: 14, fontWeight: 'bold', color: '#0f172a' },
  monthItemLabelActive: { color: '#1d4ed8' },
  monthItemDetail: { fontSize: 11, color: '#64748b', marginTop: 2 },
  selectedBadge: { backgroundColor: '#2563eb', paddingVertical: 3, paddingHorizontal: 8, borderRadius: 12 },
  selectedBadgeText: { color: '#ffffff', fontSize: 11, fontWeight: 'bold' },
  arrowSelect: { fontSize: 14, color: '#94a3b8' },

  // Custom Confirmation Modal Styles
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
  confirmInfoInvoice: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  confirmMethodBadge: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  confirmMethodBadgeText: {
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
    fontSize: 14,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  confirmInfoTotalVal: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#e11d48',
  },
  confirmStockNotice: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 12,
    padding: 10,
    marginBottom: 16,
  },
  confirmStockTitle: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#166534',
  },
  confirmStockDesc: {
    fontSize: 11,
    color: '#15803d',
    marginTop: 1,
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

  // Custom Success Deleted Modal Styles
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
    marginBottom: 14,
  },
  successInfoCard: {
    width: '100%',
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 10,
  },
  successKoreksiBadge: {
    backgroundColor: '#fef2f2',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#fee2e2',
  },
  successKoreksiBadgeText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#dc2626',
  },
  successStockBox: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#f0fdf4',
    borderWidth: 1,
    borderColor: '#bbf7d0',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  successStockTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#166534',
  },
  successStockDesc: {
    fontSize: 11,
    color: '#15803d',
    marginTop: 2,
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

  // STYLING HEADER ROW & TOMBOL BACKUP
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#64748b',
    marginTop: -8,
  },
  backupHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ffffff',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    elevation: 1,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  backupHeaderIcon: {
    fontSize: 15,
  },
  backupHeaderBtnText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#0f172a',
  },

  // STYLING MODAL EKSPOR & BACKUP
  backupCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 20,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  backupHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  backupIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#dcfce7',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#bbf7d0',
  },
  backupTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  backupSubtitle: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  backupCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backupCloseBtnText: {
    fontSize: 14,
    color: '#64748b',
    fontWeight: 'bold',
  },
  backupOptionsList: {
    gap: 10,
    marginVertical: 4,
  },
  backupOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  restoreOptionCard: {
    backgroundColor: '#ffffff',
    borderStyle: 'dashed',
    borderColor: '#cbd5e1',
  },
  backupOptionIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backupOptionTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  formatBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  formatBadgeText: {
    fontSize: 9,
    fontWeight: 'bold',
  },
  backupOptionDesc: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
    lineHeight: 15,
  },
  backupChevron: {
    fontSize: 14,
    color: '#94a3b8',
    fontWeight: 'bold',
  },
  loadingBox: {
    paddingVertical: 32,
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 13,
    color: '#475569',
    fontWeight: '600',
  },
  backupCancelBtn: {
    width: '100%',
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 12,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
  },
  backupCancelBtnText: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: 'bold',
  },

  // STYLING FEEDBACK MODAL
  feedbackMessageBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
    width: '100%',
  },
  feedbackMessageText: {
    fontSize: 11,
    color: '#334155',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    textAlign: 'center',
  },
});