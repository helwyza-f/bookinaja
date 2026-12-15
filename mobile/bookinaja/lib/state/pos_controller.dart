import 'dart:async';
import 'package:flutter/foundation.dart';
import '../models/customer_payment.dart';
import '../models/menu_item.dart';
import '../models/pos_order.dart';
import '../models/pos_promo_option.dart';
import '../models/pricing_preview.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../ui/haptics.dart';
import '../repositories/pos_repository.dart';
import 'async_value.dart';
import 'pos_feed_controller.dart';

/// Hasil transaksi kasir terakhir (untuk layar ringkasan).
class PosResult {
  final String orderNumber;
  final int total;
  final bool
  awaitingVerification; // true untuk pembayaran manual (menunggu verifikasi)
  final int? cashReceived; // untuk cash
  final List<PosOrderLine> items; // rincian item untuk struk
  final String paymentMethod; // label metode bayar untuk struk
  final DateTime? createdAt; // waktu order untuk struk
  // Rincian harga agar nota SINKRON saat ada aturan harga fleksibel / promo:
  // subtotal baris + ruleDiscount (delta happy hour, dsb) − promoDiscount = total.
  final int ruleDiscount; // delta aturan harga (negatif = turun)
  final String ruleNames; // nama aturan terpakai (untuk label baris)
  final int promoDiscount; // potongan promo (positif = nilai diskon)
  final String
  discountLabel; // label baris potongan di nota (mis. "Promo DISKON 10%")
  // Status di nota: 'Lunas' (default, jalur bayar) atau mis. 'Belum dibayar' /
  // 'Belum lunas' untuk tagihan bon terbuka. [paidAmount]/[balanceDue] > 0
  // memunculkan baris Dibayar/Sisa.
  final String statusLabel;
  final int paidAmount;
  final int balanceDue;
  const PosResult({
    required this.orderNumber,
    required this.total,
    this.awaitingVerification = false,
    this.cashReceived,
    this.items = const [],
    this.paymentMethod = '',
    this.createdAt,
    this.ruleDiscount = 0,
    this.ruleNames = '',
    this.promoDiscount = 0,
    this.discountLabel = '',
    this.statusLabel = 'Lunas',
    this.paidAmount = 0,
    this.balanceDue = 0,
  });

  /// Nota belum lunas (tagihan bon terbuka / sebagian dibayar).
  bool get isUnpaidBill => statusLabel != 'Lunas';

  /// Bangun hasil/nota dari order kasir yang sudah termuat - SATU jalur agar
  /// nota selalu memuat aturan harga & potongan (promo/poin) dan jumlah baris
  /// sinkron dengan Total.
  factory PosResult.fromOrder(
    PosOrder order, {
    required String paymentMethod,
    int? cashReceived,
  }) {
    final name = order.promoName.isNotEmpty ? order.promoName : order.promoCode;
    final label = order.promoCode.isNotEmpty
        ? 'Promo $name'
        : (order.loyaltyPointsUsed > 0 ? 'Tukar poin' : 'Diskon');
    return PosResult(
      orderNumber: order.orderNumber,
      total: order.grandTotal,
      cashReceived: cashReceived,
      items: order.items,
      paymentMethod: paymentMethod,
      createdAt: order.createdAt,
      ruleDiscount: order.ruleDiscount,
      ruleNames: order.ruleNames,
      promoDiscount: order.discountAmount,
      discountLabel: label,
      statusLabel: _statusLabelFor(order),
      paidAmount: order.paidAmount,
      balanceDue: order.balanceDue,
    );
  }

  static String _statusLabelFor(PosOrder o) {
    final s = o.status.toLowerCase();
    if (s == 'cancelled' || s == 'canceled' || s == 'void') return 'Dibatalkan';
    if (o.balanceDue <= 0 &&
        (o.paidAmount > 0 || s == 'completed' || s == 'paid'))
      return 'Lunas';
    if (o.paidAmount > 0) return 'Belum lunas';
    if (s == 'open' || s == 'pending_payment') return 'Belum dibayar';
    return 'Lunas';
  }

  /// Jumlah subtotal baris (harga dasar, sebelum aturan & promo).
  int get itemsSubtotal => items.fold(0, (a, l) => a + l.subtotal);

  int get change => cashReceived == null
      ? 0
      : (cashReceived! - total).clamp(0, cashReceived!);
}

/// Kasir/POS: memuat menu, kelola keranjang, buat order, dan bayar
/// (tunai atau non-tunai dengan bukti). Order dibuat sekali lalu dipakai
/// ulang saat retry agar tidak menumpuk order duplikat.
class PosController extends ChangeNotifier {
  PosController(this._repo, {required bool Function() pricingFeatureEnabled})
    : _pricingFeatureEnabled = pricingFeatureEnabled {
    // Menu kasir ikut ter-refresh realtime saat katalog F&B berubah di layar/
    // perangkat lain (event `fnb.changed` dari backend).
    _realtimeSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
  }
  final PosRepository _repo;
  final bool Function() _pricingFeatureEnabled;

  StreamSubscription<RealtimeEvent>? _realtimeSub;
  Timer? _menuRefreshDebounce;

  AsyncValue<List<MenuItem>> _menu = const AsyncValue.loading();
  AsyncValue<List<MenuItem>> get menu => _menu;

  // Cache pesanan Terbuka & Riwayat. Dimuat SEKALI lalu di-serve dari cache;
  // TIDAK fetch ulang tiap layar dibuka. Reload hanya saat (a) diminta paksa
  // (pull-to-refresh) atau (b) ada event realtime order → listen & rebuild.
  AsyncValue<List<PosOrder>> _openOrders = const AsyncValue.loading();
  AsyncValue<List<PosOrder>> get openOrders => _openOrders;
  AsyncValue<List<PosOrder>> _history = const AsyncValue.loading();
  AsyncValue<List<PosOrder>> get history => _history;
  // Riwayat: rentang aktif + ringkasan seluruh rentang (server) + paging.
  String historyRange = 'week';
  String historySearch = '';
  bool historyRefreshing = false; // ganti rentang/cari: data lama tetap tampil
  int historyTotal = 0;
  int historyAmount = 0;
  bool historyLoadingMore = false;
  int _historySeq = 0;
  bool get historyHasMore => (_history.data?.length ?? 0) < historyTotal;

  void setHistoryRange(String r) {
    if (r == historyRange) return;
    historyRange = r;
    loadHistory(silent: true);
  }

  void setHistorySearch(String q) {
    if (q.trim() == historySearch.trim()) return;
    historySearch = q;
    loadHistory(silent: true);
  }

  Future<void> loadMoreHistory() async {
    final cur = _history.data;
    if (cur == null || historyLoadingMore || !historyHasMore) return;
    historyLoadingMore = true;
    notifyListeners();
    final seq = _historySeq;
    try {
      final p = await _repo.historyPage(
        range: historyRange,
        search: historySearch,
        offset: cur.length,
      );
      if (seq == _historySeq) _history = AsyncValue.data([...cur, ...p.items]);
    } catch (_) {
      // biarkan; scroll berikutnya mencoba lagi
    }
    historyLoadingMore = false;
    notifyListeners();
  }

  Timer? _ordersRefreshDebounce;

  /// Ada item yg stoknya dihitung (terlacak/resep) → katalog perlu ikut segar.
  bool get _menuHasStock =>
      (_menu.data ?? const []).any((m) => m.trackStock || m.hasRecipe);

