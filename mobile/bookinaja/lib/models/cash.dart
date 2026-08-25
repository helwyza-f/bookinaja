/// Setelan cash drawer & sesi kas (opt-in; default MATI). Cermin kolom tenant
/// di backend, diekspos lewat /admin/cash/settings.
class CashSettings {
  final bool drawerEnabled;
  final int drawerPin; // 2 atau 5
  final bool drawerOpenOnCash;
  final bool drawerOpenOnPrint;
  final bool sessionEnabled;

  const CashSettings({
    this.drawerEnabled = false,
    this.drawerPin = 2,
    this.drawerOpenOnCash = true,
    this.drawerOpenOnPrint = false,
    this.sessionEnabled = false,
  });

  factory CashSettings.fromJson(Map<String, dynamic> j) => CashSettings(
        drawerEnabled: j['cash_drawer_enabled'] == true,
        drawerPin: (j['cash_drawer_pin'] is num) ? (j['cash_drawer_pin'] as num).toInt() : 2,
        drawerOpenOnCash: j['cash_drawer_open_on_cash'] == null ? true : j['cash_drawer_open_on_cash'] == true,
        drawerOpenOnPrint: j['cash_drawer_open_on_print'] == true,
        sessionEnabled: j['cash_session_enabled'] == true,
      );

  Map<String, dynamic> toJson() => {
        'cash_drawer_enabled': drawerEnabled,
        'cash_drawer_pin': drawerPin == 5 ? 5 : 2,
        'cash_drawer_open_on_cash': drawerOpenOnCash,
        'cash_drawer_open_on_print': drawerOpenOnPrint,
        'cash_session_enabled': sessionEnabled,
      };

  CashSettings copyWith({
    bool? drawerEnabled,
    int? drawerPin,
    bool? drawerOpenOnCash,
    bool? drawerOpenOnPrint,
    bool? sessionEnabled,
  }) =>
      CashSettings(
        drawerEnabled: drawerEnabled ?? this.drawerEnabled,
        drawerPin: drawerPin ?? this.drawerPin,
        drawerOpenOnCash: drawerOpenOnCash ?? this.drawerOpenOnCash,
        drawerOpenOnPrint: drawerOpenOnPrint ?? this.drawerOpenOnPrint,
        sessionEnabled: sessionEnabled ?? this.sessionEnabled,
      );
}

class CashTotals {
  final int sales;
  final int cashIn;
  final int cashOut;
  final int drawerOpen;
  const CashTotals({this.sales = 0, this.cashIn = 0, this.cashOut = 0, this.drawerOpen = 0});

  factory CashTotals.fromJson(Map<String, dynamic> j) => CashTotals(
        sales: _int(j['sales']),
        cashIn: _int(j['cash_in']),
        cashOut: _int(j['cash_out']),
        drawerOpen: _int(j['drawer_open']),
      );
}

/// Satu shift kas terbuka (atau ringkasan shift yang sudah ditutup).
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
      );
}

class CashMovement {
  final String id;
  final String kind;
  final int amount;
  final String reason;
  final DateTime? createdAt;
  const CashMovement({required this.id, required this.kind, this.amount = 0, this.reason = '', this.createdAt});

  factory CashMovement.fromJson(Map<String, dynamic> j) => CashMovement(
        id: '${j['id'] ?? ''}',
        kind: '${j['kind'] ?? ''}',
        amount: _int(j['amount']),
        reason: '${j['reason'] ?? ''}',
        createdAt: _date(j['created_at']),
      );
}

int _int(dynamic v) => v is num ? v.toInt() : int.tryParse('${v ?? ''}') ?? 0;
DateTime? _date(dynamic v) => (v == null || '$v'.isEmpty) ? null : DateTime.tryParse('$v');
