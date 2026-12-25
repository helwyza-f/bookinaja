import 'dart:async';
import 'package:flutter/foundation.dart';
import '../models/report.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../repositories/reports_repository.dart';
import 'async_value.dart';
import 'report_period.dart';

/// Filter transaksi. Nilai `serverStatus`/`serverSource` dikirim apa adanya ke
/// query backend (`status=`, `source=`); null = tanpa filter.
class TxnFilter {
  final String? status; // settled | partial | unpaid | null
  final String? type; // booking | pos | null
  final String? kasir; // nama kasir/staf | null
  final String? method; // kode metode bayar | null
  const TxnFilter({this.status, this.type, this.kasir, this.method});

  String get statusLabel => switch (status) {
    'settled' => 'Lunas',
    'partial' => 'DP',
    'unpaid' => 'Belum bayar',
    _ => 'Semua status',
  };

  String get typeLabel => switch (type) {
    'booking' => 'Booking',
    'pos' => 'Kasir',
    _ => 'Semua kanal',
  };

  bool get isActive => status != null || type != null || kasir != null || method != null;

  TxnFilter copyWith({Object? status = _keep, Object? type = _keep, Object? kasir = _keep, Object? method = _keep}) => TxnFilter(
    status: status == _keep ? this.status : status as String?,
    type: type == _keep ? this.type : type as String?,
    kasir: kasir == _keep ? this.kasir : kasir as String?,
    method: method == _keep ? this.method : method as String?,
  );

  static const _keep = Object();
}

/// State per satu rentang: ringkasan + Δ%, halaman transaksi (akumulatif),
/// dan section lazy (pelanggan, agregasi harian). Tiap section dimuat sekali.
class _RangeState {
  AsyncValue<ReportBundle> overview = const AsyncValue.loading();
  ReportBundle? prevSummary; // periode sebelumnya (untuk Δ%)

  TxnFilter txnFilter = const TxnFilter();
  AsyncValue<TxnPage> txns = const AsyncValue.loading();
  bool loadingMore = false;

  AsyncValue<List<CustomerRow>>? customers;
  AsyncValue<SalesData>? sales;
  AsyncValue<SalesBreakdown>? breakdown; // drill-down penjualan (kanal/kasir/jam)
  AsyncValue<AgingSummary>? aging; // umur piutang server-side
  AsyncValue<CancellationData>? cancellations; // laporan pembatalan (Fase 3)
  AsyncValue<UtilizationData>? utilization; // okupansi resource/meja (Fase 3)
  AsyncValue<List<ProductLine>>? resourceMix; // layanan terlaris (booking)
  AsyncValue<DeletedTxnData>? deleted; // transaksi dihapus (audit soft-delete)
  TxnFilterOptions? txnFilterOptions; // kasir & metode yang dipakai (filter dinamis)
  AsyncValue<ProfitLoss>? profitLoss; // laba-rugi + HPP
  List<InsightRow>? receivablesByCustomer; // piutang per pelanggan
  List<InsightRow>? cancelReasons; // alasan pembatalan
  List<InsightRow>? noShowCustomers; // pelanggan no-show
  List<InsightRow>? deletedByStaff; // dihapus per staf
}

