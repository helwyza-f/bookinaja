// Model harga efektif aturan fleksibel (happy hour/peak) - dipakai lintas surface:
// preview booking, keranjang kasir, dan self-order dine-in.

int _money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;

/// Satu aturan harga yang benar-benar terpakai (untuk ditampilkan di ringkasan/nota).
class AppliedPricingRule {
  final String name;
  final int delta; // perubahan Rp (negatif = turun)
  const AppliedPricingRule({this.name = '', this.delta = 0});

  factory AppliedPricingRule.fromJson(Map<String, dynamic> j) =>
      AppliedPricingRule(name: '${j['name'] ?? ''}', delta: _money(j['delta']));

  static List<AppliedPricingRule> listFrom(dynamic v) => (v is List)
      ? v
            .whereType<Map>()
            .map(
              (e) => AppliedPricingRule.fromJson(Map<String, dynamic>.from(e)),
            )
            .toList()
      : const [];
}

/// Hasil hitung harga efektif untuk subtotal keranjang (kasir/self-order).
class CartPricingPreview {
  final int baseSubtotal;
  final int grandTotal; // efektif setelah aturan
  final int ruleDiscount; // delta (negatif = turun)
  final List<AppliedPricingRule> appliedRules;
  // Promo keranjang kasir (dicek server tanpa membuat order). grandTotal sudah
  // dikurangi promoDiscount; promoError terisi bila kode tak berlaku.
  final String promoCode;
  final String promoName;
  final int promoDiscount;
  final String promoError;
  // Reward membership & tukar poin keranjang (juga tanpa order).
  final int rewardDiscount;
  final String rewardError;
  final int pointsUsed;
  final int pointsDiscount;
  final String pointsError;

  const CartPricingPreview({
    this.baseSubtotal = 0,
    this.grandTotal = 0,
    this.ruleDiscount = 0,
    this.appliedRules = const [],
    this.promoCode = '',
    this.promoName = '',
    this.promoDiscount = 0,
    this.promoError = '',
    this.rewardDiscount = 0,
    this.rewardError = '',
    this.pointsUsed = 0,
    this.pointsDiscount = 0,
    this.pointsError = '',
  });

  bool get hasRuleEffect => ruleDiscount != 0 && appliedRules.isNotEmpty;

  factory CartPricingPreview.fromJson(Map<String, dynamic> j) =>
      CartPricingPreview(
        baseSubtotal: _money(j['base_subtotal']),
        grandTotal: _money(j['grand_total']),
        ruleDiscount: _money(j['pricing_rule_discount']),
        appliedRules: AppliedPricingRule.listFrom(j['applied_pricing_rules']),
        promoCode: '${j['promo_code'] ?? ''}',
        promoName: '${j['promo_name'] ?? ''}',
        promoDiscount: _money(j['promo_discount']),
        promoError: '${j['promo_error'] ?? ''}',
        rewardDiscount: _money(j['reward_discount']),
        rewardError: '${j['reward_error'] ?? ''}',
        pointsUsed: _money(j['points_used']),
        pointsDiscount: _money(j['points_discount']),
        pointsError: '${j['points_error'] ?? ''}',
      );
}