  void _onRealtimeEvent(RealtimeEvent event) {
    final type = event.type.toLowerCase();
    final entity = (event.entityType ?? '').toLowerCase();
    // Menu F&B berubah → reload katalog.
    if (type == 'fnb.changed' || entity == 'fnb') {
      _menuRefreshDebounce?.cancel();
      _menuRefreshDebounce = Timer(const Duration(milliseconds: 400), () {
        if (_menu.hasData) load(silent: true);
      });
      return;
    }
    // Event yang bisa mengubah daftar pesanan (dibuat/diubah/ditutup/dibayar,
    // termasuk pembayaran booking & tutup sesi) → invalidasi cache & rebuild.
    // Debounce agar rentetan perubahan jadi satu reload.
    if (type.startsWith('order') ||
        type.startsWith('payment') ||
        type.startsWith('booking') ||
        type.startsWith('session') ||
        entity == 'order' ||
        entity == 'sales_order') {
      _ordersRefreshDebounce?.cancel();
      _ordersRefreshDebounce = Timer(const Duration(milliseconds: 400), () {
        if (_openOrders.hasData) loadOpenOrders(silent: true);
        if (_history.hasData) loadHistory(silent: true);
        // Penjualan/hapus order memotong/mengembalikan stok item terlacak →
        // sisa stok di katalog kasir ikut diperbarui.
        if (_menu.hasData && _menuHasStock) load(silent: true);
      });
    }
  }

  @override
  void dispose() {
    _priceVersion++;
    _realtimeSub?.cancel();
    _menuRefreshDebounce?.cancel();
    _ordersRefreshDebounce?.cancel();
    _priceDebounce?.cancel();
    super.dispose();
  }

  /// Muat pesanan terbuka ke cache. [silent]=refresh latar (tak kosongkan cache
  /// → tak kedip). Aman dipanggil dari build via ensureOpenOrders().
  Future<void> loadOpenOrders({bool silent = false}) async {
    if (!silent || !_openOrders.hasData) {
      _openOrders = const AsyncValue.loading();
      notifyListeners();
    }
    try {
      _openOrders = AsyncValue.data(await _repo.listOpenOrders());
    } catch (e) {
      _openOrders = AsyncValue.error(e);
    }
    notifyListeners();
  }

  /// Muat riwayat ke cache. Sama polanya dengan [loadOpenOrders].
  Future<void> loadHistory({bool silent = false}) async {
    if (!silent || !_history.hasData) {
      _history = const AsyncValue.loading();
      notifyListeners();
    }
    try {
      final seq = ++_historySeq;
      historyRefreshing = true;
      notifyListeners();
      final p = await _repo.historyPage(
        range: historyRange,
        search: historySearch,
      );
      if (seq != _historySeq) return;
      historyRefreshing = false;
      historyTotal = p.total;
      historyAmount = p.amount;
      _history = AsyncValue.data(p.items);
    } catch (e) {
      historyRefreshing = false;
      _history = AsyncValue.error(e);
    }
    notifyListeners();
  }

  /// Bersihkan semua cache per-tenant saat masuk workspace. PosController hidup
  /// di level app (tak dibuat ulang saat ganti workspace) - tanpa ini Riwayat /
  /// bon terbuka / menu tenant SEBELUMNYA tetap tampil, dan membukanya memicu
  /// "sales order not found" (order milik tenant lain).
  void resetForWorkspace() {
    _openEnsured = false;
    _historyEnsured = false;
    _openOrders = const AsyncValue.loading();
    _history = const AsyncValue.loading();
    historySearch = '';
    historyRange = 'week';
    _menu = const AsyncValue.loading();
    paymentMethods = const [];
    _cart.clear();
    _clearPricing();
    _pendingOrderId = null;
    lastResult = null;
    _resetPromo();
    _resetCustomer();
    notifyListeners();
  }

  // Guard "muat sekali": ensure*() hanya memicu fetch pertama kali. Buka layar
  // berikutnya di-serve dari cache; reload nyata lewat event realtime / paksa.
  bool _openEnsured = false;
  bool _historyEnsured = false;

  /// Dipanggil layar Pesanan saat build. Fetch hanya sekali (pertama); setelah
  /// itu cache dipakai apa adanya sampai ada event realtime order.
  void ensureOpenOrders() {
    if (_openEnsured) return;
    _openEnsured = true;
    loadOpenOrders();
  }

  /// Lazy: riwayat baru dimuat saat tab Riwayat pertama kali dibuka.
  void ensureHistory() {
    if (_historyEnsured) return;
    _historyEnsured = true;
    loadHistory();
  }

  final Map<String, CartLine> _cart = {};
  String category = 'Semua';
  String query = '';

  bool submitting = false; // sedang melunasi/mengirim bukti
  String? checkoutError;

  // Pelanggan opsional untuk order kasir (walk-in). Bisa dari daftar (id) atau
  // input baru (nama+HP → find-or-create by phone di server). Direset per order.
  String? customerId;
  String? customerName;
  String? customerPhone;

  bool get hasCustomer =>
      (customerName != null && customerName!.trim().isNotEmpty) ||
      (customerPhone != null && customerPhone!.trim().isNotEmpty);

  /// Set pelanggan terpilih. [id] diisi bila dari daftar existing; untuk
  /// pelanggan baru cukup [name]+[phone].
  void setCustomer({String? id, String? name, String? phone}) {
    customerId = (id != null && id.trim().isNotEmpty) ? id.trim() : null;
    customerName = (name != null && name.trim().isNotEmpty)
        ? name.trim()
        : null;
    customerPhone = (phone != null && phone.trim().isNotEmpty)
        ? phone.trim()
        : null;
    // Promo bisa bergantung pelanggan (kuota per pelanggan) → cek ulang.
    if (_hasCartDiscount && !_discountOnOrder) _schedulePricePreview();
    notifyListeners();
    // Perbarui saldo poin untuk menawarkan opsi tukar poin (hanya bila id dikenal).
    unawaited(refreshPointsBalance());
  }

  void clearCustomer() {
    customerId = null;
    customerName = null;
    customerPhone = null;
    pointsAvailable = false;
    pointsBalance = 0;
    pointsRpPerPoint = 0;
    if (_hasCartDiscount && !_discountOnOrder) _schedulePricePreview();
    notifyListeners();
  }

  // Meja opsional untuk order kasir (walk-in). Hanya relasi/label - tidak
  // mengubah channel order (tetap "kasir"). Direset per order, sama seperti
  // pelanggan. Baris meja di UI hanya tampil bila tenant punya meja aktif.
  String? tableId;
  String? tableLabel;

  bool get hasTable => tableId != null && tableId!.trim().isNotEmpty;

  /// Ikat order ke meja terpilih ([id] dari daftar `/tables`, [label] untuk
  /// tampil di chip). Kosongkan lewat [clearTable].
  void setTable({required String id, String? label}) {
    tableId = id.trim().isNotEmpty ? id.trim() : null;
    tableLabel = (label != null && label.trim().isNotEmpty)
        ? label.trim()
        : null;
    notifyListeners();
  }

  void clearTable() {
    tableId = null;
    tableLabel = null;
    notifyListeners();
  }

  // Order yang sudah dibuat untuk cart saat ini tapi belum lunas (mis.
  // settle/submit gagal di tengah jalan). Dipakai ulang saat retry agar
  // tidak menumpuk order duplikat/orphan.
  String? _pendingOrderId;

  // Metode bayar tenant, dimuat sekali bersama menu (bukan dari order),
  // sehingga order hanya dibuat saat kasir menekan tombol bayar.
  List<PosPaymentMethod> paymentMethods = const [];

  PosResult? lastResult;

  List<String> get categories {
    final set = {
      'Semua',
      ...(_menu.data ?? const []).map((m) => m.categoryLabel),
    };
    return set.toList();
  }

  List<MenuItem> get visibleMenu {
    final all = _menu.data ?? const [];
    final q = query.trim().toLowerCase();
    return all.where((m) {
      if (category != 'Semua' && m.categoryLabel != category) return false;
      if (q.isEmpty) return true;
      return m.name.toLowerCase().contains(q) ||
          m.categoryLabel.toLowerCase().contains(q);
    }).toList();
  }

  List<CartLine> get cart => _cart.values.toList();

