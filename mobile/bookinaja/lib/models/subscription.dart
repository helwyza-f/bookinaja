/// Model langganan & katalog paket untuk paywall / layar langganan mobile.
/// Harga & paket yang bisa dibeli MENCERMINKAN backend (billing.priceFor):
/// hanya Starter & Pro yang dijual; Scale = konsultasi.
library;

/// Interval penagihan.
enum BillingInterval { monthly, annual }

extension BillingIntervalX on BillingInterval {
  /// Nilai yang dikirim ke backend (POST /billing/checkout).
  String get wire => this == BillingInterval.annual ? 'annual' : 'monthly';
  bool get isAnnual => this == BillingInterval.annual;
}

/// Ringkasan langganan tenant (GET /billing/subscription).
class SubscriptionInfo {
  final String plan; // free | trial | starter | pro | scale
  final String status; // trial | active | inactive | expired | ...
  final DateTime? currentPeriodEnd;
  final List<String> planFeatures;

  const SubscriptionInfo({
    required this.plan,
    required this.status,
    this.currentPeriodEnd,
    this.planFeatures = const [],
  });

  factory SubscriptionInfo.fromJson(Map json) {
    DateTime? parseDate(dynamic v) {
      if (v is String && v.isNotEmpty) return DateTime.tryParse(v);
      return null;
    }

    return SubscriptionInfo(
      plan: '${json['plan'] ?? ''}'.toLowerCase(),
      status: '${json['status'] ?? ''}'.toLowerCase(),
      currentPeriodEnd: parseDate(json['current_period_end']),
      planFeatures: (json['plan_features'] is List)
          ? (json['plan_features'] as List).map((e) => '$e').toList()
          : const [],
    );
  }
}

/// Hasil checkout (POST /billing/checkout). [redirectUrl] adalah halaman
/// pembayaran hosted (Midtrans Snap / invoice Xendit) yang dibuka di WebView.
class CheckoutResult {
  final String orderId;
  final String redirectUrl;
  final String snapToken;
  final int amount;

  const CheckoutResult({
    required this.orderId,
    required this.redirectUrl,
    required this.snapToken,
    required this.amount,
  });

  factory CheckoutResult.fromJson(Map json) => CheckoutResult(
    orderId: '${json['order_id'] ?? ''}',
    redirectUrl: '${json['redirect_url'] ?? ''}',
    snapToken: '${json['snap_token'] ?? ''}',
    amount: json['amount'] is int ? json['amount'] as int : 0,
  );

  bool get hasPaymentPage => redirectUrl.isNotEmpty;
}

/// Definisi paket untuk ditampilkan di kartu paywall.
class PlanDef {
  final String key; // starter | pro
  final String name;
  final int monthly;
  final int annual;
  final List<String> highlights;
  final bool recommended;

  const PlanDef({
    required this.key,
    required this.name,
    required this.monthly,
    required this.annual,
    required this.highlights,
    this.recommended = false,
  });

  /// Setara harga per bulan bila ambil paket tahunan.
  int get annualMonthlyEquivalent => (annual / 12).round();

  int priceFor(BillingInterval interval) =>
      interval.isAnnual ? annual : monthly;

  /// Harga /bulan yang ditampilkan besar (tahunan pakai setara bulanan).
  int monthlyDisplay(BillingInterval interval) =>
      interval.isAnnual ? annualMonthlyEquivalent : monthly;
}

/// Katalog paket yang bisa dibeli — cermin backend billing.priceFor.
const kSellablePlans = <PlanDef>[
  PlanDef(
    key: 'starter',
    name: 'Starter',
    monthly: 75999,
    annual: 759999,
    highlights: [
      'Kasir/POS & booking',
      'Pembayaran online',
      'Aturan harga fleksibel',
      'CRM dasar',
    ],
  ),
  PlanDef(
    key: 'pro',
    name: 'Pro',
    monthly: 125999,
    annual: 1259999,
    recommended: true,
    highlights: [
      'Semua fitur Starter',
      'Akun staff + role & akses',
      'Stok / inventory',
      'Analitik lanjutan',
      'Branding nota/struk',
    ],
  ),
];

/// Persen hemat paket tahunan dibanding 12× bulanan (untuk badge toggle).
int annualSavingsPercent([List<PlanDef> plans = kSellablePlans]) {
  if (plans.isEmpty) return 0;
  final regular = plans.first.monthly * 12;
  if (regular == 0) return 0;
  return (((regular - plans.first.annual) / regular) * 100).round();
}

