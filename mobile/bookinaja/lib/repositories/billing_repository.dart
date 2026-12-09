import '../api/api_client.dart';
import '../models/referral.dart';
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
    final res = await _api.post(
      '/billing/checkout',
      body: {'plan': plan, 'interval': interval.wire, 'method': 'qris'},
    );
    return res is Map
        ? CheckoutResult.fromJson(Map<String, dynamic>.from(res))
        : const CheckoutResult(
            orderId: '',
            redirectUrl: '',
            snapToken: '',
            amount: 0,
          );
  }

  Future<List<SubscriptionOrder>> getSubscriptionOrders({
    int limit = 20,
  }) async {
    final res = await _api.get('/billing/orders?limit=$limit');
    if (res is! Map || res['orders'] is! List) return const [];
    return (res['orders'] as List)
        .whereType<Map>()
        .map(SubscriptionOrder.fromJson)
        .toList();
  }

  Future<void> cancelSubscriptionOrder(String orderId) async {
    await _api.post('/billing/orders/${Uri.encodeComponent(orderId)}/cancel', body: const {});
  }

  /// Status satu order langganan (pending/paid/expired/cancelled/…) - polling
  /// layar QRIS.
  Future<String> getSubscriptionOrderStatus(String orderId) async {
    final res = await _api.get('/billing/orders/${Uri.encodeComponent(orderId)}/status');
    return res is Map ? '${res['status'] ?? ''}'.toLowerCase() : '';
  }

  // ---- Referral v2 ("Ajak teman"): GET/POST/PUT /admin/referral (owner-only).

  Future<ReferralSummary> getReferral() async {
    final res = await _api.get('/admin/referral');
    return ReferralSummary.fromJson(res is Map ? Map<String, dynamic>.from(res) : const {});
  }

  /// Info publik kode undangan (GET /public/referral/:code) untuk banner daftar.
  Future<({String name, int months, int valueMax})?> lookupReferral(String code) async {
    final res = await _api.get('/public/referral/${Uri.encodeComponent(code)}');
    if (res is! Map) return null;
    final name = '${res['name'] ?? ''}'.trim();
    if (name.isEmpty) return null;
    int n(dynamic v) => v is num ? v.toInt() : int.tryParse('$v') ?? 0;
    final m = n(res['referred_months']);
    return (name: name, months: m > 0 ? m : 1, valueMax: n(res['month_value_max']));
  }

  /// Isi kode undangan belakangan (hanya bila belum punya pengajak).
  Future<ReferralSummary> claimReferral(String code) async {
    final res = await _api.post('/admin/referral/claim', body: {'code': code});
    return ReferralSummary.fromJson(res is Map ? Map<String, dynamic>.from(res) : const {});
  }

  /// Pilih bisnis penerima bonus pengajak (owner multi-bisnis).
  Future<ReferralSummary> setReferralRewardTenant(String tenantId) async {
    final res = await _api.put('/admin/referral/reward-tenant', body: {'tenant_id': tenantId});
    return ReferralSummary.fromJson(res is Map ? Map<String, dynamic>.from(res) : const {});
  }

  /// Ganti kode (sekali); kode lama tetap berlaku.
  Future<ReferralSummary> updateReferralCode(String code) async {
    final res = await _api.put('/admin/referral/code', body: {'code': code});
    return ReferralSummary.fromJson(res is Map ? Map<String, dynamic>.from(res) : const {});
  }
}
