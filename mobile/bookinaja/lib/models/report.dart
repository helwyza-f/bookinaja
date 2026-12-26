import '../utils/biz_time.dart';

// Model laporan tenant. Endpoint: /reports/{revenue,expenses,transactions,customers}.
// Backend mengembalikan {items:[...], total, summary:{...}} dengan nilai
// numerik sering berupa string (numeric Postgres) - parsing di sini defensif.

int _money(dynamic v) {
  if (v is num) return v.round();
  if (v is String) {
    final d = double.tryParse(v);
    if (d != null) return d.round();
  }
  return 0;
}

DateTime? _date(dynamic v) {
  if (v == null) return null;
  return DateTime.tryParse('$v')?.biz;
}

/// Satu baris transaksi (booking / POS) dari laporan pendapatan.
class TxnRow {
  final String id;
  final String type; // booking | pos
  final String ref;
  final String customer;
  final String resource;
  final String status;
  final String paymentStatus;
  final String paymentMethod;
  final String paymentMethodLabel; // display_name tenant (mis. "QRIS EDC")
  final int total;
  final int paid;
  final int outstanding;
  final DateTime? date;
  final int discount; // total potongan (promo/reward/poin/lainnya)
  final int promoDiscount; // bagian potongan yang berasal dari promo
  final String promoName; // nama promo terpakai (kosong = tanpa promo)
  final String promoCode;
  final String kasir; // staf pembuat (booking: 'Online' bila dari pelanggan)
  final int itemCount; // jumlah item (order kasir)

  const TxnRow({
    this.id = '',
    required this.type,
    this.ref = '',
    this.customer = '',
    this.resource = '',
    this.status = '',
    this.paymentStatus = '',
    this.paymentMethod = '',
    this.paymentMethodLabel = '',
    this.total = 0,
    this.paid = 0,
    this.outstanding = 0,
    this.date,
    this.discount = 0,
    this.promoDiscount = 0,
    this.promoName = '',
    this.promoCode = '',
    this.kasir = '',
    this.itemCount = 0,
  });

  factory TxnRow.fromJson(Map<String, dynamic> j) => TxnRow(
        id: '${j['id'] ?? j['order_id'] ?? j['booking_id'] ?? ''}',
        type: '${j['tipe'] ?? ''}',
        ref: '${j['ref'] ?? ''}',
        customer: '${j['customer'] ?? ''}',
        resource: '${j['resource'] ?? ''}',
        status: '${j['status'] ?? ''}',
        paymentStatus: '${j['status_bayar'] ?? ''}',
        paymentMethod: '${j['payment_method'] ?? ''}',
        paymentMethodLabel: '${j['payment_method_label'] ?? ''}',
        total: _money(j['total']),
        paid: _money(j['paid']),
        outstanding: _money(j['sisa']),
        date: _date(j['tanggal']),
        discount: _money(j['promo_discount']) +
            _money(j['reward_discount']) +
            _money(j['points_discount']) +
            _money(j['other_discount']),
        promoDiscount: _money(j['promo_discount']),
        promoName: '${j['promo_name'] ?? ''}',
        promoCode: '${j['promo_code'] ?? ''}',
        kasir: '${j['kasir'] ?? ''}',
        itemCount: _money(j['item_count']),
      );

  bool get isPos => type == 'pos';

  /// Label promo untuk baris transaksi: nama promo, fallback kode.
  String get promoLabel => promoName.isNotEmpty ? promoName : promoCode;

  /// Nama metode ramah: display_name tenant bila ada (mis. "QRIS EDC"), jika
  /// tidak kode mentah. Caller boleh memoles kode built-in (cash→Tunai).
  String get methodLabelOrCode {
    final l = paymentMethodLabel.trim();
    if (l.isNotEmpty && l.toLowerCase() != paymentMethod.trim().toLowerCase()) return l;
    return paymentMethod;
  }

  /// Kanal penjualan (Fase 1: hanya Booking vs Kasir; self-order menyusul Fase 2).
  String get channel => isPos ? 'Kasir' : 'Booking';
}

/// Satu baris pelanggan dari /reports/customers (agregat lifetime per tenant).
class CustomerRow {
  final String id;
  final String name;
  final String phone;
  final String tier;
  final int visits;
  final int spent;
  final DateTime? lastVisit;

  const CustomerRow({
    this.id = '',
    this.name = '',
    this.phone = '',
    this.tier = '',
    this.visits = 0,
    this.spent = 0,
    this.lastVisit,
  });

