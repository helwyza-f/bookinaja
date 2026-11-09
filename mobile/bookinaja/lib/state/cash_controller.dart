import 'dart:async';
import 'package:flutter/foundation.dart';

import '../api/api_client.dart' show ApiException;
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
    _knownPin = '';
    notifyListeners();
  }

  bool get drawerEnabled => settingsLoaded && settings.drawerEnabled;
  // PIN laci aktif → buka laci manual, tes, & ubah setelan wajib verifikasi.
  bool get pinEnabled => settingsLoaded && settings.hasPin;
  // Buka laci manual butuh PIN: PIN aktif & aksi drawer_open dilindungi.
  bool get drawerPinRequired => pinEnabled && settings.drawerProtected;
  // PIN terakhir yang lolos verifikasi/diset — dikirim sbg current_pin saat ubah/hapus.
  String _knownPin = '';

  /// Verifikasi PIN di server. Return null bila benar, atau pesan error
  /// ('PIN salah' / terkunci / gagal jaringan).
  Future<String?> verifyPin(String pin) async {
    // PIN yang sudah pernah lolos verifikasi server di sesi ini → cocokkan
    // lokal (instan, tanpa round-trip). Berbeda → tetap tanya server (PIN
    // mungkin diganti dari perangkat lain).
    if (_knownPin.isNotEmpty && pin == _knownPin) return null;
    try {
      await _repo.verifyDrawerPin(pin);
      _knownPin = pin;
      return null;
    } on ApiException catch (e) {
      if (e.statusCode == 400) return 'PIN salah';
      return e.message;
    } catch (_) {
      return 'Gagal memverifikasi PIN';
    }
  }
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

  /// Set/ubah/hapus PIN laci ([pin] kosong = hapus), lalu tarik ulang setelan
  /// agar hash baru termuat untuk verifikasi berikutnya.
  Future<void> setDrawerPin(String pin) async {
    await _repo.setDrawerPin(pin, currentPin: _knownPin);
    _knownPin = pin;
    settings = await _repo.getSettings();
    notifyListeners();
  }

  /// Ganti aksi berpelindung PIN Manajer (pakai PIN terverifikasi terakhir).
  Future<List<String>> setManagerPinActions(List<String> actions) async {
    final out = await _repo.setManagerPinActions(actions, _knownPin);
    settings = await _repo.getSettings();
    notifyListeners();
    return out;
  }

  /// Reset PIN via password pemilik (lupa PIN), lalu tarik ulang setelan.
  Future<void> forgotDrawerPin(String password) async {
    await _repo.forgotDrawerPin(password);
    _knownPin = '';
    settings = await _repo.getSettings();
    notifyListeners();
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

  /// Bon terbuka sebelum tutup shift. Gagal (offline/endpoint lama) = tanpa peringatan.
  Future<OpenBillsSummary> openBills() async {
    try {
      return await _repo.openBills();
    } catch (_) {
      return const OpenBillsSummary();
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
    // Jejak audit + refresh sesi di latar (best-effort) — jangan menahan
    // umpan balik "Laci dibuka" menunggu round-trip server.
    unawaited(() async {
      try {
        await _repo.logDrawerOpen(reason: reason);
      } catch (_) {}
      if (settings.sessionEnabled) {
        try {
          await refreshSession();
        } catch (_) {}
      }
    }());
    return ok;
  }

  /// Panaskan koneksi printer (Bluetooth) di latar — dipanggil saat sheet PIN
  /// dibuka supaya begitu PIN benar, laci langsung terbuka tanpa menunggu
  /// sambung-ulang.
  void warmUpDrawer() {
    if (!settings.drawerEnabled) return;
    unawaited(_printer.warmUp());
  }

  /// Dipanggil setelah pembayaran TUNAI sukses di POS. Best-effort & senyap:
  /// - refresh sesi (penjualan tunai dihitung server dari order, lihat backend
  ///   cash.SessionCashReceipts) — TAK perlu catat 'sale' ke cash_movements
  ///   lagi; order yg dihapus otomatis keluar dari laci & feed.
  /// - pop laci bila diaktifkan
  /// Tak pernah melempar error yang bisa mengganggu alur checkout.
  Future<void> onCashSettled({required int amount, String? bookingId}) async {
    if (!anyFeatureOn) return;
    if (settings.sessionEnabled && session != null && amount > 0) {
      try {
        await refreshSession();
      } catch (_) {}
    }
    if (settings.drawerEnabled && settings.drawerOpenOnCash) {
      try {
        await _printer.openDrawer(pin: settings.drawerPin);
      } catch (_) {}
    }
  }

  // CATATAN: dulu ada onCashVoided() yang mencatat `cash_out` "Pembalik" saat
  // order tunai dihapus. Dihapus: server kini menghitung "penjualan tunai" /
  // "kas seharusnya" dari order HIDUP saja (deleted_at IS NULL, lihat backend
  // cash.SessionCashReceipts), jadi order dihapus otomatis keluar dari laci.
  // Mencatat pembalik lagi akan DOBEL-KURANG. Jangan dihidupkan kembali.

  void _setBusy(bool v) {
    busy = v;
    notifyListeners();
  }
}
