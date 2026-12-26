import '../ui/sound.dart';
import '../models/booking_question.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../data/sample_data.dart';
import '../models/booking.dart';
import '../models/booking_detail.dart';
import 'customer_reservation_repository.dart' show BookingPreview;
import '../models/pos_promo_option.dart';
import '../utils/biz_time.dart';

/// Akses data booking. Endpoint admin: GET /bookings (bearer + permission).
class BookingRepository {
  BookingRepository(this._api);
  final ApiClient _api;

  /// Total server-authoritative (aturan harga fleksibel + DP) untuk sebuah pilihan,
  /// sebelum booking dibuat. Wall-clock naif → backend tafsir di tz tenant
  /// (lihat konvensi booking-walltime). Gagal → controller fallback hitung klien.
  Future<BookingPreview> previewBooking({
    required String resourceId,
    required List<String> itemIds,
    required DateTime startLocal,
    required int durationUnits,
    String promoCode = '',
  }) async {
    if (AppConfig.useDemoData) return const BookingPreview();
    String two(int n) => n.toString().padLeft(2, '0');
    final iso =
        '${startLocal.year.toString().padLeft(4, '0')}-${two(startLocal.month)}-${two(startLocal.day)}'
        'T${two(startLocal.hour)}:${two(startLocal.minute)}:${two(startLocal.second)}';
    final res = await _api.post(
      '/public/bookings/preview',
      body: {
        'resource_id': resourceId,
        'item_ids': itemIds,
        'start_time': iso,
        'duration': durationUnits,
        if (promoCode.isNotEmpty) 'promo_code': promoCode,
      },
    );
    return BookingPreview.fromJson(
      res is Map ? Map<String, dynamic>.from(res) : const {},
    );
  }