/// Hub Laporan v2 - mengelola rentang aktif + cache per-rentang. Section dimuat
/// malas (lazy) agar buka tab tak menarik semua data sekaligus.
class ReportsController extends ChangeNotifier {
  /// [autoLoad] false → jangan fetch/berlangganan realtime (dipakai dashboard
  /// kasir untuk staff TANPA izin `reports.read`, agar tak menembak endpoint
  /// yang pasti 403; UI menampilkan state terkunci, bukan error).
  /// [summaryOnly] true → ambil ringkasan lewat endpoint `dashboard.read`
  /// (tanpa baris transaksi), untuk staff yang boleh Home tapi tidak boleh
  /// membuka modul Laporan. Dipakai dashboard beranda, bukan hub Laporan penuh.
  /// [fullReports] false → staf hanya punya izin laporan penjualan per kanal
  /// (reports.booking / reports.cashier): tanpa biaya/laba & laporan lain.
  /// [canBooking]/[canPos] → kanal yang boleh dilihat (izin + mode). Hanya satu
  /// → kanal terkunci; keduanya → bebas pilih Semua/Booking/Kasir.
  ReportsController(ReportsRepository repo,
      {bool autoLoad = true, this._summaryOnly = false, this.fullReports = true, this.canBooking = true, this.canPos = true})
      : _base = repo,
        _repo = repo,
        _autoLoad = autoLoad {
    final locked = lockedChannel;
    if (locked != null) {
      channel = locked;
      _repo = _base.withSource(locked);
    }
    if (autoLoad) {
      _realtimeSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
      ensureOverview();
    }
  }
  final ReportsRepository _base;
  ReportsRepository _repo;
  final bool _autoLoad;
  final bool _summaryOnly;
  final bool fullReports;
  final bool canBooking;
  final bool canPos;
  bool get canLoad => _autoLoad;

  /// 'all' | 'booking' | 'pos'.
  String channel = 'all';
  bool get selectable => canBooking && canPos;
  String? get lockedChannel => selectable ? null : (canPos ? 'pos' : (canBooking ? 'booking' : null));
  /// Laba (diterima − biaya) hanya bermakna bila angkanya mencakup seluruh
  /// bisnis: kanal Semua, atau bisnis yang memang cuma punya satu kanal.
  bool get showProfit => fullReports && (channel == 'all' || !selectable);
  /// Bagian khusus booking disembunyikan (kanal Kasir).
  bool get cashierOnly => channel == 'pos';
  /// Bagian khusus kasir disembunyikan (kanal Booking).
  bool get bookingOnly => channel == 'booking';
  /// Kunci muat ulang layar detail (rentang + kanal).
  String get loadKey => '${range.key}|$channel';

  void setChannel(String c) {
    if (!selectable || c == channel) return;
    channel = c;
    _repo = _base.withSource(c == 'all' ? null : c);
    _cache.clear();
    notifyListeners();
    _fetchOverview(range);
  }

  ReportRange range = ReportRange.of(ReportPeriod.today);
  final Map<String, _RangeState> _cache = {};
  StreamSubscription<RealtimeEvent>? _realtimeSub;
  Timer? _refreshDebounce;

  static const int _pageSize = 50;

  _RangeState _state(ReportRange r) => _cache.putIfAbsent(r.key, () => _RangeState());
  _RangeState get _cur => _state(range);

  // --- Getter untuk UI (rentang aktif) ---
  AsyncValue<ReportBundle> get overview => _cur.overview;
  ReportBundle? get prevSummary => _cur.prevSummary;
  AsyncValue<TxnPage> get txns => _cur.txns;
  bool get loadingMore => _cur.loadingMore;
  TxnFilter get txnFilter => _cur.txnFilter;
  TxnFilterOptions get txnFilterOptions => _cur.txnFilterOptions ?? const TxnFilterOptions();
  AsyncValue<ProfitLoss> get profitLoss => _cur.profitLoss ?? const AsyncValue.loading();

  Future<void> ensureProfitLoss() async {
    final st = _cur;
    if (st.profitLoss?.hasData == true) return;
    final r = range;
    st.profitLoss = const AsyncValue.loading();
    notifyListeners();
    try {
      _state(r).profitLoss = AsyncValue.data(await _repo.profitLoss(from: r.from, to: r.to));
    } catch (e) {
      _state(r).profitLoss = AsyncValue.error(e);
    }
    if (r.key == range.key) notifyListeners();
  }
  List<InsightRow> get receivablesByCustomer => _cur.receivablesByCustomer ?? const [];
  List<InsightRow> get cancelReasons => _cur.cancelReasons ?? const [];
  List<InsightRow> get noShowCustomers => _cur.noShowCustomers ?? const [];
  List<InsightRow> get deletedByStaff => _cur.deletedByStaff ?? const [];

