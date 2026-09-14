import '../api/api_client.dart';
import '../models/subscription.dart';

/// Langganan tenant (billing platform). Endpoint owner-only:
///   GET  /billing/subscription  → status paket aktif
///   POST /billing/checkout      → buat tagihan, dapat halaman pembayaran
class BillingRepository {
  BillingRepository(this._api);
  final ApiClient _api;

  Future<SubscriptionInfo> getSubscription() async {
    final res = await _api.get('/billing/subscription');
    return res is Map
        ? SubscriptionInfo.fromJson(Map<String, dynamic>.from(res))
        : const SubscriptionInfo(plan: '', status: '');
  }

  /// Katalog harga jual (override-aware) dari backend: {plan: (monthly, annual)}.
  /// Dipakai agar harga TAMPIL = harga DITAGIH, bukan hardcode. Kosong → caller
  /// fallback ke [kSellablePlans].
  Future<Map<String, ({int monthly, int annual})>> getPlanPricing() async {
    final res = await _api.get('/billing/plans');
    final out = <String, ({int monthly, int annual})>{};
    if (res is Map && res['plans'] is Map) {
      (res['plans'] as Map).forEach((key, value) {
        if (value is Map) {
          final m = (value['monthly'] as num?)?.toInt() ?? 0;
          final a = (value['annual'] as num?)?.toInt() ?? 0;
          if (m > 0 || a > 0) out['$key'] = (monthly: m, annual: a);
        }
      });
    }
    return out;
  }

  /// Buat tagihan langganan. [plan] = starter|pro. Mengembalikan
  /// [CheckoutResult] dengan redirect_url halaman pembayaran hosted.
  Future<CheckoutResult> checkout({
    required String plan,
    required BillingInterval interval,
  }) async {
    final res = await _api.post('/billing/checkout', body: {
      'plan': plan,
      'interval': interval.wire,
    });
    return res is Map
        ? CheckoutResult.fromJson(Map<String, dynamic>.from(res))
        : const CheckoutResult(orderId: '', redirectUrl: '', snapToken: '', amount: 0);
  }
}