  /// GET /bookings - daftar booking. [from]/[to] opsional (YYYY-MM-DD) untuk
  /// mempersempit ke rentang tanggal di server (dipakai filter kalender/rentang);
  /// tanpa itu, backend mengembalikan semua booking tenant.
  Future<List<Booking>> listAll({String? from, String? to, String? by}) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(
        const Duration(milliseconds: 400),
      ); // simulasi latency
      return sampleBookings;
    }

    final q = <String>[];
    if (from != null && from.isNotEmpty) q.add('from=$from');
    if (to != null && to.isNotEmpty) q.add('to=$to');
    if (by != null && by.isNotEmpty) q.add('by=$by');
    final path = '/bookings${q.isEmpty ? '' : '?${q.join('&')}'}';
    final res = await _api.get(path);
    final list = _extractList(res);
    return list
        .whereType<Map>()
        .map((e) => Booking.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// Ringkasan hari ini untuk dashboard (omzet + jumlah booking).
  /// GET /bookings/analytics-summary?days=1
  Future<({int omzet, int bookingsToday})> summaryToday() async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 300));
      return (omzet: 1240000, bookingsToday: 8);
    }
    final res = await _api.get('/bookings/analytics-summary?days=1');
    final m = res is Map ? res : const {};
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    return (
      omzet: money(m['revenue']),
      bookingsToday: money(m['bookings_count']),
    );
  }

  /// Sesi yang sedang berjalan. GET /bookings/pos/active.
  Future<List<LiveSession>> activeSessions() async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 250));
      return sampleLive;
    }
    final res = await _api.get('/bookings/pos/active');
    final list = _extractList(res);
    return list.whereType<Map>().map((a) {
      final end = '${a['end_time'] ?? ''}';
      final id = '${a['id'] ?? a['booking_id'] ?? ''}';
      final code =
          '${a['booking_code'] ?? a['code'] ?? (id.length > 8 ? id.substring(0, 8).toUpperCase() : id)}';
      int money(dynamic v) =>
          v is num ? v.round() : (num.tryParse('$v') ?? 0).round();
      return LiveSession(
        '${a['resource_name'] ?? '-'}',
        '${a['customer_name'] ?? ''}',
        _remaining(end),
        _hhmm(end),
        id: id,
        code: code,
        startAt: DateTime.tryParse('${a['start_time'] ?? ''}')?.biz,
        endAt: DateTime.tryParse(end)?.biz,
        total: money(a['grand_total']),
        paid: money(a['paid_amount']),
        payStatus: '${a['payment_status'] ?? ''}',
        status: '${a['status'] ?? 'active'}'.toLowerCase(),
      );
    }).toList();
  }

  String _remaining(String endIso) {
    final end = DateTime.tryParse(endIso);
    if (end == null) return '';
    final mins = end.difference(DateTime.now()).inMinutes;
    if (mins <= 0) return 'lewat';
    if (mins < 60) return 'sisa ${mins}m';
    return 'sisa ${mins ~/ 60}j ${mins % 60}m';
  }

  String _hhmm(String iso) {
    final d = DateTime.tryParse(iso);
    if (d == null) return '';
    final l = d.biz;
    return '${l.hour.toString().padLeft(2, '0')}:${l.minute.toString().padLeft(2, '0')}';
  }

  /// Detail satu booking. GET /bookings/:id.
  Future<BookingDetail> getDetail(String id) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 350));
      final b = sampleBookings.firstWhere(
        (e) => e.id == id,
        orElse: () => sampleBookings.first,
      );
      final statusRaw = switch (b.status) {
        BookingStatus.live => 'active',
        BookingStatus.paid || BookingStatus.done => 'completed',
        BookingStatus.cancelled => 'cancelled',
        BookingStatus.noShow => 'no_show',
        BookingStatus.dp => 'confirmed',
        BookingStatus.review => 'pending',
        BookingStatus.pending => 'pending',
      };
      final isReview = b.status == BookingStatus.review;
      final isLive = b.status == BookingStatus.live;
      final now = bizNow();
      return BookingDetail(
        id: b.id,
        resourceId: 'r-demo',
        statusRaw: statusRaw,
        paymentStatus: isReview
            ? 'awaiting_verification'
            : (b.paid >= b.total
                  ? 'paid'
                  : (b.paid > 0 ? 'partial_paid' : 'unpaid')),
        customerName: b.customer,
        customerPhone: '0812••3344',
        resourceName: b.resource,
        startTime: isLive
            ? now.subtract(const Duration(minutes: 90)).toIso8601String()
            : '',
        endTime: isLive
            ? now.add(const Duration(minutes: 30)).toIso8601String()
            : '',
        grandTotal: b.total,
        paidAmount: b.paid,
        balanceDue: (b.total - b.paid).clamp(0, b.total),
        depositAmount: b.paid > 0 && b.paid < b.total
            ? b.paid
            : (b.total * 0.3).round(),
        depositOverrideActive: false,
        attempts: isReview
            ? [
                PaymentAttempt(
                  id: 'att-demo',
                  methodLabel: 'Transfer BCA',
                  amount: (b.total * 0.3).round(),
                  status: 'awaiting_verification',
                  referenceCode: 'TRX-8842',
                  proofUrl: 'bukti.jpg',
                  payerNote: 'Sudah transfer DP',
                ),
              ]
            : const [],
        orders: isLive
            ? const [
                OrderLine(
                  name: 'Nasi Goreng Spesial',
                  quantity: 1,
                  subtotal: 18000,
                ),
                OrderLine(name: 'Es Kopi Susu', quantity: 2, subtotal: 24000),
              ]
            : const [],
        options: const [],
        events: [
          TimelineEvent(
            title: 'Booking dibuat',
            description: '',
            actorType: 'customer',
            actorName: b.customer,
            createdAt: now.subtract(const Duration(hours: 3)).toIso8601String(),
          ),
          if (b.paid > 0)
            TimelineEvent(
              title: 'DP dicatat',
              description: 'Rp${b.paid}',
              actorType: 'admin',
              actorName: 'Dinda',
              createdAt: now
                  .subtract(const Duration(hours: 2))
                  .toIso8601String(),
            ),
          if (isLive)
            TimelineEvent(
              title: 'Sesi dimulai',
              description: '',
              actorType: 'admin',
              actorName: 'Dinda',
              createdAt: now
                  .subtract(const Duration(minutes: 90))
                  .toIso8601String(),
            ),
        ],
      );
    }
    final res = await _api.get('/bookings/$id');
    return BookingDetail.fromJson(Map<String, dynamic>.from(res as Map));
  }

  /// Ubah status: confirmed | active(mulai) | completed(akhiri) | cancelled.
  /// [reason] dipakai khusus saat cancel (disimpan + masuk timeline audit).
  /// [refund] khusus batal booking yg sudah dibayar: 'full' | 'forfeit' ('' = kebijakan tenant).
  Future<void> updateStatus(
    String id,
    String status, {
    String reason = '',
    String refund = '',
  }) async {
    BkSoundGate.markLocal(id);
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return;
    }
    await _api.put(
      '/bookings/$id/status',
      body: {
        'status': status,
        if (reason.isNotEmpty) 'reason': reason,
        if (refund.isNotEmpty) 'refund': refund,
      },
    );
  }

  /// Pindah jadwal booking yang belum berjalan (pending/confirmed).
  /// PUT /bookings/:id/reschedule {start_time, end_time, reason}.
  Future<void> reschedule(
    String id, {
    required DateTime startLocal,
    required DateTime endLocal,
    String reason = '',
  }) async {
    BkSoundGate.markLocal(id);
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return;
    }
    await _api.put(
      '/bookings/$id/reschedule',
      body: {
        'start_time': startLocal.toUtc().toIso8601String(),
        'end_time': endLocal.toUtc().toIso8601String(),
        if (reason.isNotEmpty) 'reason': reason,
      },
    );
  }

  /// Simpan catatan internal admin (tidak terlihat customer). PUT /bookings/:id/note.
  Future<void> updateNote(String id, String note) async {
    BkSoundGate.markLocal(id);
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 300));
      return;
    }
    await _api.put('/bookings/$id/note', body: {'note': note});
  }

  /// Catat DP (cash). POST /bookings/:id/record-deposit.
  /// [amount] > 0 = nominal DP yg benar-benar diterima (override DP booking).
  Future<void> recordDeposit(
    String id, {
    String notes = '',
    int amount = 0,
  }) async {
    BkSoundGate.markLocal(id);
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return;
    }
    await _api.post(
      '/bookings/$id/record-deposit',
      body: {'notes': notes, if (amount > 0) 'amount': amount},
    );
  }

  /// Lunasi cash penuh. POST /bookings/:id/settle-cash.
  Future<void> settleCash(String id) async {
    BkSoundGate.markLocal(id);
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return;
    }
    await _api.post('/bookings/$id/settle-cash');
  }

  /// Mulai sesi tanpa DP (override). POST /bookings/:id/override-deposit.
  Future<void> overrideDeposit(String id, {String reason = ''}) async {
    BkSoundGate.markLocal(id);
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return;
    }
    await _api.post('/bookings/$id/override-deposit', body: {'reason': reason});
  }

  /// Tandai refund manual sudah dilakukan. POST /bookings/:id/refunded.
  /// [method] cash (dari laci shift) | transfer.
  /// Klaim QRIS Bookinaja Pay yg sudah dibayar tapi tak terdeteksi (staf).
  Future<void> claimQris(
    String id, {
    required String proofUrl,
    String note = '',
  }) async {
    await _api.post(
      '/bookings/$id/qris-claim',
      body: {
        'proof_url': proofUrl,
        if (note.trim().isNotEmpty) 'note': note.trim(),
      },
    );
  }

  Future<void> markRefunded(
    String id, {
    String note = '',
    String method = 'transfer',
  }) async {
    BkSoundGate.markLocal(id);
    if (AppConfig.useDemoData) return;
    await _api.post(
      '/bookings/$id/refunded',
      body: {'note': note, 'method': method},
    );
  }

  /// Verifikasi / tolak bukti transfer. POST /bookings/payment-attempts/:id/{verify|reject}.
  Future<void> verifyAttempt(String attemptId) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return;
    }
    await _api.post('/bookings/payment-attempts/$attemptId/verify');
  }

  Future<void> rejectAttempt(String attemptId, {String reason = ''}) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return;
    }
    await _api.post(
      '/bookings/payment-attempts/$attemptId/reject',
      body: {'reason': reason, 'admin_note': reason},
    );
  }

  /// Kirim nota via WhatsApp. POST /bookings/:id/receipt/send.
  Future<void> sendReceipt(String id) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return;
    }
    await _api.post('/bookings/$id/receipt/send');
  }

  /// Perpanjang sesi. POST /bookings/:id/extend {additional_duration} (unit).
  /// [itemId] terisi = perpanjang dgn paket utama lain (resource_item_id).
  Future<void> extendSession(
    String id,
    int additionalUnits, {
    String? itemId,
  }) async {
    BkSoundGate.markLocal(id);
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return;
    }
    await _api.post(
      '/bookings/$id/extend',
      body: {
        'additional_duration': additionalUnits,
        if (itemId != null && itemId.isNotEmpty) 'resource_item_id': itemId,
      },
    );
  }

  /// Tambah F&B ke sesi. POST /bookings/pos/order/:id {fnb_item_id, quantity}.
  /// Hapus (soft-delete) booking dari laporan/daftar. Butuh permission
  /// bookings.delete (owner-only default). Alasan wajib untuk audit.
  Future<void> deleteBooking(String id, {required String reason}) async {
    BkSoundGate.markLocal(id);
    await _api.delete('/bookings/$id', body: {'reason': reason});
  }

  Future<void> addFnb(
    String id,
    String fnbItemId,
    int qty, {
    List<String> choiceIds = const [],
  }) async {
    BkSoundGate.markLocal(id);
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return;
    }
    await _api.post(
      '/bookings/pos/order/$id',
      body: {
        'fnb_item_id': fnbItemId,
        'quantity': qty,
        if (choiceIds.isNotEmpty) 'choice_ids': choiceIds,
      },
    );
  }

  /// Pasang hadiah stempel ke booking yg sudah ada. POST /bookings/:id/loyalty-reward.
  Future<void> attachLoyaltyReward(String id) async {
    BkSoundGate.markLocal(id);
    await _api.post('/bookings/$id/loyalty-reward', body: const {});
  }

  /// Lepas hadiah stempel dari booking (hadiah kembali tersedia). DELETE /bookings/:id/loyalty-reward.
  Future<void> detachLoyaltyReward(String id) async {
    BkSoundGate.markLocal(id);
    await _api.delete('/bookings/$id/loyalty-reward');
  }

  /// Tambah add-on ke booking. POST /bookings/:id/addons {item_id}.
  Future<void> addAddon(String id, String itemId) async {
    BkSoundGate.markLocal(id);
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return;
    }
    await _api.post('/bookings/$id/addons', body: {'item_id': itemId});
  }

  /// Tambah item ke rincian. kind: package | addon | fnb (itemId) | custom (label+amount).
  Future<void> addBookingItem(
    String id, {
    required String kind,
    String? itemId,
    String? label,
    int? amount,
    List<String> choiceIds = const [],
    int qty = 1,
  }) async {
    BkSoundGate.markLocal(id);
    await _api.post(
      '/bookings/$id/items',
      body: {
        'kind': kind,
        if (choiceIds.isNotEmpty) 'choice_ids': choiceIds,
        'item_id': ?itemId,
        'qty': qty,
        'label': ?label,
        'amount': ?amount,
      },
    );
  }

  /// Ganti paket awal booking. PUT /bookings/:id/package-swap/:optionId {item_id}.
  Future<void> swapBookingPackage(
    String id,
    String optionId,
    String newItemId,
  ) async {
    BkSoundGate.markLocal(id);
    await _api.put(
      '/bookings/$id/package-swap/$optionId',
      body: {'item_id': newItemId},
    );
  }

  /// Kurangi 1 unit item rincian (kind: option | order). PIN manajer via ApiClient.
  Future<void> reduceBookingItem(String id, String kind, String itemId) async {
    BkSoundGate.markLocal(id);
    await _api.delete('/bookings/$id/items/$kind/$itemId');
  }

  /// Catat pembayaran manual (transfer/e-wallet) atas nama customer.
  /// Menghasilkan attempt awaiting_verification yang lalu diverifikasi admin.
  /// scope: 'deposit' (DP) | 'settlement' (pelunasan). POST /bookings/:id/manual-payment.
  Future<void> submitManualPayment(
    String id, {
    required String scope,
    required String method,
    String proofUrl = '',
    String note = '',
    int amount = 0,
  }) async {
    BkSoundGate.markLocal(id);
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return;
    }
    await _api.post(
      '/bookings/$id/manual-payment',
      body: {
        'booking_id': id,
        'scope': scope,
        'method': method,
        if (proofUrl.isNotEmpty) 'proof_url': proofUrl,
        if (note.isNotEmpty) 'note': note,
        if (amount > 0) 'amount': amount,
      },
    );
  }

  /// Upload foto bukti pembayaran (admin) → mengembalikan URL publik.
  /// POST /bookings/:id/upload-proof (multipart).
  Future<String> uploadPaymentProof(String id, String filePath) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      return 'https://example.com/demo-proof.jpg';
    }
    final res = await _api.uploadFile('/bookings/$id/upload-proof', filePath);
    if (res is Map && res['url'] is String) return res['url'] as String;
    throw Exception('Respons upload tidak valid');
  }

  /// Preview kode promo sebelum submit. POST /public/promos/preview.
  /// tenantId dari profil, startLocal jam mulai booking. Balik hasil terurai.
  /// Promo yang bisa dipilih admin saat buat booking (tanpa ketik kode). Pakai
  /// endpoint kasir + resource_id & start_time agar promo per-resource dan batas
  /// hari/jam ikut dievaluasi server.
  Future<List<PosPromoOption>> availablePromos({
    required int subtotal,
    required String resourceId,
    required DateTime startLocal,
    String? customerId,
  }) async {
    final q = [
      'subtotal=$subtotal',
      'resource_id=$resourceId',
      'start_time=${Uri.encodeQueryComponent(startLocal.toUtc().toIso8601String())}',
      if (customerId != null && customerId.isNotEmpty)
        'customer_id=$customerId',
    ];
    final res = await _api.get('/sales-orders/available-promos?${q.join('&')}');
    final list = (res is Map && res['items'] is List)
        ? res['items'] as List
        : const [];
    return list
        .whereType<Map>()
        .map((e) => PosPromoOption.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  Future<
    ({bool valid, int discount, int finalAmount, String label, String message})
  >
  promoPreview({
    required String code,
    required String tenantId,
    required String resourceId,
    required DateTime startLocal,
    required int subtotal,
  }) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 400));
      final ok = code.toUpperCase() == 'HEMAT';
      return (
        valid: ok,
        discount: ok ? 5000 : 0,
        finalAmount: ok ? (subtotal - 5000) : subtotal,
        label: ok ? 'HEMAT' : '',
        message: ok ? '' : 'Promo tidak berlaku.',
      );
    }
    final iso = startLocal.toUtc().toIso8601String();
    final res = await _api.post(
      '/public/promos/preview',
      body: {
        'code': code,
        if (tenantId.isNotEmpty) 'tenant_id': tenantId,
        'resource_id': resourceId,
        'start_time': iso,
        'end_time': iso,
        'subtotal': subtotal,
      },
    );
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

  /// Saldo poin pelanggan (admin) utk tukar poin saat booking manual (Fase 1b).
  /// GET /admin/loyalty/points?customer_id=. available=false bila bukan tipe poin.
  Future<
    ({
      bool available,
      int balance,
      int rpPerPoint,
      bool rewardReady,
      int rewardValue,
      String rewardLabel,
    })
  >
  pointsBalance(String customerId) async {
    const empty = (
      available: false,
      balance: 0,
      rpPerPoint: 0,
      rewardReady: false,
      rewardValue: 0,
      rewardLabel: '',
    );
    if (customerId.isEmpty) return empty;
    try {
      final res = await _api.get(
        '/admin/loyalty/points?customer_id=${Uri.encodeQueryComponent(customerId)}',
      );
      if (res is! Map) return empty;
      final ok = res['available'] == true;
      final bal = (res['balance'] as num?)?.round() ?? 0;
      final rpp = (res['rp_per_point'] as num?)?.round() ?? 0;
      final rv = (res['reward_value'] as num?)?.round() ?? 0;
      return (
        available: ok,
        balance: bal,
        rpPerPoint: rpp,
        rewardReady: res['reward_available'] == true && rv > 0,
        rewardValue: rv,
        rewardLabel: '${res['reward_label'] ?? 'Hadiah'}',
      );
    } catch (_) {
      return empty;
    }
  }

  /// Buat booking manual (admin). POST /bookings/manual.
  /// item_ids = [mainPackageId, ...addonIds]. duration = jumlah unit.
  /// Mengembalikan (id: UUID asli, code: kode tampil) supaya item baru bisa
  /// langsung dibuka detailnya (GET /bookings/:id butuh UUID, bukan kode).
  Future<({String id, String code})> create({
    required String resourceId,
    required String customerName,
    required String customerPhone,
    required List<String> itemIds,
    required DateTime startLocal,
    required int durationUnits,
    String bookingMode = 'scheduled',
    String promoCode = '',
    int loyaltyPoints = 0,
    bool loyaltyReward = false,
    List<Map<String, dynamic>>? formAnswers,
  }) async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 500));
      return (id: '', code: '');
    }
    final res = await _api.post(
      '/bookings/manual',
      body: {
        'resource_id': resourceId,
        'customer_name': customerName.toUpperCase(),
        'customer_phone': customerPhone,
        'item_ids': itemIds,
        'start_time': startLocal.toUtc().toIso8601String(),
        'duration': durationUnits,
        'booking_mode': bookingMode,
        'promo_code': promoCode,
        if (loyaltyPoints > 0) 'loyalty_points': loyaltyPoints,
        if (loyaltyReward) 'loyalty_reward': true,
        'form_answers': ?formAnswers,
      },
    );
    final map = res is Map ? res : const {};
    final booking = map['booking'] is Map ? map['booking'] as Map : const {};
    final id = '${map['booking_id'] ?? booking['id'] ?? ''}';
    final code = '${booking['booking_code'] ?? booking['code'] ?? ''}';
    return (id: id, code: code);
  }

  /// Backend bisa balikin array langsung atau {data:[...]} / {bookings:[...]}.
  List _extractList(dynamic res) {
    if (res is List) return res;
    if (res is Map) {
      for (final key in ['data', 'bookings', 'items', 'results']) {
        if (res[key] is List) return res[key] as List;
      }
    }
    return const [];
  }

  /// Pertanyaan booking kustom tenant. GET /admin/booking-questions.
  Future<List<BookingQuestion>> bookingQuestions() async {
    if (AppConfig.useDemoData) return const [];
    final res = await _api.get('/admin/booking-questions');
    final list = res is Map && res['questions'] is List
        ? res['questions'] as List
        : const [];
    return list.whereType<Map>().map(BookingQuestion.fromJson).toList();
  }

  /// Ubah jawaban pertanyaan booking (admin, wajib tak ditegakkan).
  Future<void> updateFormAnswers(
    String bookingId,
    List<Map<String, dynamic>> formAnswers,
  ) async {
    await _api.put(
      '/bookings/$bookingId/form-answers',
      body: {'form_answers': formAnswers},
    );
  }

  /// Simpan pertanyaan booking. PUT /admin/booking-questions.
  Future<List<BookingQuestion>> saveBookingQuestions(
    List<BookingQuestion> qs,
  ) async {
    final res = await _api.put(
      '/admin/booking-questions',
      body: {'questions': qs.map((q) => q.toJson()).toList()},
    );
    final list = res is Map && res['questions'] is List
        ? res['questions'] as List
        : const [];
    return list.whereType<Map>().map(BookingQuestion.fromJson).toList();
  }

  /// Pengaturan pengingat sesi staff. GET /admin/staff-reminders.
  Future<StaffReminderSettings> staffReminders() async {
    if (AppConfig.useDemoData)
      return const StaffReminderSettings(enabled: false, offsets: [60]);
    final res = await _api.get('/admin/staff-reminders');
    return StaffReminderSettings.fromJson(res is Map ? res['settings'] : null);
  }

  /// Simpan pengaturan pengingat sesi staff. PUT /admin/staff-reminders.
  Future<StaffReminderSettings> saveStaffReminders(
    StaffReminderSettings s,
  ) async {
    final res = await _api.put('/admin/staff-reminders', body: s.toJson());
    return StaffReminderSettings.fromJson(res is Map ? res['settings'] : null);
  }
}

/// Pengingat sesi untuk staff: aktif + menit-sebelum-mulai.
class StaffReminderSettings {
  final bool enabled;
  final List<int> offsets;
  const StaffReminderSettings({required this.enabled, required this.offsets});

  factory StaffReminderSettings.fromJson(dynamic j) {
    if (j is! Map)
      return const StaffReminderSettings(enabled: false, offsets: [60]);
    final offs = (j['offsets'] is List ? j['offsets'] as List : const [])
        .map((e) => e is num ? e.toInt() : int.tryParse('$e'))
        .whereType<int>()
        .toList();
    return StaffReminderSettings(enabled: j['enabled'] == true, offsets: offs);
  }

  Map<String, dynamic> toJson() => {'enabled': enabled, 'offsets': offsets};
}
