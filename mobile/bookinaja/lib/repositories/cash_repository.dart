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

  /// Set/ubah/hapus PIN laci kas. [pin] kosong = hapus PIN. Bila PIN sudah ada,
  /// [currentPin] wajib benar (diverifikasi server).
  Future<void> setDrawerPin(String pin, {String currentPin = ''}) async {
    await _api.put('/admin/cash/drawer/pin', body: {'pin': pin, 'current_pin': currentPin});
  }

  /// Verifikasi PIN laci di server. Lempar [ApiException] (400 salah, 429 terkunci).
  Future<void> verifyDrawerPin(String pin) async {
    await _api.post('/admin/cash/drawer/pin/verify', body: {'pin': pin});
  }

  /// Reset PIN via password pemilik ("lupa PIN"). Owner-only di server.
  Future<void> forgotDrawerPin(String password) async {
    await _api.post('/admin/cash/drawer/pin/forgot', body: {'password': password});
  }

  // --- PIN Manajer (global per tenant; hash = PIN laci) ---

  Future<ManagerPinState> getManagerPin() async {
    final res = await _api.get('/admin/manager-pin');
    return ManagerPinState.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  Future<void> verifyManagerPin(String pin) async {
    await _api.post('/admin/manager-pin/verify', body: {'pin': pin}, skipManagerPin: true);
  }

  /// Ganti aksi berpelindung. [pin] wajib benar bila PIN aktif.
  Future<List<String>> setManagerPinActions(List<String> actions, String pin) async {
    final res = await _api.put('/admin/manager-pin/actions', body: {'actions': actions, 'pin': pin});
    final a = res is Map ? res['actions'] : null;
    return a is List ? a.map((e) => e.toString()).toList() : actions;
  }

  /// Laporan harian mandiri (tutup buku per hari, tak butuh sesi kas aktif).
  /// [date] format YYYY-MM-DD; kosong = hari ini (timezone tenant).
  Future<DailyReport> dailyReport({String date = ''}) async {
    final path = date.isEmpty ? '/admin/cash/daily-report' : '/admin/cash/daily-report?date=$date';
    final res = await _api.get(path);
    return DailyReport.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  /// Riwayat sesi kas untuk sebuah bulan (YYYY-MM; kosong = bulan berjalan).
  Future<List<CashSessionRow>> sessions({String month = ''}) async {
    final path = month.isEmpty ? '/admin/cash/sessions' : '/admin/cash/sessions?month=$month';
    final res = await _api.get(path);
    final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return items
        .whereType<Map>()
        .map((e) => CashSessionRow.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// Z-report satu sesi: shift (dengan totals) + mutasi kasnya.
  Future<(CashSession, List<CashMovement>)> sessionReport(String id) async {
    final res = await _api.get('/admin/cash/session/$id/report');
    final sess = (res is Map && res['session'] is Map)
        ? CashSession.fromJson(Map<String, dynamic>.from(res['session']))
        : const CashSession(id: '');
    final moves = (res is Map && res['movements'] is List ? res['movements'] as List : const [])
        .whereType<Map>()
        .map((e) => CashMovement.fromJson(Map<String, dynamic>.from(e)))
        .toList();
    return (sess, moves);
  }

  /// Shift terbuka saat ini, atau null bila tak ada.
  /// Bon terbuka & pembayaran menunggu verifikasi (peringatan pra-tutup shift).
  Future<OpenBillsSummary> openBills() async {
    final res = await _api.get('/admin/cash/session/open-bills');
    return OpenBillsSummary.fromJson(res);
  }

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

  /// Koreksi hitung fisik shift yang SUDAH ditutup (owner salah ketik saat
  /// closing). Variance dihitung ulang di server dari expected tersimpan.
  Future<CashSession> adjustCount(String sessionId,
      {required int countedAmount, String note = ''}) async {
    final res = await _api.post('/admin/cash/session/$sessionId/adjust-count', body: {
      'counted_amount': countedAmount,
      'note': note,
    });
    return CashSession.fromJson(_session(res));
  }

  Future<void> cashIn(int amount, {String reason = ''}) =>
      _movement('cash_in', amount: amount, reason: reason);
  Future<void> cashOut(int amount, {String reason = ''}) =>
      _movement('cash_out', amount: amount, reason: reason);
  // recordSale('sale') dihapus: penjualan tunai laci kini dihitung server dari
  // order hidup (backend cash.SessionCashReceipts), bukan cash_movements.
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
