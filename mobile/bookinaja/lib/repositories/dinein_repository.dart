import '../api/api_client.dart';
import '../models/menu_option.dart';
import '../models/fnb_item.dart';
import '../models/pricing_preview.dart';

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

/// Kartu tenant di feed "Makan di tempat" (browse tanpa scan).
class DineInTenant {
  final String id;
  final String name;
  final String slug;
  final String logoUrl;
  final String address;
  final String businessCategory; // key kanonik / custom
  final String categoryLabel; // label tampilan (dari server)
  final double distanceKm; // -1 bila jarak tak dihitung

  const DineInTenant({
    required this.id,
    this.name = '',
    this.slug = '',
    this.logoUrl = '',
    this.address = '',
    this.businessCategory = '',
    this.categoryLabel = '',
    this.distanceKm = -1,
  });

  factory DineInTenant.fromJson(Map<String, dynamic> j) {
    double num2(dynamic v) => v is num ? v.toDouble() : double.tryParse('$v') ?? -1;
    return DineInTenant(
      id: '${j['id'] ?? ''}',
      name: '${j['name'] ?? ''}',
      slug: '${j['slug'] ?? ''}',
      logoUrl: '${j['logo_url'] ?? ''}',
      address: '${j['address'] ?? ''}',
      businessCategory: '${j['business_category'] ?? ''}',
      categoryLabel: '${j['category_label'] ?? ''}',
      distanceKm: num2(j['distance_km']),
    );
  }
}

/// Satu meja aktif untuk picker "di tempat" (tanpa qr_token).
class PublicTable {
  final String id;
  final String label;
  const PublicTable({required this.id, this.label = ''});
  factory PublicTable.fromJson(Map<String, dynamic> j) =>
      PublicTable(id: '${j['id'] ?? ''}', label: '${j['label'] ?? ''}');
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

  /// GET /public/discover/dinein → tenant yang tayang "Makan di tempat".
  /// Kirim lat/lng bila ada untuk urut jarak.
  Future<List<DineInTenant>> discover({double? lat, double? lng}) async {
    final q = <String>[];
    if (lat != null && lng != null) {
      q.add('lat=$lat');
      q.add('lng=$lng');
    }
    final suffix = q.isEmpty ? '' : '?${q.join('&')}';
    final res = await _api.get('/public/discover/dinein$suffix');
    final list = res is List ? res : const [];
    return list
        .whereType<Map>()
        .map((e) => DineInTenant.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// GET /public/tenants/:id/tables → meja aktif tenant untuk picker "di tempat".
  Future<List<PublicTable>> tables(String tenantId) async {
    final res = await _api.get('/public/tenants/$tenantId/tables');
    final list = res is List ? res : const [];
    return list
        .whereType<Map>()
        .map((e) => PublicTable.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// Harga efektif keranjang self-order setelah aturan harga fleksibel.
  /// POST /public/pricing/preview {tenant_id, subtotal}.
  Future<CartPricingPreview> pricingPreview({required String tenantId, required int subtotal, int optionExtra = 0}) async {
    final res = await _api.post('/public/pricing/preview', body: {
      'tenant_id': tenantId,
      'subtotal': subtotal,
      // Tambahan opsi menu (Cup dst.) dikecualikan dari aturan harga.
      if (optionExtra > 0) 'option_extra': optionExtra,
    });
    return CartPricingPreview.fromJson(res is Map ? Map<String, dynamic>.from(res) : const {});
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
  /// `tableId` kosong = takeaway/bawa pulang (order dine-in tanpa meja).
  Future<String> createOrder({
    required String tenantId,
    String tableId = '',
    required Map<String, int> items,
    String notes = '',
  }) async {
    // Kunci keranjang = menu + pilihan opsi (cartKey) → fnb_item_id + choice_ids.
    final payload = items.entries.where((e) => e.value > 0).map((e) {
      final k = parseCartKey(e.key);
      return {
        'fnb_item_id': k.id,
        'quantity': e.value,
        if (k.choiceIds.isNotEmpty) 'choice_ids': k.choiceIds,
      };
    }).toList();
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