  /// Jumlah satu menu di keranjang (semua kombinasi opsi).
  int qtyOf(String id) =>
      _cart.values.fold(0, (a, l) => l.item.id == id ? a + l.qty : a);

  /// Jumlah satu kartu menu = induk + semua variannya.
  int qtyOfCard(String id) => _cart.values.fold(
    0,
    (a, l) => (l.item.id == id || l.item.parentId == id) ? a + l.qty : a,
  );
  int get cartCount => _cart.values.fold(0, (a, l) => a + l.qty);
  int get cartTotal => _cart.values.fold(0, (a, l) => a + l.subtotal);

  // Harga efektif keranjang setelah aturan harga fleksibel (server-authoritative).
  // null = belum ada / tak berlaku → pakai cartTotal apa adanya.
  CartPricingPreview? pricePreview;
  Timer? _priceDebounce;
  int _priceVersion = 0;
  bool priceChecking = false;
  bool priceCheckFailed = false;

  /// Total yang benar-benar ditagih (aturan harga diterapkan bila ada).
  int get effectiveTotal => pricePreview?.grandTotal ?? cartTotal;
  bool get hasRuleEffect => (pricePreview?.hasRuleEffect ?? false);

  // Promo di keranjang (Fase 1 loyalty). Promo dicek lewat pricing-preview TANPA
  // membuat order (dulu order pending langsung dibuat → muncul sbg bon terbuka
  // & sisa "Dibatalkan" di riwayat). Kode ikut dikirim saat order dibuat (Buka
  // bon / bayar). Bila order pending sudah ada (reward/poin), promo menempel ke
  // order itu spt dulu ([_discountOnOrder]). Diskon tercermin di `effectiveTotal`.
  String? appliedPromoCode; // kode promo terpakai (null = tak ada)
  String? appliedPromoName; // nama promo untuk tampilan
  int promoDiscount =
      0; // nilai potongan promo (positif), untuk baris ringkasan
  String? promoError; // pesan validasi promo terakhir (untuk UI)
  bool promoBusy = false; // sedang apply/lepas promo
  bool _discountOnOrder =
      false; // promo/reward/poin menempel di order pending (bukan preview)
  int _pointsRequested = 0; // poin yg diminta kasir (dikirim ke preview/create)

  bool get hasPromo => appliedPromoCode != null && appliedPromoCode!.isNotEmpty;

  /// Teks tampilan promo terpasang: nama promo, fallback kode.
  String get promoLabel =>
      (appliedPromoName != null && appliedPromoName!.isNotEmpty)
      ? appliedPromoName!
      : (appliedPromoCode ?? '');

  // Reward membership di keranjang (Fase 2). Reward XOR promo - memasang salah
  // satu melepas yang lain (server-authoritative). Menempel pada order pending
  // seperti promo, jadi ikut reset saat keranjang berubah / checkout selesai.
  bool rewardApplied = false; // reward membership terpasang di order pending
  int rewardDiscount = 0; // nilai potongan reward (positif)
  String? rewardError; // pesan gagal tebus reward terakhir
  bool rewardBusy = false; // sedang apply/lepas reward

  bool get hasReward => rewardApplied;

  // Tukar poin loyalti di keranjang (Fase 1b). Poin XOR promo/reward. Menempel
  // pada order pending seperti promo/reward; ikut reset saat keranjang berubah.
  bool pointsApplied = false; // tukar poin terpasang di order pending
  int pointsUsed = 0; // jumlah poin yang ditukar
  int pointsDiscount = 0; // nilai potongan dari poin (positif)
  String? pointsError; // pesan gagal tukar poin terakhir
  bool pointsBusy = false; // sedang apply/lepas poin
  // Saldo poin pelanggan terpilih (untuk menawarkan opsi tukar di kasir).
  bool pointsAvailable = false;
  int pointsBalance = 0;
  int pointsRpPerPoint = 0;
  // Hadiah stempel siap ditebus (program stempel, kartu penuh).
  bool rewardAvailable = false;
  int rewardValue = 0;
  String rewardLabel = '';

  bool get hasPoints => pointsApplied;

  /// Jadwalkan refresh harga efektif setelah keranjang berubah (debounce). Preview
  /// lama langsung dibuang agar UI tak menampilkan angka basi selama menunggu.
  void _schedulePricePreview() {
    final version = ++_priceVersion;
    _priceDebounce?.cancel();
    pricePreview = null;
    priceChecking = false;
    priceCheckFailed = false;
    final subtotal = cartTotal;
    final viaPreview = _hasCartDiscount && !_discountOnOrder;
    final promoCode = (viaPreview && hasPromo) ? appliedPromoCode : null;
    final useReward = viaPreview && rewardApplied;
    final points = (viaPreview && pointsApplied) ? _pointsRequested : 0;
    if (subtotal <= 0 || (!_pricingFeatureEnabled() && !viaPreview)) return;
    priceChecking = true;
    _priceDebounce = Timer(const Duration(milliseconds: 300), () async {
      try {
        final res = await _repo.pricingPreview(
          subtotal,
          optionExtra: _optionExtra(),
          promoCode: promoCode,
          useReward: useReward,
          points: points,
          customerId: customerId,
        );
        // Abaikan bila keranjang sudah berubah lagi sejak request dikirim.
        if (version == _priceVersion) {
          pricePreview = res;
          priceChecking = false;
          if (viaPreview) _syncDiscountFromPreview(res);
          notifyListeners();
        }
      } catch (_) {
        if (version == _priceVersion) {
          priceChecking = false;
          priceCheckFailed = true;
          notifyListeners();
        }
      }
    });
  }

  void setCategory(String c) {
    category = c;
    notifyListeners();
  }

  void setQuery(String q) {
    query = q;
    notifyListeners();
  }

  /// Sisa yang bisa dijual (null = tak dibatasi). Paritas stockLimit web.
  static int? stockLimit(MenuItem m) {
    if (m.stockStatus == 'untracked') return null;
    final q = m.hasRecipe ? m.recipePortions : m.stockQty;
    return q <= 0 ? 0 : q.floor();
  }

  /// Pesan bila [qty] melebihi stok (null = boleh). Teks sama dgn web.
  static String? stockError(MenuItem m, int qty) {
    final limit = stockLimit(m);
    if (limit == null || qty <= limit) return null;
    return limit == 0
        ? 'Stok "${m.name}" habis'
        : 'Stok "${m.name}" tinggal ${m.qtyLabel}';
  }

  /// Tambah 1. Return pesan error stok (null = berhasil) - dulu baru ketahuan
  /// saat bayar ('stok tidak mencukupi').
  String? add(MenuItem item) => addLine(CartLine(item));

  /// Tambah menu dgn pilihan opsi (Wadah: Cup …) - tiap kombinasi = baris sendiri.
  String? addWithOptions(MenuItem item, List<String> choiceIds, int qty) =>
      addLine(CartLine.withOptions(item, choiceIds, qty));

  /// Tambah [line.qty] ke baris berkunci sama (atau baris baru). Return pesan
  /// error stok (null = berhasil); batas stok dihitung lintas kombinasi opsi.
  String? addLine(CartLine line) {
    final err = stockError(line.item, qtyOf(line.item.id) + line.qty);
    if (err != null) return err;
    BkHaptic.selection();
    _discardPendingOrder();
    _cart.update(line.key, (l) {
      l.qty += line.qty;
      return l;
    }, ifAbsent: () => line);
    _schedulePricePreview();
    notifyListeners();
    return null;
  }

  /// Tambah 1 ke baris keranjang yg sudah ada (stepper di keranjang).
  String? incLine(String key) {
    final l = _cart[key];
    if (l == null) return null;
    return addLine(CartLine(l.item, 1, l.choiceIds, l.options, l.unitPrice));
  }

