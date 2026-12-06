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
  // Lifetime eksplisit; currentPeriodEnd terisi = batas pelunasan.
  final bool lifetimeDeal;

  const SubscriptionInfo({
    required this.plan,
    required this.status,
    this.currentPeriodEnd,
    this.planFeatures = const [],
    this.lifetimeDeal = false,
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
      lifetimeDeal: json['lifetime_deal'] == true,
    );
  }
}

/// Hasil checkout (POST /billing/checkout). [redirectUrl] adalah halaman
/// pembayaran hosted (Midtrans Snap) yang dibuka di WebView.
class CheckoutResult {
  final String orderId;
  final String redirectUrl;
  final String snapToken;
  // QRIS (Core API): string QR mentah utk dirender + URL gambar QR + expiry.
  final String qrString;
  final String qrUrl;
  final String expiryTime;
  final int amount;
  // Prorata upgrade Starter→Pro: harga penuh + potongan sisa Starter.
  final int baseAmount;
  final int prorationCredit;
  final int creditDays;

  const CheckoutResult({
    required this.orderId,
    required this.redirectUrl,
    required this.snapToken,
    this.qrString = '',
    this.qrUrl = '',
    this.expiryTime = '',
    required this.amount,
    this.baseAmount = 0,
    this.prorationCredit = 0,
    this.creditDays = 0,
  });

  factory CheckoutResult.fromJson(Map json) => CheckoutResult(
    orderId: '${json['order_id'] ?? ''}',
    redirectUrl: '${json['redirect_url'] ?? ''}',
    snapToken: '${json['snap_token'] ?? ''}',
    qrString: '${json['qr_string'] ?? ''}',
    qrUrl: '${json['qr_url'] ?? ''}',
    expiryTime: '${json['expiry_time'] ?? ''}',
    amount: json['amount'] is int ? json['amount'] as int : 0,
    baseAmount: json['base_amount'] is int ? json['base_amount'] as int : 0,
    prorationCredit: json['proration_credit'] is int ? json['proration_credit'] as int : 0,
    creditDays: json['credit_days'] is int ? json['credit_days'] as int : 0,
  );

  bool get hasQris => qrString.isNotEmpty;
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
  // Untuk siapa paket ini - beda utama Starter (solo) vs Pro (tim).
  final String tagline;

  const PlanDef({
    required this.key,
    required this.name,
    required this.monthly,
    required this.annual,
    required this.highlights,
    this.recommended = false,
    this.tagline = '',
  });

  /// Setara harga per bulan bila ambil paket tahunan.
  int get annualMonthlyEquivalent => (annual / 12).round();

  int priceFor(BillingInterval interval) =>
      interval.isAnnual ? annual : monthly;

  /// Harga /bulan yang ditampilkan besar (tahunan pakai setara bulanan).
  int monthlyDisplay(BillingInterval interval) =>
      interval.isAnnual ? annualMonthlyEquivalent : monthly;
}

/// Katalog paket yang bisa dibeli - cermin backend billing.priceFor.
const kSellablePlans = <PlanDef>[
  PlanDef(
    key: 'starter',
    name: 'Starter',
    monthly: 75999,
    annual: 759999,
    tagline: 'Untuk owner yang jalan sendiri',
    // Selaras plan_features DB (starter): pos_workflow, crm_basic, payment
    // method management. Batas 10 unit (access.UnitLimit). Tanpa akun staf.
    highlights: [
      'Kasir/POS & booking',
      'Data pelanggan & riwayat',
      'Laporan penjualan & rekap kas',
      'Hingga 10 unit',
      '1 akun (owner saja)',
    ],
  ),
  PlanDef(
    key: 'pro',
    name: 'Pro',
    monthly: 125999,
    annual: 1259999,
    recommended: true,
    tagline: 'Untuk bisnis dengan tim',
    highlights: [
      'Semua fitur Starter, plus:',
      'Akun staf + atur hak akses',
      'Stok & resep (bahan otomatis terpotong)',
      'Loyalti: kartu stempel, member, reward',
      'Harga fleksibel (happy hour / jam sibuk)',
      'Analitik lanjutan & branding nota',
      'Unit tanpa batas',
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
          tagline: p.tagline,
        )
      else
        p,
  ];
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

