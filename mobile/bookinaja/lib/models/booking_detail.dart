import 'booking_question.dart';
import 'menu_option.dart';
/// Bukti/percobaan pembayaran (manual verification).
class PaymentAttempt {
  final String id;
  final String methodLabel;
  final String methodCode;
  final int amount;
  final String status; // submitted | awaiting_verification | verified | rejected | ...
  final String paymentScope; // deposit | settlement
  final String referenceCode;
  final String proofUrl;
  final String payerNote;
  final String adminNote;
  final String createdAt;
  final String verifiedAt;
  final String rejectedAt;

  const PaymentAttempt({
    required this.id,
    required this.methodLabel,
    this.methodCode = '',
    required this.amount,
    required this.status,
    this.paymentScope = '',
    required this.referenceCode,
    required this.proofUrl,
    required this.payerNote,
    this.adminNote = '',
    this.createdAt = '',
    this.verifiedAt = '',
    this.rejectedAt = '',
  });

  bool get isPending => status == 'submitted' || status == 'awaiting_verification';

  /// QRIS Bookinaja: diverifikasi tim Bookinaja, bukan tenant. Verifikasi manual
  /// tenant tidak tersedia untuk attempt ini.
  bool get isBookinajaManaged => methodCode.toLowerCase() == 'bookinaja_qris_static';
  bool get hasProof => proofUrl.trim().isNotEmpty;
  bool get isVerified => status == 'verified' || status == 'paid';
  bool get isRejected => status == 'rejected' || status == 'denied' || status == 'failed';

  String get statusLabel => switch (status) {
        'verified' || 'paid' => 'Terverifikasi',
        'rejected' || 'denied' => 'Ditolak',
        'cancelled' || 'canceled' => 'Dibatalkan',
        'submitted' || 'awaiting_verification' => 'Menunggu verifikasi',
        'failed' => 'Gagal',
        'expired' => 'Kadaluarsa',
        _ => status.isEmpty ? '-' : status,
      };

  String get scopeLabel => switch (paymentScope) {
        'settlement' => 'Pelunasan',
        'deposit' => 'DP',
        _ => '',
      };

  // Waktu paling relevan untuk ditampilkan di riwayat.
  String get stampIso => verifiedAt.isNotEmpty ? verifiedAt : (rejectedAt.isNotEmpty ? rejectedAt : createdAt);

  factory PaymentAttempt.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    return PaymentAttempt(
      id: '${j['id'] ?? ''}',
      methodLabel: '${j['method_label'] ?? j['method_code'] ?? 'Pembayaran'}',
      methodCode: '${j['method_code'] ?? ''}',
      amount: money(j['amount']),
      status: '${j['status'] ?? ''}'.toLowerCase(),
      paymentScope: '${j['payment_scope'] ?? ''}'.toLowerCase(),
      referenceCode: '${j['reference_code'] ?? ''}',
      proofUrl: '${j['proof_url'] ?? ''}',
      payerNote: '${j['payer_note'] ?? ''}',
      adminNote: '${j['admin_note'] ?? ''}',
      createdAt: '${j['created_at'] ?? j['submitted_at'] ?? ''}',
      verifiedAt: '${j['verified_at'] ?? ''}',
      rejectedAt: '${j['rejected_at'] ?? ''}',
    );
  }
}

/// Metode pembayaran tenant yang bisa dipilih admin saat mencatat pembayaran.
class PaymentMethodOption {
  final String code;
  final String displayName;
  final String category;
  final String verificationType; // manual | auto
  final String channel; // 'online' | 'offline'
  final String provider;
  final bool isActive;
  final String instructions;
  // Detail dari metadata metode (untuk ditampilkan ke customer saat bayar):
  final String qrImageUrl; // QRIS statis - gambar QR untuk di-scan
  final String merchantName;
  final String bankName;
  final String accountNumber;
  final String accountName;

