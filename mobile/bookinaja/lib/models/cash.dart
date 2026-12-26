import 'report.dart' show MethodLine;
import '../utils/biz_time.dart';

/// Setelan cash drawer & sesi kas (opt-in; default MATI). Cermin kolom tenant
/// di backend, diekspos lewat /admin/cash/settings.
class CashSettings {
  final bool drawerEnabled;
  final int drawerPin; // 2 atau 5
  final bool drawerOpenOnCash;
  final bool drawerOpenOnPrint;
  final bool sessionEnabled;

  /// Owner mewajibkan tutup buku (tutup sesi kas) tiap hari buka.
  final bool requireDailyClose;

  /// Penanda PIN laci: "4"/"6" (panjang PIN) bila aktif, '' = tanpa PIN. Hash
  /// PIN rahasia & tak dikirim server - verifikasi lewat
  /// POST /admin/cash/drawer/pin/verify ([CashController.verifyPin]).
  final String pinCode;

  /// PIN Manajer melindungi buka laci manual (aksi drawer_open di
  /// manager_pin_actions). Field absen (server lama) = dilindungi.
  final bool drawerProtected;

  const CashSettings({
    this.drawerEnabled = false,
    this.drawerPin = 2,
    this.drawerOpenOnCash = true,
    this.drawerOpenOnPrint = false,
    this.sessionEnabled = false,
    this.requireDailyClose = false,
    this.pinCode = '',
    this.drawerProtected = true,
  });

  /// PIN aktif.
  bool get hasPin => pinCode.trim().isNotEmpty;

  /// Panjang PIN tersimpan (4 atau 6); default 6 bila tak diketahui.
  int get pinLength => pinCode == '4' ? 4 : 6;

  factory CashSettings.fromJson(Map<String, dynamic> j) => CashSettings(
        drawerEnabled: j['cash_drawer_enabled'] == true,
        drawerPin: (j['cash_drawer_pin'] is num) ? (j['cash_drawer_pin'] as num).toInt() : 2,
        drawerOpenOnCash: j['cash_drawer_open_on_cash'] == null ? true : j['cash_drawer_open_on_cash'] == true,
        drawerOpenOnPrint: j['cash_drawer_open_on_print'] == true,
        sessionEnabled: j['cash_session_enabled'] == true,
        requireDailyClose: j['cash_session_require_daily_close'] == true,
        pinCode: j['cash_drawer_pin_set'] == true
            ? ((j['cash_drawer_pin_length'] is num && (j['cash_drawer_pin_length'] as num).toInt() == 4) ? '4' : '6')
            : '',
        drawerProtected: j['manager_pin_actions'] is List
            ? (j['manager_pin_actions'] as List).contains('drawer_open')
            : true,
      );

  Map<String, dynamic> toJson() => {
        'cash_drawer_enabled': drawerEnabled,
        'cash_drawer_pin': drawerPin == 5 ? 5 : 2,
        'cash_drawer_open_on_cash': drawerOpenOnCash,
        'cash_drawer_open_on_print': drawerOpenOnPrint,
        'cash_session_enabled': sessionEnabled,
        'cash_session_require_daily_close': requireDailyClose,
      };

  CashSettings copyWith({
    bool? drawerEnabled,
    int? drawerPin,
    bool? drawerOpenOnCash,
    bool? drawerOpenOnPrint,
    bool? sessionEnabled,
    bool? requireDailyClose,
    String? pinCode,
  }) =>
      CashSettings(
        drawerEnabled: drawerEnabled ?? this.drawerEnabled,
        drawerPin: drawerPin ?? this.drawerPin,
        drawerOpenOnCash: drawerOpenOnCash ?? this.drawerOpenOnCash,
        drawerOpenOnPrint: drawerOpenOnPrint ?? this.drawerOpenOnPrint,
        sessionEnabled: sessionEnabled ?? this.sessionEnabled,
        requireDailyClose: requireDailyClose ?? this.requireDailyClose,
        pinCode: pinCode ?? this.pinCode,
        drawerProtected: drawerProtected,
      );
}

class CashTotals {
  final int sales;
  final int cashIn;
  final int cashOut;
  final int refund; // refund tunai ke pelanggan (keluar laci)
  final int drawerOpen;
  const CashTotals({this.sales = 0, this.cashIn = 0, this.cashOut = 0, this.refund = 0, this.drawerOpen = 0});

