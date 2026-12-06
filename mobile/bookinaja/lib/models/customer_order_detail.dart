import 'booking_detail.dart' show OrderLine, PaymentAttempt, PaymentMethodOption;

/// Detail satu order (F&B / direct sale) milik customer, dari
/// GET /user/me/orders/:id. Bentuk `payment_methods`/`payment_attempts`/`items`
/// sama dengan booking, jadi model sub-nya di-reuse dari [booking_detail.dart].
class CustomerOrderDetail {
  final String id;
  final String customerId;
  final String orderNumber;
  final String orderKind; // menu | direct_sale | booking | public
  final String channel; // 'kasir' | 'dinein'
  final String tableLabel; // nomor meja untuk order dine-in
  final String resourceName;
  final String tenantSlug; // untuk "Pesan lagi" balik ke tenant landing
  final String tenantName;
  final String status;
  final String paymentStatus;
  final int subtotal;
  final int discountAmount;
  /// Penyesuaian aturan harga (pricing rule): negatif = diskon, positif =
  /// surcharge (mis. Happy Hour). Agregat; rinciannya di [pricingRuleNames].
  final int pricingRuleDiscount;
  /// Nama aturan harga yang berlaku (utk label baris, mirror web).
  final List<String> pricingRuleNames;
  final int grandTotal;
  final int paidAmount;
  final int balanceDue;
  final String notes;
  final String createdAt;
  final List<OrderLine> items;
  final List<PaymentAttempt> attempts;
  final List<PaymentMethodOption> methods;

  const CustomerOrderDetail({
    required this.id,
    this.customerId = '',
    this.orderNumber = '',
    this.orderKind = '',
    this.channel = 'kasir',
    this.tableLabel = '',
    this.resourceName = '',
    this.tenantSlug = '',
    this.tenantName = '',
    this.status = '',
    this.paymentStatus = '',
    this.subtotal = 0,
    this.discountAmount = 0,
    this.pricingRuleDiscount = 0,
    this.pricingRuleNames = const [],
    this.grandTotal = 0,
    this.paidAmount = 0,
    this.balanceDue = 0,
    this.notes = '',
    this.createdAt = '',
    this.items = const [],
    this.attempts = const [],
    this.methods = const [],
    this.fulfillmentStatus = 'placed',
    this.selfOrderPaymentTiming = 'pay_first',
  });

  final String fulfillmentStatus; // placed | preparing | ready (self-order)
  /// Konfig tenant: 'pay_first' (bayar saat memesan) | 'pay_later' (bayar nanti).
  final String selfOrderPaymentTiming;
  bool get isPayFirst => selfOrderPaymentTiming != 'pay_later';
  bool get isDineIn => channel == 'dinein';
  bool get isTakeaway => channel == 'takeaway';
  bool get isSelfOrder => isDineIn || isTakeaway;
  bool get isSettled => paymentStatus == 'settled' || paymentStatus == 'paid' || (balanceDue <= 0 && paidAmount > 0);
  bool get hasBalance => balanceDue > 0;
  bool get hasPendingVerification => attempts.any((a) => a.isPending);
  bool get isCancelled => status == 'cancelled' || status == 'canceled' || status == 'void';

  // Metode manual online (transfer/e-wallet/QRIS static) - tanpa tunai & tanpa
  // metode offline (QRIS/Debit EDC di counter): sheet ini "ajukan pembayaran"
  // dari HP, offline hanya diterima langsung di kasir.
  List<PaymentMethodOption> get manualMethods =>
      methods.where((m) => m.isActive && m.isManual && !m.isCash && m.isOnline).toList();

  bool get canPay =>
      !isSettled && !isCancelled && balanceDue > 0 && !hasPendingVerification && paymentStatus != 'awaiting_verification';