  const PaymentMethodOption({
    required this.code,
    required this.displayName,
    required this.category,
    required this.verificationType,
    this.channel = 'online',
    this.provider = '',
    required this.isActive,
    this.instructions = '',
    this.qrImageUrl = '',
    this.merchantName = '',
    this.bankName = '',
    this.accountNumber = '',
    this.accountName = '',
  });

  bool get isManual => verificationType == 'manual';

  /// QRIS Bookinaja platform-managed: diverifikasi tim Bookinaja, bukan tenant.
  bool get isBookinajaManaged =>
      provider == 'bookinaja_qris_static' || code == 'bookinaja_qris_static';
  // Bisa dibayar customer online dari HP (transfer/QRIS static/gateway). Offline
  // (cash, QRIS/Debit EDC) hanya diterima di lokasi. Default online utk baris lama.
  bool get isOnline => channel.toLowerCase() != 'offline';
  // "cash" dilayani lewat settle-cash / record-deposit khusus, bukan attempt manual.
  bool get isCash => code == 'cash' || category == 'cash';
  bool get isQris => category.contains('qris') || code.contains('qris');
  // Detail rekening transfer untuk ditampilkan (kosong bila tak ada).
  String get bankDetail =>
      [bankName, accountNumber, accountName].where((e) => e.trim().isNotEmpty).join(' · ');

  factory PaymentMethodOption.fromJson(Map<String, dynamic> j) {
    final meta = j['metadata'];
    final m = meta is Map ? Map<String, dynamic>.from(meta) : const <String, dynamic>{};
    return PaymentMethodOption(
      code: '${j['code'] ?? ''}'.toLowerCase(),
      displayName: '${j['display_name'] ?? j['code'] ?? 'Metode'}',
      category: '${j['category'] ?? ''}'.toLowerCase(),
      verificationType: '${j['verification_type'] ?? ''}'.toLowerCase(),
      channel: '${j['channel'] ?? ''}'.toLowerCase(),
      provider: '${j['provider'] ?? ''}'.toLowerCase(),
      isActive: j['is_active'] != false,
      instructions: '${j['instructions'] ?? ''}',
      qrImageUrl: '${m['qr_image_url'] ?? ''}',
      merchantName: '${m['merchant_name'] ?? ''}',
      bankName: '${m['bank_name'] ?? ''}',
      accountNumber: '${m['account_number'] ?? ''}',
      accountName: '${m['account_name'] ?? ''}',
    );
  }
}

/// Item pesanan F&B / add-on yang sudah dibeli.
/// Add-on/layanan resource sederhana (dari `resource_addons` pada detail) -
/// dipakai untuk pilihan tambah add-on saat sesi berjalan.
class ResourceAddonSimple {
  final String id;
  final String name;
  final int price;
  const ResourceAddonSimple({required this.id, required this.name, required this.price});

  factory ResourceAddonSimple.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    return ResourceAddonSimple(
      id: '${j['id'] ?? ''}',
      name: '${j['name'] ?? '-'}',
      price: money(j['price']),
    );
  }
}

/// Paket utama resource (dari `resource_extend_options`) - bisa dipakai utk
/// perpanjang sesi dgn paket lain (mis. sesi pagi + "Sesi 1 jam").
class ExtendPackage {
  final String id;
  final String name;
  final int price;
  final int unitDurationMin;
  final String priceUnit;
  // Aturan paket (kosong = bebas): jam "HH:MM" & hari ISO 1=Sen..7=Min.
  final String timeFrom;
  final String timeTo;
  final List<int> days;
  const ExtendPackage({
    required this.id,
    required this.name,
    required this.price,
    required this.unitDurationMin,
    this.priceUnit = '',
    this.timeFrom = '',
    this.timeTo = '',
    this.days = const [],
  });

  factory ExtendPackage.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    final dur = j['unit_duration'] is num ? (j['unit_duration'] as num).toInt() : 60;
    return ExtendPackage(
      id: '${j['id'] ?? ''}',
      name: '${j['name'] ?? '-'}',
      price: money(j['price']),
      unitDurationMin: dur > 0 ? dur : 60,
      priceUnit: '${j['price_unit'] ?? ''}',
      timeFrom: '${j['time_from'] ?? ''}',
      timeTo: '${j['time_to'] ?? ''}',
      days: (j['days'] is List) ? (j['days'] as List).whereType<num>().map((e) => e.toInt()).toList() : const [],
    );
  }
}

