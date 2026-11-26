import '../api/api_client.dart';
import '../models/inventory.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';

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
    double unitCost = 0,
    String note = '',
    String purchaseUnit = '',
    double purchaseFactor = 1,
    // Restock: catat juga sbg pembelian (Pengeluaran "Pembelian stok").
    Map<String, dynamic>? purchase,
  }) async {
    final res = await _api.post('/admin/inventory/movements', body: {
      'item_id': itemId,
      'delta': delta,
      'reason': reason,
      'unit_cost': unitCost,
      'note': note,
      'purchase_unit': purchaseUnit,
      'purchase_factor': purchaseFactor,
      'purchase': ?purchase,
    });
    // Restock dicatat sbg pembelian → laporan Biaya/Laba-Rugi ikut segar.
    if (purchase != null) {
      RealtimeBus.instance.publish(const RealtimeEvent(type: 'expense.created'));
    }
    return InventoryItem.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  /// Nyalakan/matikan lacak stok + satuan/ambang satu item (dari layar Stok).
  Future<InventoryItem> setTracking({
    required String itemId,
    required bool track,
    String unit = '',
    double? lowStockThreshold,
    double? costPrice, // null = tak diubah
  }) async {
    final res = await _api.put('/admin/inventory/items/$itemId/track', body: {
      'track_stock': track,
      'unit': unit,
      'low_stock_threshold': lowStockThreshold,
      'cost_price': ?costPrice,
    });
    return InventoryItem.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  /// Kartu stok (riwayat mutasi) satu item.
  Future<List<StockMovement>> movements(String itemId, {int limit = 100}) async =>
      (await movementsPage(itemId, limit: limit)).rows;

  /// Kartu stok berhalaman. [dir]: 'in' | 'out' | '' (semua). total = jumlah
  /// baris sesuai filter (utk "muat lagi").
  Future<({List<StockMovement> rows, int total})> movementsPage(
    String itemId, {
    int limit = 30,
    int offset = 0,
    String dir = '',
  }) async {
    final q = 'limit=$limit&offset=$offset${dir.isEmpty ? '' : '&dir=$dir'}';
    final res = await _api.get('/admin/inventory/items/$itemId/movements?$q');
    final list = (res is Map && res['movements'] is List) ? res['movements'] as List : const [];
    final rows = list.whereType<Map>().map((e) => StockMovement.fromJson(Map<String, dynamic>.from(e))).toList();
    final total = res is Map && res['total'] is num ? (res['total'] as num).toInt() : rows.length;
    return (rows: rows, total: total);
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
    String purchaseUnit = '',
    double purchaseFactor = 1,
  }) async {
    final res = await _api.put('/admin/inventory/opname/line', body: {
      'item_id': itemId,
      'counted_qty': countedQty,
      'note': note,
      'purchase_unit': purchaseUnit,
      'purchase_factor': purchaseFactor,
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

  /// Riwayat sesi opname tertutup (audit) + baris selisih.
  Future<List<OpnameView>> opnameHistory({int limit = 20}) async {
    final res = await _api.get('/admin/inventory/opname/history?limit=$limit');
    final list = (res is Map && res['sessions'] is List) ? res['sessions'] as List : const [];
    return list.map((e) => OpnameView.fromJson(e)).toList();
  }

  // ---------- Resep / Bahan baku (Fase 2 / BOM) ----------

  /// Resep item (null bila item tak ber-resep).
  Future<Recipe?> getRecipe(String itemId) async {
    final res = await _api.get('/admin/inventory/items/$itemId/recipe');
    if (res is Map && res['recipe'] == null && !res.containsKey('lines')) {
      return null;
    }
    return res is Map ? Recipe.fromJson(Map<String, dynamic>.from(res)) : null;
  }

  /// Simpan resep item (replace seluruh baris).
  Future<Recipe> saveRecipe(
    String itemId, {
    required List<RecipeLine> lines,
    double yieldQty = 1,
    bool isActive = true,
    String note = '',
  }) async {
    final res = await _api.put('/admin/inventory/items/$itemId/recipe', body: {
      'is_active': isActive,
      'yield_qty': yieldQty,
      'note': note,
      'lines': lines.map((e) => e.toJson()).toList(),
    });
    return Recipe.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  Future<void> deleteRecipe(String itemId) async {
    await _api.delete('/admin/inventory/items/$itemId/recipe');
  }

  /// Daftar bahan baku + item terlacak (kandidat bahan) untuk picker resep.
  /// [includeSellable] = ikut produk jual yg stoknya dilacak (mis. Mie Goreng
  /// jadi bahan M+Telor) — dipakai picker resep, paritas web.
  Future<List<InventoryItem>> ingredients({String search = '', bool includeSellable = false}) async {
    final q = <String>[
      if (search.trim().isNotEmpty) 'search=${Uri.encodeComponent(search.trim())}',
      if (includeSellable) 'include_sellable=1',
    ];
    final path = '/admin/inventory/ingredients${q.isEmpty ? '' : '?${q.join('&')}'}';
    final res = await _api.get(path);
    final list = (res is Map && res['items'] is List) ? res['items'] as List : const [];
    return list.whereType<Map>().map((e) => InventoryItem.fromJson(Map<String, dynamic>.from(e))).toList();
  }

  /// Daftar menu ber-resep + porsi efektif (untuk section di layar Stok).
  Future<List<RecipeMenu>> recipeMenus() async {
    final res = await _api.get('/admin/inventory/recipe-menus');
    final list = (res is Map && res['menus'] is List) ? res['menus'] as List : const [];
    return list.whereType<Map>().map((e) => RecipeMenu.fromJson(Map<String, dynamic>.from(e))).toList();
  }

  /// Buat bahan baku baru (fnb_item non-jual terlacak).
  Future<InventoryItem> createIngredient({
    required String name,
    String unit = 'g',
    double initialQty = 0,
    double costPrice = 0,
    double? lowStockThreshold,
    String purchaseUnit = '',
    double purchaseFactor = 1,
  }) async {
    final res = await _api.post('/admin/inventory/ingredients', body: {
      'name': name,
      'unit': unit,
      'initial_qty': initialQty,
      'cost_price': costPrice,
      'low_stock_threshold': lowStockThreshold,
      'purchase_unit': purchaseUnit,
      'purchase_factor': purchaseFactor,
    });
    return InventoryItem.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  /// Ubah konfigurasi bahan baku (nama, satuan, cost, ambang). Field null →
  /// tidak diubah. [clearThreshold]=true menghapus ambang pengingat.
  /// Backend menolak ganti satuan lintas-keluarga bila bahan sudah punya
  /// mutasi stok atau dipakai di resep.
  Future<InventoryItem> updateIngredient(
    String itemId, {
    String? name,
    String? unit,
    int? costPrice,
    double? lowStockThreshold,
    bool clearThreshold = false,
  }) async {
    final body = <String, dynamic>{};
    if (name != null) body['name'] = name;
    if (unit != null) body['unit'] = unit;
    if (costPrice != null) body['cost_price'] = costPrice;
    if (clearThreshold) {
      body['clear_threshold'] = true;
    } else if (lowStockThreshold != null) {
      body['low_stock_threshold'] = lowStockThreshold;
    }
    final res = await _api.put('/admin/inventory/ingredients/$itemId', body: body);
    return InventoryItem.fromJson(res is Map ? Map<String, dynamic>.from(res) : {});
  }

  /// Hapus bahan. true = diarsipkan (punya riwayat mutasi), false = terhapus.
  /// Gagal (409) bila masih dipakai resep — pesan menyebut menunya.
  Future<bool> deleteIngredient(String itemId) async {
    final res = await _api.delete('/admin/inventory/ingredients/$itemId');
    return res is Map && res['archived'] == true;
  }
}