  /// Self-order "bayar di depan" yang belum menerima pembayaran: dapur ditahan
  /// sampai lunas/DP masuk. State turunan (tak bergantung backend) - dipakai
  /// tampilan agar tak keliru menampilkan "Pesanan diterima" sebelum dibayar.
  bool get isAwaitingPayment =>
      isSelfOrder &&
      isPayFirst &&
      !isSettled &&
      paidAmount <= 0 &&
      !hasPendingVerification &&
      fulfillmentStatus == 'placed';

  /// Customer boleh membatalkan self-order-nya sendiri hanya selama dapur belum
  /// mulai (fulfillment masih "placed") & belum ada pembayaran. Guard final di
  /// backend (POST /me/orders/:id/cancel).
  bool get canCustomerCancel =>
      isSelfOrder &&
      !isCancelled &&
      status != 'completed' &&
      fulfillmentStatus == 'placed' &&
      paidAmount <= 0 &&
      !hasPendingVerification;

  List<PaymentAttempt> get pendingAttempts => attempts.where((a) => a.isPending).toList();
  List<PaymentAttempt> get historyAttempts {
    final list = attempts.where((a) => !a.isPending).toList();
    list.sort((a, b) => b.stampIso.compareTo(a.stampIso));
    return list;
  }

  String get kindLabel => switch (orderKind) {
        'menu' => 'Order Menu',
        'direct_sale' => 'Penjualan langsung',
        'booking' => 'Booking',
        'public' => 'Order',
        _ => 'Order',
      };

  String get paymentLabel {
    if (isSettled) return 'Lunas';
    if (hasPendingVerification || paymentStatus == 'awaiting_verification') return 'Menunggu verifikasi';
    if (paidAmount > 0 && balanceDue > 0) return 'Bayar sebagian';
    if (paymentStatus == 'expired') return 'Kadaluarsa';
    if (paymentStatus == 'failed' || paymentStatus == 'denied') return 'Gagal';
    return 'Menunggu pembayaran';
  }

  factory CustomerOrderDetail.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    List asList(dynamic v) => v is List ? v : const [];
    final total = money(j['grand_total']);
    final paid = money(j['paid_amount']);
    return CustomerOrderDetail(
      id: '${j['id'] ?? ''}',
      customerId: '${j['customer_id'] ?? ''}',
      orderNumber: '${j['order_number'] ?? ''}',
      channel: '${j['channel'] ?? 'kasir'}',
      tableLabel: '${j['table_label'] ?? ''}',
      orderKind: '${j['order_kind'] ?? ''}'.toLowerCase(),
      resourceName: '${j['resource_name'] ?? ''}',
      tenantSlug: '${j['tenant_slug'] ?? ''}',
      tenantName: '${j['tenant_name'] ?? ''}',
      status: '${j['status'] ?? ''}'.toLowerCase(),
      paymentStatus: '${j['payment_status'] ?? ''}'.toLowerCase(),
      subtotal: money(j['subtotal']),
      discountAmount: money(j['discount_amount']),
      pricingRuleDiscount: money(j['pricing_rule_discount']),
      pricingRuleNames: asList(j['pricing_rule_snapshot'])
          .whereType<Map>()
          .map((e) => '${e['name'] ?? ''}')
          .where((s) => s.isNotEmpty)
          .toList(),
      grandTotal: total,
      paidAmount: paid,
      balanceDue: j['balance_due'] != null ? money(j['balance_due']) : (total - paid).clamp(0, total),
      notes: '${j['notes'] ?? ''}',
      fulfillmentStatus: '${j['fulfillment_status'] ?? 'placed'}',
      selfOrderPaymentTiming: '${j['self_order_payment_timing'] ?? 'pay_first'}'.toLowerCase(),
      createdAt: '${j['created_at'] ?? ''}',
      items: asList(j['items']).whereType<Map>().map((e) => OrderLine.fnb(Map<String, dynamic>.from(e))).toList(),
      attempts: asList(j['payment_attempts'])
          .whereType<Map>()
          .map((e) => PaymentAttempt.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      methods: asList(j['payment_methods'])
          .whereType<Map>()
          .map((e) => PaymentMethodOption.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
    );
  }
}
