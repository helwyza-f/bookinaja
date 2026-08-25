import '../api/api_client.dart';
import '../models/cash.dart';

/// Akses endpoint cash drawer & sesi kas (/admin/cash/*). Gated backend via
/// pos.read / pos.cash.settle.
class CashRepository {
  CashRepository(this._api);
  final ApiClient _api;

  Future<CashSettings> getSettings() async {
    final res = await _api.get('/admin/cash/settings');
    return CashSettings.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  Future<CashSettings> saveSettings(CashSettings s) async {
    final res = await _api.put('/admin/cash/settings', body: s.toJson());
    return CashSettings.fromJson(res is Map ? Map<String, dynamic>.from(res) : s.toJson());
  }

  /// Laporan harian mandiri (tutup buku per hari, tak butuh sesi kas aktif).
  /// [date] format YYYY-MM-DD; kosong = hari ini (timezone tenant).
  Future<DailyReport> dailyReport({String date = ''}) async {
    final path = date.isEmpty ? '/admin/cash/daily-report' : '/admin/cash/daily-report?date=$date';
    final res = await _api.get(path);
    return DailyReport.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  /// Shift terbuka saat ini, atau null bila tak ada.
  Future<CashSession?> currentSession() async {
    final res = await _api.get('/admin/cash/session/current');
    final sess = (res is Map) ? res['session'] : null;
    if (sess is Map) return CashSession.fromJson(Map<String, dynamic>.from(sess));
    return null;
  }

  Future<CashSession> openSession({required int openingFloat, String note = ''}) async {
    final res = await _api.post('/admin/cash/session/open', body: {
      'opening_float': openingFloat,
      'note': note,
    });
    return CashSession.fromJson(_session(res));
  }

  Future<CashSession> closeSession({required int countedAmount, String note = ''}) async {
    final res = await _api.post('/admin/cash/session/close', body: {
      'counted_amount': countedAmount,
      'note': note,
    });
    return CashSession.fromJson(_session(res));
  }

  Future<void> cashIn(int amount, {String reason = ''}) =>
      _movement('cash_in', amount: amount, reason: reason);
  Future<void> cashOut(int amount, {String reason = ''}) =>
      _movement('cash_out', amount: amount, reason: reason);
  Future<void> recordSale(int amount, {String? bookingId}) =>
      _movement('sale', amount: amount, bookingId: bookingId);
  Future<void> logDrawerOpen({String reason = ''}) =>
      _movement('drawer_open', amount: 0, reason: reason);

  Future<void> _movement(String kind, {required int amount, String reason = '', String? bookingId}) async {
    await _api.post('/admin/cash/movement', body: {
      'kind': kind,
      'amount': amount,
      'reason': reason,
      'booking_id': ?bookingId,
    });
  }

  Map<String, dynamic> _session(dynamic res) {
    final sess = (res is Map) ? res['session'] : null;
    return sess is Map ? Map<String, dynamic>.from(sess) : {};
  }
}