  /// Ganti baris keranjang (ubah varian/opsi/qty). Gagal stok → baris lama
  /// dikembalikan & pesan error dikembalikan.
  String? replaceLine(String oldKey, CartLine line) {
    final old = _cart.remove(oldKey);
    final err = addLine(line);
    if (err != null && old != null) {
      _cart[oldKey] = old;
      notifyListeners();
    }
    return err;
  }

  /// Kurangi 1 dari baris keranjang (hapus bila tinggal 1).
  void decLine(String key) {
    final line = _cart[key];
    if (line == null) return;
    BkHaptic.selection();
    _discardPendingOrder();
    if (line.qty <= 1) {
      _cart.remove(key);
    } else {
      line.qty--;
    }
    _schedulePricePreview();
    notifyListeners();
  }

  /// Set qty absolut baris keranjang; batas stok lintas kombinasi opsi.
  /// Return pesan error stok (qty dipangkas ke sisa).
  String? setLineQty(String key, int qty) {
    final line = _cart[key];
    if (line == null) return null;
    String? err;
    final limit = stockLimit(line.item);
    final others = qtyOf(line.item.id) - line.qty;
    if (limit != null && qty + others > limit) {
      err = stockError(line.item, qty + others);
      qty = (limit - others).clamp(0, limit);
    }
    BkHaptic.selection();
    _discardPendingOrder();
    if (qty <= 0) {
      _cart.remove(key);
    } else {
      line.qty = qty;
    }
    _schedulePricePreview();
    notifyListeners();
    return err;
  }

  void remove(MenuItem item) {
    final line = _cart[item.id];
    if (line == null) return;
    BkHaptic.selection();
    _discardPendingOrder();
    if (line.qty <= 1) {
      _cart.remove(item.id);
    } else {
      line.qty--;
    }
    _schedulePricePreview();
    notifyListeners();
  }

  /// Set kuantitas absolut (dipakai input ketik manual, mis. 50/100 tanpa
  /// menekan "+" berkali-kali). qty <= 0 menghapus baris.
  void setQty(MenuItem item, int qty) {
    final current = _cart[item.id];
    if (qty <= 0) {
      if (current == null) return;
      BkHaptic.selection();
      _discardPendingOrder();
      _cart.remove(item.id);
      _schedulePricePreview();
      notifyListeners();
      return;
    }
    if (current != null && current.qty == qty) return;
    BkHaptic.selection();
    _discardPendingOrder();
    _cart.update(item.id, (l) {
      l.qty = qty;
      return l;
    }, ifAbsent: () => CartLine(item, qty));
    _schedulePricePreview();
    notifyListeners();
  }

  void clearCart() {
    _priceVersion++;
    _cart.clear();
    _priceDebounce?.cancel();
    pricePreview = null;
    priceChecking = false;
    priceCheckFailed = false;
    _discardPendingOrder();
    _resetPromo();
    _resetCustomer();
    notifyListeners();
  }

  // Reset pelanggan & meja terpilih tanpa notify (dipanggil dari alur yang
  // sudah notify).
  void _resetCustomer() {
    customerId = null;
    customerName = null;
    customerPhone = null;
    tableId = null;
    tableLabel = null;
  }

  /// Buat order untuk cart saat ini, atau pakai ulang order yang sudah
  /// dibuat sebelumnya (bila retry setelah settle/submit gagal).
  Future<String> _ensureOrder() async {
    final existing = _pendingOrderId;
    if (existing != null) return existing;
    final id = await _repo.createMenuOrder(
      cart,
      customerId: customerId,
      customerName: customerName,
      customerPhone: customerPhone,
      tableId: tableId,
      promoCode: (hasPromo && !_discountOnOrder) ? appliedPromoCode : null,
      useReward: rewardApplied && !_discountOnOrder,
      points: (pointsApplied && !_discountOnOrder) ? _pointsRequested : 0,
    );
    _pendingOrderId = id;
    if (_hasCartDiscount) _discountOnOrder = true; // kini menempel di order
    return id;
  }

  /// Buang hitungan harga keranjang (preview/promo) saat keranjang dikosongkan
  /// setelah order dibuat - tanpa ini Total lama tetap tampil di keranjang kosong.
  void _clearPricing() {
    _priceVersion++;
    _priceDebounce?.cancel();
    pricePreview = null;
    priceChecking = false;
    priceCheckFailed = false;
  }

  int _optionExtra() => _cart.values.fold<int>(
    0,
    (a, l) => a + (l.unitPrice - l.item.price) * l.qty,
  );

  /// Selaraskan state promo dgn hasil preview: kode tak berlaku lagi (mis.
  /// minimal belanja tak terpenuhi setelah item dikurangi) → promo dilepas.
  bool get _hasCartDiscount => hasPromo || rewardApplied || pointsApplied;

  /// Selaraskan reward/poin/promo dgn hasil preview; potongan yg tak berlaku
  /// lagi dilepas dgn pesan dari server.
  void _syncDiscountFromPreview(CartPricingPreview res) {
    if (rewardApplied) {
      if (res.rewardError.isNotEmpty) {
        rewardError = res.rewardError;
        rewardApplied = false;
        rewardDiscount = 0;
      } else {
        rewardDiscount = res.rewardDiscount;
      }
      return;
    }
    if (pointsApplied) {
      if (res.pointsError.isNotEmpty) {
        pointsError = res.pointsError;
        pointsApplied = false;
        pointsUsed = 0;
        pointsDiscount = 0;
        _pointsRequested = 0;
      } else {
        pointsUsed = res.pointsUsed;
        pointsDiscount = res.pointsDiscount;
      }
      return;
    }
    _syncPromoFromPreview(res);
  }

  void _syncPromoFromPreview(CartPricingPreview res) {
    if (res.promoError.isNotEmpty) {
      promoError = res.promoError;
      appliedPromoCode = null;
      appliedPromoName = null;
      promoDiscount = 0;
      return;
    }
    if (res.promoCode.isNotEmpty) appliedPromoCode = res.promoCode;
    if (res.promoName.isNotEmpty) appliedPromoName = res.promoName;
    promoDiscount = res.promoDiscount;
  }

  /// Selaraskan preview harga keranjang dgn total server-authoritative sebuah
  /// order (mis. setelah aturan harga fleksibel / promo dihitung ulang). Diskon
  /// promo tercakup di `order.grandTotal`; baris promo ditampilkan terpisah dari
  /// `promoDiscount`.
  void _applyOrderPreview(PosOrder order) {
    _priceVersion++;
    _priceDebounce?.cancel();
    pricePreview = CartPricingPreview(
      baseSubtotal: cartTotal,
      grandTotal: order.grandTotal,
      ruleDiscount: order.ruleDiscount,
      appliedRules: order.ruleDiscount != 0 && order.ruleNames.isNotEmpty
          ? [
              AppliedPricingRule(
                name: order.ruleNames,
                delta: order.ruleDiscount,
              ),
            ]
          : const [],
    );
    priceChecking = false;
    priceCheckFailed = false;
  }

  void _confirmOrderPrice(PosOrder order) {
    final shown = pricePreview?.grandTotal ?? cartTotal;
    if (shown == order.grandTotal) return;
    _applyOrderPreview(order);
    throw StateError(
      'Harga berubah menjadi Rp${order.grandTotal}. Periksa total lalu konfirmasi pembayaran lagi.',
    );
  }

