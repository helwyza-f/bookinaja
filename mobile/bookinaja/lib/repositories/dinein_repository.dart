import '../api/api_client.dart';
import '../models/fnb_item.dart';

/// Konteks meja hasil resolve QR: tenant + nomor meja untuk self-order dine-in.
class ResolvedTable {
  final String tenantId;
  final String tenantSlug;
  final String tenantName;
  final String tableId;
  final String tableLabel;
  final bool allowsDineIn;

  const ResolvedTable({
    required this.tenantId,
    required this.tableId,
    this.tenantSlug = '',
    this.tenantName = '',
    this.tableLabel = '',
    this.allowsDineIn = true,
  });

  factory ResolvedTable.fromJson(Map<String, dynamic> j) => ResolvedTable(
        tenantId: '${j['tenant_id'] ?? ''}',
        tenantSlug: '${j['tenant_slug'] ?? ''}',
        tenantName: '${j['tenant_name'] ?? ''}',
        tableId: '${j['table_id'] ?? ''}',
        tableLabel: '${j['table_label'] ?? ''}',
        allowsDineIn: j['allows_dinein'] == null ? true : j['allows_dinein'] == true,
      );
}

/// Self-order dine-in (Pesan di Meja). Endpoint publik untuk resolve QR & menu,
/// endpoint customer (login) untuk membuat order. Memakai [ApiClient] bersama
/// yang sudah menyimpan token customer saat login.
class DineInRepository {
  DineInRepository(this._api);
  final ApiClient _api;

  /// GET /public/customer/tables/:qr_token → konteks tenant + meja.
  Future<ResolvedTable> resolveTable(String qrToken) async {
    final res = await _api.get('/public/customer/tables/${Uri.encodeComponent(qrToken)}');
    return ResolvedTable.fromJson(Map<String, dynamic>.from(res as Map));
  }

  /// GET /public/tenants/:id/menu → menu F&B tenant.
  Future<List<FnbItem>> menu(String tenantId) async {
    final res = await _api.get('/public/tenants/$tenantId/menu');
    final list = res is List ? res : const [];
    return list
        .whereType<Map>()
        .map((e) => FnbItem.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// POST /customer/orders → buat order dine-in (wajib login). `items` = map
  /// fnbItemId→qty. Mengembalikan id order untuk membuka detail.
  Future<String> createOrder({
    required String tenantId,
    required String tableId,
    required Map<String, int> items,
    String notes = '',
  }) async {
    final payload = items.entries
        .where((e) => e.value > 0)
        .map((e) => {'fnb_item_id': e.key, 'quantity': e.value})
        .toList();
    final res = await _api.post('/customer/orders', body: {
      'tenant_id': tenantId,
      'table_id': tableId,
      'notes': notes,
      'items': payload,
    });
    final map = res is Map ? Map<String, dynamic>.from(res) : const <String, dynamic>{};
    return '${map['id'] ?? ''}';
  }
}