  factory CustomerRow.fromJson(Map<String, dynamic> j) => CustomerRow(
        id: '${j['ref'] ?? j['id'] ?? ''}',
        name: '${j['nama'] ?? j['name'] ?? ''}',
        phone: '${j['phone'] ?? ''}',
        tier: '${j['tier'] ?? ''}',
        visits: _money(j['kunjungan'] ?? j['total_visits']),
        spent: _money(j['belanja'] ?? j['total_spent']),
        lastVisit: _date(j['terakhir'] ?? j['last_visit']),
      );
}

/// Satu halaman transaksi: baris akumulatif + total keseluruhan (untuk "N dari total").
class TxnPage {
  final List<TxnRow> rows;
  final int total; // COUNT hasil filter di server
  final int page; // halaman terakhir yang termuat (1-based)
  const TxnPage({this.rows = const [], this.total = 0, this.page = 1});

  bool get hasMore => rows.length < total;

  TxnPage merge(List<TxnRow> more, int total, int page) =>
      TxnPage(rows: [...rows, ...more], total: total, page: page);
}

/// Satu titik deret waktu harian (dari /reports/timeseries).
class TimePoint {
  final DateTime day;
  final int revenue;
  final int received;
  final int txn;
  const TimePoint({required this.day, this.revenue = 0, this.received = 0, this.txn = 0});

  factory TimePoint.fromJson(Map<String, dynamic> j) => TimePoint(
        day: _date(j['day']) ?? DateTime(1970),
        revenue: _money(j['revenue']),
        received: _money(j['received']),
        txn: _money(j['txn']),
      );
}

/// Data section Penjualan (Fase 2): deret waktu + penerimaan per metode +
/// produk terjual + omzet per kanal. Semua dari endpoint asli (bukan agregasi cash).
class SalesData {
  final List<TimePoint> series;
  final List<MethodLine> methods; // /reports/payment-breakdown
  final List<ProductLine> products; // /reports/product-mix
  final List<OptionMixLine> options; // option_mix (Wadah: Cup vs Gelas)
  final int bookingRevenue;
  final int posRevenue;

  const SalesData({
    this.series = const [],
    this.methods = const [],
    this.products = const [],
    this.options = const [],
    this.bookingRevenue = 0,
    this.posRevenue = 0,
  });

  int get channelTotal => bookingRevenue + posRevenue;
  int get totalReceived => methods.fold(0, (s, m) => s + m.amount);
  int get totalItems => products.fold(0, (s, p) => s + p.qty);
  int get maxDayRevenue => series.fold(0, (m, p) => p.revenue > m ? p.revenue : m);