  factory CashTotals.fromJson(Map<String, dynamic> j) => CashTotals(
        sales: _int(j['sales']),
        cashIn: _int(j['cash_in']),
        cashOut: _int(j['cash_out']),
        refund: _int(j['refund']),
        drawerOpen: _int(j['drawer_open']),
      );
}

/// Satu shift kas terbuka (atau ringkasan shift yang sudah ditutup).
/// Satu baris item terjual selama shift (Z-report): nama, tipe, qty, amount.
class SessionSaleLine {
  final String name;
  final String type;
  final String method; // metode bayar entitasnya (mis. "Cash / Bayar di Tempat")
  final int qty;
  final int amount;
  const SessionSaleLine({this.name = '', this.type = '', this.method = '', this.qty = 0, this.amount = 0});
  factory SessionSaleLine.fromJson(Map<String, dynamic> j) => SessionSaleLine(
        name: '${j['name'] ?? ''}',
        type: '${j['type'] ?? ''}',
        method: '${j['method'] ?? ''}',
        qty: _int(j['qty']),
        amount: _int(j['amount']),
      );
}

class CashSession {
  final String id;
  final int openingFloat;
  final int expected;
  final int? counted;
  final int? variance;
  final String status; // open | closed
  final DateTime? openedAt;
  final DateTime? closedAt;
  final CashTotals totals;

  /// [payments] = penerimaan shift per metode (Tunai/QRIS/dll) → inti
  /// rekonsiliasi. [sales] = detail item terjual (produk + resource), mode-aware.
  final List<MethodLine> payments;
  final List<SessionSaleLine> sales;

  /// Sesi terbuka sudah melewati batas hari & owner mewajibkan tutup harian →
  /// tampilkan pengingat/gerbang "tutup buku kemarin dulu".
  final bool needsDailyClose;

  /// Sesi terbuka yang dibuka di hari sebelumnya (timezone tenant), terlepas
  /// dari setelan wajib-tutup-harian → dipakai untuk awareness (badge + prompt).
  final bool stale;

  /// Penjualan TUNAI di luar sesi (celah sebelum shift dibuka, tanpa kas
  /// terbuka). Sudah termasuk di [expected]; ditampilkan terpisah agar selisih
  /// laci terjelaskan.
  final int unrecordedCashSales;

  const CashSession({
    required this.id,
    this.openingFloat = 0,
    this.expected = 0,
    this.counted,
    this.variance,
    this.status = 'open',
    this.openedAt,
    this.closedAt,
    this.totals = const CashTotals(),
    this.needsDailyClose = false,
    this.stale = false,
    this.payments = const [],
    this.sales = const [],
    this.unrecordedCashSales = 0,
  });

  bool get isOpen => status == 'open';

  factory CashSession.fromJson(Map<String, dynamic> j) => CashSession(
        id: '${j['id'] ?? ''}',
        openingFloat: _int(j['opening_float']),
        expected: _int(j['expected']),
        counted: j['counted_amount'] == null ? null : _int(j['counted_amount']),
        variance: j['variance'] == null ? null : _int(j['variance']),
        status: '${j['status'] ?? 'open'}',
        openedAt: _date(j['opened_at']),
        closedAt: _date(j['closed_at']),
        totals: j['totals'] is Map ? CashTotals.fromJson(Map<String, dynamic>.from(j['totals'])) : const CashTotals(),
        needsDailyClose: j['needs_daily_close'] == true,
        stale: j['stale'] == true,
        unrecordedCashSales: _int(j['unrecorded_cash_sales']),
        payments: (j['payments'] is List)
            ? (j['payments'] as List).whereType<Map>().map((e) {
                final code = '${e['method_code'] ?? ''}';
                final label = '${e['label'] ?? ''}'.trim();
                return MethodLine(
                  code: code,
                  label: label.isEmpty ? code : label,
                  amount: _int(e['amount']),
                );
              }).toList()
            : const [],
        sales: _saleLines(j['sales']),
      );

  /// Waktu buka diformat "HH:MM" (lokal) untuk pill header; kosong bila tak ada.
  String get openedClock {
    final t = openedAt;
    if (t == null) return '';
    final l = t.biz;
    return '${l.hour.toString().padLeft(2, '0')}:${l.minute.toString().padLeft(2, '0')}';
  }
}

