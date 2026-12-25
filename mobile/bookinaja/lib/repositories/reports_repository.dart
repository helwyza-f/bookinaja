import '../api/api_client.dart';
import '../models/report.dart';

/// Laporan tenant (owner). Endpoint: /reports/{revenue,expenses,customers,
/// timeseries,payment-breakdown,product-mix}.
/// Periode via query ?from=YYYY-MM-DD&to=YYYY-MM-DD (to inklusif per hari).
class ReportsRepository {
  ReportsRepository(this._api, {this.source});
  final ApiClient _api;

  /// Kanal laporan penjualan ('booking' | 'pos'); null = semua. Diteruskan ke
  /// semua endpoint /reports/* lewat query `source` (backend memfilter kolom
  /// tipe). Salinan per-layar via [withSource] agar dashboard tak ikut terfilter.
  final String? source;
  ReportsRepository withSource(String? s) => ReportsRepository(_api, source: s);

  String _fmt(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  String _range(DateTime from, DateTime to) =>
      'from=${_fmt(from)}&to=${_fmt(to)}${source != null ? '&source=$source' : ''}';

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
    bool withExpenses = true,
  }) async {
    final prevQ = (prevFrom != null && prevTo != null)
        ? '&prev_from=${_fmt(prevFrom)}&prev_to=${_fmt(prevTo)}'
        : '';
    final q = '${_range(from, to)}&page=1&page_size=$pageSize';
    // Paralel - dulu berurutan (revenue lalu expenses) → 2× latensi tiap ganti periode.
    final results = await Future.wait([
      _api.get('/reports/revenue?$q$prevQ'),
      // Staf laporan kasir tak boleh baca biaya (403) → lewati.
      if (withExpenses) _api.get('/reports/expenses?$q') else Future.value(null),
      // Biaya periode lalu, supaya laba dibandingkan dengan laba (bukan dengan
      // uang diterima saja). Gagal → laporan tetap tampil.
      if (withExpenses && prevFrom != null && prevTo != null)
        _api
            .get('/reports/expenses?${_range(prevFrom, prevTo)}&page=1&page_size=1')
            .then<dynamic>((r) => r, onError: (_) => null)
      else
        Future.value(null),
    ]);
    final prevExpenses = results[2];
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
      prev = ReportBundle.fromSummary(
        revSummary['prev_summary'],
        expSummary: prevExpenses is Map ? prevExpenses['summary'] : null,
      );
    }
    return (current, prev);
  }

  /// Ringkasan beranda (omzet & biaya, TANPA baris) via endpoint yang digating
  /// `dashboard.read` - dipakai staff yang boleh melihat Home tapi TIDAK boleh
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
      options: OptionMixLine.parse(map['option_mix']),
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

  /// Piutang per pelanggan (posisi saat ini) - untuk tagih via WA.
  Future<List<InsightRow>> receivablesByCustomer() async {
    final res = await _api.get('/reports/receivables-customers');
    return InsightRow.parse(res is Map ? res['items'] : null, label: 'customer', value: 'amount', extra: 'dp_amount', date: 'oldest');
  }

  /// Nota belum lunas satu pelanggan (drill Piutang). customerId '' = tanpa pelanggan.
  Future<List<TxnRow>> receivablesForCustomer(String customerId) async {
    final res = await _api.get('/reports/receivables-customer?customer_id=${Uri.encodeComponent(customerId)}');
    return ReportBundle.parseTxns(res);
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

  /// Laporan Pembatalan - nota batal/no-show/perlu-refund + ringkasan (Fase 3).
  Future<CancellationData> cancellations({
    required DateTime from,
    required DateTime to,
    int page = 1,
    int pageSize = 50,
  }) async {
    final res = await _api.get('/reports/cancellations?${_range(from, to)}&page=$page&page_size=$pageSize');
    return CancellationData.fromJson(res, page: page);
  }

  /// Laporan Transaksi Dihapus - audit soft-delete (siapa/kapan/alasan/nilai).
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
    String? discount, // 'promo' | 'any' - hanya transaksi yang kena diskon
    String? promo, // kode promo (legacy) - utamakan promoId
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

  /// Okupansi/Utilisasi - pemakaian resource (booking) & meja (POS) (Fase 3).
  Future<UtilizationData> utilization({required DateTime from, required DateTime to}) async {
    final q = _range(from, to);
    final results = await Future.wait<dynamic>([
      _api.get('/reports/utilization?$q'),
      // Laporan Booking opsional - gagal (mis. tenant POS-only) tak menggagalkan okupansi.
      _api.get('/reports/booking-insight?$q').catchError((_) => null),
    ]);
    return UtilizationData.fromJson(results[0]).withBooking(BookingInsightData.tryParse(results[1]));
  }

  /// Umur piutang (aging) seluruh tenant - akurat lintas halaman (server-side).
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
  /// Rekap bulanan utk dibagikan (month = YYYY-MM).
  Future<Map<String, dynamic>> monthlyRecap(String month) async {
    final res = await _api.get('/reports/monthly-recap?month=$month');
    return res is Map<String, dynamic> ? res : <String, dynamic>{};
  }

  /// Uang masuk per tanggal bayar (paritas web /admin/reports/cash-in).
  Future<CashInReport> cashIn({required DateTime from, required DateTime to, int pageSize = 200, int page = 1}) async {
    final res = await _api.get('/reports/cash-in?${_range(from, to)}&page=$page&page_size=$pageSize');
    return CashInReport.parse(res);
  }

  /// Semua baris uang masuk (export).
  Future<CashInReport> cashInAll({required DateTime from, required DateTime to}) async {
    final first = await cashIn(from: from, to: to, pageSize: 500);
    final rows = [...first.rows];
    for (var page = 2; page <= 20 && rows.length < first.entries; page++) {
      final next = await cashIn(from: from, to: to, pageSize: 500, page: page);
      if (next.rows.isEmpty) break;
      rows.addAll(next.rows);
    }
    return CashInReport(
      total: first.total, entries: first.entries, bookingTotal: first.bookingTotal,
      posTotal: first.posTotal, futureTotal: first.futureTotal, methods: first.methods, rows: rows,
    );
  }

  Future<List<PromoUsageRow>> promoUsage({required DateTime from, required DateTime to}) async {
    final res = await _api.get('/reports/promo-usage?${_range(from, to)}');
    return PromoUsageRow.parse(res);
  }

  /// Layanan/resource terlaris (sisi booking) - padanan product-mix. Memakai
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

/// Laporan Uang Masuk (/reports/cash-in) - pembayaran per TANGGAL BAYAR.
class CashInMethod {
  final String code;
  final String label;
  final int amount;
  final int count;
  const CashInMethod({required this.code, required this.label, required this.amount, required this.count});
}

class CashInRow {
  final String id;
  final String entityId;
  final bool isPos;
  final String ref;
  final String customer;
  final String method;
  final int amount;
  final DateTime? date;
  final DateTime? schedule;
  final String scope;
  const CashInRow({
    required this.id,
    required this.entityId,
    required this.isPos,
    required this.ref,
    required this.customer,
    required this.method,
    required this.amount,
    required this.date,
    required this.schedule,
    required this.scope,
  });

  /// Sama dgn web cashInScopeLabel.
  String get scopeLabel => isPos ? 'Kasir' : (scope == 'deposit' ? 'DP booking' : 'Pelunasan booking');
}

class CashInReport {
  final int total;
  final int entries;
  final int bookingTotal;
  final int posTotal;
  final int futureTotal;
  final List<CashInMethod> methods;
  final List<CashInRow> rows;
  const CashInReport({
    required this.total,
    required this.entries,
    required this.bookingTotal,
    required this.posTotal,
    required this.futureTotal,
    required this.methods,
    required this.rows,
  });

  static int _n(dynamic v) => v is num ? v.round() : (num.tryParse('${v ?? ''}') ?? 0).round();
  static DateTime? _d(dynamic v) => v == null ? null : DateTime.tryParse('$v');

  static CashInReport parse(dynamic res) {
    final m = res is Map ? res : const {};
    final s = m['summary'] is Map ? m['summary'] as Map : const {};
    final methods = <CashInMethod>[
      for (final e in (s['by_method'] is List ? s['by_method'] as List : const []))
        if (e is Map)
          CashInMethod(
            code: '${e['code'] ?? ''}',
            label: '${e['label'] ?? e['code'] ?? '-'}',
            amount: _n(e['amount']),
            count: _n(e['count']),
          ),
    ];
    final rows = <CashInRow>[
      for (final r in (m['items'] is List ? m['items'] as List : const []))
        if (r is Map)
          CashInRow(
            id: '${r['id'] ?? ''}',
            entityId: '${r['entity_id'] ?? ''}',
            isPos: '${r['tipe'] ?? ''}' == 'pos',
            ref: '${r['ref'] ?? ''}',
            customer: '${r['customer'] ?? ''}',
            method: '${r['payment_method_label'] ?? r['payment_method'] ?? ''}',
            amount: _n(r['amount']),
            date: _d(r['tanggal']),
            schedule: _d(r['jadwal']),
            scope: '${r['keterangan'] ?? ''}',
          ),
    ];
    return CashInReport(
      total: _n(s['total']),
      entries: _n(s['entries']),
      bookingTotal: _n(s['booking_total']),
      posTotal: _n(s['pos_total']),
      futureTotal: _n(s['future_total']),
      methods: methods,
      rows: rows,
    );
  }
}
