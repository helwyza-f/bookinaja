import 'package:flutter/foundation.dart';

import '../models/inventory.dart';
import '../repositories/inventory_repository.dart';

/// State setelan modul Inventory (opt-in per tenant). Setelan tersedia di semua
/// plan (endpoint /admin/inventory/settings tak di-gate); efek operasional
/// baru berlaku di plan yang mendukung (di-gate server saat dipakai).
class InventoryController extends ChangeNotifier {
  InventoryController(this._repo);
  final InventoryRepository _repo;

  InventorySettings settings = const InventorySettings();
  bool settingsLoaded = false;
  String? error;
  Future<void>? _inflight;
  String? _boundSlug;

  /// Modul dinyalakan tenant (opt-in). Menentukan apakah tile operasional muncul.
  bool get enabled => settingsLoaded && settings.enabled;

  void bindTenant(String slug) {
    if (slug == _boundSlug) return;
    _boundSlug = slug;
    settings = const InventorySettings();
    settingsLoaded = false;
    error = null;
    notifyListeners();
  }

  Future<void> ensureLoaded({bool force = false}) async {
    if (settingsLoaded && !force) return;
    final running = _inflight;
    if (running != null) {
      await running;
      if (settingsLoaded && !force) return;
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
      error = null;
      settingsLoaded = true;
    } catch (e) {
      // Jangan tandai "sudah dimuat" saat gagal (mis. token belum siap tepat
      // setelah login di device baru) — kalau ditandai, default OFF menempel
      // sampai app restart & tombol tampil mati walau di server aktif.
      error = '$e';
    } finally {
      notifyListeners();
    }
  }

  Future<InventorySettings> saveSettings(InventorySettings next) async {
    settings = await _repo.updateSettings(next);
    settingsLoaded = true;
    notifyListeners();
    return settings;
  }
}
