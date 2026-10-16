/// Promo BOGO (beli N gratis M) lintas-booking (Jalur A). Booking tetap 1
/// lapangan/1 transaksi; mesin memasangkan booking customer yang sama pada
/// jam & durasi yang sama di window promo, lalu menggratiskan sesuai buy/get.
class BogoPromo {
  final String id;
  final String name;
  final bool active;
  final int priority;
  final List<int> days; // 0=Min..6=Sab; kosong = setiap hari
  final int startMinute; // 0..1440
  final int endMinute;
  final int buyQty;
  final int getQty;

  const BogoPromo({
    this.id = '',
    required this.name,
    this.active = true,
    this.priority = 0,
    this.days = const [],
    this.startMinute = 16 * 60,
    this.endMinute = 19 * 60,
    this.buyQty = 1,
    this.getQty = 1,
  });

  factory BogoPromo.fromJson(Map<String, dynamic> j) => BogoPromo(
        id: '${j['id'] ?? ''}',
        name: '${j['name'] ?? ''}',
        active: j['active'] != false,
        priority: (j['priority'] as num?)?.toInt() ?? 0,
        days: (j['days'] is List)
            ? (j['days'] as List).map((e) => (e as num).toInt()).toList()
            : const [],
        startMinute: (j['start_minute'] as num?)?.toInt() ?? 0,
        endMinute: (j['end_minute'] as num?)?.toInt() ?? 1440,
        buyQty: (j['buy_qty'] as num?)?.toInt() ?? 1,
        getQty: (j['get_qty'] as num?)?.toInt() ?? 1,
      );

  Map<String, dynamic> toInput() => {
        'name': name,
        'active': active,
        'priority': priority,
        'days': days,
        'start_minute': startMinute,
        'end_minute': endMinute,
        'buy_qty': buyQty,
        'get_qty': getQty,
      };

  BogoPromo copyWith({
    String? name,
    bool? active,
    int? priority,
    List<int>? days,
    int? startMinute,
    int? endMinute,
    int? buyQty,
    int? getQty,
  }) =>
      BogoPromo(
        id: id,
        name: name ?? this.name,
        active: active ?? this.active,
        priority: priority ?? this.priority,
        days: days ?? this.days,
        startMinute: startMinute ?? this.startMinute,
        endMinute: endMinute ?? this.endMinute,
        buyQty: buyQty ?? this.buyQty,
        getQty: getQty ?? this.getQty,
      );

  /// Ringkasan mekanik, mis. "Beli 1 gratis 1".
  String get bogoLabel => 'Beli $buyQty gratis $getQty';

  String _hhmm(int m) =>
      '${(m ~/ 60).toString().padLeft(2, '0')}:${(m % 60).toString().padLeft(2, '0')}';

  /// Ringkasan jadwal, mis. "Sen, Sel, Rab · 16:00–19:00".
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
