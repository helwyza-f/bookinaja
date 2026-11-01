/// Promo yang ditawarkan di kasir (pilih tanpa ketik kode).
/// GET /sales-orders/available-promos?subtotal=&customer_id=
class PosPromoOption {
  final String id;
  final String code;
  final String name;
  final String description;
  final String discountType; // percentage | fixed
  final int discountValue;
  final int? minAmount;
  final String label; // mis. "10%" / "Rp5.000"
  final int discountAmount; // estimasi potongan utk subtotal saat ini
  final bool eligible;
  final String reason; // alasan belum bisa dipakai (bila !eligible)

  const PosPromoOption({
    required this.id,
    required this.code,
    required this.name,
    required this.description,
    required this.discountType,
    required this.discountValue,
    required this.minAmount,
    required this.label,
    required this.discountAmount,
    required this.eligible,
    required this.reason,
  });

  bool get isPercentage => discountType == 'percentage';

  /// Teks ringkas di lencana: "10%" atau "Rp5.000".
  String get badge => isPercentage ? '$discountValue%' : 'Rp${_fmt(discountValue)}';

  static String _fmt(int v) {
    final s = v.toString();
    final b = StringBuffer();
    for (var i = 0; i < s.length; i++) {
      if (i > 0 && (s.length - i) % 3 == 0) b.write('.');
      b.write(s[i]);
    }
    return b.toString();
  }

  factory PosPromoOption.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    return PosPromoOption(
      id: '${j['id'] ?? ''}',
      code: '${j['code'] ?? ''}',
      name: '${j['name'] ?? ''}',
      description: '${j['description'] ?? ''}',
      discountType: '${j['discount_type'] ?? 'percentage'}',
      discountValue: money(j['discount_value']),
      minAmount: j['min_amount'] == null ? null : money(j['min_amount']),
      label: '${j['label'] ?? ''}',
      discountAmount: money(j['discount_amount']),
      eligible: j['eligible'] == true,
      reason: '${j['reason'] ?? ''}',
    );
  }
}