  /// Pilihan filter kasir/metode (sekali per rentang; gagal = diam, filter statis).
  Future<void> ensureTxnFilterOptions() async {
    final r = range;
    if (_state(r).txnFilterOptions != null) return;
    try {
      _state(r).txnFilterOptions = await _repo.transactionFilters(from: r.from, to: r.to);
      if (r.key == range.key) notifyListeners();
    } catch (_) {}
  }
  AsyncValue<List<CustomerRow>> get customers => _cur.customers ?? const AsyncValue.loading();
  AsyncValue<SalesData> get sales => _cur.sales ?? const AsyncValue.loading();
  AsyncValue<SalesBreakdown> get breakdown => _cur.breakdown ?? const AsyncValue.loading();
  AsyncValue<AgingSummary> get aging => _cur.aging ?? const AsyncValue.loading();
  AsyncValue<CancellationData> get cancellations => _cur.cancellations ?? const AsyncValue.loading();
  AsyncValue<UtilizationData> get utilization => _cur.utilization ?? const AsyncValue.loading();
  AsyncValue<List<ProductLine>> get resourceMix => _cur.resourceMix ?? const AsyncValue.loading();
  AsyncValue<DeletedTxnData> get deleted => _cur.deleted ?? const AsyncValue.loading();

  // --- Navigasi periode ---
  void setPreset(ReportPeriod p) => _setRange(ReportRange.of(p));
  void setCustom(DateTime from, DateTime to) => _setRange(ReportRange.custom(from, to));
  void goPrev() => _setRange(range.prev);
  void goNext() {
    final n = range.next();
    if (n != null) _setRange(n);
  }

  bool get canGoNext => range.next() != null;

  void _setRange(ReportRange r) {
    if (r.key == range.key) return;
    range = r;
    notifyListeners();
    ensureOverview();
  }

  // --- Overview (ringkasan + Δ% + halaman transaksi pertama + biaya) ---
  Future<void> ensureOverview() async {
    final st = _cur;
    if (st.overview.hasData) return;
    await _fetchOverview(range);
  }

  Future<void> refresh() => _fetchOverview(range, keepWhileLoading: true);

  Future<void> _fetchOverview(ReportRange r, {bool keepWhileLoading = false}) async {
    final st = _state(r);
    if (!keepWhileLoading || !st.overview.hasData) {
      st.overview = const AsyncValue.loading();
      st.txns = const AsyncValue.loading();
    }
    notifyListeners();
    try {
      if (_summaryOnly) {
        // Beranda staff dashboard-only: ringkasan tanpa baris (tak sentuh /reports).
        final bundle = await _repo.dashboardSummary(from: r.from, to: r.to);
        st.overview = AsyncValue.data(bundle);
        st.prevSummary = null;
        st.txns = AsyncValue.data(TxnPage(rows: const [], total: 0, page: 1));
      } else {
        final prev = r.previousPeriod;
        final (bundle, prevSummary) = await _repo.overview(
          from: r.from,
          to: r.to,
          prevFrom: prev.from,
          prevTo: prev.to,
          pageSize: _pageSize,
          withExpenses: showProfit,
        );
        st.overview = AsyncValue.data(bundle);
        st.prevSummary = prevSummary;
        st.txns = AsyncValue.data(
          TxnPage(rows: bundle.transactions, total: bundle.transaksi, page: 1),
        );
      }
    } catch (e) {
      st.overview = AsyncValue.error(e);
      st.txns = AsyncValue.error(e);
    }
    notifyListeners();
  }

  // --- Transaksi: filter + load-more ---
  Future<void> setTxnFilter(TxnFilter f) async {
    final st = _cur;
    st.txnFilter = f;
    st.txns = const AsyncValue.loading();
    notifyListeners();
    await _fetchTxnPage(range, 1, replace: true);
  }

