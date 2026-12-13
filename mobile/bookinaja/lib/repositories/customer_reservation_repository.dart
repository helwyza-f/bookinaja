import '../models/booking_question.dart';
import '../api/api_client.dart';
import '../models/bogo_promo.dart';
import '../models/catalog.dart';
import '../models/pricing_preview.dart';

/// Hasil pembuatan booking oleh customer.
class CreatedBooking {
  final String id;
  final String code;
  final String accessToken;
  const CreatedBooking({required this.id, this.code = '', this.accessToken = ''});
}

/// Hitungan server-authoritative untuk sebuah pilihan (sebelum booking dibuat):
/// total, diskon, DP, dan "bayar sekarang". Menggantikan estimasi client.
class BookingPreview {
  final int grandTotal;
  final int originalGrandTotal;
  final int discountAmount;
  final int depositAmount;
  final int balanceDue;
  final int amountDueNow;
  final String paymentMode; // none | partial | full
  final String timezone;
  // Aturan harga fleksibel (happy hour/peak). ruleDiscount negatif = harga turun.
  final int baseSubtotal;
  final int ruleDiscount;
  final List<AppliedPricingRule> appliedRules;
  // Promo BOGO (beli 1 gratis 1): lapangan ini gratis karena melengkapi pasangan
  // di jam sama milik customer yang sama.
  final bool bogoFree;
  // Lapangan ini bayar, tapi 1 booking identik berikutnya GRATIS (nudge).
  final bool bogoNextFree;
  final String bogoPromoName;
  // Rentang jadwal (sepanjang durasi, termasuk lintas hari) bebas bentrok.
  // null = server tak mengirim (preview tanpa jam / server lama).
  final bool? rangeAvailable;

  const BookingPreview({
    this.grandTotal = 0,
    this.originalGrandTotal = 0,
    this.discountAmount = 0,
    this.depositAmount = 0,
    this.balanceDue = 0,
    this.amountDueNow = 0,
    this.paymentMode = '',
    this.timezone = '',
    this.baseSubtotal = 0,
    this.ruleDiscount = 0,
    this.appliedRules = const [],
    this.bogoFree = false,
    this.bogoNextFree = false,
    this.bogoPromoName = '',
    this.rangeAvailable,
  });

  /// Server menyatakan rentang terpilih bentrok dengan booking lain.
  bool get rangeConflict => rangeAvailable == false;

  /// Perlu bayar DP di muka (bukan lunas & bukan bayar-di-tempat)?
  bool get hasDeposit => depositAmount > 0 && depositAmount < grandTotal;

  /// Ada efek aturan harga yang berlaku pada pilihan ini?
  bool get hasRuleEffect => ruleDiscount != 0 && appliedRules.isNotEmpty;

  static int _money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;

  factory BookingPreview.fromJson(Map<String, dynamic> j) => BookingPreview(
        grandTotal: _money(j['grand_total']),
        originalGrandTotal: _money(j['original_grand_total']),
        discountAmount: _money(j['discount_amount']),
        depositAmount: _money(j['deposit_amount']),
        balanceDue: _money(j['balance_due']),
        amountDueNow: _money(j['amount_due_now']),
        paymentMode: '${j['payment_mode'] ?? ''}',
        timezone: '${j['timezone'] ?? ''}',
        baseSubtotal: _money(j['base_subtotal']),
        ruleDiscount: _money(j['pricing_rule_discount']),
        appliedRules: AppliedPricingRule.listFrom(j['applied_pricing_rules']),
        bogoFree: j['bogo_free'] == true,
        bogoNextFree: j['bogo_next_free'] == true,
        bogoPromoName: '${j['bogo_promo_name'] ?? ''}',
        rangeAvailable: j['range_available'] is bool ? j['range_available'] as bool : null,
      );
}

/// Format waktu sebagai wall-clock lokal tanpa suffix zona ("YYYY-MM-DDTHH:mm:ss").
/// Backend menafsirkannya di timezone tenant (ParseInLocation), jadi jam yang
/// dipilih customer = jam tenant - tanpa perlu database tz di sisi mobile.
String _isoWallClock(DateTime d) {
  String two(int n) => n.toString().padLeft(2, '0');
  return '${d.year.toString().padLeft(4, '0')}-${two(d.month)}-${two(d.day)}'
      'T${two(d.hour)}:${two(d.minute)}:${two(d.second)}';
}

/// Reservasi sisi customer lewat endpoint publik. Customer app selalu dalam
/// keadaan login saat booking, jadi tak perlu alur guest→exchange - booking
/// dibuat langsung atas nama/nomor customer & auto-terhubung ke akunnya.
class CustomerReservationRepository {
  CustomerReservationRepository(this._api);
  final ApiClient _api;

  static List _asList(dynamic v) => v is List ? v : const [];

