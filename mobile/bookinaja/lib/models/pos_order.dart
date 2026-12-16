import 'menu_option.dart';

/// Metode pembayaran yang tersedia untuk sebuah sales order kasir.
class PosPaymentMethod {
  final String code;
  final String label;
  final String category; // cash | qris | bank_transfer | ...
  final String verificationType; // cash | manual | gateway | auto
  final String channel; // online | offline - online TAK boleh dibayar di kasir
  final String provider; // mis. bookinaja_qris_static (platform-managed)
  final String instructions;

  const PosPaymentMethod({
    required this.code,
    required this.label,
    required this.category,
    required this.verificationType,
    this.channel = '',
    this.provider = '',
    this.instructions = '',
  });

  bool get isCash =>
      category.toLowerCase() == 'cash' ||
      code.toLowerCase() == 'cash' ||
      verificationType.toLowerCase() == 'cash';

  /// Butuh unggah bukti + verifikasi admin (transfer/QRIS statis).
  bool get isManual => !isCash && verificationType.toLowerCase() == 'manual';

  /// Metode online (mis. QRIS Bookinaja platform) - HANYA untuk pembayaran
  /// customer, diverifikasi tim Bookinaja; kasir tak bisa menyelesaikannya.
  bool get isOnline => channel.toLowerCase() == 'online';

  /// QRIS Bookinaja platform-managed (dana & verifikasi milik platform).
  bool get isBookinajaManaged =>
      provider.toLowerCase() == 'bookinaja_qris_static' ||
      code.toLowerCase() == 'bookinaja_qris_static';

  /// QRIS otomatis Bookinaja Pay - QR dinamis di layar kasir, lunas via webhook.
  bool get isAutoQris => code.toLowerCase() == 'bookinaja_qris';

  factory PosPaymentMethod.fromJson(Map<String, dynamic> j) {
    return PosPaymentMethod(
      code: '${j['code'] ?? ''}',
      label: '${j['display_name'] ?? j['label'] ?? j['code'] ?? 'Metode'}',
      category: '${j['category'] ?? ''}',
      verificationType: '${j['verification_type'] ?? ''}',
      channel: '${j['channel'] ?? ''}',
      provider: '${j['provider'] ?? ''}',
      instructions: '${j['instructions'] ?? ''}',
    );
  }
}

/// Percobaan pembayaran (transfer/QRIS manual) - bisa membawa bukti (proof_url).
class PosPaymentAttempt {
  final String id;
  final String methodLabel;
  final String methodCode;
  final String verificationType;
  final int amount;
  final String status;
  final String referenceCode;
  final String payerNote;
  final String proofUrl;
  final DateTime? createdAt;
  /// Pelanggan lapor "sudah bayar QRIS tapi belum terdeteksi" (lapor ke kasir).
  final DateTime? reportedAt;
  final String reportProofUrl;
  /// Nominal persis dibayar (termasuk kode verifikasi QRIS).
  final int payAmount;

  const PosPaymentAttempt({
    this.id = '',
    required this.methodLabel,
    this.methodCode = '',
    this.verificationType = '',
    this.amount = 0,
    this.status = '',
    this.referenceCode = '',
    this.payerNote = '',
    this.proofUrl = '',
    this.createdAt,
    this.reportedAt,
    this.reportProofUrl = '',
    this.payAmount = 0,
  });

  /// Laporan pelanggan yg masih perlu ditindak kasir.
  bool get needsReportCheck {
    final s = status.toLowerCase();
    return reportedAt != null && s != 'paid' && s != 'claimed';
  }

  bool get hasProof => proofUrl.trim().isNotEmpty;
  // Menunggu keputusan admin (bisa diverifikasi / ditolak).
  bool get isPending {
    final s = status.toLowerCase();
    return s == 'submitted' || s == 'awaiting_verification';
  }

  /// QRIS Bookinaja: diverifikasi tim Bookinaja, bukan tenant.
  bool get isBookinajaManaged => methodCode.toLowerCase() == 'bookinaja_qris_static';

