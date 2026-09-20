import '../api/api_client.dart';
import '../models/inventory.dart';

/// Akses endpoint modul Inventory (/admin/inventory/*). Gated backend via
/// inventory.read/adjust/opname. Endpoint balikan 409 bila modul mati.
class InventoryRepository {
  InventoryRepository(this._api);
  final ApiClient _api;

  Future<InventorySettings> getSettings() async {
    final res = await _api.get('/admin/inventory/settings');
    return InventorySettings.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  Future<InventorySettings> updateSettings(InventorySettings s) async {
    final res = await _api.put('/admin/inventory/settings', body: s.toJson());
    return InventorySettings.fromJson(res is Map ? Map<String, dynamic>.from(res) : s.toJson());
  }

  /// Daftar item. [trackedOnly] → hanya item yang dilacak stok.
  Future<List<InventoryItem>> items({bool trackedOnly = false, String search = ''}) async {
    final q = StringBuffer();
    if (trackedOnly) q.write('tracked=1');
    if (search.trim().isNotEmpty) {
      if (q.isNotEmpty) q.write('&');
      q.write('search=${Uri.encodeComponent(search.trim())}');
    }
    final path = q.isEmpty ? '/admin/inventory/items' : '/admin/inventory/items?$q';
    final res = await _api.get(path);
    final list = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return list.whereType<Map>().map((e) => InventoryItem.fromJson(Map<String, dynamic>.from(e))).toList();
  }

  /// Restock/waste/manual. delta + (masuk) / - (keluar).
  Future<InventoryItem> adjust({
    required String itemId,
    required double delta,
    required String reason, // restock|waste|manual
    int unitCost = 0,
    String note = '',
  }) async {
    final res = await _api.post('/admin/inventory/movements', body: {
      'item_id': itemId,
      'delta': delta,
      'reason': reason,
      'unit_cost': unitCost,
      'note': note,
    });
    return InventoryItem.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  /// Nyalakan/matikan lacak stok + satuan/ambang satu item (dari layar Stok).
  Future<InventoryItem> setTracking({
    required String itemId,
    required bool track,
    String unit = '',
    double? lowStockThreshold,
  }) async {
    final res = await _api.put('/admin/inventory/items/$itemId/track', body: {
      'track_stock': track,
      'unit': unit,
      'low_stock_threshold': lowStockThreshold,
    });
    return InventoryItem.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  /// Kartu stok (riwayat mutasi) satu item.
  Future<List<StockMovement>> movements(String itemId, {int limit = 100}) async {
    final res = await _api.get('/admin/inventory/items/$itemId/movements?limit=$limit');
    final list = (res is Map && res['movements'] is List) ? res['movements'] as List : const [];
    return list.whereType<Map>().map((e) => StockMovement.fromJson(Map<String, dynamic>.from(e))).toList();
  }

  /// Sesi opname terbuka + baris (session null bila tak ada).
  Future<OpnameView> currentOpname() async {
    final res = await _api.get('/admin/inventory/opname/current');
    return OpnameView.fromJson(res);
  }

  Future<OpnameView> openOpname({String note = ''}) async {
    final res = await _api.post('/admin/inventory/opname/open', body: {'note': note});
    return OpnameView.fromJson(res);
  }

  Future<OpnameLine> saveOpnameLine({
    required String itemId,
    required double countedQty,
    String note = '',
  }) async {
    final res = await _api.put('/admin/inventory/opname/line', body: {
      'item_id': itemId,
      'counted_qty': countedQty,
      'note': note,
    });
    return OpnameLine.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  Future<OpnameView> closeOpname() async {
    final res = await _api.post('/admin/inventory/opname/close');
    return OpnameView.fromJson(res);
  }

  Future<void> cancelOpname() async {
    await _api.post('/admin/inventory/opname/cancel');
  }
}