  /// Terapkan kode promo pada keranjang. Order pending dibuat lebih dulu (promo
  /// butuh order id di server), lalu diskon tercermin di `effectiveTotal`.
  /// Mengembalikan true bila promo valid & terpasang.
  Future<bool> applyCartPromo(String code) async {
    code = code.trim();
    if (code.isEmpty || _cart.isEmpty) return false;
    promoBusy = true;
    promoError = null;
    notifyListeners();
    try {
      final id = _pendingOrderId;
      if (id != null) {
        // Order pending sudah ada (reward/poin) → pasang langsung di order itu.
        final order = await _repo.applyPromo(id, code);
        appliedPromoCode = order.promoCode.isNotEmpty ? order.promoCode : code;
        appliedPromoName = order.promoName.isNotEmpty ? order.promoName : null;
        promoDiscount = order.discountAmount;
        _discountOnOrder = true;
        _applyOrderPreview(order);
        return true;
      }
      // Tanpa order: cek lewat preview, order baru dibuat saat Buka bon/bayar.
      final version = ++_priceVersion;
      _priceDebounce?.cancel();
      final res = await _repo.pricingPreview(
        cartTotal,
        optionExtra: _optionExtra(),
        promoCode: code,
        customerId: customerId,
      );
      if (res.promoError.isNotEmpty) {
        promoError = res.promoError;
        return false;
      }
      if (version != _priceVersion)
        return false; // keranjang berubah di tengah jalan
      appliedPromoCode = res.promoCode.isNotEmpty ? res.promoCode : code;
      appliedPromoName = res.promoName.isNotEmpty ? res.promoName : null;
      promoDiscount = res.promoDiscount;
      _clearRewardPoints(); // promo XOR reward/poin
      _discountOnOrder = false;
      pricePreview = res;
      priceChecking = false;
      priceCheckFailed = false;
      return true;
    } catch (e) {
      promoError = '$e'.replaceFirst('Exception: ', '');
      return false;
    } finally {
      promoBusy = false;
      notifyListeners();
    }
  }

  /// Lepas promo dari keranjang & kembalikan total ke harga tanpa promo.
  Future<void> clearCartPromo() async {
    final id = _discountOnOrder ? _pendingOrderId : null;
    appliedPromoCode = null;
    appliedPromoName = null;
    promoDiscount = 0;
    promoError = null;
    _discountOnOrder = false;
    if (id != null) {
      try {
        final order = await _repo.removePromo(id);
        _applyOrderPreview(order);
      } catch (_) {
        _schedulePricePreview(); // fallback: hitung ulang preview lokal
      }
    } else {
      _schedulePricePreview();
    }
    notifyListeners();
  }

  /// Tebus reward membership pada keranjang (butuh pelanggan terpasang). Order
  /// pending dibuat dulu; reward XOR promo → server melepas promo bila ada.
  Future<bool> applyCartReward() async {
    if (_cart.isEmpty) return false;
    if (!hasCustomer) {
      rewardError = 'Pilih pelanggan dulu untuk memakai reward';
      notifyListeners();
      return false;
    }
    rewardBusy = true;
    rewardError = null;
    notifyListeners();
    try {
      final id = _pendingOrderId;
      if (id != null) {
        // Order pending sudah ada (retry bayar) → pasang langsung di order itu.
        final order = await _repo.applyReward(id);
        rewardApplied = true;
        rewardDiscount = order.discountAmount;
        appliedPromoCode = null;
        appliedPromoName = null;
        promoDiscount = 0;
        _discountOnOrder = true;
        _applyOrderPreview(order);
        return true;
      }
      // Tanpa order: hitung lewat preview; reward dipasang saat order dibuat.
      final version = ++_priceVersion;
      _priceDebounce?.cancel();
      final res = await _repo.pricingPreview(
        cartTotal,
        optionExtra: _optionExtra(),
        useReward: true,
        customerId: customerId,
      );
      if (res.rewardError.isNotEmpty) {
        rewardError = res.rewardError;
        return false;
      }
      if (version != _priceVersion) return false;
      // Reward mengalahkan promo & poin.
      appliedPromoCode = null;
      appliedPromoName = null;
      promoDiscount = 0;
      _clearRewardPoints();
      rewardApplied = true;
      rewardDiscount = res.rewardDiscount;
      _discountOnOrder = false;
      pricePreview = res;
      priceChecking = false;
      priceCheckFailed = false;
      return true;
    } catch (e) {
      rewardError = '$e'.replaceFirst('Exception: ', '');
      return false;
    } finally {
      rewardBusy = false;
      notifyListeners();
    }
  }

  /// Lepas reward dari keranjang & kembalikan credit.
  Future<void> clearCartReward() async {
    final id = _discountOnOrder ? _pendingOrderId : null;
    _discountOnOrder = false;
    rewardApplied = false;
    rewardDiscount = 0;
    rewardError = null;
    if (id != null) {
      try {
        final order = await _repo.removeReward(id);
        _applyOrderPreview(order);
      } catch (_) {
        _schedulePricePreview();
      }
    } else {
      _schedulePricePreview();
    }
    notifyListeners();
  }

  /// Tukar poin loyalti pada keranjang (butuh pelanggan terpasang). Order pending
  /// dibuat dulu; poin XOR promo/reward → server melepas keduanya bila ada.
  Future<bool> applyCartPoints(int points) async {
    if (_cart.isEmpty) return false;
    if (points <= 0) return false;
    if (!hasCustomer) {
      pointsError = 'Pilih pelanggan dulu untuk menukar poin';
      notifyListeners();
      return false;
    }
    pointsBusy = true;
    pointsError = null;
    notifyListeners();
    try {
      final id = _pendingOrderId;
      if (id != null) {
        final order = await _repo.applyPoints(id, points);
        appliedPromoCode = null;
        appliedPromoName = null;
        promoDiscount = 0;
        _clearRewardPoints();
        pointsApplied = true;
        _pointsRequested = points;
        pointsUsed = order.loyaltyPointsUsed;
        pointsDiscount = order.discountAmount;
        _discountOnOrder = true;
        _applyOrderPreview(order);
        return true;
      }
      // Tanpa order: hitung lewat preview; poin ditukar saat order dibuat.
      final version = ++_priceVersion;
      _priceDebounce?.cancel();
      final res = await _repo.pricingPreview(
        cartTotal,
        optionExtra: _optionExtra(),
        points: points,
        customerId: customerId,
      );
      if (res.pointsError.isNotEmpty) {
        pointsError = res.pointsError;
        return false;
      }
      if (version != _priceVersion) return false;
      // Poin mengalahkan promo & reward.
      appliedPromoCode = null;
      appliedPromoName = null;
      promoDiscount = 0;
      _clearRewardPoints();
      pointsApplied = true;
      _pointsRequested = points;
      pointsUsed = res.pointsUsed;
      pointsDiscount = res.pointsDiscount;
      _discountOnOrder = false;
      pricePreview = res;
      priceChecking = false;
      priceCheckFailed = false;
      return true;
    } catch (e) {
      pointsError = '$e'.replaceFirst('Exception: ', '');
      return false;
    } finally {
      pointsBusy = false;
      notifyListeners();
    }
  }

  /// Lepas tukar poin dari keranjang.
  Future<void> clearCartPoints() async {
    final id = _discountOnOrder ? _pendingOrderId : null;
    _discountOnOrder = false;
    _pointsRequested = 0;
    pointsApplied = false;
    pointsUsed = 0;
    pointsDiscount = 0;
    pointsError = null;
    if (id != null) {
      try {
        final order = await _repo.removePoints(id);
        _applyOrderPreview(order);
      } catch (_) {
        _schedulePricePreview();
      }
    } else {
      _schedulePricePreview();
    }
    notifyListeners();
  }

  /// Ambil saldo poin pelanggan terpilih untuk menawarkan opsi tukar poin.
  /// No-op diam bila tak ada pelanggan / program bukan tipe poin.
  Future<void> refreshPointsBalance() async {
    pointsAvailable = false;
    pointsBalance = 0;
    pointsRpPerPoint = 0;
    rewardAvailable = false;
    rewardValue = 0;
    rewardLabel = '';
    final cid = customerId;
    if (cid == null || cid.isEmpty) {
      notifyListeners();
      return;
    }
    try {
      final info = await _repo.pointsBalance(cid);
      pointsAvailable = info['available'] == true;
      pointsBalance = (info['balance'] is num)
          ? (info['balance'] as num).round()
          : 0;
      pointsRpPerPoint = (info['rp_per_point'] is num)
          ? (info['rp_per_point'] as num).round()
          : 0;
      rewardAvailable = info['reward_available'] == true;
      rewardValue = (info['reward_value'] is num)
          ? (info['reward_value'] as num).round()
          : 0;
      rewardLabel = '${info['reward_label'] ?? ''}';
    } catch (_) {
      pointsAvailable = false;
      rewardAvailable = false;
    }
    notifyListeners();
  }