  /// GET /guest/availability/:resource_id?date=YYYY-MM-DD → busy slots.
  Future<
    ({
      List<BusySlot> busy,
      int intervalMin,
      String openTime,
      String closeTime,
      bool is24h,
      bool isClosed,
    })
  >
  availability(String resourceId, DateTime date) async {
    final d = '${date.year.toString().padLeft(4, '0')}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';
    final res = await _api.get('/guest/availability/$resourceId?date=$d');
    final map = res is Map ? res : const {};
    final slots = _asList(map['busy_slots']);
    final busy = slots.whereType<Map>().map((e) => BusySlot.fromJson(Map<String, dynamic>.from(e))).toList();
    // 0 = Auto (step ikut durasi paket di sisi engine); jangan dikoersi ke 30.
    final interval = (map['slot_interval_minutes'] is num) ? (map['slot_interval_minutes'] as num).toInt() : 0;
    // Window operasional per-tanggal (jadwal per-hari + hari libur). Kosong =
    // fallback ke jam global tenant di sisi controller.
    final openTime = (map['open_time'] is String) ? map['open_time'] as String : '';
    final closeTime = (map['close_time'] is String) ? map['close_time'] as String : '';
    final is24h = map['is_24h'] == true;
    final isClosed = map['is_closed'] == true;
    return (
      busy: busy,
      intervalMin: interval < 0 ? 0 : interval,
      openTime: openTime,
      closeTime: closeTime,
      is24h: is24h,
      isClosed: isClosed,
    );
  }

  /// POST /public/promos/preview - validasi kode promo untuk booking.
  Future<({bool valid, int discount, int finalAmount, String label, String message})> promoPreview({
    required String code,
    required String tenantId,
    required String resourceId,
    required DateTime startLocal,
    required int subtotal,
  }) async {
    final iso = startLocal.toUtc().toIso8601String();
    final res = await _api.post('/public/promos/preview', body: {
      'code': code,
      if (tenantId.isNotEmpty) 'tenant_id': tenantId,
      'resource_id': resourceId,
      'start_time': iso,
      'end_time': iso,
      'subtotal': subtotal,
    });
    final m = res is Map ? res : const {};
    final valid = m['valid'] == true;
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    return (
      valid: valid,
      discount: money(m['discount_amount']),
      finalAmount: valid ? money(m['final_amount']) : subtotal,
      label: '${m['label'] ?? m['code'] ?? code}',
      message: '${m['message'] ?? ''}',
    );
  }

  /// GET /public/promos/active - daftar promo aktif tenant (opsional resource).
  /// Dipakai untuk "lihat promo tersedia" agar customer tinggal pilih kodenya.
  Future<List<({String code, String name, String description, String label})>> activePromos({
    required String tenantId,
    String resourceId = '',
  }) async {
    if (tenantId.isEmpty) return const [];
    final q = StringBuffer('/public/promos/active?tenant_id=$tenantId');
    if (resourceId.isNotEmpty) q.write('&resource_id=$resourceId');
    final res = await _api.get(q.toString());
    final items = (res is Map) ? _asList(res['items']) : const [];
    return items.whereType<Map>().map((e) {
      final m = Map<String, dynamic>.from(e);
      return (
        code: '${m['code'] ?? ''}',
        name: '${m['name'] ?? ''}',
        description: '${m['description'] ?? ''}',
        label: '${m['label'] ?? ''}',
      );
    }).toList();
  }

  /// GET /public/bogo-promos?tenant_id= - label promo BOGO aktif tenant (badge).
  /// Best-effort; kembalikan kosong bila gagal.
  Future<List<String>> activeBogoLabels(String tenantId) async {
    try {
      final res = await _api.get('/public/bogo-promos?tenant_id=$tenantId');
      final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
      return items.whereType<Map>().map((e) {
        final b = (e['buy_qty'] as num?)?.toInt() ?? 1;
        final g = (e['get_qty'] as num?)?.toInt() ?? 1;
        return (b == 1 && g == 1)
            ? 'Beli 1 gratis 1 di jam sama'
            : 'Beli $b gratis $g di jam sama';
      }).toList();
    } catch (_) {
      return const [];
    }
  }

  /// GET /public/bogo-promos?tenant_id= - promo BOGO aktif lengkap (nama + window)
  /// untuk explainer. Best-effort; kembalikan kosong bila gagal.
  Future<List<BogoPromo>> activeBogoPromos(String tenantId) async {
    try {
      final res = await _api.get('/public/bogo-promos?tenant_id=$tenantId');
      final items = (res is Map && res['items'] is List) ? res['items'] as List : const [];
      return items
          .whereType<Map>()
          .map((e) => BogoPromo.fromJson(Map<String, dynamic>.from(e)))
          .toList();
    } catch (_) {
      return const [];
    }
  }