class OrderLine {
  final String name;
  final int quantity;
  final int subtotal;
  final String id;
  // Ditambah setelah sesi selesai.
  final bool postSession;
  // 'option' (booking_options) | 'order' (F&B) - utk endpoint kurangi item.
  final String kind;
  final String itemType;
  // Unit paket AWAL (tak bisa dikurangi; ganti lewat "Ganti paket").
  final int baseQuantity;
  final String resourceItemId;
  // Pilihan opsi menu (mis. "Cup") dari metadata.options baris order F&B.
  final List<String> options;
  const OrderLine({
    required this.name,
    required this.quantity,
    required this.subtotal,
    this.id = '',
    this.postSession = false,
    this.kind = 'option',
    this.itemType = '',
    this.baseQuantity = 0,
    this.resourceItemId = '',
    this.options = const [],
  });
  bool get isMainPackage => itemType == 'main_option' || itemType == 'console_option' || itemType == 'main';

  factory OrderLine.fnb(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    final qty = (j['quantity'] is num) ? (j['quantity'] as num).toInt() : 1;
    return OrderLine(
      name: '${j['item_name'] ?? '-'}',
      quantity: qty,
      subtotal: money(j['subtotal'] ?? (money(j['price_at_purchase']) * qty)),
      id: '${j['id'] ?? ''}',
      kind: 'order',
      options: optionLabelsFromMetadata(j['metadata']),
    );
  }
  factory OrderLine.option(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    final qty = (j['quantity'] is num) ? (j['quantity'] as num).toInt() : 1;
    // price_at_booking sudah TOTAL baris (unit × durasi) dari backend - jangan
    // dikali qty lagi. Fallback ke unit_price × qty kalau tak ada.
    final subtotal = j['price_at_booking'] != null ? money(j['price_at_booking']) : money(j['unit_price']) * qty;
    return OrderLine(
      name: '${j['item_name'] ?? '-'}',
      quantity: qty,
      subtotal: subtotal,
      id: '${j['id'] ?? ''}',
      postSession: j['post_session'] == true,
      itemType: '${j['item_type'] ?? ''}',
      baseQuantity: (j['base_quantity'] is num) ? (j['base_quantity'] as num).toInt() : 0,
      resourceItemId: '${j['resource_item_id'] ?? ''}',
    );
  }
}

/// Satu entri timeline audit.
class TimelineEvent {
  final String title;
  final String description;
  final String actorType;
  final String actorName;
  final String createdAt;
  const TimelineEvent({required this.title, required this.description, required this.actorType, required this.actorName, required this.createdAt});

  factory TimelineEvent.fromJson(Map<String, dynamic> j) => TimelineEvent(
        title: '${j['title'] ?? j['event_type'] ?? 'Aktivitas'}',
        description: '${j['description'] ?? ''}',
        actorType: '${j['actor_type'] ?? 'system'}',
        actorName: '${j['actor_name'] ?? ''}',
        createdAt: '${j['created_at'] ?? ''}',
      );
}