  /// Reset state promo & reward (dipakai saat keranjang berubah / checkout selesai).
  void _resetPromo() {
    appliedPromoCode = null;
    appliedPromoName = null;
    promoDiscount = 0;
    promoError = null;
    _discountOnOrder = false;
    rewardApplied = false;
    rewardDiscount = 0;
    rewardError = null;
    pointsApplied = false;
    pointsUsed = 0;
    pointsDiscount = 0;
    pointsError = null;
    _pointsRequested = 0;
  }

  void _clearRewardPoints() {
    rewardApplied = false;
    rewardDiscount = 0;
    pointsApplied = false;
    pointsUsed = 0;
    pointsDiscount = 0;
    _pointsRequested = 0;
  }

  /// Batalkan order pending (best-effort) tanpa memblokir UI. Promo (bila ada)
  /// ikut hangus karena menempel pada order pending tsb.
  void _discardPendingOrder() {
    final id = _pendingOrderId;
    _pendingOrderId = null;
    // Promo hasil preview tak terikat order → tetap terpasang saat keranjang
    // berubah (dicek ulang oleh preview berikutnya). Promo di order ikut hangus.
    final keep = _hasCartDiscount && !_discountOnOrder;
    final code = appliedPromoCode, name = appliedPromoName;
    final reward = rewardApplied, pts = pointsApplied, req = _pointsRequested;
    _resetPromo();
    if (keep) {
      // Potongan hasil preview tak terikat order → tetap terpasang & dicek
      // ulang oleh preview berikutnya.
      appliedPromoCode = code;
      appliedPromoName = name;
      rewardApplied = reward;
      pointsApplied = pts;
      _pointsRequested = req;
    }
    if (id != null) _repo.cancelOrder(id, background: true).catchError((_) {});
  }

  /// Rollback order pending yg BARU dibuat dalam percobaan apply promo/reward yg
  /// gagal - agar tak meninggalkan transaksi hantu (notif "Pesanan baru") saat
  /// kasir baru "mengecek". TIDAK menyentuh state promo/reward/error agar pesan
  /// gagal tetap bisa ditampilkan pemanggil. Hanya dipanggil bila order memang
  /// dibuat oleh percobaan ini (createdHere).
  void _rollbackFreshOrder() {
    final id = _pendingOrderId;
    _pendingOrderId = null;
    if (id != null) _repo.cancelOrder(id, background: true).catchError((_) {});
  }

  /// [silent] = refresh di latar tanpa mengosongkan menu (hindari kedip saat
  /// kasir dibuka ulang). Dipakai agar item F&B baru langsung muncul tanpa
  /// menampilkan spinner bila menu lama masih ada.
  Future<void> load({bool silent = false}) async {
    if (!silent || !_menu.hasData) {
      _menu = const AsyncValue.loading();
      notifyListeners();
    }
    try {
      _menu = AsyncValue.data(await _repo.listMenu());
    } catch (e) {
      _menu = AsyncValue.error(e);
      notifyListeners();
      return;
    }
    // Metode bayar bersifat best-effort: kegagalan (mis. backend lama) tidak
    // boleh mematikan layar kasir - jatuh ke tunai saja.
    try {
      paymentMethods = await _repo.listPaymentMethods();
    } catch (_) {
      paymentMethods = const [];
    }
    notifyListeners();
  }

  /// Verifikasi pembayaran manual customer (transfer/QRIS statis) pada order.
  Future<void> verifyPaymentAttempt(String attemptId, {String note = ''}) =>
      _repo.verifyPaymentAttempt(attemptId, note: note);

  /// Tolak pembayaran manual customer.
  Future<void> rejectPaymentAttempt(String attemptId, {String note = ''}) =>
      _repo.rejectPaymentAttempt(attemptId, note: note);

  /// Pastikan daftar metode bayar tenant termuat sebelum membuka sheet
  /// pembayaran. Dipakai saat sheet dibuka dari layar yang tak menjalankan
  /// [load] (mis. Detail Transaksi dibuka langsung dari Aktivitas/notifikasi) -
  /// tanpa ini metode manual (QRIS/transfer) tak muncul, hanya Tunai default.
  Future<void> ensurePaymentMethods() async {
    if (paymentMethods.isNotEmpty) return;
    try {
      paymentMethods = await _repo.listPaymentMethods();
      notifyListeners();
    } catch (_) {
      /* biarkan kosong → sheet tetap sedia Tunai */
    }
  }

  /// Lunasi tunai: buat order lalu langsung settle dalam satu aksi, sehingga
  /// tidak ada order menggantung bila kasir mengubah keranjang atau membatalkan.
  /// [cashReceived] hanya untuk hitung kembalian di struk (opsional).
  Future<bool> payCash({String method = 'cash', int? cashReceived}) async {
    if (_cart.isEmpty) return false;
    return _run(() async {
      final id = await _ensureOrder();
      final order = await _repo.getOrder(id);
      _confirmOrderPrice(order);
      await _repo.settleCash(id, method: method);
      // Order baru lunas → refresh daftar Pesanan (Terbuka/Riwayat) live.
      RealtimeBus.instance.publish(
        RealtimeEvent(
          type: 'order.updated',
          entityId: id,
          refs: {'order_id': id},
        ),
      );
      _finalize(
        PosResult(
          orderNumber: order.orderNumber,
          total: order.grandTotal,
          cashReceived: cashReceived,
          items: order.items,
          paymentMethod: _methodLabelForReceipt(
            method,
            fallbackLabel: order.paymentMethodLabel,
          ),
          createdAt: order.createdAt,
          ruleDiscount: order.ruleDiscount,
          ruleNames: order.ruleNames,
          promoDiscount: order.discountAmount,
          discountLabel: order.promoCode.isNotEmpty
              ? 'Promo ${order.promoName.isNotEmpty ? order.promoName : order.promoCode}'
              : (order.loyaltyPointsUsed > 0 ? 'Tukar poin' : 'Diskon'),
        ),
      );
    });
  }

  /// QRIS otomatis (Bookinaja Pay): pastikan order ada (dari keranjang bila
  /// [orderId] null) lalu buat QR dinamis. Melempar exception bila gagal.
  Future<(String, GatewayCheckout)> startAutoQris({
    String? orderId,
    bool closeOnPaid = false,
  }) async {
    final id = orderId ?? await _ensureOrder();
    if (orderId == null) _confirmOrderPrice(await _repo.getOrder(id));
    return (id, await _repo.autoQrisCheckout(id, closeOnPaid: closeOnPaid));
  }

  /// Klaim QRIS (bukti foto) → pesanan dianggap terbayar, saldo menunggu cek.
  Future<void> claimQris(String orderId, String proofPath, String note) async {
    final url = await _repo.uploadProof(proofPath);
    await _repo.claimQris(orderId, proofUrl: url, note: note);
  }

  /// Sidik status utk polling layar QR (berubah = lunas).
  /// 'paid' hanya bila benar-benar lunas (QR lama yg dibayar sebagian tak
  /// boleh dianggap lunas).
  Future<String> autoQrisProbe(String orderId) async {
    final o = await _repo.getOrder(orderId);
    return o.paymentStatus == 'settled' && o.balanceDue <= 0
        ? 'paid'
        : 'pending';
  }

