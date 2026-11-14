import '../api/api_client.dart';
import '../models/report.dart';

/// Laporan tenant (owner). Endpoint: /reports/{revenue,expenses,customers,
/// timeseries,payment-breakdown,product-mix}.
/// Periode via query ?from=YYYY-MM-DD&to=YYYY-MM-DD (to inklusif per hari).
class ReportsRepository {
  ReportsRepository(this._api);
  final ApiClient _api;

  String _fmt(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  String _range(DateTime from, DateTime to) => 'from=${_fmt(from)}&to=${_fmt(to)}';

  /// Analitik lanjutan (fitur Pro): jam sibuk, hari sibuk, retensi.
  /// Melempar ApiException(403) bila plan tenant belum mendukung → caller
  /// menampilkan paywall.
  Future<Map<String, dynamic>> advancedAnalytics({int days = 30}) async {
    final res = await _api.get('/bookings/analytics-advanced?days=$days');
    return res is Map<String, dynamic> ? res : <String, dynamic>{};
  }

  /// Ambil laporan gabungan (ringkasan + halaman transaksi pertama + biaya).
  /// Bila [prevFrom]/[prevTo] diisi, revenue menyertakan prev_summary → Δ% tanpa
  /// request kedua. Mengembalikan (current, prev?).
  Future<(ReportBundle, ReportBundle?)> overview({
    required DateTime from,
    required DateTime to,
    DateTime? prevFrom,
    DateTime? prevTo,
    int pageSize = 50,
  }) async {
    final prevQ = (prevFrom != null && prevTo != null)
        ? '&prev_from=${_fmt(prevFrom)}&prev_to=${_fmt(prevTo)}'
        : '';
    final q = '${_range(from, to)}&page=1&page_size=$pageSize';
    // Paralel — dulu berurutan (revenue lalu expenses) → 2× latensi tiap ganti periode.
    final results = await Future.wait([
      _api.get('/reports/revenue?$q$prevQ'),
      _api.get('/reports/expenses?$q'),
    ]);
    final revenue = results[0];
    final expenses = results[1];

    final revSummary = revenue is Map ? revenue['summary'] : null;
    final expSummary = expenses is Map ? expenses['summary'] : null;

    final base = ReportBundle.fromSummary(revSummary, expSummary: expSummary);
    final current = ReportBundle(
      omzet: base.omzet,
      diterima: base.diterima,
      piutang: base.piutang,
      transaksi: base.transaksi,
      biaya: base.biaya,
      biayaStok: base.biayaStok,
      bookingRevenue: base.bookingRevenue,
      posRevenue: base.posRevenue,
      customersCount: base.customersCount,
      avgOrderValue: base.avgOrderValue,
      grossTotal: base.grossTotal,
      promoDiscount: base.promoDiscount,
      rewardDiscount: base.rewardDiscount,
      pointsDiscount: base.pointsDiscount,
      otherDiscount: base.otherDiscount,
      ruleAdjust: base.ruleAdjust,
      noshowForfeit: base.noshowForfeit,
      noshowOrders: base.noshowOrders,
      promoOrders: base.promoOrders,
      transactions: ReportBundle.parseTxns(revenue),
      expenses: ReportBundle.parseExpenses(expenses),
    );

    ReportBundle? prev;
    if (revSummary is Map && revSummary['prev_summary'] != null) {
      prev = ReportBundle.fromSummary(revSummary['prev_summary']);
    }
    return (current, prev);
  }

  /// Ringkasan beranda (omzet & biaya, TANPA baris) via endpoint yang digating
  /// `dashboard.read` — dipakai staff yang boleh melihat Home tapi TIDAK boleh
  /// membuka modul Laporan (`reports.read`). Tak menembak `/reports/*`.
  Future<ReportBundle> dashboardSummary({
    required DateTime from,
    required DateTime to,
  }) async {
    final res = await _api.get('/admin/dashboard/summary?${_range(from, to)}');
    final rev = res is Map ? res['revenue'] : null;
    final exp = res is Map ? res['expenses'] : null;
    return ReportBundle.fromSummary(rev, expSummary: exp);
  }

  /// Satu halaman transaksi (revenue rows). [status]/[type] opsional untuk filter.
  Future<TxnPage> transactions({
    required DateTime from,
    required DateTime to,
    int page = 1,
    int pageSize = 50,
    String? status,
    String? type,
    String? kasir,
    String? method,
  }) async {
    final sb = StringBuffer('${_range(from, to)}&page=$page&page_size=$pageSize');
    if (status != null && status.isNotEmpty) sb.write('&status=$status');
    if (type != null && type.isNotEmpty) sb.write('&source=$type');
    if (kasir != null && kasir.isNotEmpty) sb.write('&kasir=${Uri.encodeComponent(kasir)}');
    if (method != null && method.isNotEmpty) sb.write('&method=${Uri.encodeComponent(method)}');
    final res = await _api.get('/reports/revenue?${sb.toString()}');
    final rows = ReportBundle.parseTxns(res);
    final total = res is Map ? ReportBundle.summaryInt(res, 'total') : rows.length;
    return TxnPage(rows: rows, total: total, page: page);
  }

  /// Top pelanggan (agregat lifetime, terurut belanja desc di server).
  Future<List<CustomerRow>> customers({
    required DateTime from,
    required DateTime to,
    int pageSize = 50,
  }) async {
    final q = '${_range(from, to)}&page=1&page_size=$pageSize';
    final res = await _api.get('/reports/customers?$q');
    return ReportBundle.parseCustomers(res);
  }

  /// Insight penjualan (Fase 2): deret waktu harian + penerimaan per metode +
  /// produk terjual. Satu endpoint gabungan (`/reports/sales-insight`) → server
  /// menjalankan ketiganya paralel, klien cukup 1 round-trip (dulu 3).
  Future<SalesData> salesInsight({required DateTime from, required DateTime to}) async {
    final res = await _api.get('/reports/sales-insight?${_range(from, to)}&bucket=day');
    final map = res is Map ? res : const {};
    return SalesData(
      series: SalesData.parseSeries(map['series']),
      methods: SalesData.parseMethods(map['payment_breakdown']),
      products: SalesData.parseProducts(map['product_mix']),
    );
  }

  /// Laba-Rugi periode (HPP dari ledger stok) + tren 6 bulan.
  Future<ProfitLoss> profitLoss({required DateTime from, required DateTime to}) async {
    final res = await _api.get('/reports/profit-loss?${_range(from, to)}');
    return ProfitLoss.fromJson(res);
  }

  /// Kasir & metode bayar yang benar-benar dipakai pada periode (filter dinamis).
  Future<TxnFilterOptions> transactionFilters({required DateTime from, required DateTime to}) async {
    final res = await _api.get('/reports/transaction-filters?${_range(from, to)}');
    final map = res is Map ? res : const {};
    final kasir = (map['kasir'] is List ? map['kasir'] as List : const []).map((e) => '$e').where((e) => e.isNotEmpty).toList();
    final methods = <String, String>{};
    for (final m in (map['methods'] is List ? map['methods'] as List : const []).whereType<Map>()) {
      final code = '${m['code'] ?? ''}';
      if (code.isNotEmpty) methods[code] = '${m['label'] ?? code}';
    }
    return TxnFilterOptions(kasir: kasir, methods: methods);
  }

  /// Piutang per pelanggan (posisi saat ini) — untuk tagih via WA.
  Future<List<InsightRow>> receivablesByCustomer() async {
    final res = await _api.get('/reports/receivables-customers');
    return InsightRow.parse(res is Map ? res['items'] : null, label: 'customer', value: 'amount', extra: 'dp_amount', date: 'oldest');
  }

  /// Ringkasan alasan batal + pelanggan no-show pada periode.
  Future<(List<InsightRow>, List<InsightRow>)> cancellationInsight({required DateTime from, required DateTime to}) async {
    final res = await _api.get('/reports/cancellation-insight?${_range(from, to)}');
    final map = res is Map ? res : const {};
    return (
      InsightRow.parse(map['reasons'], label: 'reason'),
      InsightRow.parse(map['noshow_customers'], label: 'customer', date: 'last'),
    );
  }

  /// Transaksi dihapus per staf penghapus pada periode.
  Future<List<InsightRow>> deletedByStaff({required DateTime from, required DateTime to}) async {
    final res = await _api.get('/reports/deleted-by-staff?${_range(from, to)}');
    return InsightRow.parse(res is Map ? res['items'] : null, label: 'deleted_by', value: 'total', extra: 'paid');
  }

  /// Laporan Pembatalan — nota batal/no-show/perlu-refund + ringkasan (Fase 3).
  Future<CancellationData> cancellations({
    required DateTime from,
    required DateTime to,
    int page = 1,
    int pageSize = 50,
  }) async {
    final res = await _api.get('/reports/cancellations?${_range(from, to)}&page=$page&page_size=$pageSize');
    return CancellationData.fromJson(res, page: page);
  }

  /// Laporan Transaksi Dihapus — audit soft-delete (siapa/kapan/alasan/nilai).
  /// Rentang mem-filter KAPAN dihapus (deleted_at), bukan kapan transaksi terjadi.
  Future<DeletedTxnData> deletedTransactions({
    required DateTime from,
    required DateTime to,
    int page = 1,
    int pageSize = 50,
  }) async {
    final res = await _api.get('/reports/deleted?${_range(from, to)}&page=$page&page_size=$pageSize');
    return DeletedTxnData.fromJson(res, page: page);
  }

  /// Drill transaksi terfilter (dari breakdown/okupansi): kanal/kasir/jam/
  /// resource. Ambil 1 halaman besar (cukup untuk drill; baris tap ke detail).
  Future<List<TxnRow>> drillTransactions({
    required DateTime from,
    required DateTime to,
    String? channel,
    String? kasir,
    String? hour,
    String? resource,
    String? discount, // 'promo' | 'any' — hanya transaksi yang kena diskon
    String? promo, // kode promo (legacy) — utamakan promoId
    String? promoId, // id promo (kunci stabil, tahan rename)
    int limit = 100,
  }) async {
    final sb = StringBuffer('${_range(from, to)}&page=1&page_size=$limit');
    void add(String k, String? v) {
      if (v != null && v.isNotEmpty) sb.write('&$k=${Uri.encodeComponent(v)}');
    }
    add('channel', channel);
    add('kasir', kasir);
    add('hour', hour);
    add('resource', resource);
    add('discount', discount);
    add('promo', promo);
    add('promo_id', promoId);
    final res = await _api.get('/reports/revenue?${sb.toString()}');
    return ReportBundle.parseTxns(res);
  }

  /// Drill biaya terfilter kategori (dari Laba/Rugi). Baris → bottom-sheet detail.
  Future<List<ExpenseRow>> drillExpenses({
    required DateTime from,
    required DateTime to,
    required String category,
    int limit = 100,
  }) async {
    final res = await _api.get(
        '/reports/expenses?${_range(from, to)}&page=1&page_size=$limit&category=${Uri.encodeComponent(category)}');
    return ReportBundle.parseExpenses(res);
  }

  /// Okupansi/Utilisasi — pemakaian resource (booking) & meja (POS) (Fase 3).
  Future<UtilizationData> utilization({required DateTime from, required DateTime to}) async {
    final res = await _api.get('/reports/utilization?${_range(from, to)}');
    return UtilizationData.fromJson(res);
  }

  /// Umur piutang (aging) seluruh tenant — akurat lintas halaman (server-side).
  Future<AgingSummary> aging({required DateTime from, required DateTime to}) async {
    final res = await _api.get('/reports/aging?${_range(from, to)}');
    return AgingSummary.fromJson(res);
  }

  /// Breakdown Ringkasan Penjualan per kanal/kasir/jam (drill-down Fase 2).
  /// Satu endpoint gabungan (`/reports/sales-breakdown`) → 1 round-trip.
  Future<SalesBreakdown> salesBreakdown({required DateTime from, required DateTime to}) async {
    final res = await _api.get('/reports/sales-breakdown?${_range(from, to)}');
    return SalesBreakdown.fromJson(res);
  }

  /// Pemakaian promo per kode pada periode (total potongan & jumlah transaksi).
  Future<List<PromoUsageRow>> promoUsage({required DateTime from, required DateTime to}) async {
    final res = await _api.get('/reports/promo-usage?${_range(from, to)}');
    return PromoUsageRow.parse(res);
  }

  /// Layanan/resource terlaris (sisi booking) — padanan product-mix. Memakai
  /// ProductLine yang sama (name=resource, qty=jumlah booking, revenue=omzet).
  Future<List<ProductLine>> resourceMix({required DateTime from, required DateTime to}) async {
    final res = await _api.get('/reports/resource-mix?${_range(from, to)}');
    return SalesData.parseProducts(res);
  }

  /// Tarik SEMUA halaman transaksi (untuk export CSV lengkap).
  Future<List<TxnRow>> allTransactions({
    required DateTime from,
    required DateTime to,
    int pageSize = 200,
    int maxPages = 100,
  }) async {
    final all = <TxnRow>[];
    var page = 1;
    while (page <= maxPages) {
      final res = await transactions(from: from, to: to, page: page, pageSize: pageSize);
      all.addAll(res.rows);
      if (res.rows.isEmpty || all.length >= res.total) break;
      page++;
    }
    return all;
  }
}