  factory PosPaymentAttempt.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    return PosPaymentAttempt(
      id: '${j['id'] ?? ''}',
      methodLabel: '${j['method_label'] ?? j['method_code'] ?? 'Pembayaran'}',
      methodCode: '${j['method_code'] ?? ''}',
      verificationType: '${j['verification_type'] ?? ''}',
      amount: money(j['amount']),
      status: '${j['status'] ?? ''}',
      referenceCode: '${j['reference_code'] ?? ''}',
      payerNote: '${j['payer_note'] ?? ''}',
      proofUrl: '${j['proof_url'] ?? ''}',
      createdAt: DateTime.tryParse('${j['created_at'] ?? ''}')?.toLocal(),
      reportedAt: DateTime.tryParse('${j['reported_at'] ?? ''}')?.toLocal(),
      reportProofUrl: '${j['report_proof_url'] ?? ''}',
      payAmount: money(j['pay_amount']),
    );
  }
}

/// Satu entri timeline riwayat order (dari backend `events`).
class PosOrderEvent {
  final String type; // created | item_added | payment | payment_submitted | payment_rejected | closed | cancelled
  final String description;
  final int amount;
  final String methodCode;
  final String actorType; // admin | customer | system
  final String actorName;
  final DateTime? createdAt;

  const PosOrderEvent({
    required this.type,
    this.description = '',
    this.amount = 0,
    this.methodCode = '',
    this.actorType = '',
    this.actorName = '',
    this.createdAt,
  });

  factory PosOrderEvent.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    return PosOrderEvent(
      type: '${j['event_type'] ?? ''}',
      description: '${j['description'] ?? ''}',
      amount: money(j['amount']),
      methodCode: '${j['method_code'] ?? ''}',
      actorType: '${j['actor_type'] ?? ''}',
      actorName: '${j['actor_name'] ?? ''}',
      createdAt: DateTime.tryParse('${j['created_at'] ?? ''}')?.toLocal(),
    );
  }
}

/// Sales order kasir (F&B walk-in).
class PosOrder {
  final String id;
  final String orderNumber;
  final int grandTotal;
  final int discountAmount; // potongan promo (positif = nilai diskon)
  final String promoCode; // kode promo terpakai (kosong = tanpa promo)
  final String promoName; // nama promo untuk tampilan (kosong → pakai kode)
  final int loyaltyPointsUsed; // poin loyalti ditukar jadi diskon (Fase 1b)
  final int ruleDiscount; // delta aturan harga fleksibel (negatif = turun)
  final String ruleNames; // nama aturan terpakai (gabung), untuk baris nota
  final int paidAmount;
  final int refundedAmount; // total dikembalikan ke pelanggan
  final int balanceDue;
  final String status;
  final String paymentStatus;
  final String paymentMethod;
  final String paymentMethodLabel; // display_name tenant (mis. "QRIS Toko"), fallback kode
  final DateTime? createdAt;
  final DateTime? completedAt;
  final List<PosPaymentMethod> methods;
  final List<PosOrderLine> items;
  final List<PosPaymentAttempt> attempts;
  final List<PosOrderEvent> events;
  // Konteks order: dari mana, siapa, di mana, catatan.
  final String channel; // kasir | dinein | takeaway
  final String tableLabel; // nomor/label meja (dine-in)
  final String customerName;
  final String customerPhone;
  final String notes; // catatan pemesan (mis. untuk dapur)
  final String fulfillmentStatus; // placed | preparing | ready (self-order)
  final bool byStaff; // dibuat staff (kasir) - bukan dipesan customer sendiri
  final String createdByName; // nama staf pembuat (detail admin)

  const PosOrder({
    required this.id,
    required this.orderNumber,
    required this.grandTotal,
    this.discountAmount = 0,
    this.promoCode = '',
    this.promoName = '',
    this.loyaltyPointsUsed = 0,
    this.ruleDiscount = 0,
    this.ruleNames = '',
    this.paidAmount = 0,
    this.refundedAmount = 0,
    this.balanceDue = 0,
    required this.status,
    required this.paymentStatus,
    this.paymentMethod = '',
    this.paymentMethodLabel = '',
    this.createdAt,
    this.completedAt,
    this.methods = const [],
    this.items = const [],
    this.attempts = const [],
    this.events = const [],
    this.channel = 'kasir',
    this.tableLabel = '',
    this.customerName = '',
    this.customerPhone = '',
    this.notes = '',
    this.fulfillmentStatus = 'placed',
    this.byStaff = false,
    this.createdByName = '',
  });

  bool get isDineIn => channel == 'dinein';
  bool get isTakeaway => channel == 'takeaway';
  /// Order berasal dari self-order customer (bukan input kasir).
  bool get isSelfOrder => isDineIn || isTakeaway;