  /// QR sudah lunas (webhook) → tutup bon; dari keranjang juga finalisasi nota.
  Future<bool> finishAutoQris(
    String orderId, {
    required bool fromCart,
    bool keepOpen = false,
  }) async {
    return _run(() async {
      // keepOpen (pesanan pakai meja): lunas tapi bon dibiarkan terbuka sampai
      // ditandai "Sudah diantar".
      if (!keepOpen) await _repo.closeOrder(orderId).catchError((_) {});
      RealtimeBus.instance.publish(
        RealtimeEvent(
          type: 'order.updated',
          entityId: orderId,
          refs: {'order_id': orderId},
        ),
      );
      if (!fromCart) return;
      final order = await _repo.getOrder(orderId);
      _finalize(
        PosResult(
          orderNumber: order.orderNumber,
          total: order.grandTotal,
          items: order.items,
          paymentMethod: 'QRIS',
          createdAt: order.createdAt,
          ruleDiscount: order.ruleDiscount,
          ruleNames: order.ruleNames,
          promoDiscount: order.discountAmount,
          discountLabel: order.promoCode.isNotEmpty
              ? 'Promo ${order.promoName.isNotEmpty ? order.promoName : order.promoCode}'
              : (order.loyaltyPointsUsed > 0 ? 'Tukar poin' : 'Diskon'),
        ),
      );
    });
  }

  /// Bayar non-tunai: buat order, (opsional) unggah bukti, lalu kirim sebagai
  /// pembayaran manual - semuanya dalam satu aksi konfirmasi.
  Future<bool> payManual({
    required String method,
    String? proofPath,
    String? note,
  }) async {
    if (_cart.isEmpty) return false;
    return _run(() async {
      final id = await _ensureOrder();
      final order = await _repo.getOrder(id);
      _confirmOrderPrice(order);
      String? url;
      if (proofPath != null && proofPath.trim().isNotEmpty) {
        url = await _repo.uploadProof(proofPath);
      }
      await _repo.submitManual(id, method: method, proofUrl: url, note: note);
      // Dicatat staff kasir → backend auto-verify, langsung dianggap lunas.
      RealtimeBus.instance.publish(
        RealtimeEvent(
          type: 'order.updated',
          entityId: id,
          refs: {'order_id': id},
        ),
      );
      _finalize(
        PosResult(
          orderNumber: order.orderNumber,
          total: order.grandTotal,
          items: order.items,
          paymentMethod: _methodLabelForReceipt(
            method,
            fallbackLabel: order.paymentMethodLabel,
          ),
          createdAt: order.createdAt,
          ruleDiscount: order.ruleDiscount,
          ruleNames: order.ruleNames,
          promoDiscount: order.discountAmount,
          discountLabel: order.promoCode.isNotEmpty
              ? 'Promo ${order.promoName.isNotEmpty ? order.promoName : order.promoCode}'
              : (order.loyaltyPointsUsed > 0 ? 'Tukar poin' : 'Diskon'),
        ),
      );
    });
  }

  /// Simpan keranjang sebagai **pesanan terbuka** (open) tanpa membayar -
  /// dipakai untuk bon berjalan (dine-in / self-order). Order dibiarkan open
  /// (tidak di-cancel) lalu keranjang dikosongkan.
  /// ID bon terbuka terakhir (untuk auto-cetak nota open bill).
  String? lastOpenedOrderId;

  /// Ambil order terbaru dari server (status/sisa tagihan pasca-bayar).
  Future<PosOrder> fetchOrder(String orderId) => _repo.getOrder(orderId);

  Future<bool> openOrder({String? notes}) async {
    if (_cart.isEmpty) return false;
    return _run(() async {
      // Reuse order pending (sisa pembayaran yang gagal) agar tak menumpuk
      // order orphan. Tapi bila ada catatan sementara order pending dibuat
      // tanpa catatan, buat ulang (batalkan yang lama) supaya catatan tak
      // hilang diam-diam.
      final hasNotes = notes != null && notes.trim().isNotEmpty;
      final String id;
      if (_pendingOrderId != null && !hasNotes) {
        id = _pendingOrderId!;
      } else {
        if (_pendingOrderId != null)
          _repo
              .cancelOrder(_pendingOrderId!, background: true)
              .catchError((_) {});
        id = await _repo.createMenuOrder(
          cart,
          notes: notes,
          customerId: customerId,
          customerName: customerName,
          customerPhone: customerPhone,
          tableId: tableId,
          // Promo keranjang ikut terpasang (juga saat order pending dibuat
          // ulang krn catatan - dulu promo hilang diam-diam di jalur ini).
          promoCode: hasPromo ? appliedPromoCode : null,
          useReward: rewardApplied,
          points: pointsApplied ? _pointsRequested : 0,
        );
      }
      lastOpenedOrderId = id;
      _pendingOrderId =
          null; // jangan dibatalkan - ini pesanan terbuka yang sah
      _cart.clear();
      _clearPricing();
      _resetCustomer();
      _resetPromo();
      RealtimeBus.instance.publish(
        RealtimeEvent(
          type: 'order.updated',
          entityId: id,
          refs: {'order_id': id},
        ),
      );
    });
  }

  /// Prabayar dari keranjang: buat order, lunasi (keep_open), lalu biarkan bon
  /// tetap terbuka. Keranjang dikosongkan; bon muncul di "Pesanan terbuka"
  /// dalam keadaan sudah dibayar (isPrepaidSettled). Tidak menampilkan struk.
  Future<bool> prepayCash({String method = 'cash'}) async {
    if (_cart.isEmpty) return false;
    return _run(() async {
      final id = await _ensureOrder();
      _confirmOrderPrice(await _repo.getOrder(id));
      await _repo.settleCash(id, method: method, keepOpen: true);
      _pendingOrderId = null; // bon sah - jangan dibatalkan
      _cart.clear();
      _clearPricing();
      _resetCustomer();
      _resetPromo();
      RealtimeBus.instance.publish(
        RealtimeEvent(
          type: 'order.updated',
          entityId: id,
          refs: {'order_id': id},
        ),
      );
    });
  }

  /// Prabayar non-tunai (transfer/QRIS, dicatat kasir → auto-verified) lalu
  /// biarkan bon tetap terbuka.
  Future<bool> prepayManual({
    required String method,
    String? proofPath,
    String? note,
  }) async {
    if (_cart.isEmpty) return false;
    return _run(() async {
      final id = await _ensureOrder();
      _confirmOrderPrice(await _repo.getOrder(id));
      String? url;
      if (proofPath != null && proofPath.trim().isNotEmpty) {
        url = await _repo.uploadProof(proofPath);
      }
      await _repo.submitManual(
        id,
        method: method,
        proofUrl: url,
        note: note,
        keepOpen: true,
      );
      _pendingOrderId = null;
      _cart.clear();
      _clearPricing();
      _resetCustomer();
      _resetPromo();
      RealtimeBus.instance.publish(
        RealtimeEvent(
          type: 'order.updated',
          entityId: id,
          refs: {'order_id': id},
        ),
      );
    });
  }

  /// Daftar pesanan terbuka.
  Future<List<PosOrder>> fetchOpenOrders() => _repo.listOpenOrders();

