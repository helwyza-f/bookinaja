/// Aturan harga fleksibel (fitur Pro). v1: berbasis waktu (hari + jam),
/// cakupan semua/ per-resource, efek persen/nominal.
class PricingRule {
  final String id;
  final String name;
  final bool active;
  final int priority;
  final String scope; // all | resource
  final String? resourceId;
  final List<int> days; // 0=Min..6=Sab; kosong = semua hari
  final int startMinute; // 0..1440
  final int endMinute;
  final String effectType; // percent | amount
  final double effectValue; // + naik, - turun
  final String audience; // all | member

  const PricingRule({
    this.id = '',
    required this.name,
    this.active = true,
    this.priority = 0,
    this.scope = 'all',
    this.resourceId,
    this.days = const [],
    this.startMinute = 0,
    this.endMinute = 1440,
    this.effectType = 'percent',
    this.effectValue = 0,
    this.audience = 'all',
  });

  factory PricingRule.fromJson(Map<String, dynamic> j) => PricingRule(
    id: '${j['id'] ?? ''}',
    name: '${j['name'] ?? ''}',
    active: j['active'] != false,
    priority: (j['priority'] as num?)?.toInt() ?? 0,
    scope: '${j['scope'] ?? 'all'}',
    resourceId: j['resource_id']?.toString(),
    days: (j['days'] is List)
        ? (j['days'] as List).map((e) => (e as num).toInt()).toList()
        : const [],
    startMinute: (j['start_minute'] as num?)?.toInt() ?? 0,
    endMinute: (j['end_minute'] as num?)?.toInt() ?? 1440,
    effectType: '${j['effect_type'] ?? 'percent'}',
    effectValue: (j['effect_value'] as num?)?.toDouble() ?? 0,
    audience: '${j['audience'] ?? 'all'}',
  );

  Map<String, dynamic> toInput() => {
    'name': name,
    'active': active,
    'priority': priority,
    'scope': scope,
    'resource_id': scope == 'resource' ? resourceId : null,
    'days': days,
    'start_minute': startMinute,
    'end_minute': endMinute,
    'effect_type': effectType,
    'effect_value': effectValue,
    'audience': audience,
  };

  PricingRule copyWith({
    String? name,
    bool? active,
    String? scope,
    String? resourceId,
    List<int>? days,
    int? startMinute,
    int? endMinute,
    String? effectType,
    double? effectValue,
    String? audience,
  }) => PricingRule(
    id: id,
    name: name ?? this.name,
    active: active ?? this.active,
    priority: priority,
    scope: scope ?? this.scope,
    resourceId: resourceId ?? this.resourceId,
    days: days ?? this.days,
    startMinute: startMinute ?? this.startMinute,
    endMinute: endMinute ?? this.endMinute,
    effectType: effectType ?? this.effectType,
    effectValue: effectValue ?? this.effectValue,
    audience: audience ?? this.audience,
  );

  /// Ringkasan efek utk kartu, mis. "-20%" atau "+Rp10.000".
  String get effectLabel {
    final sign = effectValue < 0 ? '-' : '+';
    final v = effectValue.abs();
    if (effectType == 'amount') {
      return '${sign}Rp${v.toStringAsFixed(0)}';
    }
    return '$sign${v.toStringAsFixed(v == v.roundToDouble() ? 0 : 1)}%';
  }

  String _hhmm(int m) =>
      '${(m ~/ 60).toString().padLeft(2, '0')}:${(m % 60).toString().padLeft(2, '0')}';

  /// Ringkasan waktu, mis. "Sen–Jum · 14:00–17:00" atau "Setiap hari".
  String get scheduleLabel {
    const names = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    final d = days.isEmpty
        ? 'Setiap hari'
        : (days.toList()..sort()).map((e) => names[e % 7]).join(', ');
    final time = (startMinute == 0 && endMinute >= 1440)
        ? 'sepanjang hari'
        : '${_hhmm(startMinute)}–${_hhmm(endMinute)}${endMinute < startMinute ? ' (+1 hari)' : ''}';
    return '$d · $time';
  }
}