  /// Sudah ada pembayaran masuk tapi bon belum tertutup (prabayar bon berjalan):
  /// tagihan saat ini lunas namun status masih terbuka.
  bool get isPrepaidSettled => paidAmount > 0 && balanceDue <= 0;

  /// Order masih aman untuk dibatalkan secara operasional.
  /// Ini sengaja ketat: hanya bon yang belum punya pembayaran final.
  /// Ada uang masuk yg bisa dikembalikan (refund) & pesanan belum batal.
  bool get canRefund => paidAmount > 0;
  /// Pesanan batal tapi masih menyimpan dana (mis. QRIS lama dibayar setelah batal).
  bool get cancelledWithFunds => paidAmount > 0 && status.toLowerCase() == 'cancelled';

  /// Kelebihan bayar (mis. bayar dobel) - disarankan dikembalikan.
  int get overpaid => paidAmount > grandTotal ? paidAmount - grandTotal : 0;

  bool get canCancel {
    final s = status.toLowerCase();
    final p = paymentStatus.toLowerCase();
    final hasMoneyIn = paidAmount > 0 || p == 'partial_paid' || p == 'settled';
    if (hasMoneyIn) return false;
    return s == 'open' || s == 'pending_payment';
  }

  factory PosOrder.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    final rawMethods = j['payment_methods'];
    final methods = (rawMethods is List)
        ? rawMethods
            .whereType<Map>()
            .map((e) => PosPaymentMethod.fromJson(Map<String, dynamic>.from(e)))
            .where((m) => m.code.isNotEmpty)
            .toList()
        : <PosPaymentMethod>[];
    final rawItems = j['items'];
    final items = (rawItems is List)
        ? rawItems
            .whereType<Map>()
            .map((e) => PosOrderLine.fromJson(Map<String, dynamic>.from(e)))
            .where((i) => i.name.isNotEmpty)
            .toList()
        : <PosOrderLine>[];
    final rawAttempts = j['payment_attempts'];
    final attempts = (rawAttempts is List)
        ? rawAttempts
            .whereType<Map>()
            .map((e) => PosPaymentAttempt.fromJson(Map<String, dynamic>.from(e)))
            .toList()
        : <PosPaymentAttempt>[];
    final rawEvents = j['events'];
    final events = (rawEvents is List)
        ? rawEvents
            .whereType<Map>()
            .map((e) => PosOrderEvent.fromJson(Map<String, dynamic>.from(e)))
            .toList()
        : <PosOrderEvent>[];
    final id = '${j['id'] ?? ''}';
    return PosOrder(
      id: id,
      orderNumber: '${j['order_number'] ?? id}',
      grandTotal: money(j['grand_total']),
      discountAmount: money(j['discount_amount']),
      promoCode: '${j['promo_code'] ?? ''}',
      promoName: '${j['promo_name'] ?? ''}',
      loyaltyPointsUsed: money(j['loyalty_points_used']),
      ruleDiscount: money(j['pricing_rule_discount']),
      ruleNames: (j['pricing_rule_snapshot'] is List)
          ? (j['pricing_rule_snapshot'] as List)
              .whereType<Map>()
              .map((e) => '${e['name'] ?? ''}')
              .where((s) => s.isNotEmpty)
              .join(' • ')
          : '',
      paidAmount: money(j['paid_amount']),
      refundedAmount: money(j['refunded_amount']),
      balanceDue: money(j['balance_due']),
      status: '${j['status'] ?? ''}',
      paymentStatus: '${j['payment_status'] ?? ''}',
      paymentMethod: '${j['payment_method'] ?? ''}',
      paymentMethodLabel: '${j['payment_method_label'] ?? ''}',
      createdAt: DateTime.tryParse('${j['created_at'] ?? ''}')?.toLocal(),
      completedAt: DateTime.tryParse('${j['completed_at'] ?? ''}')?.toLocal(),
      methods: methods,
      items: items,
      attempts: attempts,
      events: events,
      channel: '${j['channel'] ?? 'kasir'}',
      tableLabel: '${j['table_label'] ?? ''}',
      customerName: '${j['customer_name'] ?? ''}',
      customerPhone: '${j['customer_phone'] ?? ''}',
      notes: '${j['notes'] ?? ''}',
      fulfillmentStatus: '${j['fulfillment_status'] ?? 'placed'}',
      byStaff: '${j['created_by_user_id'] ?? ''}'.isNotEmpty,
      createdByName: '${j['created_by_name'] ?? ''}',
    );
  }

  PosOrder copyWith({
    List<PosPaymentMethod>? methods,
    List<PosOrderLine>? items,
    int? grandTotal,
    String? paymentStatus,
    String? status,
  }) {
    return PosOrder(
      id: id,
      orderNumber: orderNumber,
      grandTotal: grandTotal ?? this.grandTotal,
      paidAmount: paidAmount,
      refundedAmount: refundedAmount,
      balanceDue: balanceDue,
      status: status ?? this.status,
      paymentStatus: paymentStatus ?? this.paymentStatus,
      paymentMethod: paymentMethod,
      paymentMethodLabel: paymentMethodLabel,
      createdAt: createdAt,
      completedAt: completedAt,
      methods: methods ?? this.methods,
      items: items ?? this.items,
      attempts: attempts,
      events: events,
      channel: channel,
      tableLabel: tableLabel,
      customerName: customerName,
      customerPhone: customerPhone,
      notes: notes,
      byStaff: byStaff,
      createdByName: createdByName,
      fulfillmentStatus: fulfillmentStatus,
    );
  }

  /// Nama metode bayar yang layak-tampil (struk, WA, ringkasan) - jangan pernah
  /// mencetak kode mentah (mis. "custom_mu9mnso6"). Lihat [resolvePaymentMethodLabel].
  String get paymentMethodDisplay =>
      resolvePaymentMethodLabel(paymentMethod, paymentMethodLabel);
}

