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
    final res = await _api.post(
      '/billing/checkout',
      body: {'plan': plan, 'interval': interval.wire},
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

  /// Opsi metode bayar langganan (manual QRIS / gateway / sandbox).
  Future<SubscriptionPaymentOptions> getSubscriptionPaymentOptions() async {
    final res = await _api.get('/billing/subscription-payment-options');
    return res is Map
        ? SubscriptionPaymentOptions.fromJson(res)
        : const SubscriptionPaymentOptions();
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
    await _api.post('/billing/subscription/$orderId/cancel', body: const {});
  }

  /// Buat tagihan langganan jalur manual (QRIS Bookinaja) → instruksi bayar.
  Future<ManualSubscriptionRes> startManualSubscription({
    required String plan,
    required BillingInterval interval,
  }) async {
    final res = await _api.post(
      '/billing/checkout/manual',
      body: {'plan': plan, 'interval': interval.wire},
    );
    return ManualSubscriptionRes.fromJson(res is Map ? res : {});
  }

  /// Unggah bukti transfer langganan (reuse upload aset owner) → URL publik.
  Future<String> uploadSubscriptionProof(String filePath) async {
    final res = await _api.uploadFile('/admin/upload', filePath);
    return res is Map ? '${res['url'] ?? ''}' : '';
  }

  /// Kirim bukti transfer → tagihan menunggu verifikasi admin platform.
  Future<void> submitSubscriptionProof(
    String orderId,
    String proofUrl, {
    String note = '',
  }) async {
    await _api.post(
      '/billing/subscription/$orderId/proof',
      body: {'proof_url': proofUrl, 'note': note},
    );
  }
}
