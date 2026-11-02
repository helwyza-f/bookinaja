import 'dart:convert';

import 'package:crypto/crypto.dart';

import 'report.dart' show MethodLine;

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

  /// PIN laci ter-hash "len:saltHex:sha256Hex(salt||pin)" dari server (len = 4/6).
  /// '' = tanpa PIN. Verifikasi di perangkat ([verifyPin]) agar buka laci tetap
  /// jalan saat offline; [pinLength] dipakai keypad untuk auto-submit saat penuh.
  final String pinCode;

  const CashSettings({
    this.drawerEnabled = false,
    this.drawerPin = 2,
    this.drawerOpenOnCash = true,
    this.drawerOpenOnPrint = false,
    this.sessionEnabled = false,
    this.requireDailyClose = false,
    this.pinCode = '',
  });

  /// PIN aktif = ada hash tersimpan.
  bool get hasPin => pinCode.trim().isNotEmpty;

  /// Panjang PIN tersimpan (4 atau 6); default 6 bila tak diketahui.
  int get pinLength {
    final parts = pinCode.split(':');
    if (parts.length == 3) {
      final n = int.tryParse(parts[0]) ?? 6;
      return (n == 4 || n == 6) ? n : 6;
    }
    return 6;
  }

  /// Cocokkan [pin] (angka) dengan hash tersimpan. false bila tak ada PIN/format rusak.
  bool verifyPin(String pin) {
    final parts = pinCode.split(':');
    if (parts.length != 3 || parts[1].isEmpty || parts[2].isEmpty) return false;
    final want = parts[2].toLowerCase();
    final got = sha256.convert(utf8.encode(parts[1] + pin.trim())).toString();
    return got == want;
  }

  factory CashSettings.fromJson(Map<String, dynamic> j) => CashSettings(
        drawerEnabled: j['cash_drawer_enabled'] == true,
        drawerPin: (j['cash_drawer_pin'] is num) ? (j['cash_drawer_pin'] as num).toInt() : 2,
        drawerOpenOnCash: j['cash_drawer_open_on_cash'] == null ? true : j['cash_drawer_open_on_cash'] == true,
        drawerOpenOnPrint: j['cash_drawer_open_on_print'] == true,
        sessionEnabled: j['cash_session_enabled'] == true,
        requireDailyClose: j['cash_session_require_daily_close'] == true,
        pinCode: (j['cash_drawer_pin_code'] is String) ? j['cash_drawer_pin_code'] as String : '',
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
    final l = t.toLocal();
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
    final t = openedAt?.toLocal();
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