/// Resolusi kanonik kode metode bayar → label tampil. Metode custom tenant
/// (kode "custom_xxxx") memakai display_name dari backend ([label]); metode
/// standar dipetakan ke istilah umum. Dipakai bersama oleh detail, struk cetak,
/// dan teks WA agar konsisten.
String resolvePaymentMethodLabel(String code, [String label = '']) {
  final k = code.toLowerCase().trim();
  final l = label.trim();
  if (k.isEmpty) return l.isNotEmpty ? l : '-';
  if (k == 'cash') return 'Tunai';
  // Kode custom tenant → selalu pakai display_name bila ada (mis. "QRIS EDC").
  if (l.isNotEmpty && l.toLowerCase() != k) return l;
  if (k.contains('qris') || k.contains('qr')) return 'QRIS';
  if (k.contains('transfer') || k.contains('bank') || k.contains('va')) return 'Transfer bank';
  return code;
}

class PosOrderLine {
  final String name;
  final int quantity;
  final int unitPrice;
  final int subtotal;
  final String? category;
  final DateTime? createdAt;
  // Pilihan opsi menu (mis. "Cup") dari metadata.options.
  final List<String> options;
  // Baris DB di balik kartu ini (kartu bisa gabungan beberapa baris identik).
  final List<String> ids;
  final List<int> rowQtys; // qty per baris DB, sejajar [ids]
  final String fnbItemId;
  final List<String> choiceIds;

  const PosOrderLine({
    required this.name,
    required this.quantity,
    required this.unitPrice,
    required this.subtotal,
    this.category,
    this.createdAt,
    this.options = const [],
    this.ids = const [],
    this.rowQtys = const [],
    this.fnbItemId = '',
    this.choiceIds = const [],
  });

  /// Kunci identitas item untuk penggabungan (nama + opsi + harga satuan).
  String get mergeKey => '${name.toLowerCase()}|${options.join(',')}@$unitPrice';

  factory PosOrderLine.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    return PosOrderLine(
      name: '${j['item_name'] ?? j['name'] ?? ''}',
      quantity: money(j['quantity'] ?? 0),
      unitPrice: money(j['price_at_purchase'] ?? j['unit_price'] ?? j['price'] ?? 0),
      subtotal: money(j['subtotal'] ?? money(j['price_at_purchase'] ?? j['unit_price'] ?? j['price'] ?? 0) * money(j['quantity'] ?? 0)),
      category: '${j['category'] ?? ''}'.trim().isEmpty ? null : '${j['category']}',
      createdAt: DateTime.tryParse('${j['created_at'] ?? ''}')?.toLocal(),
      options: optionLabelsFromMetadata(j['metadata']),
      ids: '${j['id'] ?? ''}'.isEmpty ? const [] : ['${j['id']}'],
      rowQtys: '${j['id'] ?? ''}'.isEmpty ? const [] : [money(j['quantity'] ?? 0)],
      fnbItemId: '${j['fnb_item_id'] ?? ''}',
      choiceIds: choiceIdsFromMetadata(j['metadata']),
    );
  }
}