/// Satu baris riwayat sesi kas (GET /admin/cash/sessions). Label Pagi/Siang/
/// Malam & tanggal diturunkan dari [openedAt] di sisi klien.
class CashSessionRow {
  final String id;
  final int openingFloat;
  final int expectedAmount; // final (sesi tertutup)
  final int expectedLive; // float + sales + cash_in − cash_out (berjalan)
  final int? counted;
  final int? variance;
  final String status; // open | closed
  final DateTime? openedAt;
  final DateTime? closedAt;
  final String openedByName;
  final String closedByName;
  final int sales;
  final int cashIn;
  final int cashOut;
  final int txnCount;

  const CashSessionRow({
    required this.id,
    this.openingFloat = 0,
    this.expectedAmount = 0,
    this.expectedLive = 0,
    this.counted,
    this.variance,
    this.status = 'closed',
    this.openedAt,
    this.closedAt,
    this.openedByName = '',
    this.closedByName = '',
    this.sales = 0,
    this.cashIn = 0,
    this.cashOut = 0,
    this.txnCount = 0,
  });

  bool get isOpen => status == 'open';

  /// Setoran/kas seharusnya yang ditampilkan: final bila tertutup, live bila berjalan.
  int get amount => isOpen ? expectedLive : (expectedAmount != 0 ? expectedAmount : expectedLive);

  /// Kasir penanggung jawab (yang buka; fallback yang tutup).
  String get kasir => openedByName.isNotEmpty ? openedByName : closedByName;

  /// Label sesi diturunkan dari jam buka (lokal): Pagi/Siang/Sore/Malam.
  String get sessionLabel {
    final t = openedAt?.biz;
    if (t == null) return 'Sesi';
    final h = t.hour;
    if (h < 11) return 'Pagi';
    if (h < 15) return 'Siang';
    if (h < 18) return 'Sore';
    return 'Malam';
  }

  /// Emoji sesi (dipakai ikon baris riwayat).
  String get sessionEmoji {
    switch (sessionLabel) {
      case 'Pagi':
        return '🌅';
      case 'Siang':
        return '☀️';
      case 'Sore':
        return '🌤️';
      default:
        return '🌙';
    }
  }

  factory CashSessionRow.fromJson(Map<String, dynamic> j) => CashSessionRow(
        id: '${j['id'] ?? ''}',
        openingFloat: _int(j['opening_float']),
        expectedAmount: _int(j['expected_amount']),
        expectedLive: _int(j['expected_live']),
        counted: j['counted_amount'] == null ? null : _int(j['counted_amount']),
        variance: j['variance'] == null ? null : _int(j['variance']),
        status: '${j['status'] ?? 'closed'}',
        openedAt: _date(j['opened_at']),
        closedAt: _date(j['closed_at']),
        openedByName: '${j['opened_by_name'] ?? ''}',
        closedByName: '${j['closed_by_name'] ?? ''}',
        sales: _int(j['sales']),
        cashIn: _int(j['cash_in']),
        cashOut: _int(j['cash_out']),
        txnCount: _int(j['txn_count']),
      );
}

/// Ringkasan penjualan satu hari (laporan tutup buku mandiri) dari
/// GET /admin/cash/daily-report.
class DailyReport {
  final String date;
  final List<CashPaymentLine> payments;
  final int totalReceived;
  final List<CashProductLine> products;
  final int totalItems;
  final int transactionsCompleted;
  final int transactionsUnpaid;

  const DailyReport({
    this.date = '',
    this.payments = const [],
    this.totalReceived = 0,
    this.products = const [],
    this.totalItems = 0,
    this.transactionsCompleted = 0,
    this.transactionsUnpaid = 0,
  });

  factory DailyReport.fromJson(Map<String, dynamic> j) => DailyReport(
        date: '${j['date'] ?? ''}',
        payments: (j['payments'] is List ? j['payments'] as List : const [])
            .whereType<Map>()
            .map((e) => CashPaymentLine.fromJson(Map<String, dynamic>.from(e)))
            .toList(),
        totalReceived: _int(j['total_received']),
        products: (j['products'] is List ? j['products'] as List : const [])
            .whereType<Map>()
            .map((e) => CashProductLine.fromJson(Map<String, dynamic>.from(e)))
            .toList(),
        totalItems: _int(j['total_items']),
        transactionsCompleted: _int(j['transactions_completed']),
        transactionsUnpaid: _int(j['transactions_unpaid']),
      );
}

class CashPaymentLine {
  final String methodCode;
  final String label;
  final int amount;
  const CashPaymentLine({this.methodCode = '', this.label = '', this.amount = 0});
  factory CashPaymentLine.fromJson(Map<String, dynamic> j) => CashPaymentLine(
        methodCode: '${j['method_code'] ?? ''}',
        label: '${j['label'] ?? j['method_code'] ?? ''}',
        amount: _int(j['amount']),
      );
}