  Future<void> loadMoreTxns() async {
    final st = _cur;
    final cur = st.txns.data;
    if (cur == null || st.loadingMore || !cur.hasMore) return;
    st.loadingMore = true;
    notifyListeners();
    await _fetchTxnPage(range, cur.page + 1, replace: false);
    st.loadingMore = false;
    notifyListeners();
  }

  Future<void> _fetchTxnPage(ReportRange r, int page, {required bool replace}) async {
    final st = _state(r);
    final f = st.txnFilter;
    try {
      final res = await _repo.transactions(
        from: r.from,
        to: r.to,
        page: page,
        pageSize: _pageSize,
        status: f.status,
        type: f.type,
        kasir: f.kasir,
        method: f.method,
      );
      if (replace) {
        st.txns = AsyncValue.data(res);
      } else {
        final cur = st.txns.data;
        st.txns = AsyncValue.data(
          cur == null ? res : cur.merge(res.rows, res.total, res.page),
        );
      }
    } catch (e) {
      if (replace) st.txns = AsyncValue.error(e);
    }
    if (r.key == range.key) notifyListeners();
  }

  // --- Section lazy: pelanggan & agregasi harian ---
  Future<void> ensureCustomers() async {
    final st = _cur;
    if (st.customers?.hasData == true) return;
    final r = range;
    st.customers = const AsyncValue.loading();
    notifyListeners();
    try {
      final list = await _repo.customers(from: r.from, to: r.to);
      _state(r).customers = AsyncValue.data(list);
    } catch (e) {
      _state(r).customers = AsyncValue.error(e);
    }
    if (r.key == range.key) notifyListeners();
  }

  Future<void> ensureSales() async {
    final st = _cur;
    if (st.sales?.hasData == true) return;
    final r = range;
    st.sales = const AsyncValue.loading();
    notifyListeners();
    try {
      // Insight murni (series/metode/produk). Omzet per kanal TIDAK di-inject di
      // sini - diambil UI dari bundle overview agar section tak tergantung urutan
      // muat (dulu: skeleton menggantung bila ganti periode saat tab Penjualan).
      final data = await _repo.salesInsight(from: r.from, to: r.to);
      _state(r).sales = AsyncValue.data(data);
    } catch (e) {
      _state(r).sales = AsyncValue.error(e);
    }
    if (r.key == range.key) notifyListeners();
  }

  Future<void> ensureBreakdown() async {
    final st = _cur;
    if (st.breakdown?.hasData == true) return;
    final r = range;
    st.breakdown = const AsyncValue.loading();
    notifyListeners();
    try {
      final data = await _repo.salesBreakdown(from: r.from, to: r.to);
      _state(r).breakdown = AsyncValue.data(data);
    } catch (e) {
      _state(r).breakdown = AsyncValue.error(e);
    }
    if (r.key == range.key) notifyListeners();
  }

  Future<void> ensureAging() async {
    final st = _cur;
    if (st.aging?.hasData == true) return;
    final r = range;
    st.aging = const AsyncValue.loading();
    notifyListeners();
    try {
      final data = await _repo.aging(from: r.from, to: r.to);
      _state(r).aging = AsyncValue.data(data);
      try {
        _state(r).receivablesByCustomer = await _repo.receivablesByCustomer();
      } catch (_) {}
    } catch (e) {
      _state(r).aging = AsyncValue.error(e);
    }
    if (r.key == range.key) notifyListeners();
  }

  Future<void> ensureCancellations() async {
    final st = _cur;
    if (st.cancellations?.hasData == true) return;
    final r = range;
    st.cancellations = const AsyncValue.loading();
    notifyListeners();
    try {
      final data = await _repo.cancellations(from: r.from, to: r.to);
      _state(r).cancellations = AsyncValue.data(data);
      try {
        final (reasons, noShow) = await _repo.cancellationInsight(from: r.from, to: r.to);
        _state(r).cancelReasons = reasons;
        _state(r).noShowCustomers = noShow;
      } catch (_) {}
    } catch (e) {
      _state(r).cancellations = AsyncValue.error(e);
    }
    if (r.key == range.key) notifyListeners();
  }

