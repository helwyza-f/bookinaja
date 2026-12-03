import '../api/api_client.dart';
import '../config.dart';
import '../data/sample_data.dart';
import '../models/customer.dart';

/// Akses data customer (CRM ringan). Endpoint admin: GET /customers.
class CustomersRepository {
  CustomersRepository(this._api);
  final ApiClient _api;

  /// Satu halaman pelanggan (cari & urut di server). GET /customers?limit=&offset=&q=&sort=
  /// → {items, total, summary}. [sort]: '' (belanja), frequent, recent, name.
  Future<({List<Customer> items, int total, int allTotal})> page({
    String q = '',
    String sort = '',
    int limit = 50,
    int offset = 0,
  }) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 350));
      final ql = q.toLowerCase();
      final all = sampleCustomers.where((c) => ql.isEmpty || c.name.toLowerCase().contains(ql) || c.phone.contains(ql)).toList();
      return (items: all.skip(offset).take(limit).toList(), total: all.length, allTotal: sampleCustomers.length);
    }
    final qs = <String>['limit=$limit', 'offset=$offset'];
    if (q.trim().isNotEmpty) qs.add('q=${Uri.encodeQueryComponent(q.trim())}');
    if (sort.isNotEmpty) qs.add('sort=$sort');
    final res = await _api.get('/customers?${qs.join('&')}');
    final m = res is Map ? res : const {};
    final items = (m['items'] is List ? m['items'] as List : const [])
        .whereType<Map>()
        .map((e) => Customer.fromJson(Map<String, dynamic>.from(e)))
        .toList();
    final sum = m['summary'] is Map ? m['summary'] as Map : const {};
    int n(dynamic v) => v is num ? v.toInt() : int.tryParse('${v ?? ''}') ?? 0;
    return (items: items, total: n(m['total']), allTotal: n(sum['total']));
  }

  /// Daftar lama tanpa pagination (server membatasi 2000). Utamakan [page].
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

  /// Segmen RFM CRM (Fase 3). GET /admin/crm/segments?type=&lapsed_days=&limit=
  Future<List<SegmentCustomer>> segments(String type,
      {int lapsedDays = 30, int limit = 200}) async {
    final res = await _api.get(
        '/admin/crm/segments?type=$type&lapsed_days=$lapsedDays&limit=$limit');
    final items = (res is Map ? res['items'] : null) as List? ?? const [];
    return items
        .map((e) => SegmentCustomer.fromJson(Map<String, dynamic>.from(e as Map)))
        .toList();
  }

  /// Ringkasan kartu stempel/membership pelanggan di tenant ini (Fase 2).
  /// GET /admin/memberships/customer/:id → null bila belum jadi member/tak ada program.
  Future<CustomerMembershipInfo?> membership(String id) async {
    final res = await _api.get('/admin/memberships/customer/$id');
    if (res is! Map) return null;
    return CustomerMembershipInfo.fromJson(Map<String, dynamic>.from(res));
  }

  /// Status member harga per-tenant (fitur Pro, BEDA dari kartu stempel).
  /// GET /admin/members/:id → {is_member}. Lempar ApiException(403) bila terkunci.
  /// Status member + manfaat yang aktif di tenant (kartu Member detail pelanggan).
  Future<({bool isMember, DateTime? since, int priceRules, bool stampMembersOnly})> memberInfo(String id) async {
    final res = await _api.get('/admin/members/$id');
    final m = res is Map ? res : const {};
    return (
      isMember: m['is_member'] == true,
      since: DateTime.tryParse('${m['since'] ?? ''}')?.toLocal(),
      priceRules: (m['member_price_rules'] as num?)?.toInt() ?? 0,
      stampMembersOnly: m['stamp_members_only'] == true,
    );
  }

  Future<bool> pricingMemberStatus(String id) async {
    final res = await _api.get('/admin/members/$id');
    return res is Map && res['is_member'] == true;
  }

  /// Tandai customer sebagai member harga. POST /admin/members {customer_id}.
  Future<void> setPricingMember(String id) async {
    await _api.post('/admin/members', body: {'customer_id': id});
  }

  /// Lepas status member harga. DELETE /admin/members/:id.
  Future<void> unsetPricingMember(String id) async {
    await _api.delete('/admin/members/$id');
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
  Future<({String id, String name, String tier})?> validate(String phone) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 300));
      // Contoh: nomor diawali 0812 dianggap pelanggan lama.
      if (phone.startsWith('0812')) return (id: '', name: 'Sarah Wijaya', tier: 'vip');
      return null;
    }
    final res = await _api.get('/public/validate-customer?phone=${Uri.encodeComponent(phone)}');
    if (res is! Map || res['name'] == null) return null;
    return (id: '${res['id'] ?? ''}', name: '${res['name']}', tier: '${res['tier'] ?? 'reguler'}');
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

/// Ringkasan kartu stempel pelanggan (Fase 2) untuk detail pelanggan admin.
class CustomerMembershipInfo {
  final bool isMember;
  final bool programActive;
  final int threshold;
  final int progress;
  final int rewardAvailable;

  const CustomerMembershipInfo({
    this.isMember = false,
    this.programActive = false,
    this.threshold = 0,
    this.progress = 0,
    this.rewardAvailable = 0,
  });

  factory CustomerMembershipInfo.fromJson(Map<String, dynamic> j) {
    final m = j['membership'];
    final w = j['wallet'];
    final p = j['program'];
    int gi(dynamic v) => (v as num?)?.round() ?? 0;
    return CustomerMembershipInfo(
      isMember: m is Map,
      programActive: p is Map && '${p['status'] ?? ''}' == 'active',
      threshold: p is Map ? gi(p['threshold']) : 0,
      progress: w is Map ? gi(w['current_cycle_progress']) : 0,
      rewardAvailable: w is Map ? gi(w['reward_credits_available']) : 0,
    );
  }
}

/// Baris hasil segmentasi RFM CRM (Fase 3).
class SegmentCustomer {
  final String id;
  final String name;
  final String phone;
  final int visits;
  final int spent;
  final DateTime? lastVisit;

  const SegmentCustomer({
    this.id = '',
    this.name = '',
    this.phone = '',
    this.visits = 0,
    this.spent = 0,
    this.lastVisit,
  });

  factory SegmentCustomer.fromJson(Map<String, dynamic> j) => SegmentCustomer(
        id: '${j['id'] ?? ''}',
        name: '${j['name'] ?? ''}',
        phone: '${j['phone'] ?? ''}',
        visits: (j['visits'] as num?)?.round() ?? 0,
        spent: (j['spent'] as num?)?.round() ?? 0,
        lastVisit: j['last_visit'] != null
            ? DateTime.tryParse('${j['last_visit']}')?.toLocal()
            : null,
      );
}