  /// POST /public/bookings/preview - total + DP server-authoritative untuk
  /// pilihan saat ini (tanpa membuat booking).
  Future<BookingPreview> preview({
    required String resourceId,
    required List<String> itemIds,
    required DateTime startLocal,
    required int durationUnits,
    String promoCode = '',
    String customerPhone = '',
    int loyaltyPoints = 0,
    bool loyaltyReward = false,
  }) async {
    final res = await _api.post('/public/bookings/preview', body: {
      'resource_id': resourceId,
      'item_ids': itemIds,
      'start_time': _isoWallClock(startLocal),
      'duration': durationUnits,
      'promo_code': promoCode,
      if (loyaltyPoints > 0) 'loyalty_points': loyaltyPoints,
      if (loyaltyReward) 'loyalty_reward': true,
      // Nomor HP customer login → resolve harga member & pasangan BOGO di preview.
      if (customerPhone.trim().isNotEmpty) 'customer_phone': customerPhone.trim(),
    });
    return BookingPreview.fromJson(Map<String, dynamic>.from(res as Map));
  }

  /// Saldo poin customer login di tenant (untuk tukar poin saat booking, Fase 1b).
  /// available=false bila belum login / program bukan poin / belum ada saldo.
  Future<({bool available, int balance, int rpPerPoint, int minRedeemPoints, bool rewardReady, int rewardValue, String rewardLabel})> pointsAtTenant(
      String tenantId) async {
    const empty = (available: false, balance: 0, rpPerPoint: 0, minRedeemPoints: 0, rewardReady: false, rewardValue: 0, rewardLabel: '');
    try {
      final res = await _api.get(
          '/user/me/loyalty/card?tenant_id=${Uri.encodeQueryComponent(tenantId)}');
      if (res is! Map) return empty;
      final kind = '${res['kind'] ?? ''}';
      final bal = (res['points_balance'] as num?)?.round() ?? 0;
      final rpp = (res['rp_per_point'] as num?)?.round() ?? 0;
      final min = (res['min_redeem_points'] as num?)?.round() ?? 0;
      // available hanya bila saldo sudah memenuhi ambang tukar minimum (0 = bebas).
      final meetsMin = min > 0 ? bal >= min : bal > 0;
      // Hadiah stempel siap ditebus bila kartu penuh & nilai hadiah diset.
      final rv = (res['reward_value'] as num?)?.round() ?? 0;
      final rewardReady = kind == 'stamp' && res['reward_ready'] == true && rv > 0;
      return (
        available: kind == 'points' && rpp > 0 && meetsMin,
        balance: bal,
        rpPerPoint: rpp,
        minRedeemPoints: min,
        rewardReady: rewardReady,
        rewardValue: rv,
        rewardLabel: '${res['reward_label'] ?? 'Hadiah'}',
      );
    } catch (_) {
      return empty;
    }
  }

  /// GET /public/booking-questions?resource_id= - pertanyaan booking tenant
  /// yang berlaku utk resource ini. Gagal → null (jangan tegakkan wajib).
  Future<List<BookingQuestion>?> fetchBookingQuestions(String resourceId) async {
    try {
      final res = await _api.get('/public/booking-questions?resource_id=${Uri.encodeQueryComponent(resourceId)}');
      final list = res is Map && res['questions'] is List ? res['questions'] as List : const [];
      return list.whereType<Map>().map(BookingQuestion.fromJson).toList();
    } catch (_) {
      return null;
    }
  }

  /// POST `/public/bookings?slug=<tenantSlug>` - buat booking. Tenant di-resolve
  /// dari query slug (TenantIdentifier). Status default backend: pending.
  Future<CreatedBooking> createBooking({
    required String tenantSlug,
    required String resourceId,
    required String customerName,
    required String customerPhone,
    required List<String> itemIds,
    required DateTime startLocal,
    required int durationUnits,
    String promoCode = '',
    int loyaltyPoints = 0,
    bool loyaltyReward = false,
    List<Map<String, dynamic>>? formAnswers,
    String customerNote = '',
  }) async {
    final res = await _api.post('/public/bookings?slug=${Uri.encodeQueryComponent(tenantSlug)}', body: {
      'resource_id': resourceId,
      'customer_name': customerName.trim(),
      'customer_phone': customerPhone.trim(),
      'item_ids': itemIds,
      'start_time': _isoWallClock(startLocal),
      'duration': durationUnits,
      'booking_mode': 'scheduled',
      'promo_code': promoCode,
      if (loyaltyPoints > 0) 'loyalty_points': loyaltyPoints,
      if (loyaltyReward) 'loyalty_reward': true,
      'form_answers': ?formAnswers,
      if (customerNote.trim().isNotEmpty) 'customer_note': customerNote.trim(),
    });
    final map = res is Map ? res : const {};
    final booking = map['booking'] is Map ? map['booking'] as Map : const {};
    final id = '${map['booking_id'] ?? booking['id'] ?? ''}';
    final code = '${booking['booking_code'] ?? booking['code'] ?? ''}';
    final token = '${booking['access_token'] ?? map['access_token'] ?? ''}';
    return CreatedBooking(id: id, code: code, accessToken: token);
  }
}