  Future<void> ensureUtilization() async {
    final st = _cur;
    if (st.utilization?.hasData == true) return;
    final r = range;
    st.utilization = const AsyncValue.loading();
    notifyListeners();
    try {
      final data = await _repo.utilization(from: r.from, to: r.to);
      _state(r).utilization = AsyncValue.data(data);
    } catch (e) {
      _state(r).utilization = AsyncValue.error(e);
    }
    if (r.key == range.key) notifyListeners();
  }

  Future<void> ensureDeleted() async {
    final st = _cur;
    if (st.deleted?.hasData == true) return;
    final r = range;
    st.deleted = const AsyncValue.loading();
    notifyListeners();
    try {
      final data = await _repo.deletedTransactions(from: r.from, to: r.to);
      _state(r).deleted = AsyncValue.data(data);
      try {
        _state(r).deletedByStaff = await _repo.deletedByStaff(from: r.from, to: r.to);
      } catch (_) {}
    } catch (e) {
      _state(r).deleted = AsyncValue.error(e);
    }
    if (r.key == range.key) notifyListeners();
  }

  Future<void> ensureResourceMix() async {
    final st = _cur;
    if (st.resourceMix?.hasData == true) return;
    final r = range;
    st.resourceMix = const AsyncValue.loading();
    notifyListeners();
    try {
      final list = await _repo.resourceMix(from: r.from, to: r.to);
      _state(r).resourceMix = AsyncValue.data(list);
    } catch (e) {
      _state(r).resourceMix = AsyncValue.error(e);
    }
    if (r.key == range.key) notifyListeners();
  }

  // --- Realtime ---
  void _onRealtimeEvent(RealtimeEvent event) {
    final type = event.type.toLowerCase();
    if (type.isEmpty) return;
    if (!(type.startsWith('booking.') ||
        type.startsWith('payment.') ||
        type.startsWith('session.') ||
        type.startsWith('order.') ||
        type.startsWith('cash.') ||
        type.startsWith('expense.'))) {
      return;
    }
    _scheduleReload();
  }

  void _scheduleReload() {
    _refreshDebounce?.cancel();
    _refreshDebounce = Timer(const Duration(milliseconds: 500), () {
      // Segarkan overview rentang aktif. Section lazy yang SUDAH termuat ikut
      // di-refetch (bukan sekadar di-null-kan) agar tak tersangkut skeleton bila
      // sedang ditampilkan - mis. tab Kas terbuka saat shift dibuka/ditutup.
      final st = _cur;
      final hadSales = st.sales?.hasData == true;
      final hadBreakdown = st.breakdown?.hasData == true;
      final hadAging = st.aging?.hasData == true;
      final hadCancellations = st.cancellations?.hasData == true;
      final hadUtilization = st.utilization?.hasData == true;
      final hadCustomers = st.customers?.hasData == true;
      final hadResource = st.resourceMix?.hasData == true;
      final hadDeleted = st.deleted?.hasData == true;
      st.sales = null;
      st.breakdown = null;
      st.aging = null;
      st.cancellations = null;
      st.utilization = null;
      st.customers = null;
      st.resourceMix = null;
      st.deleted = null;
      st.txnFilterOptions = null;
      final hadProfitLoss = st.profitLoss?.hasData == true;
      st.profitLoss = null;
      refresh();
      if (hadProfitLoss) ensureProfitLoss();
      if (hadSales) ensureSales();
      if (hadBreakdown) ensureBreakdown();
      if (hadAging) ensureAging();
      if (hadCancellations) ensureCancellations();
      if (hadUtilization) ensureUtilization();
      if (hadCustomers) ensureCustomers();
      if (hadResource) ensureResourceMix();
      if (hadDeleted) ensureDeleted();
    });
  }

  @override
  void dispose() {
    _refreshDebounce?.cancel();
    _realtimeSub?.cancel();
    super.dispose();
  }
}