class CashProductLine {
  final String name;
  final int qty;
  const CashProductLine({this.name = '', this.qty = 0});
  factory CashProductLine.fromJson(Map<String, dynamic> j) => CashProductLine(
        name: '${j['name'] ?? ''}',
        qty: _int(j['qty']),
      );
}

class CashMovement {
  final String id;
  final String kind;
  final int amount;
  final String reason;
  final String createdByName; // nama staf pencatat (buka laci manual: siapa)
  final DateTime? createdAt;
  const CashMovement({required this.id, required this.kind, this.amount = 0, this.reason = '', this.createdByName = '', this.createdAt});

  factory CashMovement.fromJson(Map<String, dynamic> j) => CashMovement(
        id: '${j['id'] ?? ''}',
        kind: '${j['kind'] ?? ''}',
        amount: _int(j['amount']),
        reason: '${j['reason'] ?? ''}',
        createdByName: '${j['created_by_name'] ?? ''}',
        createdAt: _date(j['created_at']),
      );
}

int _int(dynamic v) => v is num ? v.toInt() : int.tryParse('${v ?? ''}') ?? 0;
List<SessionSaleLine> _saleLines(dynamic v) => (v is List)
    ? v.whereType<Map>().map((e) => SessionSaleLine.fromJson(Map<String, dynamic>.from(e))).toList()
    : const [];
DateTime? _date(dynamic v) => (v == null || '$v'.isEmpty) ? null : DateTime.tryParse('$v');

/// Bon kasir yang belum ditutup (peringatan sebelum tutup shift).
class OpenBill {
  final String id;
  final String orderNumber;
  final String label;
  final int total;
  final int balanceDue;
  final DateTime? createdAt;
  const OpenBill({required this.id, this.orderNumber = '', this.label = '', this.total = 0, this.balanceDue = 0, this.createdAt});
}

/// Ringkasan /admin/cash/session/open-bills: bon terbuka + pembayaran menunggu verifikasi.
class OpenBillsSummary {
  final int count;
  final int total;
  final int outstanding;
  final int pendingVerification;
  final List<OpenBill> items;
  const OpenBillsSummary({this.count = 0, this.total = 0, this.outstanding = 0, this.pendingVerification = 0, this.items = const []});

  bool get hasWarning => count > 0 || pendingVerification > 0;

  factory OpenBillsSummary.fromJson(dynamic res) {
    final j = res is Map ? res : const {};
    int n(dynamic v) => v is num ? v.round() : (num.tryParse('$v') ?? 0).round();
    final items = (j['items'] is List ? j['items'] as List : const [])
        .whereType<Map>()
        .map((e) => OpenBill(
              id: '${e['id'] ?? ''}',
              orderNumber: '${e['order_number'] ?? ''}',
              label: '${e['label'] ?? ''}',
              total: n(e['total']),
              balanceDue: n(e['balance_due']),
              createdAt: DateTime.tryParse('${e['created_at'] ?? ''}')?.biz,
            ))
        .toList();
    return OpenBillsSummary(
      count: n(j['count']),
      total: n(j['total']),
      outstanding: n(j['outstanding']),
      pendingVerification: n(j['pending_verification']),
      items: items,
    );
  }
}


/// Status PIN Manajer (GET /admin/manager-pin). Aksi: drawer_open,
/// order_delete, order_cancel.
class ManagerPinState {
  final bool pinSet;
  final int pinLength;
  final List<String> actions;
  final bool drawerEnabled;

  const ManagerPinState({
    this.pinSet = false,
    this.pinLength = 6,
    this.actions = const [],
    this.drawerEnabled = false,
  });

  factory ManagerPinState.fromJson(Map<String, dynamic> j) => ManagerPinState(
        pinSet: j['pin_set'] == true,
        pinLength: (j['pin_length'] is num && (j['pin_length'] as num).toInt() == 4) ? 4 : 6,
        actions: j['actions'] is List ? (j['actions'] as List).map((e) => e.toString()).toList() : const [],
        drawerEnabled: j['drawer_enabled'] == true,
      );

  ManagerPinState copyWith({bool? pinSet, int? pinLength, List<String>? actions}) => ManagerPinState(
        pinSet: pinSet ?? this.pinSet,
        pinLength: pinLength ?? this.pinLength,
        actions: actions ?? this.actions,
        drawerEnabled: drawerEnabled,
      );
}
