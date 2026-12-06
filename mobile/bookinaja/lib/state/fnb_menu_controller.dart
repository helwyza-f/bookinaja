import 'dart:async';
import 'package:flutter/foundation.dart';
import '../models/fnb_item.dart';
import '../models/menu_option.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../repositories/fnb_repository.dart';
import 'async_value.dart';

/// State layar Menu F&B - muat, kelompokkan per kategori, toggle stok cepat,
/// tambah/edit/hapus item.
class FnbMenuController extends ChangeNotifier {
  FnbMenuController(this._repo) {
    load();
    // Menu F&B berubah di perangkat/layar lain (event `fnb.changed`) → segarkan
    // senyap agar item baru langsung muncul tanpa mengedip.
    _realtimeSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
  }
  final FnbRepository _repo;

  StreamSubscription<RealtimeEvent>? _realtimeSub;
  Timer? _refreshDebounce;

  void _onRealtimeEvent(RealtimeEvent event) {
    final type = event.type.toLowerCase();
    if (type != 'fnb.changed' && (event.entityType ?? '').toLowerCase() != 'fnb') return;
    _refreshDebounce?.cancel();
    _refreshDebounce = Timer(const Duration(milliseconds: 400), () => load(silent: true));
  }

  AsyncValue<List<FnbItem>> state = const AsyncValue.loading();
  String query = '';
  /// Filter chip: null = semua, '__out__' = habis, selainnya label kategori.
  String? filter;
  static const outFilter = '__out__';
  String? error;

  List<FnbItem> get items => state.data ?? const [];

  /// Item terfilter berdasarkan pencarian lokal (nama/kategori).
  List<FnbItem> get filtered {
    final f = filter;
    final base = f == null
        ? items
        : f == outFilter
            ? items.where((e) => !e.isAvailable).toList()
            : items.where((e) => e.categoryLabel == f).toList();
    if (query.trim().isEmpty) return base;
    final q = query.toLowerCase();
    return base
        .where((e) => e.name.toLowerCase().contains(q) || e.categoryLabel.toLowerCase().contains(q))
        .toList();
  }

  /// Item dikelompokkan per kategori (untuk section list). Urut kategori A-Z,
  /// item dalam kategori urut nama.
  Map<String, List<FnbItem>> get grouped {
    final map = <String, List<FnbItem>>{};
    for (final it in filtered) {
      map.putIfAbsent(it.categoryLabel, () => []).add(it);
    }
    final sortedKeys = map.keys.toList()..sort();
    return {
      for (final k in sortedKeys)
        k: (map[k]!..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()))),
    };
  }

  /// Daftar kategori unik (untuk saran di form).
  List<String> get categories {
    final set = <String>{};
    for (final it in items) {
      if (it.category.trim().isNotEmpty) set.add(it.category.trim());
    }
    final l = set.toList()..sort();
    return l;
  }

  /// Jumlah item per label kategori (chip filter), urut A-Z.
  Map<String, int> get categoryCounts {
    final m = <String, int>{};
    for (final it in items) {
      m[it.categoryLabel] = (m[it.categoryLabel] ?? 0) + 1;
    }
    final keys = m.keys.toList()..sort();
    return {for (final k in keys) k: m[k]!};
  }

  void setFilter(String? f) {
    filter = filter == f ? null : f;
    notifyListeners();
  }

  int get total => items.length;
  int get outOfStock => items.where((e) => !e.isAvailable).length;

  void search(String q) {
    query = q;
    notifyListeners();
  }

  /// [silent] = refresh di latar tanpa mengosongkan daftar ke skeleton (dipakai
  /// reload dari event realtime), pertahankan data lama bila gagal.
  Future<void> load({bool silent = false}) async {
    if (!silent || !state.hasData) {
      state = const AsyncValue.loading();
      notifyListeners();
    }
    try {
      state = AsyncValue.data(await _repo.list());
    } catch (e) {
      if (!silent || !state.hasData) state = AsyncValue.error(e);
    }
    notifyListeners();
  }

  @override
  void dispose() {
    _refreshDebounce?.cancel();
    _realtimeSub?.cancel();
    super.dispose();
  }

  /// Toggle Ready/Habis dengan update optimistik + rollback bila gagal.
  Future<bool> toggleAvailability(FnbItem item) async {
    final next = item.copyWith(isAvailable: !item.isAvailable);
    _replaceLocal(next);
    try {
      final saved = await _repo.update(item.id, next);
      _replaceLocal(saved);
      return true;
    } catch (e) {
      _replaceLocal(item); // rollback
      error = e.toString();
      notifyListeners();
      return false;
    }
  }

  /// [optionGroupIds] non-null → setel grup opsi menu ini setelah disimpan.
  Future<bool> save(
    FnbItem item, {
    List<String>? optionGroupIds,
    List<Map<String, dynamic>>? optionOverrides,
    Map<String, dynamic>? variants,
  }) async {
    error = null;
    try {
      FnbItem saved;
      if (item.id.isEmpty) {
        saved = await _repo.create(item);
        state = AsyncValue.data([...items, saved]);
      } else {
        saved = await _repo.update(item.id, item);
        _replaceLocal(saved);
      }
      if (optionGroupIds != null && saved.id.isNotEmpty) {
        await _repo.setItemOptions(saved.id, optionGroupIds, overrides: optionOverrides);
      }
      if (variants != null && saved.id.isNotEmpty) {
        await _repo.saveVariants(saved.id, variants);
      }
      // Segarkan ringkasan opsi/varian di daftar.
      if ((optionGroupIds != null || variants != null) && saved.id.isNotEmpty) {
        await load(silent: true);
      }
      notifyListeners();
      return true;
    } catch (e) {
      error = e.toString();
      notifyListeners();
      return false;
    }
  }

  /// Katalog opsi (utk bagian Opsi di form menu). null bila gagal.
  Future<MenuOptionCatalog?> optionCatalog() async {
    try {
      return await _repo.optionCatalog();
    } catch (_) {
      return null;
    }
  }

  Future<bool> remove(FnbItem item) async {
    error = null;
    try {
      await _repo.delete(item.id);
      state = AsyncValue.data(items.where((e) => e.id != item.id).toList());
      notifyListeners();
      return true;
    } catch (e) {
      error = e.toString();
      notifyListeners();
      return false;
    }
  }

  Future<String> uploadImage(String filePath) => _repo.uploadImage(filePath);

  void _replaceLocal(FnbItem item) {
    if (!state.hasData) return;
    state = AsyncValue.data([
      for (final e in items) if (e.id == item.id) item else e,
    ]);
    notifyListeners();
  }
}
