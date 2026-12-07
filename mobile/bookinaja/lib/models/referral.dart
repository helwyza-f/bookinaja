/// Referral v2 ("Ajak teman"): kalian berdua dapat bonus bulan langganan.
class ReferralSummary {
  const ReferralSummary({
    required this.code,
    required this.canChangeCode,
    required this.enabled,
    required this.referrerMonths,
    required this.referredMonths,
    required this.yearlyCap,
    required this.referredByName,
    required this.canClaim,
    required this.totalReferred,
    required this.totalSubscribed,
    required this.monthsEarned,
    required this.monthsPending,
    required this.quotaRemaining,
    required this.items,
  });

  final String code;
  final bool canChangeCode;
  final bool enabled;
  final int referrerMonths;
  final int referredMonths;
  final int yearlyCap;
  final String? referredByName;
  final bool canClaim;
  final int totalReferred;
  final int totalSubscribed;
  final int monthsEarned;
  final int monthsPending;
  final int quotaRemaining;
  final List<ReferredBusiness> items;

  String get link => code.isEmpty ? '' : 'https://bookinaja.com/r/$code';

  static int _i(Object? v, [int d = 0]) => (v as num?)?.toInt() ?? d;

  factory ReferralSummary.fromJson(Map<String, dynamic> j) {
    final program = j['program'] is Map ? Map<String, dynamic>.from(j['program'] as Map) : const <String, dynamic>{};
    final by = j['referred_by'] is Map ? Map<String, dynamic>.from(j['referred_by'] as Map) : null;
    return ReferralSummary(
      code: '${j['code'] ?? ''}',
      canChangeCode: j['can_change_code'] == true,
      enabled: program['enabled'] != false,
      referrerMonths: _i(program['referrer_months'], 1),
      referredMonths: _i(program['referred_months'], 1),
      yearlyCap: _i(program['yearly_cap'], 12),
      referredByName: by == null ? null : '${by['name'] ?? ''}',
      canClaim: j['can_claim'] == true,
      totalReferred: _i(j['total_referred']),
      totalSubscribed: _i(j['total_subscribed']),
      monthsEarned: _i(j['months_earned']),
      monthsPending: _i(j['months_pending']),
      quotaRemaining: _i(j['quota_remaining']),
      items: j['items'] is List
          ? (j['items'] as List)
              .whereType<Map>()
              .map((e) => ReferredBusiness.fromJson(Map<String, dynamic>.from(e)))
              .toList()
          : const [],
    );
  }
}

class ReferredBusiness {
  const ReferredBusiness({
    required this.name,
    required this.joinedAt,
    required this.subscriptionStatus,
    required this.creditStatus,
    required this.creditMonths,
  });

  final String name;
  final DateTime? joinedAt;
  final String subscriptionStatus;
  final String? creditStatus; // applied | pending | capped | null (belum bayar)
  final int creditMonths;

  factory ReferredBusiness.fromJson(Map<String, dynamic> j) => ReferredBusiness(
        name: '${j['name'] ?? j['slug'] ?? ''}',
        joinedAt: DateTime.tryParse('${j['joined_at'] ?? ''}')?.toLocal(),
        subscriptionStatus: '${j['subscription_status'] ?? ''}',
        creditStatus: j['credit_status'] as String?,
        creditMonths: (j['credit_months'] as num?)?.toInt() ?? 1,
      );
}
