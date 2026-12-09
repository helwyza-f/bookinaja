import '../models/menu_item.dart';
import '../models/customer_payment.dart';
import '../api/api_client.dart';
import '../models/booking_detail.dart';
import '../models/catalog.dart';
import '../models/customer_booking.dart';
import '../models/customer_order_detail.dart';

/// Data booking milik customer login. Endpoint `/user/me/*` - di-resolve dari
/// klaim `customer_id` pada JWT, lintas-tenant (tanpa header tenant).
class CustomerBookingRepository {
  CustomerBookingRepository(this._api);
  final ApiClient _api;

  static List<CustomerBookingItem> _parseList(dynamic raw) {
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => CustomerBookingItem.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// GET /user/me/active → {active_bookings, active_orders}. Gabungan booking &
  /// order yang masih berjalan/menunggu, diurut terbaru dulu.
  Future<List<CustomerBookingItem>> active() async {
    final res = await _api.get('/user/me/active');
    final map = res is Map ? Map<String, dynamic>.from(res) : const <String, dynamic>{};
    final items = [..._parseList(map['active_bookings']), ..._parseList(map['active_orders'])];
    items.sort((a, b) => (b.date ?? DateTime(0)).compareTo(a.date ?? DateTime(0)));
    return items;
  }

  /// GET /user/me/history → {past_history, past_orders}. Riwayat selesai/batal.
  Future<List<CustomerBookingItem>> history() async {
    final res = await _api.get('/user/me/history');
    final map = res is Map ? Map<String, dynamic>.from(res) : const <String, dynamic>{};
    final items = [..._parseList(map['past_history']), ..._parseList(map['past_orders'])];
    items.sort((a, b) => (b.date ?? DateTime(0)).compareTo(a.date ?? DateTime(0)));
    return items;
  }

  /// GET /user/me/bookings/:id → detail satu booking milik customer. Response
  /// sama bentuknya dgn detail admin, jadi reuse [BookingDetail]. Endpoint juga
  /// mengisi `can_customer_cancel` & `cancel_require_reason` khusus customer.
  Future<BookingDetail> detail(String id) async {
    final res = await _api.get('/user/me/bookings/$id');
    return BookingDetail.fromJson(Map<String, dynamic>.from(res as Map));
  }

  /// POST /user/me/bookings/:id/cancel → batalkan booking. [reason] wajib bila
  /// kebijakan tenant `cancel_require_reason` = true.
  Future<void> cancel(String id, {String reason = ''}) async {
    await _api.post('/user/me/bookings/$id/cancel',
        body: {if (reason.isNotEmpty) 'reason': reason});
  }

  /// POST/DELETE /user/me/bookings/:id/loyalty-reward → pakai / lepas hadiah stempel.
  Future<void> setLoyaltyReward(String id, {required bool attach}) async {
    if (attach) {
      await _api.post('/user/me/bookings/$id/loyalty-reward', body: const {});
    } else {
      await _api.delete('/user/me/bookings/$id/loyalty-reward');
    }
  }

  /// PUT /user/me/bookings/:id/note → ubah/hapus pesan untuk bisnis.
  Future<void> updateNote(String id, String note) async {
    await _api.put('/user/me/bookings/$id/note', body: {'note': note.trim()});
  }

  /// POST /user/me/bookings/:id/reschedule → ubah jadwal (start/end UTC ISO).
  Future<void> reschedule(String id, {required DateTime start, required DateTime end, String reason = ''}) async {
    await _api.post('/user/me/bookings/$id/reschedule', body: {
      'start_time': start.toUtc().toIso8601String(),
      'end_time': end.toUtc().toIso8601String(),
      if (reason.isNotEmpty) 'reason': reason,
    });
  }

  // --- Order (F&B / direct sale) ---

  /// GET /user/me/orders/:id → detail order milik customer.
  Future<CustomerOrderDetail> orderDetail(String id) async {
    final res = await _api.get('/user/me/orders/$id');
    // Guard: hiccup jaringan/CDN kadang balikkan 200 dgn body non-JSON (mis.
    // halaman challenge). Lempar pesan jelas alih-alih TypeError kasar dari cast.
    if (res is! Map) {
      throw ApiException(0, 'Respons tidak valid dari server. Coba lagi.');
    }
    return CustomerOrderDetail.fromJson(Map<String, dynamic>.from(res));
  }

  /// POST /user/me/orders/:id/cancel → batalkan self-order sendiri (hanya selama
  /// penyiapan masih "placed" & belum terbayar; guard di backend).
  Future<void> cancelOrder(String id) async {
    await _api.post('/user/me/orders/$id/cancel', body: const {});
  }

  /// POST /user/me/orders/:id/manual-payment → ajukan pembayaran manual order
  /// (transfer/QRIS). Menghasilkan attempt menunggu verifikasi admin.
  Future<void> orderManualPayment(String id,
      {required String method, String note = '', String proofUrl = ''}) async {
    await _api.post('/user/me/orders/$id/manual-payment', body: {
      'method': method,
      if (note.isNotEmpty) 'note': note,
      if (proofUrl.isNotEmpty) 'proof_url': proofUrl,
    });
  }

  /// Upload bukti transfer order (multipart, field 'image'). Return URL publik.
  /// POST /user/me/orders/:id/upload-proof.
  Future<String> uploadOrderProof(String id, String filePath) async {
    final res = await _api.uploadFile('/user/me/orders/$id/upload-proof', filePath);
    if (res is Map) {
      final url = res['url'] ?? (res['data'] is Map ? (res['data'] as Map)['url'] : null);
      if (url != null) return '$url';
    }
    throw ApiException(0, 'Bukti gagal diunggah. Coba lagi.');
  }

  /// POST /user/me/orders/:id/payment-checkout → mulai pembayaran gateway
  /// (Snap/Midtrans). Return URL redirect untuk dibuka di WebView.
  Future<GatewayCheckout> orderPaymentCheckout(String id, {String method = ''}) async {
    final res = await _api.post(
      '/user/me/orders/$id/payment-checkout',
      body: {if (method.isNotEmpty) 'method': method},
    );
    return GatewayCheckout.fromJson(res);
  }

  /// POST /user/me/orders/:id/cancel-payment → tarik pengajuan pembayaran manual
  /// yang masih menunggu verifikasi (agar order bisa dibayar ulang / di kasir).
  Future<void> withdrawOrderPayment(String id) async {
    await _api.post('/user/me/orders/$id/cancel-payment', body: const {});
  }

  // --- Live session (self-service saat customer datang) ---

  /// POST /user/me/bookings/:id/activate → mulai sesi (check-in mandiri).
  /// Backend meng-gate: hanya confirmed/paid yang boleh. Return booking terbaru.
  Future<BookingDetail> activate(String id) async {
    final res = await _api.post('/user/me/bookings/$id/activate');
    return BookingDetail.fromJson(Map<String, dynamic>.from(res as Map));
  }

  /// POST /user/me/bookings/:id/complete → tutup sesi (memicu pelunasan bila ada
  /// sisa). Return booking terbaru.
  Future<BookingDetail> complete(String id) async {
    final res = await _api.post('/user/me/bookings/$id/complete');
    return BookingDetail.fromJson(Map<String, dynamic>.from(res as Map));
  }

  /// POST /user/me/bookings/:id/extend → perpanjang [units] satuan (jam/sesi).
  Future<void> extend(String id, int units) async {
    await _api.post('/user/me/bookings/$id/extend',
        body: {'additional_duration': units});
  }

  /// GET /user/me/bookings/:id/availability?date=YYYY-MM-DD → slot sibuk resource
  /// pada tanggal itu (untuk perpanjangan sesi yang sadar bentrok jadwal).
  Future<List<BusySlot>> availability(String id, DateTime date) async {
    final d = '${date.year.toString().padLeft(4, '0')}-'
        '${date.month.toString().padLeft(2, '0')}-'
        '${date.day.toString().padLeft(2, '0')}';
    final res = await _api.get('/user/me/bookings/$id/availability?date=$d');
    final map = res is Map ? Map<String, dynamic>.from(res) : const <String, dynamic>{};
    final raw = map['busy_slots'];
    if (raw is! List) return const [];
    return raw
        .whereType<Map>()
        .map((e) => BusySlot.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// GET /user/me/bookings/:id/availability - versi lengkap untuk picker
  /// reschedule: slot sibuk (tanpa booking ini sendiri), interval jam-mulai, &
  /// jam operasional tenant untuk batas grid.
  Future<({List<BusySlot> busy, int intervalMin, String openTime, String closeTime, bool is24h})>
      rescheduleAvailability(String id, DateTime date) async {
    final d = '${date.year.toString().padLeft(4, '0')}-'
        '${date.month.toString().padLeft(2, '0')}-'
        '${date.day.toString().padLeft(2, '0')}';
    final res = await _api.get('/user/me/bookings/$id/availability?date=$d');
    final map = res is Map ? Map<String, dynamic>.from(res) : const <String, dynamic>{};
    final raw = map['busy_slots'];
    final busy = raw is List
        ? raw
            .whereType<Map>()
            .map((e) => BusySlot.fromJson(Map<String, dynamic>.from(e)))
            .toList()
        : <BusySlot>[];
    final iv = map['slot_interval_minutes'];
    return (
      busy: busy,
      intervalMin: (iv is num && iv >= 0) ? iv.toInt() : 0,
      openTime: '${map['open_time'] ?? '09:00'}',
      closeTime: '${map['close_time'] ?? '22:00'}',
      is24h: map['is_24h'] == true,
    );
  }

  /// GET /customer/fnb?booking_id=:id → menu F&B tenant untuk booking ini.
  /// Return record ringan (id, nama, harga, kategori) - hanya item tersedia.
  /// Menu utk sesi booking (lengkap dgn opsi & varian → pemilih Gelas/Cup).
  Future<List<MenuItem>> fnbMenu(String bookingId) async {
    final res = await _api.get('/customer/fnb?booking_id=$bookingId');
    if (res is! List) return const [];
    return res
        .whereType<Map>()
        .where((e) => e['is_available'] != false)
        .map((e) => MenuItem.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// POST /user/me/bookings/:id/orders → tambah F&B saat sesi berjalan.
  Future<void> addFnb(String id, {required String fnbItemId, int quantity = 1, List<String> choiceIds = const []}) async {
    await _api.post('/user/me/bookings/$id/orders', body: {
      'fnb_item_id': fnbItemId,
      'quantity': quantity,
      if (choiceIds.isNotEmpty) 'choice_ids': choiceIds,
    });
  }

  /// POST /user/me/bookings/:id/addons → tambah add-on/layanan resource saat sesi.
  Future<void> addAddon(String id, String itemId) async {
    await _api.post('/user/me/bookings/$id/addons', body: {'item_id': itemId});
  }
}
