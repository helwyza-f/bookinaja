import '../api/api_client.dart';
import '../config.dart';
import '../data/sample_data.dart';
import '../models/customer.dart';

/// Akses data customer (CRM ringan). Endpoint admin: GET /customers.
class CustomersRepository {
  CustomersRepository(this._api);
  final ApiClient _api;

  Future<List<Customer>> list() async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 350));
      return sampleCustomers;
    }
    final res = await _api.get('/customers');
    final list = (res is List) ? res : (res is Map && res['data'] is List ? res['data'] as List : const []);
    return list.whereType<Map>().map((e) => Customer.fromJson(Map<String, dynamic>.from(e))).toList();
  }

  /// Detail lengkap satu pelanggan (poin, member sejak, last visit, sumber).
  /// GET /customers/:id. Dipakai untuk memperkaya objek ringkas dari list.
  Future<Customer> detail(String id) async {
    final res = await _api.get('/customers/$id');
    final m = (res is Map && res['data'] is Map) ? res['data'] as Map : (res is Map ? res : const {});
    return Customer.fromJson(Map<String, dynamic>.from(m));
  }

  /// Tambah customer manual (CRM owner). POST /customers → customer terbuat.
  Future<Customer> create(Customer c) async {
    final res = await _api.post('/customers', body: c.toInput());
    final m = (res is Map && res['data'] is Map) ? res['data'] as Map : (res is Map ? res : const {});
    return Customer.fromJson(Map<String, dynamic>.from(m));
  }

  /// Edit customer (CRM owner). PUT /customers/:id → customer terbaru.
  Future<Customer> update(String id, Customer c) async {
    final res = await _api.put('/customers/$id', body: c.toInput());
    final m = (res is Map && res['data'] is Map) ? res['data'] as Map : (res is Map ? res : const {});
    return Customer.fromJson(Map<String, dynamic>.from(m));
  }

  /// Riwayat transaksi customer. GET /customers/:id/history → {items:[...]}.
  Future<List<CustomerHistoryItem>> history(String id) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 300));
      return const [
        CustomerHistoryItem(kind: 'booking', resource: 'PS5 Room B · 3 jam', date: '', total: 60000, status: 'paid'),
        CustomerHistoryItem(kind: 'booking', resource: 'Station 07 · 2 jam', date: '', total: 30000, status: 'paid'),
      ];
    }
    final res = await _api.get('/customers/$id/history');
    final list = (res is Map && res['items'] is List) ? res['items'] as List : (res is List ? res : const []);
    return list.whereType<Map>().map((e) => CustomerHistoryItem.fromJson(Map<String, dynamic>.from(e))).toList();
  }

  /// Cek pelanggan by nomor (CRM). GET /public/validate-customer?phone=
  /// Balik {name, tier} kalau terdaftar, null kalau baru.
  Future<({String name, String tier})?> validate(String phone) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 300));
      // Contoh: nomor diawali 0812 dianggap pelanggan lama.
      if (phone.startsWith('0812')) return (name: 'Sarah Wijaya', tier: 'vip');
      return null;
    }
    final res = await _api.get('/public/validate-customer?phone=${Uri.encodeComponent(phone)}');
    if (res is! Map || res['name'] == null) return null;
    return (name: '${res['name']}', tier: '${res['tier'] ?? 'reguler'}');
  }

  /// Cek format/keaktifan nomor WhatsApp. GET /public/validate-phone?phone=
  /// Balik true kalau nomor valid (dipakai untuk feedback field di form booking).
  Future<bool> validatePhone(String phone) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 300));
      return phone.replaceAll(RegExp(r'\D'), '').length >= 10;
    }
    final res = await _api.get('/public/validate-phone?phone=${Uri.encodeComponent(phone)}');
    return res is Map && res['valid'] == true;
  }
}