  /// Tambah beberapa item ke pesanan terbuka.
  /// Ubah kartu item bon terbuka (bisa gabungan beberapa baris DB): baris
  /// pertama dapat qty/opsi baru, sisanya dihapus. qty 0 = hapus semua.
  /// Urutan dijaga agar total sementara tak turun di bawah total akhir (server
  /// menolak bila total < yg sudah dibayar).
  Future<void> editOrderLine(
    String orderId,
    PosOrderLine line, {
    required int qty,
    List<String>? choiceIds,
    String? fnbItemId,
  }) async {
    if (line.ids.isEmpty) throw Exception('Item tak bisa diubah');
    final unit = line.quantity > 0
        ? (line.subtotal / line.quantity).round()
        : line.unitPrice;
    Future<void> updateFirst() => _repo.updateItem(
      orderId,
      line.ids.first,
      name: line.name,
      qty: qty,
      unitPrice: unit,
      fnbItemId: fnbItemId ?? line.fnbItemId,
      choiceIds: choiceIds,
    );
    Future<void> deleteRest() async {
      for (final id in line.ids.skip(1)) {
        await _repo.deleteItem(orderId, id);
      }
    }

    if (qty <= 0) {
      for (final id in line.ids) {
        await _repo.deleteItem(orderId, id);
      }
    } else if (qty >= line.rowQtys.first) {
      await updateFirst();
      await deleteRest();
    } else {
      await deleteRest();
      await updateFirst();
    }
    RealtimeBus.instance.publish(
      RealtimeEvent(
        type: 'order.updated',
        entityId: orderId,
        refs: {'order_id': orderId},
      ),
    );
  }

  Future<void> addItemsToOrder(String orderId, List<CartLine> lines) async {
    for (final l in lines) {
      await _repo.addItem(
        orderId,
        name: l.item.name,
        qty: l.qty,
        unitPrice: l.unitPrice,
        fnbItemId: l.item.id,
        choiceIds: l.choiceIds,
      );
    }
    PosFeedController.muteIncomingSound();
    RealtimeBus.instance.publish(
      RealtimeEvent(
        type: 'order.updated',
        entityId: orderId,
        refs: {'order_id': orderId},
      ),
    );
  }

  /// Bayar tunai pesanan terbuka. [keepOpen]=true → prabayar: catat pelunasan
  /// tapi bon tetap terbuka; false → auto-close (bayar & tutup).
  Future<void> settleOpenCash(String orderId, {bool keepOpen = false}) async {
    await _repo.settleCash(orderId, keepOpen: keepOpen);
    PosFeedController.muteIncomingSound();
    RealtimeBus.instance.publish(
      RealtimeEvent(
        type: 'order.updated',
        entityId: orderId,
        refs: {'order_id': orderId},
      ),
    );
  }

  /// Bayar non-tunai (dicatat kasir → auto-verified) pesanan terbuka. Bisa
  /// membawa bukti (foto transfer/QRIS). [keepOpen] sama seperti [settleOpenCash].
  Future<void> settleOpenManual(
    String orderId, {
    required String method,
    String? proofPath,
    String? note,
    bool keepOpen = false,
  }) async {
    String? url;
    if (proofPath != null && proofPath.trim().isNotEmpty) {
      url = await _repo.uploadProof(proofPath);
    }
    await _repo.submitManual(
      orderId,
      method: method,
      proofUrl: url,
      note: note,
      keepOpen: keepOpen,
    );
    PosFeedController.muteIncomingSound();
    RealtimeBus.instance.publish(
      RealtimeEvent(
        type: 'order.updated',
        entityId: orderId,
        refs: {'order_id': orderId},
      ),
    );
  }

  /// Tutup pesanan terbuka yang tagihannya sudah lunas (mis. prabayar).
  Future<void> closeOpenOrder(String orderId) async {
    // Kring dibunyikan success screen (sinkron dgn centang); redam realtime
    // order.completed dari HP ini - dipasang SEBELUM request agar tak terlambat.
    PosFeedController.muteIncomingSound();
    await _repo.closeOrder(orderId);
    RealtimeBus.instance.publish(
      RealtimeEvent(
        type: 'order.updated',
        entityId: orderId,
        refs: {'order_id': orderId},
      ),
    );
  }

  /// Riwayat transaksi kasir (untuk sheet riwayat).
  Future<List<PosOrder>> fetchHistory() => _repo.listRecentOrders();

  /// Detail satu order kasir.
  Future<PosOrder> fetchOrderDetail(String orderId) => _repo.getOrder(orderId);

  /// Promo yang bisa dipilih kasir (tanpa ketik kode) untuk subtotal tertentu.
  Future<List<PosPromoOption>> availablePromos(
    int subtotal, {
    String? customerId,
  }) => _repo.availablePromos(subtotal: subtotal, customerId: customerId);

  /// Terapkan kode promo pada order kasir (server hitung diskon + total).
  Future<PosOrder> applyPromo(String orderId, String code) =>
      _repo.applyPromo(orderId, code);

  /// Lepas promo dari order kasir.
  Future<PosOrder> removePromo(String orderId) => _repo.removePromo(orderId);

  /// Geser status penyiapan self-order (placed/preparing/ready).
  Future<PosOrder> setFulfillment(String orderId, String status) =>
      _repo.setFulfillment(orderId, status);

  /// Batalkan order yang belum terbayar (mis. pembayaran manual ditolak).
  Future<void> refundOrder(
    String orderId, {
    required int amount,
    required String method,
    required String reason,
    bool cancel = false,
  }) async {
    await _repo.refundOrder(
      orderId,
      amount: amount,
      method: method,
      reason: reason,
      cancel: cancel,
    );
    RealtimeBus.instance.publish(
      RealtimeEvent(
        type: 'order.updated',
        entityId: orderId,
        refs: {'order_id': orderId},
      ),
    );
  }

  Future<void> cancelOrder(String orderId) async {
    await _repo.cancelOrder(orderId);
    PosFeedController.muteIncomingSound();
    RealtimeBus.instance.publish(
      RealtimeEvent(
        type: 'order.updated',
        entityId: orderId,
        entityType: 'pos',
        summary: {'status': 'cancelled'},
      ),
    );
  }

  /// Hapus (soft-delete) order dari laporan/daftar. Alasan wajib (audit).
  Future<void> deleteOrder(String orderId, {required String reason}) async {
    await _repo.deleteOrder(orderId, reason: reason);
    RealtimeBus.instance.publish(
      RealtimeEvent(
        type: 'order.updated',
        entityId: orderId,
        entityType: 'pos',
        summary: {'status': 'deleted'},
      ),
    );
  }

  Future<bool> _run(Future<void> Function() op) async {
    submitting = true;
    checkoutError = null;
    notifyListeners();
    try {
      await op();
      // Aksi lokal sukses → bungkam notify agar event realtime dari aksi
      // sendiri tidak ikut berbunyi "pesanan masuk".
      PosFeedController.muteIncomingSound();
      submitting = false;
      notifyListeners();
      return true;
    } catch (e) {
      checkoutError = e.toString();
      submitting = false;
      notifyListeners();
      return false;
    }
  }

  /// Label tampil metode bayar untuk struk/nota. Saat membangun [PosResult],
  /// order sering di-fetch SEBELUM dibayar sehingga `order.paymentMethod` &
  /// display_name-nya belum terisi - mengakibatkan resolver jatuh ke kode mentah
  /// (mis. "custom_mu9mnso6"). Di sini display_name diambil dari daftar metode
  /// tenant ([paymentMethods]) berdasar kode yang dipilih kasir, baru di-resolve.
  String _methodLabelForReceipt(String code, {String fallbackLabel = ''}) {
    final match = paymentMethods.where((p) => p.code == code);
    final label = match.isNotEmpty ? match.first.label : fallbackLabel;
    return resolvePaymentMethodLabel(code, label);
  }

  void _finalize(PosResult result) {
    lastResult = result;
    _pendingOrderId = null;
    _resetPromo();
    _cart.clear();
    _clearPricing();
    _resetCustomer();
    // Bersihkan pencarian agar order berikutnya mulai dari katalog penuh - tanpa
    // ini sisa query lama tetap menyaring grid (tampak "kosong/sedikit") padahal
    // kotak search bisa terlihat kosong. Kategori dibiarkan (terlihat & dipilih
    // sadar oleh kasir). notifyListeners dilakukan pemanggil (_run).
    query = '';
  }

  void clearResult() {
    lastResult = null;
    notifyListeners();
  }
}
