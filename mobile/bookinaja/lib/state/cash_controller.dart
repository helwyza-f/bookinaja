import 'package:flutter/foundation.dart';

import '../models/cash.dart';
import '../repositories/cash_repository.dart';
import '../services/thermal_printer.dart';

/// State cash drawer & sesi kas. Semua opt-in: bila setelan MATI, UI tak
/// menampilkan apa pun dan tak ada panggilan yang mengganggu alur POS.
class CashController extends ChangeNotifier {
  CashController(this._repo);
  final CashRepository _repo;
  final _printer = ThermalPrinter.instance;

  CashSettings settings = const CashSettings();
  bool settingsLoaded = false;
  CashSession? session; // shift terbuka; null = tak ada
  bool busy = false;
  Future<void>? _inflight; // load setelan yang sedang berjalan (dedupe)
  String? error;
  String? _boundSlug; // workspace yang setelan/sesinya sedang dimuat

  /// Ikat ke workspace aktif. Bila berpindah workspace, buang state lama supaya
  /// `ensureLoaded` menarik ulang setelan & sesi milik tenant baru — bukan sisa
  /// tenant sebelumnya (CashController global sepanjang umur app).
  void bindTenant(String slug) {
    if (slug == _boundSlug) return;
    _boundSlug = slug;
    settings = const CashSettings();
    settingsLoaded = false;
    session = null;
    error = null;
    notifyListeners();
  }

  bool get drawerEnabled => settingsLoaded && settings.drawerEnabled;
  bool get sessionEnabled => settingsLoaded && settings.sessionEnabled;
  // Hanya true bila setelan SUDAH termuat dari server — supaya UI (menu Kas,
  // tombol kasir) tak pernah dirender dari default pra-load lalu berkedip.
  bool get anyFeatureOn => settingsLoaded && (settings.drawerEnabled || settings.sessionEnabled);

  /// Muat setelan + shift terbuka. Dipanggil saat membuka Kasir/POS.
  ///
  /// Dedupe via [_inflight]: panggilan non-force ikut menumpang load yang sedang
  /// berjalan. `force` WAJIB menghasilkan load selesai (tunggu yang berjalan lalu
  /// muat ulang) — penting agar `ensureLoaded(force:true)` saat ganti workspace
  /// benar-benar menuntaskan settingsLoaded=true (kalau tidak, _AuthGate kedip
  /// splash karena mengira setelan belum termuat).
  Future<void> ensureLoaded({bool force = false}) async {
    if (settingsLoaded && !force) return;
    final running = _inflight;
    if (running != null) {
      await running;
      if (settingsLoaded && !force) return; // load barusan sudah cukup
    }
    final f = _load();
    _inflight = f;
    try {
      await f;
    } finally {
      if (identical(_inflight, f)) _inflight = null;
    }
  }

  Future<void> _load() async {
    try {
      settings = await _repo.getSettings();
      if (settings.sessionEnabled) {
        session = await _repo.currentSession();
      }
      error = null;
    } catch (e) {
      error = '$e';
      // Jangan menahan selamanya: tetap tandai termuat (pakai default = fitur mati).
    } finally {
      settingsLoaded = true;
      notifyListeners();
    }
  }

  Future<CashSettings> saveSettings(CashSettings next) async {
    settings = await _repo.saveSettings(next);
    if (settings.sessionEnabled) {
      session = await _repo.currentSession();
    } else {
      session = null;
    }
    notifyListeners();
    return settings;
  }

  Future<void> refreshSession() async {
    if (!settings.sessionEnabled) return;
    session = await _repo.currentSession();
    notifyListeners();
  }

  Future<void> openSession({required int openingFloat, String note = ''}) async {
    _setBusy(true);
    try {
      session = await _repo.openSession(openingFloat: openingFloat, note: note);
      error = null;
    } finally {
      _setBusy(false);
    }
  }

  Future<CashSession> closeSession({required int countedAmount, String note = ''}) async {
    _setBusy(true);
    try {
      final closed = await _repo.closeSession(countedAmount: countedAmount, note: note);
      session = null; // shift ditutup → tak ada lagi yang terbuka
      error = null;
      return closed;
    } finally {
      _setBusy(false);
    }
  }

  Future<void> cashIn(int amount, {String reason = ''}) async {
    await _repo.cashIn(amount, reason: reason);
    await refreshSession();
  }

  Future<void> cashOut(int amount, {String reason = ''}) async {
    await _repo.cashOut(amount, reason: reason);
    await refreshSession();
  }

  /// Buka laci fisik (hardware) + catat jejak. Aman dipanggil kapan pun:
  /// bila printer tak terhubung / laci nonaktif → return false, tanpa error.
  Future<bool> openDrawerManual({String reason = 'manual'}) async {
    if (!settings.drawerEnabled) return false;
    final ok = await _printer.openDrawer(pin: settings.drawerPin);
    // Jejak audit best-effort (tak menggagalkan hasil hardware).
    try {
      await _repo.logDrawerOpen(reason: reason);
    } catch (_) {}
    if (settings.sessionEnabled) await refreshSession();
    return ok;
  }

  /// Dipanggil setelah pembayaran TUNAI sukses di POS. Best-effort & senyap:
  /// - catat penjualan tunai bila ada shift terbuka
  /// - pop laci bila diaktifkan
  /// Tak pernah melempar error yang bisa mengganggu alur checkout.
  Future<void> onCashSettled({required int amount, String? bookingId}) async {
    if (!anyFeatureOn) return;
    if (settings.sessionEnabled && session != null && amount > 0) {
      try {
        await _repo.recordSale(amount, bookingId: bookingId);
        await refreshSession();
      } catch (_) {}
    }
    if (settings.drawerEnabled && settings.drawerOpenOnCash) {
      try {
        await _printer.openDrawer(pin: settings.drawerPin);
      } catch (_) {}
    }
  }

  /// Pasangan [onCashSettled]: dipanggil setelah order TUNAI di-void/hapus,
  /// membalik penjualan tunai yang sempat tercatat agar "kas seharusnya" laci
  /// tidak menggelembung (akar bug selisih palsu saat order cash dibatalkan).
  /// Best-effort & senyap. Hanya membalik bila:
  /// - fitur sesi aktif & ada shift terbuka, dan
  /// - order di-settle DI DALAM shift yang sedang terbuka (settledAt tidak
  ///   sebelum shift dibuka) — agar penjualan dari shift lain tak terbalik ke
  ///   shift ini.
  Future<void> onCashVoided({required int amount, DateTime? settledAt}) async {
    if (!anyFeatureOn) return;
    if (!settings.sessionEnabled || session == null || amount <= 0) return;
    final openedAt = session!.openedAt;
    if (openedAt != null && settledAt != null && settledAt.isBefore(openedAt)) {
      return;
    }
    try {
      await _repo.cashOut(amount, reason: 'Pembalik: order tunai dihapus');
      await refreshSession();
    } catch (_) {}
  }

  void _setBusy(bool v) {
    busy = v;
    notifyListeners();
  }
}