/// Detail booking lengkap (GET /bookings/:id) + turunan state (mengikuti web admin).
class BookingDetail {
  final String id;
  final String resourceId;
  final String customerId;
  final String statusRaw; // pending | confirmed | active | completed | cancelled
  final String paymentStatus; // unpaid | awaiting_verification | partial_paid | paid | settled | ...
  final String customerName;
  final String customerPhone;
  final String resourceName;
  final String tenantSlug; // untuk "Booking lagi" balik ke tenant landing
  final String tenantGooglePlaceId; // profil Google Bisnis tenant → tombol ulas di Google
  final String tenantId; // untuk ambil kartu loyalti tenant (strip progres)
  final String tenantName;
  final String startTime;
  final String endTime;
  final int grandTotal;
  final int paidAmount;
  final int balanceDue;
  final int depositAmount;
  // Tukar poin loyalti (Fase 1b): poin dikunci saat booking, ditarik dari saldo
  // hanya saat completed+lunas. redeemedAt terisi = sudah ditarik.
  final int loyaltyPointsUsed;
  final int loyaltyRewardValue; // potongan tebus hadiah stempel
  final bool loyaltyPointsRedeemed;
  final int ruleDiscount; // delta aturan harga fleksibel (negatif = turun)
  final String ruleNames; // nama aturan terpakai (gabung), untuk baris nota
  final int discountAmount; // potongan promo/reward/poin (positif = nilai diskon)
  final String promoCode; // kode promo terpakai (kosong = tanpa promo)
  final String promoName; // nama promo dari snapshot (kosong → pakai kode)
  final int unitPrice; // harga per unit paket utama (untuk hitung perpanjangan)
  final int unitDurationMin; // menit per unit
  final bool depositOverrideActive;
  final String depositOverrideReason;
  final String depositOverrideBy;
  final String cancellationReason;
  final String paymentMode; // partial | none | full
  final bool enableFnb;
  final bool enableAddons;
  final String internalNote;
  final String customerNote; // pesan/request khusus dari customer saat booking
  // Jawaban pertanyaan booking kustom (snapshot label + jawaban).
  final List<FormAnswer> formAnswers;
  final int rescheduleCount;
  final bool needsRefund; // kalah balapan slot → perlu refund manual
  final String needsRefundReason;
  // Aksi sah dari server (allowed_actions) - sumber tunggal gating web+mobile.
  // Null = server lama → fallback ke aturan lokal di bawah.
  final Map<String, bool>? allowed;
  // Link login-otomatis ke detail booking (sama dgn link WA konfirmasi).
  final String customerLink;
  final DateTime? holdUntil; // batas waktu hold slot (pending belum bayar)
  // Add-on/layanan resource yang bisa ditambahkan saat sesi (id, nama, harga).
  final List<ResourceAddonSimple> resourceAddons;
  final List<ExtendPackage> extendPackages;
  final String currentExtendItemId;
  // Gating pembatalan oleh customer (khusus endpoint /user/me/bookings/:id) -
  // dihitung backend dari kebijakan tenant (enabled + status + cutoff). Berbeda
  // dari [canCancel] yang gating sisi admin.
  final bool canCustomerCancel;
  // Gating "Ubah jadwal" oleh customer - dihitung backend (self-service tenant
  // aktif + status pending/confirmed + belum lewat cutoff). Bila false, tombol
  // disembunyikan (dulu tetap muncul lalu gagal saat ditekan).
  final bool canCustomerReschedule;
  final bool cancelRequireReason;
  final bool cancelCutoffPassed; // batal mandiri aktif tapi lewat batas jam
  final int cancelCutoffHours;
  final String tenantWhatsapp;
  final List<PaymentAttempt> attempts;
  final List<OrderLine> orders;
  final List<OrderLine> options;

  /// Rincian berurutan seperti struk: paket utama → add-on → F&B → biaya lain
  /// → tambahan setelah sesi (urutan dalam kelompok = urutan backend/ditambah).
  List<OrderLine> get orderedLines {
    final pre = options.where((o) => !o.postSession).toList();
    final custom = pre.where((o) => o.itemType == 'custom').toList();
    return [
      ...pre.where((o) => o.itemType != 'custom'),
      ...orders,
      ...custom,
      ...options.where((o) => o.postSession),
    ];
  }
  final List<TimelineEvent> events;
  final List<PaymentMethodOption> paymentMethods;