/// Terapkan harga dari backend (GET /billing/plans, override-aware) ke katalog
/// lokal: nama & highlights tetap lokal, harga dari server agar harga TAMPIL =
/// harga DITAGIH. Plan yang tak ada di [pricing] pakai harga default.
List<PlanDef> sellablePlansWith(
  Map<String, ({int monthly, int annual})> pricing,
) {
  return [
    for (final p in kSellablePlans)
      if (pricing[p.key] case final pr?)
        PlanDef(
          key: p.key,
          name: p.name,
          monthly: pr.monthly,
          annual: pr.annual,
          highlights: p.highlights,
          recommended: p.recommended,
        )
      else
        p,
  ];
}

/// Opsi metode bayar langganan (dari platform, granular).
class SubscriptionPaymentOptions {
  final bool manualQrisEnabled;
  final bool gatewayEnabled;
  final bool gatewayIsSandbox;
  final String gatewayProvider;
  final String qrisImageUrl;
  final String qrisMerchant;

  const SubscriptionPaymentOptions({
    this.manualQrisEnabled = false,
    this.gatewayEnabled = false,
    this.gatewayIsSandbox = false,
    this.gatewayProvider = 'midtrans',
    this.qrisImageUrl = '',
    this.qrisMerchant = '',
  });

  factory SubscriptionPaymentOptions.fromJson(Map j) =>
      SubscriptionPaymentOptions(
        manualQrisEnabled: j['manual_qris_enabled'] == true,
        gatewayEnabled: j['gateway_enabled'] == true,
        gatewayIsSandbox: j['gateway_is_sandbox'] == true,
        gatewayProvider: '${j['gateway_provider'] ?? 'midtrans'}',
        qrisImageUrl: '${j['qris_image_url'] ?? ''}',
        qrisMerchant: '${j['qris_merchant'] ?? ''}',
      );

  String get gatewayDisplayName =>
      gatewayProvider.toLowerCase() == 'xendit' ? 'Xendit' : 'Midtrans';
}

class SubscriptionOrder {
  final String id;
  final String orderId;
  final String plan;
  final String interval;
  final int amount;
  final String status;
  final String paymentMethod;
  final String proofUrl;
  final String payerNote;
  final String reviewNote;
  final DateTime? createdAt;

  const SubscriptionOrder({
    required this.id,
    required this.orderId,
    required this.plan,
    required this.interval,
    required this.amount,
    required this.status,
    required this.paymentMethod,
    required this.proofUrl,
    required this.payerNote,
    required this.reviewNote,
    required this.createdAt,
  });

  factory SubscriptionOrder.fromJson(Map j) {
    String value(String pascal, String snake) =>
        '${j[pascal] ?? j[snake] ?? ''}';
    final rawDate = value('CreatedAt', 'created_at');
    return SubscriptionOrder(
      id: value('ID', 'id'),
      orderId: value('OrderID', 'order_id'),
      plan: value('Plan', 'plan'),
      interval: value('BillingInterval', 'billing_interval'),
      amount: ((j['Amount'] ?? j['amount']) as num?)?.toInt() ?? 0,
      status: value('Status', 'status'),
      paymentMethod: value('PaymentMethod', 'payment_method'),
      proofUrl: value('ProofURL', 'proof_url'),
      payerNote: value('PayerNote', 'payer_note'),
      reviewNote: value('ReviewNote', 'review_note'),
      createdAt: DateTime.tryParse(rawDate)?.toLocal(),
    );
  }

  bool get canCancel =>
      paymentMethod.toLowerCase() == 'manual_qris' &&
      const {'pending', 'awaiting_verification'}.contains(status.toLowerCase());
}

/// Hasil buat tagihan langganan manual (instruksi bayar QRIS).
class ManualSubscriptionRes {
  final String orderId;
  final int amount;
  final String plan;
  final String interval;
  final String displayLabel;
  final String qrisImageUrl;
  final String qrisMerchant;

  const ManualSubscriptionRes({
    required this.orderId,
    this.amount = 0,
    this.plan = '',
    this.interval = '',
    this.displayLabel = '',
    this.qrisImageUrl = '',
    this.qrisMerchant = '',
  });

  factory ManualSubscriptionRes.fromJson(Map j) => ManualSubscriptionRes(
    orderId: '${j['order_id'] ?? ''}',
    amount: (j['amount'] as num?)?.toInt() ?? 0,
    plan: '${j['plan'] ?? ''}',
    interval: '${j['interval'] ?? ''}',
    displayLabel: '${j['display_label'] ?? ''}',
    qrisImageUrl: '${j['qris_image_url'] ?? ''}',
    qrisMerchant: '${j['qris_merchant'] ?? ''}',
  );
}