  static List<TimePoint> parseSeries(dynamic res) {
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return items
        .whereType<Map>()
        .map((e) => TimePoint.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  static List<MethodLine> parseMethods(dynamic res) {
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return items.whereType<Map>().map((e) {
      final j = Map<String, dynamic>.from(e);
      final code = '${j['method'] ?? j['method_code'] ?? ''}';
      // Backend kini kirim `label` (display_name tenant, mis. "Metode Lainnya").
      // Fallback ke pemetaan lokal untuk kode built-in / metode terhapus.
      final raw = '${j['label'] ?? ''}'.trim();
      final label = raw.isNotEmpty && raw.toLowerCase() != code.toLowerCase() ? raw : _methodLabel(code);
      return MethodLine(code: code, label: label, amount: _money(j['amount']), count: _money(j['count']));
    }).toList();
  }

  static List<ProductLine> parseProducts(dynamic res) {
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return items.whereType<Map>().map((e) {
      final j = Map<String, dynamic>.from(e);
      return ProductLine(
        name: '${j['name'] ?? ''}',
        qty: _money(j['qty']),
        revenue: _money(j['revenue']),
        category: '${j['category'] ?? ''}',
      );
    }).toList();
  }
}

/// Satu baris breakdown dimensi (kanal/kasir/jam): label + omzet/diterima/txn.
class BreakdownLine {
  final String label; // channel | kasir | jam ('0'..'23')
  final int revenue;
  final int received;
  final int txn;
  const BreakdownLine({required this.label, this.revenue = 0, this.received = 0, this.txn = 0});
}

/// Drill-down Ringkasan Penjualan: omzet per kanal, per kasir, dan per jam.
/// Dari `/reports/sales-breakdown` (server-side, akurat seluruh periode).
class SalesBreakdown {
  final List<BreakdownLine> byChannel;
  final List<BreakdownLine> byStaff;
  final List<BreakdownLine> byHour;
  const SalesBreakdown({this.byChannel = const [], this.byStaff = const [], this.byHour = const []});

  static List<BreakdownLine> _parse(dynamic res, String labelKey) {
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return items.whereType<Map>().map((e) {
      final j = Map<String, dynamic>.from(e);
      return BreakdownLine(
        label: '${j[labelKey] ?? ''}',
        revenue: _money(j['revenue']),
        received: _money(j['received']),
        txn: _money(j['txn']),
      );
    }).toList();
  }

  factory SalesBreakdown.fromJson(dynamic res) {
    final map = res is Map ? res : const {};
    return SalesBreakdown(
      byChannel: _parse(map['by_channel'], 'channel'),
      byStaff: _parse(map['by_staff'], 'kasir'),
      byHour: _parse(map['by_hour'], 'hour'),
    );
  }

  bool get isEmpty => byChannel.isEmpty && byStaff.isEmpty && byHour.isEmpty;
  int get maxChannelRevenue => byChannel.fold(0, (m, e) => e.revenue > m ? e.revenue : m);
  int get maxStaffRevenue => byStaff.fold(0, (m, e) => e.revenue > m ? e.revenue : m);
  int get maxHourRevenue => byHour.fold(0, (m, e) => e.revenue > m ? e.revenue : m);
}

/// Okupansi/Utilisasi (Fase 3): pemakaian resource (booking) & meja (POS).
class UtilResourceLine {
  final String name;
  final int bookings;
  final double hours;
  final int revenue;
  const UtilResourceLine({required this.name, this.bookings = 0, this.hours = 0, this.revenue = 0});
}

class UtilTableLine {
  final String label;
  final int orders;
  final int revenue;
  const UtilTableLine({required this.label, this.orders = 0, this.revenue = 0});
}

class UtilizationData {
  final List<UtilResourceLine> byResource;
  final List<UtilTableLine> byTable;
  /// Laporan Booking (ringkasan, okupansi %, heatmap) - null bila gagal/ tak relevan.
  final BookingInsightData? booking;
  const UtilizationData({this.byResource = const [], this.byTable = const [], this.booking});

  UtilizationData withBooking(BookingInsightData? b) =>
      UtilizationData(byResource: byResource, byTable: byTable, booking: b);

  int get maxBookings => byResource.fold(0, (m, e) => e.bookings > m ? e.bookings : m);
  int get maxOrders => byTable.fold(0, (m, e) => e.orders > m ? e.orders : m);

  factory UtilizationData.fromJson(dynamic res) {
    final map = res is Map ? res : const {};
    List rItems = (map['by_resource'] is Map && map['by_resource']['items'] is List) ? map['by_resource']['items'] : const [];
    List tItems = (map['by_table'] is Map && map['by_table']['items'] is List) ? map['by_table']['items'] : const [];
    return UtilizationData(
      byResource: rItems.whereType<Map>().map((e) {
        final j = Map<String, dynamic>.from(e);
        return UtilResourceLine(
          name: '${j['name'] ?? '-'}',
          bookings: _money(j['bookings']),
          hours: double.tryParse('${j['hours'] ?? 0}') ?? 0,
          revenue: _money(j['revenue']),
        );
      }).toList(),
      byTable: tItems.whereType<Map>().map((e) {
        final j = Map<String, dynamic>.from(e);
        return UtilTableLine(label: '${j['label'] ?? '-'}', orders: _money(j['orders']), revenue: _money(j['revenue']));
      }).toList(),
    );
  }
}

double _dbl(dynamic v) => double.tryParse('${v ?? 0}') ?? 0;
int _int(dynamic v) => _dbl(v).round();

/// Okupansi satu resource: jam terpakai vs jam buka.
class BookingResourceUsage {
  final String name;
  final int bookings;
  final double hours;
  final int revenue;
  final double pct;
  const BookingResourceUsage({required this.name, required this.bookings, required this.hours, required this.revenue, required this.pct});
}

/// `/reports/booking-insight` - ringkasan & funnel booking, okupansi %, heatmap
/// hari × jam berdasarkan jam main.
class BookingInsightData {
  final int total, completed, active, upcoming, cancelled, noShow, valid, revenue, avgValue;
  final double hoursSold, avgDuration, avgLeadDays, cancelRatePct;
  final double openHours, overallPct, bookedHours;
  final int days;
  final List<BookingResourceUsage> resources;
  /// heatmap[weekday 0=Minggu..6][jam 0..23].
  final List<List<int>> heatmap;
  /// Blok tambahan (Fase 2) - map mentah: pipeline/sources/customers/extras.
  final Map<String, dynamic> pipeline, sources, customers, extras;
  final List<Map<String, dynamic>> overdue;

  num n(Map<String, dynamic> m, String k) => num.tryParse('${m[k] ?? 0}') ?? 0;

  const BookingInsightData({
    this.pipeline = const {}, this.sources = const {}, this.customers = const {},
    this.extras = const {}, this.overdue = const [],
    required this.total, required this.completed, required this.active, required this.upcoming,
    required this.cancelled, required this.noShow, required this.valid, required this.revenue,
    required this.avgValue, required this.hoursSold, required this.avgDuration, required this.avgLeadDays,
    required this.cancelRatePct, required this.openHours, required this.overallPct, required this.bookedHours,
    required this.days, required this.resources, required this.heatmap,
  });

  static BookingInsightData? tryParse(dynamic res) {
    if (res is! Map || res['summary'] is! Map) return null;
    final s = Map<String, dynamic>.from(res['summary'] as Map);
    final o = res['occupancy'] is Map ? Map<String, dynamic>.from(res['occupancy'] as Map) : <String, dynamic>{};
    final rs = o['resources'] is List ? o['resources'] as List : const [];
    final hm = res['heatmap'] is List ? res['heatmap'] as List : const [];
    Map<String, dynamic> m(String k) => res[k] is Map ? Map<String, dynamic>.from(res[k] as Map) : <String, dynamic>{};
    final pipe = m('pipeline');
    return BookingInsightData(
      pipeline: pipe, sources: m('sources'), customers: m('customers'), extras: m('extras'),
      overdue: (pipe['overdue'] is List ? pipe['overdue'] as List : const [])
          .whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList(),
      total: _int(s['total']), completed: _int(s['completed']), active: _int(s['active']),
      upcoming: _int(s['upcoming']), cancelled: _int(s['cancelled']), noShow: _int(s['no_show']),
      valid: _int(s['valid']), revenue: _int(s['revenue']), avgValue: _int(s['avg_value']),
      hoursSold: _dbl(s['hours_sold']), avgDuration: _dbl(s['avg_duration_hours']),
      avgLeadDays: _dbl(s['avg_lead_days']), cancelRatePct: _dbl(s['cancel_rate_pct']),
      openHours: _dbl(o['open_hours']), overallPct: _dbl(o['overall_pct']),
      bookedHours: _dbl(o['booked_hours']), days: _int(o['days']),
      resources: rs.whereType<Map>().map((e) => BookingResourceUsage(
            name: '${e['name'] ?? '-'}', bookings: _int(e['bookings']), hours: _dbl(e['hours']),
            revenue: _int(e['revenue']), pct: _dbl(e['pct']),
          )).toList(),
      heatmap: List.generate(7, (d) {
        final row = d < hm.length && hm[d] is List ? hm[d] as List : const [];
        return List.generate(24, (h) => h < row.length ? _int(row[h]) : 0);
      }),
    );
  }
}

/// Satu nota batal/no-show/refund untuk laporan Pembatalan.
class CancellationRow {
  final String id;
  final String type; // booking | pos
  final String ref;
  final String customer;
  final String resource;
  final String kind; // cancelled | no_show | refund
  final String reason;
  final int total;
  final int paid;
  final DateTime? date;

  const CancellationRow({
    required this.id,
    this.type = 'booking',
    this.ref = '',
    this.customer = '',
    this.resource = '',
    this.kind = 'cancelled',
    this.reason = '',
    this.total = 0,
    this.paid = 0,
    this.date,
  });

  bool get isPos => type == 'pos';

  factory CancellationRow.fromJson(Map<String, dynamic> j) => CancellationRow(
        id: '${j['id'] ?? ''}',
        type: '${j['tipe'] ?? j['type'] ?? 'booking'}',
        ref: '${j['ref'] ?? ''}',
        customer: '${j['customer'] ?? ''}',
        resource: '${j['resource'] ?? ''}',
        kind: '${j['kind'] ?? 'cancelled'}',
        reason: '${j['reason'] ?? ''}',
        total: _money(j['total']),
        paid: _money(j['paid']),
        date: _date(j['tanggal'] ?? j['date']),
      );
}

/// Laporan Pembatalan: ringkasan (jumlah & nilai per jenis) + daftar nota.
class CancellationData {
  final int cancelledCount, cancelledValue;
  final int noshowCount, noshowValue;
  final int refundCount, refundValue; // refundValue = sudah dibayar → perlu dikembalikan
  final List<CancellationRow> rows;
  final int total; // total baris (COUNT server)
  final int page;

  const CancellationData({
    this.cancelledCount = 0,
    this.cancelledValue = 0,
    this.noshowCount = 0,
    this.noshowValue = 0,
    this.refundCount = 0,
    this.refundValue = 0,
    this.rows = const [],
    this.total = 0,
    this.page = 1,
  });

  bool get hasMore => rows.length < total;

  factory CancellationData.fromJson(dynamic res, {int page = 1}) {
    final map = res is Map ? res : const {};
    final items = (map['items'] is List) ? map['items'] as List : const [];
    final summary = map['summary'] is Map ? map['summary'] as Map : const {};
    int s(String k) => ReportBundle.summaryInt(summary, k);
    return CancellationData(
      cancelledCount: s('cancelled_count'),
      cancelledValue: s('cancelled_value'),
      noshowCount: s('noshow_count'),
      noshowValue: s('noshow_value'),
      refundCount: s('refund_count'),
      refundValue: s('refund_value'),
      rows: items.whereType<Map>().map((e) => CancellationRow.fromJson(Map<String, dynamic>.from(e))).toList(),
      total: _money(map['total']),
      page: page,
    );
  }
}

/// Satu transaksi terhapus (soft-delete) untuk laporan audit "Transaksi Dihapus".
class DeletedTxnRow {
  final String id;
  final String type; // booking | pos
  final String ref;
  final String customer;
  final String resource;
  final String status;
  final String paymentStatus;
  final String deletedBy;
  final String deletedReason;
  final int total;
  final int paid;
  final DateTime? deletedAt;

  const DeletedTxnRow({
    required this.id,
    this.type = 'booking',
    this.ref = '',
    this.customer = '',
    this.resource = '',
    this.status = '',
    this.paymentStatus = '',
    this.deletedBy = '',
    this.deletedReason = '',
    this.total = 0,
    this.paid = 0,
    this.deletedAt,
  });

  bool get isPos => type == 'pos';
  // Uang sudah masuk pada nota terhapus → indikasi perlu refund manual.
  bool get needsRefundAttention => paid > 0;

  factory DeletedTxnRow.fromJson(Map<String, dynamic> j) => DeletedTxnRow(
        id: '${j['id'] ?? ''}',
        type: '${j['tipe'] ?? j['type'] ?? 'booking'}',
        ref: '${j['ref'] ?? ''}',
        customer: '${j['customer'] ?? ''}',
        resource: '${j['resource'] ?? ''}',
        status: '${j['status'] ?? ''}',
        paymentStatus: '${j['status_bayar'] ?? ''}',
        deletedBy: '${j['deleted_by'] ?? ''}',
        deletedReason: '${j['deleted_reason'] ?? ''}',
        total: _money(j['total']),
        paid: _money(j['paid']),
        deletedAt: _date(j['tanggal'] ?? j['deleted_at']),
      );
}

/// Laporan Transaksi Dihapus: ringkasan (jumlah/nilai, uang terbayar) + daftar.
class DeletedTxnData {
  final int entries; // total transaksi terhapus di periode
  final int totalValue; // total nilai (grand_total)
  final int paidValue; // total sudah terbayar (indikator perlu-refund)
  final int bookingCount, posCount;
  final List<DeletedTxnRow> rows;
  final int total; // total baris (COUNT server) untuk paginasi
  final int page;

  const DeletedTxnData({
    this.entries = 0,
    this.totalValue = 0,
    this.paidValue = 0,
    this.bookingCount = 0,
    this.posCount = 0,
    this.rows = const [],
    this.total = 0,
    this.page = 1,
  });

  bool get hasMore => rows.length < total;

  factory DeletedTxnData.fromJson(dynamic res, {int page = 1}) {
    final map = res is Map ? res : const {};
    final items = (map['items'] is List) ? map['items'] as List : const [];
    final summary = map['summary'] is Map ? map['summary'] as Map : const {};
    int s(String k) => ReportBundle.summaryInt(summary, k);
    return DeletedTxnData(
      entries: s('entries'),
      totalValue: s('total'),
      paidValue: s('paid_value'),
      bookingCount: s('booking_count'),
      posCount: s('pos_count'),
      rows: items.whereType<Map>().map((e) => DeletedTxnRow.fromJson(Map<String, dynamic>.from(e))).toList(),
      total: _money(map['total']),
      page: page,
    );
  }
}

/// Umur piutang (aging) dari server - akurat seluruh tenant, bukan per halaman.
/// Dari `/reports/aging`: items bucket '0_7' | '8_30' | '30_plus'.
class AgingSummary {
  final int count0, count1, count2; // jumlah nota per bucket
  final int amt0, amt1, amt2; // total sisa per bucket
  const AgingSummary(this.count0, this.count1, this.count2, this.amt0, this.amt1, this.amt2);

  factory AgingSummary.fromJson(dynamic res) {
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    int c0 = 0, c1 = 0, c2 = 0, a0 = 0, a1 = 0, a2 = 0;
    for (final e in items.whereType<Map>()) {
      final j = Map<String, dynamic>.from(e);
      final bucket = '${j['bucket'] ?? ''}';
      final n = _money(j['count']);
      final amt = _money(j['amount']);
      switch (bucket) {
        case '0_7':
          c0 = n;
          a0 = amt;
        case '8_30':
          c1 = n;
          a1 = amt;
        case '30_plus':
          c2 = n;
          a2 = amt;
      }
    }
    return AgingSummary(c0, c1, c2, a0, a1, a2);
  }

  int get totalCount => count0 + count1 + count2;
  int get totalAmount => amt0 + amt1 + amt2;
}

/// Label ramah untuk kode metode bayar mentah.
String _methodLabel(String code) {
  switch (code.toLowerCase()) {
    case 'cash':
    case 'tunai':
      return 'Tunai';
    case 'transfer':
    case 'bank_transfer':
      return 'Transfer';
    case 'qris':
      return 'QRIS';
    case 'ewallet':
    case 'e-wallet':
      return 'E-wallet';
    case '':
    case 'lainnya':
      return 'Lainnya';
    default:
      return code[0].toUpperCase() + code.substring(1);
  }
}

class MethodLine {
  final String code;
  final String label;
  final int amount;
  final int count;
  const MethodLine({this.code = '', this.label = '', this.amount = 0, this.count = 0});
}

/// Pilihan opsi menu terlaris (option_mix) - paritas OptLine web.
class OptionMixLine {
  final String group;
  final String name;
  final int qty;
  final int extra;
  const OptionMixLine({this.group = '', this.name = '', this.qty = 0, this.extra = 0});

  static List<OptionMixLine> parse(dynamic res) {
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    int n(dynamic v) => v is num ? v.round() : (num.tryParse('$v') ?? 0).round();
    return items.whereType<Map>().map((e) => OptionMixLine(
          group: '${e['group'] ?? ''}',
          name: '${e['name'] ?? ''}',
          qty: n(e['qty']),
          extra: n(e['extra']),
        )).toList();
  }
}

class ProductLine {
  final String name;
  final int qty;
  final int revenue;
  final String category;
  const ProductLine({this.name = '', this.qty = 0, this.revenue = 0, this.category = ''});
}

/// Satu baris biaya operasional.
class ExpenseRow {
  final String ref;
  final String title;
  final String category;
  final String vendor;
  final int amount;
  final DateTime? date;

  const ExpenseRow({
    this.ref = '',
    this.title = '',
    this.category = '',
    this.vendor = '',
    this.amount = 0,
    this.date,
  });

  factory ExpenseRow.fromJson(Map<String, dynamic> j) => ExpenseRow(
        ref: '${j['ref'] ?? ''}',
        title: '${j['judul'] ?? ''}',
        category: '${j['kategori'] ?? ''}',
        vendor: '${j['vendor'] ?? ''}',
        amount: _money(j['jumlah']),
        date: _date(j['tanggal']),
      );
}

/// Laporan gabungan untuk satu periode: pendapatan + biaya + laba.
class ReportBundle {
  final int omzet; // total pendapatan (grand total)
  final int diterima; // sudah dibayar
  final int piutang; // sisa tagihan
  final int transaksi; // jumlah transaksi
  final int biaya; // total biaya (termasuk pembelian stok)
  final int biayaStok; // bagian biaya dari pembelian stok (restock) - sudah via HPP
  final int bookingRevenue; // by_channel (Fase 2)
  final int posRevenue; // by_channel (Fase 2)
  final int customersCount; // pelanggan unik (Fase 2)
  final int avgOrderValue; // AOV dari server (Fase 2); 0 bila tak ada
  // Rekonsiliasi omzet: kotor + penyesuaian aturan harga − diskon = omzet.
  final int grossTotal; // penjualan kotor (sebelum diskon/aturan harga)
  final int promoDiscount;
  final int rewardDiscount;
  final int pointsDiscount;
  final int otherDiscount;
  final int ruleAdjust; // aturan harga (happy hour = negatif, peak = positif)
  final int noshowForfeit; // no-show: sisa tak ditagih (hanya DP terbayar = omzet)
  final int noshowOrders;
  final int promoOrders; // jumlah transaksi yang memakai promo
  final List<TxnRow> transactions;
  final List<ExpenseRow> expenses;

  const ReportBundle({
    this.omzet = 0,
    this.diterima = 0,
    this.piutang = 0,
    this.transaksi = 0,
    this.biaya = 0,
    this.biayaStok = 0,
    this.bookingRevenue = 0,
    this.posRevenue = 0,
    this.customersCount = 0,
    this.avgOrderValue = 0,
    this.grossTotal = 0,
    this.promoDiscount = 0,
    this.rewardDiscount = 0,
    this.pointsDiscount = 0,
    this.otherDiscount = 0,
    this.ruleAdjust = 0,
    this.noshowForfeit = 0,
    this.noshowOrders = 0,
    this.promoOrders = 0,
    this.transactions = const [],
    this.expenses = const [],
  });

  /// Total potongan harga (promo + reward + poin + lainnya).
  int get discountTotal => promoDiscount + rewardDiscount + pointsDiscount + otherDiscount;

  /// Ada selisih kotor→omzet yang perlu dijelaskan di laporan.
  bool get hasReconciliation => grossTotal > 0 && (discountTotal > 0 || ruleAdjust != 0 || noshowForfeit > 0);

  /// Biaya operasional = biaya − pembelian stok.
  int get biayaOperasional => biaya - biayaStok;

  /// Laba kotor = pendapatan diterima − biaya operasional (pembelian stok tak
  /// dikurangkan - biayanya masuk HPP saat barang terjual).
  int get laba => diterima - biayaOperasional;

  /// Nilai rata-rata transaksi (AOV). Pakai nilai server bila ada; else hitung
  /// lokal. Null bila tak ada transaksi (guard bagi-nol).
  int? get aov => avgOrderValue > 0
      ? avgOrderValue
      : (transaksi > 0 ? (omzet / transaksi).round() : null);

  /// Bangun bundle-ringkasan (KPI only) dari objek `summary` respons revenue.
  static ReportBundle fromSummary(dynamic revSummary, {dynamic expSummary}) => ReportBundle(
        omzet: summaryInt(revSummary, 'total'),
        diterima: summaryInt(revSummary, 'paid'),
        piutang: summaryInt(revSummary, 'outstanding'),
        transaksi: summaryInt(revSummary, 'entries'),
        biaya: summaryInt(expSummary, 'total'),
        biayaStok: summaryInt(expSummary, 'stock_total'),
        bookingRevenue: summaryInt(revSummary, 'booking_total'),
        posRevenue: summaryInt(revSummary, 'pos_total'),
        customersCount: summaryInt(revSummary, 'customers_count'),
        avgOrderValue: summaryInt(revSummary, 'avg_order_value'),
        grossTotal: summaryInt(revSummary, 'gross_total'),
        promoDiscount: summaryInt(revSummary, 'promo_discount'),
        rewardDiscount: summaryInt(revSummary, 'reward_discount'),
        pointsDiscount: summaryInt(revSummary, 'points_discount'),
        otherDiscount: summaryInt(revSummary, 'other_discount'),
        ruleAdjust: summaryInt(revSummary, 'rule_adjust'),
        noshowForfeit: summaryInt(revSummary, 'noshow_forfeit'),
        noshowOrders: summaryInt(revSummary, 'noshow_orders'),
        promoOrders: summaryInt(revSummary, 'promo_orders'),
      );

  static int summaryInt(dynamic summary, String key) {
    if (summary is Map && summary[key] != null) return _money(summary[key]);
    return 0;
  }

  static List<CustomerRow> parseCustomers(dynamic res) {
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return items
        .whereType<Map>()
        .map((e) => CustomerRow.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// Delta persen antara nilai [current] dan [previous]. Null bila basis 0
  /// (tampilkan "-", jangan NaN/-100%).
  static double? deltaPct(int current, int previous) {
    if (previous == 0) return null;
    return (current - previous) / previous.abs() * 100;
  }

  static List<TxnRow> parseTxns(dynamic res) {
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return items
        .whereType<Map>()
        .map((e) => TxnRow.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  static List<ExpenseRow> parseExpenses(dynamic res) {
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return items
        .whereType<Map>()
        .map((e) => ExpenseRow.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }
}

/// Satu baris pemakaian promo per kode (`/reports/promo-usage`).
class PromoUsageRow {
  final String id; // promo_id - kunci stabil utk drill (bukan kode/nama)
  final String code;
  final String name;
  final int orders;
  final int discountTotal;
  final int grossTotal;
  final int netTotal;

  const PromoUsageRow({
    this.id = '',
    this.code = '',
    this.name = '',
    this.orders = 0,
    this.discountTotal = 0,
    this.grossTotal = 0,
    this.netTotal = 0,
  });

  factory PromoUsageRow.fromJson(Map<String, dynamic> j) => PromoUsageRow(
        id: '${j['id'] ?? ''}',
        code: '${j['code'] ?? ''}',
        name: '${j['name'] ?? ''}',
        orders: _money(j['orders']),
        discountTotal: _money(j['discount_total']),
        grossTotal: _money(j['gross_total']),
        netTotal: _money(j['net_total']),
      );

  static List<PromoUsageRow> parse(dynamic res) {
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return items
        .whereType<Map>()
        .map((e) => PromoUsageRow.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }
}

/// Baris agregat insight laporan (piutang per pelanggan, alasan batal, pelanggan
/// no-show, dihapus per staf) - bentuk umum: label + jumlah + nilai.
class InsightRow {
  final String id;
  final String label;
  final String phone;
  final int count;
  final int value;
  final int extra; // piutang: sisa DP; dihapus: sudah dibayar
  final DateTime? date; // piutang: nota tertua; no-show: terakhir
  const InsightRow({
    this.id = '',
    required this.label,
    this.phone = '',
    this.count = 0,
    this.value = 0,
    this.extra = 0,
    this.date,
  });

  static List<InsightRow> parse(dynamic list, {required String label, String value = 'value', String extra = '', String date = ''}) {
    if (list is! List) return const [];
    return [
      for (final e in list.whereType<Map>())
        InsightRow(
          id: '${e['customer_id'] ?? ''}',
          label: '${e[label] ?? '-'}',
          phone: '${e['phone'] ?? ''}',
          count: _money(e['count']),
          value: _money(e[value]),
          extra: extra.isEmpty ? 0 : _money(e[extra]),
          date: date.isEmpty ? null : _date(e[date]),
        ),
    ];
  }
}

/// Pilihan filter dinamis daftar transaksi (kasir & metode yang dipakai).
class TxnFilterOptions {
  final List<String> kasir;
  final Map<String, String> methods; // code → label
  const TxnFilterOptions({this.kasir = const [], this.methods = const {}});
}

/// Laba-Rugi (basis omzet) dari /reports/profit-loss:
/// kotor − diskon = bersih; − HPP = laba kotor; − biaya − susut = laba bersih.
class ProfitLoss {
  final int grossSales, discounts, netSales, received, outstanding;
  final int cogs, grossProfit, expenses, shrinkage, netProfit;
  final bool inventoryEnabled;
  final int itemsWithoutCost;
  final List<MapEntry<String, int>> expenseByCategory;
  final List<ProfitLossMonth> trend;

  const ProfitLoss({
    this.grossSales = 0,
    this.discounts = 0,
    this.netSales = 0,
    this.received = 0,
    this.outstanding = 0,
    this.cogs = 0,
    this.grossProfit = 0,
    this.expenses = 0,
    this.shrinkage = 0,
    this.netProfit = 0,
    this.inventoryEnabled = false,
    this.itemsWithoutCost = 0,
    this.expenseByCategory = const [],
    this.trend = const [],
  });

  int pctOf(int part) => netSales > 0 ? (part / netSales * 100).round() : 0;

  factory ProfitLoss.fromJson(dynamic res) {
    final j = res is Map ? res : const {};
    final cats = (j['expense_by_category'] is List ? j['expense_by_category'] as List : const [])
        .whereType<Map>()
        .map((e) => MapEntry('${e['category'] ?? 'Lainnya'}', _money(e['amount'])))
        .toList();
    final trend = (j['trend'] is List ? j['trend'] as List : const [])
        .whereType<Map>()
        .map((e) => ProfitLossMonth(
              month: '${e['month'] ?? ''}',
              netSales: _money(e['net_sales']),
              cogs: _money(e['cogs']),
              expenses: _money(e['expenses']),
              netProfit: _money(e['net_profit']),
            ))
        .toList();
    return ProfitLoss(
      grossSales: _money(j['gross_sales']),
      discounts: _money(j['discounts']),
      netSales: _money(j['net_sales']),
      received: _money(j['received']),
      outstanding: _money(j['outstanding']),
      cogs: _money(j['cogs']),
      grossProfit: _money(j['gross_profit']),
      expenses: _money(j['expenses']),
      shrinkage: _money(j['shrinkage']),
      netProfit: _money(j['net_profit']),
      inventoryEnabled: j['inventory_enabled'] == true,
      itemsWithoutCost: _money(j['items_without_cost']),
      expenseByCategory: cats,
      trend: trend,
    );
  }
}

class ProfitLossMonth {
  final String month; // YYYY-MM
  final int netSales, cogs, expenses, netProfit;
  const ProfitLossMonth({required this.month, this.netSales = 0, this.cogs = 0, this.expenses = 0, this.netProfit = 0});
}
