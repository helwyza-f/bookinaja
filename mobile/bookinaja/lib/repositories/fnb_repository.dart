import '../api/api_client.dart';
import '../models/fnb_item.dart';
import '../models/menu_option.dart';

/// Kelola menu F&B tenant. Endpoint admin: /fnb (owner/staff dengan
/// permission fnb.*).
class FnbRepository {
  FnbRepository(this._api);
  final ApiClient _api;

  Future<List<FnbItem>> list({String query = ''}) async {
    final q = query.trim().isEmpty ? '' : '?q=${Uri.encodeQueryComponent(query.trim())}';
    final res = await _api.get('/fnb$q');
    final list = res is List ? res : (res is Map && res['items'] is List ? res['items'] as List : const []);
    return list
        .whereType<Map>()
        .map((e) => FnbItem.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  Future<FnbItem> create(FnbItem item) async {
    final res = await _api.post('/fnb', body: item.toInput());
    return FnbItem.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<FnbItem> update(String id, FnbItem item) async {
    final res = await _api.put('/fnb/$id', body: item.toInput());
    return FnbItem.fromJson(Map<String, dynamic>.from(res as Map));
  }

  /// Katalog opsi bersama (semua grup + tautan) — GET /fnb/option-groups.
  Future<MenuOptionCatalog> optionCatalog() async {
    final res = await _api.get('/fnb/option-groups');
    return MenuOptionCatalog.fromJson(res is Map ? Map<String, dynamic>.from(res) : const {});
  }

  /// Buat (id null) / ubah grup opsi beserta pilihan & tautannya.
  Future<void> saveOptionGroup(String? id, Map<String, dynamic> body) async {
    if (id == null) {
      await _api.post('/fnb/option-groups', body: body);
    } else {
      await _api.put('/fnb/option-groups/$id', body: body);
    }
  }

  Future<void> deleteOptionGroup(String id) async {
    await _api.delete('/fnb/option-groups/$id');
  }

  /// Setel himpunan grup opsi yg berlaku utk satu menu (dari form menu).
  /// [overrides] = harga khusus pilihan utk menu ini (null = tak diubah).
  Future<void> setItemOptions(String itemId, List<String> groupIds, {List<Map<String, dynamic>>? overrides}) async {
    await _api.put('/fnb/$itemId/options', body: {
      'group_ids': groupIds,
      if (overrides != null) 'overrides': overrides,
    });
  }

  /// Setel varian menu (Fase 3): {default_name, variants:[{id?, name, price, is_available, track_stock}]}.
  Future<void> saveVariants(String itemId, Map<String, dynamic> body) async {
    await _api.put('/fnb/$itemId/variants', body: body);
  }

  Future<void> delete(String id) async {
    await _api.delete('/fnb/$id');
  }

  /// Upload foto item — kembalikan URL publik. Reuse endpoint media umum.
  Future<String> uploadImage(String filePath) async {
    final res = await _api.uploadFile('/admin/upload-media', filePath);
    if (res is Map && res['url'] != null) return '${res['url']}';
    if (res is Map && res['data'] is Map && (res['data'] as Map)['url'] != null) {
      return '${(res['data'] as Map)['url']}';
    }
    throw ApiException(0, 'Upload gagal: URL tidak diterima.');
  }
}