  const BookingDetail({
    required this.id,
    this.resourceId = '',
    this.customerId = '',
    required this.statusRaw,
    required this.paymentStatus,
    required this.customerName,
    required this.customerPhone,
    required this.resourceName,
    this.tenantSlug = '',
    this.tenantGooglePlaceId = '',
    this.tenantId = '',
    this.tenantName = '',
    required this.startTime,
    required this.endTime,
    required this.grandTotal,
    required this.paidAmount,
    required this.balanceDue,
    required this.depositAmount,
    this.loyaltyPointsUsed = 0,
    this.loyaltyRewardValue = 0,
    this.loyaltyPointsRedeemed = false,
    this.ruleDiscount = 0,
    this.ruleNames = '',
    this.discountAmount = 0,
    this.promoCode = '',
    this.promoName = '',
    this.unitPrice = 0,
    this.unitDurationMin = 60,
    required this.depositOverrideActive,
    this.depositOverrideReason = '',
    this.depositOverrideBy = '',
    this.cancellationReason = '',
    this.paymentMode = 'partial',
    this.enableFnb = true,
    this.enableAddons = true,
    this.internalNote = '',
    this.customerNote = '',
    this.formAnswers = const [],
    this.rescheduleCount = 0,
    this.needsRefund = false,
    this.needsRefundReason = '',
    this.allowed,
    this.customerLink = '',
    this.holdUntil,
    this.resourceAddons = const [],
    this.extendPackages = const [],
    this.currentExtendItemId = '',
    this.canCustomerCancel = false,
    this.canCustomerReschedule = false,
    this.cancelRequireReason = false,
    this.cancelCutoffPassed = false,
    this.cancelCutoffHours = 0,
    this.tenantWhatsapp = '',
    this.attempts = const [],
    this.orders = const [],
    this.options = const [],
    this.events = const [],
    this.paymentMethods = const [],
  });

  // --- turunan status ---
  bool get isActive => statusRaw == 'active' || statusRaw == 'ongoing';
  bool get isFinal => statusRaw == 'completed' || statusRaw == 'cancelled';
  bool get hasPaidDp => paymentStatus == 'partial_paid' || paymentStatus == 'paid' || paymentStatus == 'settled' || depositAmount == 0;
  // Tertutup penuh (mis. tebus hadiah/BOGO → total 0, atau dibayar ≥ total) = lunas,
  // walau balance_due kolom belum ikut nol - cegah chip "Menunggu pelunasan" + Sisa Rp0.
  bool get isPaymentSettled =>
      paymentStatus == 'settled' ||
      ((paymentStatus == 'paid' || paymentStatus == 'partial_paid') &&
          (balanceDue == 0 || grandTotal - paidAmount <= 0));
  bool get hasPendingVerification => attempts.any((a) => a.isPending);
  bool get hasBalance => balanceDue > 0;

  // --- tukar poin loyalti ---
  bool get isCancelledStatus =>
      statusRaw == 'cancelled' || statusRaw == 'canceled' || statusRaw == 'no_show' || statusRaw == 'expired';
  // Poin masih "dikunci": sudah dipakai jadi diskon tapi belum ditarik dari saldo
  // (penarikan terjadi saat sesi selesai + lunas). Tak berlaku bila booking batal.
  bool get hasPointsLocked => loyaltyPointsUsed > 0 && !loyaltyPointsRedeemed && !isCancelledStatus;
  // Poin sudah benar-benar ditarik dari saldo.
  bool get hasPointsRedeemed => loyaltyPointsUsed > 0 && loyaltyPointsRedeemed;

  List<PaymentAttempt> get pendingAttempts => attempts.where((a) => a.isPending).toList();
  // Riwayat pembayaran (sudah diverifikasi/ditolak) - terbaru dulu.
  List<PaymentAttempt> get historyAttempts {
    final list = attempts.where((a) => !a.isPending).toList();
    list.sort((a, b) => b.stampIso.compareTo(a.stampIso));
    return list;
  }

