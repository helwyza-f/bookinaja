class Customer {
  final String id;
  final String name;
  final String phone;
  final String tier; // vip | reguler | baru
  final int sessions;
  final int spend;
  // Field kaya (opsional; terisi dari GET /customers/:id, null dari list ringkas).
  final int loyaltyPoints;
  final DateTime? createdAt; // member sejak
  final DateTime? lastVisit; // kunjungan/transaksi terakhir
  final String source; // registration_source (mis. kasir, booking, app)
  final String city;
  final String email;

  const Customer({
    required this.id,
    required this.name,
    required this.phone,
    required this.tier,
    required this.sessions,
    required this.spend,
    this.loyaltyPoints = 0,
    this.createdAt,
    this.lastVisit,
    this.source = '',
    this.city = '',
    this.email = '',
  });

  /// Rata-rata belanja per kunjungan (null bila belum ada kunjungan).
  int? get avgSpend => sessions > 0 ? (spend / sessions).round() : null;

  factory Customer.fromJson(Map<String, dynamic> j) {
    int num0(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    DateTime? dt(dynamic v) => (v == null || '$v'.isEmpty) ? null : DateTime.tryParse('$v')?.toLocal();
    String s(dynamic v) => v == null ? '' : '$v';
    return Customer(
      id: '${j['id'] ?? ''}',
      name: '${j['name'] ?? j['full_name'] ?? 'Tanpa nama'}',
      phone: '${j['phone'] ?? j['whatsapp'] ?? j['phone_number'] ?? '-'}',
      tier: normalizeTier('${j['tier'] ?? ''}'),
      sessions: num0(j['total_visits'] ?? j['sessions'] ?? j['visit_count']),
      spend: num0(j['total_spent'] ?? j['spend'] ?? j['total_spend']),
      loyaltyPoints: num0(j['loyalty_points']),
      createdAt: dt(j['created_at']),
      lastVisit: dt(j['last_visit']),
      source: s(j['registration_source']),
      city: s(j['city']),
      email: s(j['email']),
    );
  }

  /// Gabungkan field kaya dari detail ke objek list ringkas (fallback aman).
  Customer mergeDetail(Customer d) => Customer(
        id: id,
        name: d.name.isNotEmpty ? d.name : name,
        phone: d.phone.isNotEmpty && d.phone != '-' ? d.phone : phone,
        tier: d.tier,
        sessions: d.sessions,
        spend: d.spend,
        loyaltyPoints: d.loyaltyPoints,
        createdAt: d.createdAt ?? createdAt,
        lastVisit: d.lastVisit ?? lastVisit,
        source: d.source.isNotEmpty ? d.source : source,
        city: d.city.isNotEmpty ? d.city : city,
        email: d.email.isNotEmpty ? d.email : email,
      );
}

/// Satu baris riwayat transaksi customer (GET /customers/:id/history).
class CustomerHistoryItem {
  final String kind; // booking | order
  final String resource;
  final String date; // iso
  final int total;
  final String status;

  const CustomerHistoryItem({required this.kind, required this.resource, required this.date, required this.total, required this.status});

  factory CustomerHistoryItem.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    return CustomerHistoryItem(
      kind: '${j['kind'] ?? 'booking'}',
      resource: '${j['resource'] ?? '-'}',
      date: '${j['date'] ?? ''}',
      total: money(j['grand_total'] ?? j['total_spent'] ?? j['paid_amount']),
      status: '${j['payment_status'] ?? j['status'] ?? ''}'.toLowerCase(),
    );
  }
}

/// Normalisasi tier backend (NEW/REGULAR/GOLD/VIP) ke label internal.
String normalizeTier(String raw) {
  final t = raw.toLowerCase();
  if (t == 'vip' || t == 'gold') return 'vip';
  if (t == 'new') return 'baru';
  if (t == 'regular' || t == 'reguler') return 'reguler';
  return t.isEmpty ? 'reguler' : t;
}
