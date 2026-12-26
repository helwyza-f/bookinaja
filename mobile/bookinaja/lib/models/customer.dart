import '../utils/biz_time.dart';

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
  final String province;
  final String email;
  final DateTime? birthDate;
  final String gender; // '', 'male', 'female'
  final bool marketingOptIn;
  final String notes; // catatan owner (CRM)
  // 'global' = data dibuat bisnis ini & belum punya akun → edit data asli;
  // 'tenant' = punya akun / dipakai bisnis lain → nama jadi nama panggilan.
  final String nameScope;
  final String globalName; // nama di akun Bookinaja bila beda dari nama panggilan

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
    this.province = '',
    this.email = '',
    this.birthDate,
    this.gender = '',
    this.marketingOptIn = false,
    this.notes = '',
    this.nameScope = '',
    this.globalName = '',
  });

  /// Rata-rata belanja per kunjungan (null bila belum ada kunjungan).
  int? get avgSpend => sessions > 0 ? (spend / sessions).round() : null;

  factory Customer.fromJson(Map<String, dynamic> j) {
    int num0(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    DateTime? dt(dynamic v) => (v == null || '$v'.isEmpty) ? null : DateTime.tryParse('$v')?.biz;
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
      province: s(j['province']),
      email: s(j['email']),
      birthDate: dt(j['birth_date']),
      gender: s(j['gender']),
      marketingOptIn: j['marketing_opt_in'] == true,
      notes: s(j['notes']),
      nameScope: s(j['name_scope']),
      globalName: s(j['global_name']),
    );
  }

  /// Payload untuk create/update admin (POST/PUT /customers).
  Map<String, dynamic> toInput() => {
        'name': name.trim(),
        'phone': phone.trim(),
        'email': email.trim(),
        'tier': tier,
        'city': city.trim(),
        'province': province.trim(),
        'gender': gender,
        'marketing_opt_in': marketingOptIn,
        'notes': notes.trim(),
        if (birthDate != null)
          'birth_date':
              '${birthDate!.year.toString().padLeft(4, '0')}-${birthDate!.month.toString().padLeft(2, '0')}-${birthDate!.day.toString().padLeft(2, '0')}',
      };

  Customer copyWith({
    String? name,
    String? phone,
    String? tier,
    String? source,
    String? city,
    String? province,
    String? email,
    DateTime? birthDate,
    String? gender,
    bool? marketingOptIn,
    String? notes,
  }) =>
      Customer(
        id: id,
        name: name ?? this.name,
        phone: phone ?? this.phone,
        tier: tier ?? this.tier,
        sessions: sessions,
        spend: spend,
        loyaltyPoints: loyaltyPoints,
        createdAt: createdAt,
        lastVisit: lastVisit,
        source: source ?? this.source,
        city: city ?? this.city,
        province: province ?? this.province,
        email: email ?? this.email,
        birthDate: birthDate ?? this.birthDate,
        gender: gender ?? this.gender,
        marketingOptIn: marketingOptIn ?? this.marketingOptIn,
        notes: notes ?? this.notes,
      );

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
        province: d.province.isNotEmpty ? d.province : province,
        email: d.email.isNotEmpty ? d.email : email,
        birthDate: d.birthDate ?? birthDate,
        gender: d.gender.isNotEmpty ? d.gender : gender,
        marketingOptIn: d.marketingOptIn,
        notes: d.notes,
        nameScope: d.nameScope.isNotEmpty ? d.nameScope : nameScope,
        globalName: d.globalName,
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