  // --- gating aksi: dari server (allowed_actions); fallback aturan lokal yang
  // selaras backend bila server belum mengirimnya. ---
  bool _a(String k, bool fallback) => allowed?[k] ?? fallback;
  bool get _notStarted => statusRaw == 'pending' || statusRaw == 'confirmed';
  bool get _hasBalanceDue => balanceDue > 0 && !isPaymentSettled && !hasPendingVerification && paymentStatus != 'awaiting_verification';
  bool get _needDeposit => _notStarted && depositAmount > 0 && !hasPaidDp && !hasPendingVerification && !depositOverrideActive;
  bool get canConfirm => _a('confirm', statusRaw == 'pending' && paymentStatus != 'awaiting_verification');
  bool get canStart => _a('start', _notStarted && (hasPaidDp || depositOverrideActive));
  bool get canComplete => _a('complete', isActive);
  // Pelunasan hanya setelah sesi selesai (aturan backend). Saat sesi aktif dan
  // masih ada sisa → "Akhiri & Lunasi" (canCompleteAndSettle).
  bool get canSettle => _a('settle', statusRaw == 'completed' && _hasBalanceDue);
  bool get canCompleteAndSettle => _a('complete_and_settle', isActive && _hasBalanceDue);
  bool get canCancel => _a('cancel', _notStarted);
  bool get canRecordDeposit => _a('record_deposit', _needDeposit);
  bool get canOverrideDeposit => _a('override_deposit', _needDeposit);
  bool get canExtend => _a('extend', isActive);
  // Rincian bisa ditambah/dikurangi: sesi berjalan/selesai & belum lunas.
  bool get canEditItems => _a('edit_items', false);
  bool get canSendReceipt => _a('send_receipt', isPaymentSettled);
  // Kirim nota lewat server (WABA tenant / nomor Bookinaja). False bila tenant
  // mematikan WA otomatis & belum punya WABA → kirim dari WA sendiri.
  bool get canSendReceiptServer => _a('send_receipt_server', isPaymentSettled);
  // Reschedule hanya untuk booking yang belum berjalan.
  bool get canReschedule => _a('reschedule', _notStarted);
  // No-show: hanya CONFIRMED yang jam mulainya sudah lewat & belum dimulai.
  bool get canMarkNoShow {
    final start = startLocal;
    return _a('no_show', statusRaw == 'confirmed' && start != null && start.isBefore(DateTime.now()));
  }

  // Metode manual (transfer/e-wallet dgn verifikasi manual) yang tersedia utk
  // dicatatkan admin atas nama customer → menghasilkan attempt awaiting_verification.
  List<PaymentMethodOption> get manualMethods =>
      paymentMethods.where((m) => m.isActive && m.isManual && !m.isCash).toList();

  // Catat DP non-tunai: sama gating dgn cash DP, tapi butuh metode manual tersedia.
  bool get canManualDeposit => canRecordDeposit && manualMethods.isNotEmpty;
  // Catat pelunasan non-tunai: sama gating dgn cash settle.
  bool get canManualSettlement => canSettle && manualMethods.isNotEmpty;

  // --- label meta (mengikuti web) ---
  String get sessionLabel => switch (statusRaw) {
        'active' || 'ongoing' => 'Sedang berjalan',
        'completed' => 'Selesai',
        'confirmed' => 'Siap mulai',
        'cancelled' => 'Dibatalkan',
        'no_show' => 'Tidak hadir',
        _ => 'Menunggu',
      };

  // Mode pembayaran (mengikuti web): full = bayar penuh di awal.
  bool get isFullMode => paymentMode == 'full';
  bool get isNoneMode => paymentMode == 'none';

  // Istilah tahap bayar di muka menyesuaikan mode (web: "Bayar Penuh" vs "DP").
  String get depositTerm => isFullMode ? 'Pembayaran' : 'DP';
  String get depositActionLabel => isFullMode ? 'Bayar Penuh' : 'Bayar DP';

