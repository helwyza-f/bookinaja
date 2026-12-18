/// Metode pembayaran tenant (dari detail booking customer).
class PayMethod {
  final String code;
  final String displayName;
  final String category;
  final String verificationType; // 'auto' | 'manual'
  final String channel; // 'online' | 'offline'
  final String provider;
  final String instructions;
  final Map<String, dynamic> metadata;

  const PayMethod({
    required this.code,
    this.displayName = '',
    this.category = '',
    this.verificationType = 'manual',
    this.channel = 'online',
    this.provider = '',
    this.instructions = '',
    this.metadata = const {},
  });

  bool get isManual => verificationType != 'auto';
  bool get isGateway => verificationType.toLowerCase() == 'auto';

  /// QRIS Bookinaja platform-managed: QR & identitas provider dikelola platform,
  /// diverifikasi manual oleh tim Bookinaja (bukan tenant).
  bool get isBookinajaManaged =>
      provider.toLowerCase() == 'bookinaja_qris_static' ||
      code.toLowerCase() == 'bookinaja_qris_static';

  String get merchantName {
    final v = '${metadata['merchant_name'] ?? ''}';
    return v.isNotEmpty ? v : 'Bookinaja';
  }

  /// Bisa dibayar customer online dari HP (transfer/QRIS static). Offline
  /// (cash, QRIS/Debit EDC) hanya di lokasi. Default online utk baris lama.
  bool get isOnline => channel.toLowerCase() != 'offline';
  String get label => displayName.isNotEmpty ? displayName : code;

  // Metadata umum untuk instruksi transfer manual / QRIS.
  String get bankName => '${metadata['bank_name'] ?? ''}';
  String get accountNumber => '${metadata['account_number'] ?? ''}';
  String get accountName => '${metadata['account_name'] ?? ''}';
  String get qrImageUrl => '${metadata['qr_image_url'] ?? ''}';

  factory PayMethod.fromJson(Map<String, dynamic> j) => PayMethod(
    code: '${j['code'] ?? ''}',
    displayName: '${j['display_name'] ?? ''}',
    category: '${j['category'] ?? ''}',
    verificationType: '${j['verification_type'] ?? 'manual'}',
    channel: '${j['channel'] ?? 'online'}',
    provider: '${j['provider'] ?? ''}',
    instructions: '${j['instructions'] ?? ''}',
    metadata: (j['metadata'] is Map)
        ? Map<String, dynamic>.from(j['metadata'] as Map)
        : const {},
  );
}

/// Info pembayaran satu booking (subset detail /user/me/bookings/:id).
class BookingPaymentInfo {
  final String id;
  final String tenantId;
  final int grandTotal;
  final int depositAmount;
  final String paymentStatus;
  final String status;
  final List<PayMethod> methods;

  const BookingPaymentInfo({
    required this.id,
    this.tenantId = '',
    this.grandTotal = 0,
    this.depositAmount = 0,
    this.paymentStatus = '',
    this.status = '',
    this.methods = const [],
  });

  /// Metode manual yang aktif & bisa dibayar online dari HP. Offline (cash,
  /// QRIS/Debit EDC) dikecualikan: itu hanya diterima langsung di lokasi, jadi
  /// tak boleh muncul di sheet "ajukan pembayaran" customer.
  List<PayMethod> get manualMethods =>
      methods.where((m) => m.isManual && m.isOnline).toList();

  /// Semua metode yang memang bisa dimulai customer dari HP. Gateway otomatis
  /// ikut ditampilkan sebagai pilihan; metode offline tetap hanya untuk kasir.
  List<PayMethod> get payableMethods =>
      methods.where((m) => m.isOnline && (m.isManual || m.isGateway)).toList();

  /// Butuh DP dulu? (deposit > 0 & belum lunas DP).
  bool get needsDeposit => depositAmount > 0 && paymentStatus == 'pending';

  /// Nominal yang harus dibayar sekarang: DP kalau ada, kalau tidak total penuh.
  int get amountDue => depositAmount > 0 ? depositAmount : grandTotal;

  /// scope untuk manual-payment: 'deposit' bila masih tahap DP, else 'settlement'.
  String get scope => needsDeposit ? 'deposit' : 'settlement';

  static int _money(dynamic v) =>
      v is num ? v.round() : int.tryParse('$v') ?? 0;

  factory BookingPaymentInfo.fromJson(Map<String, dynamic> j) {
    final rawMethods = j['payment_methods'];
    // Hanya metode aktif (is_active != false).
    final activeMethods = (rawMethods is List)
        ? rawMethods
              .whereType<Map>()
              .where((m) => m['is_active'] != false)
              .map((e) => PayMethod.fromJson(Map<String, dynamic>.from(e)))
              .toList()
        : <PayMethod>[];
    return BookingPaymentInfo(
      id: '${j['id'] ?? ''}',
      tenantId: '${j['tenant_id'] ?? ''}',
      grandTotal: _money(j['grand_total']),
      depositAmount: _money(j['deposit_amount']),
      paymentStatus: '${j['payment_status'] ?? ''}'.toLowerCase(),
      status: '${j['status'] ?? ''}'.toLowerCase(),
      methods: activeMethods,
    );
  }
}

/// Hasil checkout pembayaran online. Gateway lama → [redirectUrl] (WebView);
/// QRIS dinamis Bookinaja Pay → [qrString] dirender langsung, lunas otomatis.
class GatewayCheckout {
  final String orderId;
  final String redirectUrl;
  final String qrString;
  final String qrUrl;
  final String expiryTime;
  final int amount;
  /// QiosPay: nominal di QR = tagihan + kode verifikasi unik (0 = tak ada).
  final int payAmount;
  final int uniqueCode;

  const GatewayCheckout({
    this.orderId = '',
    this.redirectUrl = '',
    this.qrString = '',
    this.qrUrl = '',
    this.expiryTime = '',
    this.amount = 0,
    this.payAmount = 0,
    this.uniqueCode = 0,
  });

  bool get isQris => qrString.isNotEmpty;

  factory GatewayCheckout.fromJson(dynamic res) {
    final j = res is Map ? Map<String, dynamic>.from(res) : const <String, dynamic>{};
    final a = j['amount'];
    int n(dynamic v) => v is num ? v.round() : int.tryParse('${v ?? ''}') ?? 0;
    return GatewayCheckout(
      orderId: '${j['order_id'] ?? ''}',
      redirectUrl: '${j['redirect_url'] ?? ''}',
      qrString: '${j['qr_string'] ?? ''}',
      qrUrl: '${j['qr_url'] ?? ''}',
      expiryTime: '${j['expiry_time'] ?? ''}',
      amount: a is num ? a.round() : int.tryParse('$a') ?? 0,
      payAmount: n(j['pay_amount']),
      uniqueCode: n(j['unique_code']),
    );
  }
}