  String get paymentLabel {
    if (isPaymentSettled) return 'Lunas';
    if (paymentStatus == 'partial_paid' || paymentStatus == 'paid') {
      if (isFullMode) return 'Pembayaran masuk';
      // Masih ada sisa → tekankan kewajiban pelunasan (lebih jelas dari "DP masuk").
      return balanceDue > 0 ? 'Menunggu pelunasan' : 'DP masuk';
    }
    if (paymentStatus == 'awaiting_verification') return 'Menunggu verifikasi';
    if (paymentStatus == 'expired') return 'Kadaluarsa';
    if (paymentStatus == 'refunded') return 'Dana dikembalikan';
    if (paymentStatus == 'failed' || paymentStatus == 'denied') return 'Gagal';
    // A2: mode none = kebijakan tanpa DP, tapi tagihan penuh masih terutang →
    // "Bayar di tempat" lebih jelas dari "Tanpa DP" (yang terkesan tak ada tagihan).
    if (isNoneMode) return 'Bayar di tempat';
    // Override admin: DP dilewati, tagihan dibayar di lokasi (paritas web).
    if (depositOverrideActive) return 'Bayar di tempat';
    return 'Menunggu pembayaran';
  }

  factory BookingDetail.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    final total = money(j['grand_total']);
    final paid = money(j['paid_amount']);
    List asList(dynamic v) => v is List ? v : const [];
    final rawAttempts = asList(j['payment_attempts']);
    return BookingDetail(
      id: '${j['id'] ?? ''}',
      resourceId: '${j['resource_id'] ?? ''}',
      customerId: '${j['customer_id'] ?? ''}',
      statusRaw: '${j['status'] ?? ''}'.toLowerCase(),
      paymentStatus: '${j['payment_status'] ?? ''}'.toLowerCase(),
      customerName: '${j['customer_name'] ?? 'Tanpa nama'}',
      customerPhone: '${j['customer_phone'] ?? ''}',
      resourceName: '${j['resource_name'] ?? '-'}',
      tenantSlug: '${j['tenant_slug'] ?? ''}',
      tenantGooglePlaceId: '${j['tenant_google_place_id'] ?? ''}',
      tenantId: '${j['tenant_id'] ?? ''}',
      tenantName: '${j['tenant_name'] ?? ''}',
      startTime: '${j['start_time'] ?? ''}',
      endTime: '${j['end_time'] ?? ''}',
      grandTotal: total,
      paidAmount: paid,
      balanceDue: j['balance_due'] != null ? money(j['balance_due']) : (total - paid).clamp(0, total),
      depositAmount: money(j['deposit_amount']),
      loyaltyPointsUsed: money(j['loyalty_points_used']),
      loyaltyRewardValue: money(j['loyalty_reward_value']),
      loyaltyPointsRedeemed: j['loyalty_points_redeemed_at'] != null &&
          '${j['loyalty_points_redeemed_at']}'.isNotEmpty,
      ruleDiscount: money(j['pricing_rule_discount']),
      discountAmount: money(j['discount_amount']),
      promoCode: '${j['promo_code'] ?? ''}'.trim(),
      promoName: (j['promo_snapshot'] is Map) ? '${(j['promo_snapshot'] as Map)['name'] ?? ''}'.trim() : '',
      ruleNames: (j['pricing_rule_snapshot'] is List)
          ? (j['pricing_rule_snapshot'] as List)
              .whereType<Map>()
              .map((e) => '${e['name'] ?? ''}')
              .where((s) => s.isNotEmpty)
              .join(' • ')
          : '',
      unitPrice: money(j['unit_price']),
      unitDurationMin: (j['unit_duration'] is num) ? (j['unit_duration'] as num).toInt() : 60,
      depositOverrideActive: j['deposit_override_active'] == true,
      depositOverrideReason: '${j['deposit_override_reason'] ?? ''}',
      depositOverrideBy: '${j['deposit_override_by'] ?? ''}',
      cancellationReason: '${j['cancellation_reason'] ?? ''}',
      paymentMode: '${j['payment_mode'] ?? 'partial'}'.toLowerCase(),
      enableFnb: (j['controller_features'] is Map)
          ? (j['controller_features'] as Map)['enable_fnb'] != false
          : true,
      enableAddons: (j['controller_features'] is Map)
          ? (j['controller_features'] as Map)['enable_addons'] != false
          : true,
      internalNote: '${j['internal_note'] ?? ''}',
      customerNote: '${j['customer_note'] ?? ''}'.trim(),
      formAnswers: FormAnswer.listFrom(j['form_answers']),
      rescheduleCount: (j['reschedule_count'] is num) ? (j['reschedule_count'] as num).toInt() : 0,
      needsRefund: j['needs_refund'] == true,
      needsRefundReason: '${j['needs_refund_reason'] ?? ''}',
      customerLink: '${j['customer_link'] ?? ''}',
      allowed: j['allowed_actions'] is Map
          ? (j['allowed_actions'] as Map).map((k, v) => MapEntry('$k', v == true))
          : null,
      holdUntil: j['hold_until'] != null ? DateTime.tryParse('${j['hold_until']}')?.toLocal() : null,
      resourceAddons: asList(j['resource_addons'])
          .whereType<Map>()
          .map((e) => ResourceAddonSimple.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      currentExtendItemId: '${j['current_extend_item_id'] ?? ''}',
      extendPackages: asList(j['resource_extend_options'])
          .whereType<Map>()
          .map((e) => ExtendPackage.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      canCustomerCancel: j['can_customer_cancel'] == true,
      canCustomerReschedule: j['can_customer_reschedule'] == true,
      cancelRequireReason: j['cancel_require_reason'] == true,
      cancelCutoffPassed: j['cancel_cutoff_passed'] == true,
      cancelCutoffHours: j['cancel_cutoff_hours'] is num ? (j['cancel_cutoff_hours'] as num).round() : 0,
      tenantWhatsapp: '${j['tenant_whatsapp'] ?? ''}',
      attempts: rawAttempts.whereType<Map>().map((e) => PaymentAttempt.fromJson(Map<String, dynamic>.from(e))).toList(),
      orders: asList(j['orders']).whereType<Map>().map((e) => OrderLine.fnb(Map<String, dynamic>.from(e))).toList(),
      options: asList(j['options']).whereType<Map>().map((e) => OrderLine.option(Map<String, dynamic>.from(e))).toList(),
      events: asList(j['events']).whereType<Map>().map((e) => TimelineEvent.fromJson(Map<String, dynamic>.from(e))).toList(),
      paymentMethods: asList(j['payment_methods']).whereType<Map>().map((e) => PaymentMethodOption.fromJson(Map<String, dynamic>.from(e))).toList(),
    );
  }

  // --- format jadwal (dipakai di hero) ---
  static const _dow = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  static const _mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  String get dateLabel {
    final d = DateTime.tryParse(startTime)?.toLocal();
    if (d == null) return '-';
    return '${_dow[d.weekday - 1]}, ${d.day} ${_mon[d.month - 1]} ${d.year}';
  }

  String get timeRangeLabel {
    final s = DateTime.tryParse(startTime)?.toLocal();
    if (s == null) return '-';
    final e = DateTime.tryParse(endTime)?.toLocal();
    String hm(DateTime t) => '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
    if (e == null) return hm(s);
    // Sewa lintas hari (harian/bulanan/tahunan): sertakan tanggal selesai,
    // jangan "14:00 – 14:00". Selaras bookingEndLabel di web.
    final sameDay = s.year == e.year && s.month == e.month && s.day == e.day;
    return sameDay ? '${hm(s)} – ${hm(e)}' : '${hm(s)} – ${hm(e)}, ${e.day} ${_mon[e.month - 1]}';
  }

  bool get hasSchedule => DateTime.tryParse(startTime) != null;

  // Untuk perpanjangan sesi.
  String get unitLabel => unitDurationMin == 60 ? 'jam' : 'sesi';
  DateTime? get startLocal => DateTime.tryParse(startTime)?.toLocal();
  DateTime? get endLocal => DateTime.tryParse(endTime)?.toLocal();
  int? get endMinutes {
    final e = endLocal;
    return e == null ? null : e.hour * 60 + e.minute;
  }

  /// Sisa menit sesi (dari end_time). null kalau tak ada / sudah lewat.
  int? get remainingMinutes {
    final end = DateTime.tryParse(endTime);
    if (end == null) return null;
    final diff = end.difference(DateTime.now()).inMinutes;
    return diff > 0 ? diff : 0;
  }
}
