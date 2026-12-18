import '../ui/sound.dart';
import '../models/customer_payment.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../data/sample_data.dart';
import '../models/menu_item.dart';
import '../models/pos_order.dart';
import '../models/pos_promo_option.dart';
import '../models/pricing_preview.dart';

/// Katalog + transaksi kasir (F&B walk-in).
/// Alur: buat order → (cash) settle-cash  atau  (non-cash) upload bukti → manual-payment.
class PosRepository {
  PosRepository(this._api);
  final ApiClient _api;

  Future<List<MenuItem>> listMenu() async {
    if (AppConfig.useDemoData) {
      await Future<void>.delayed(const Duration(milliseconds: 350));
      return sampleMenu;
    }
    final res = await _api.get('/fnb');
    final list = (res is List)
        ? res
        : (res is Map && res['data'] is List ? res['data'] as List : const []);
    return list
        .whereType<Map>()
        .map((e) => MenuItem.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  Map<String, dynamic> _asMap(dynamic res) {
    if (res is Map && res['data'] is Map)
      return Map<String, dynamic>.from(res['data'] as Map);
    if (res is Map) return Map<String, dynamic>.from(res);
    return <String, dynamic>{};
  }

  /// Buat order menu (belum dibayar). Kembalikan id-nya.
  /// Pelanggan opsional: [customerId] (existing) ATAU [customerName]+[customerPhone]
  /// (find-or-create by phone di server). Kosong = walk-in anonim.
  Future<String> createMenuOrder(
    List<CartLine> lines, {
    String? notes,
    String? customerId,
    String? customerName,
    String? customerPhone,
    String? tableId,
    String? promoCode,
    bool useReward = false,
    int points = 0,
  }) async {
    BkSoundGate.muteStaffSounds();
    final res = await _api.post(
      '/sales-orders/menu',
      body: {
        'items': lines
            .map(
              (l) => {
                'fnb_item_id': l.item.id,
                'quantity': l.qty,
                if (l.choiceIds.isNotEmpty) 'choice_ids': l.choiceIds,
              },
            )
            .toList(),
        if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
        if (customerId != null && customerId.trim().isNotEmpty)
          'customer_id': customerId.trim(),
        if (customerName != null && customerName.trim().isNotEmpty)
          'customer_name': customerName.trim(),
        if (customerPhone != null && customerPhone.trim().isNotEmpty)
          'customer_phone': customerPhone.trim(),
        if (tableId != null && tableId.trim().isNotEmpty)
          'table_id': tableId.trim(),
        if (promoCode != null && promoCode.trim().isNotEmpty)
          'promo_code': promoCode.trim(),
        if (useReward) 'use_reward': true,
        if (points > 0) 'points': points,
      },
    );
    final id = '${_asMap(res)['id'] ?? ''}';
    if (id.isEmpty) throw Exception('Order gagal dibuat (id kosong)');
    BkSoundGate.markLocal(id);
    return id;
  }

  /// Metode bayar tenant (tanpa perlu membuat order lebih dulu).
  /// Harga efektif keranjang setelah aturan harga fleksibel (kasir). Tenant dari
  /// konteks (login). POST /sales-orders/pricing-preview.
  /// [optionExtra] = total tambahan opsi menu (Cup dst.) - dikecualikan dari
  /// aturan harga (server sama).
  Future<CartPricingPreview> pricingPreview(
    int subtotal, {
    int optionExtra = 0,
    String? promoCode,
    bool useReward = false,
    int points = 0,
    String? customerId,
  }) async {
    final res = await _api.post(
      '/sales-orders/pricing-preview',
      body: {
        'subtotal': subtotal,
        if (optionExtra > 0) 'option_extra': optionExtra,
        if (promoCode != null && promoCode.isNotEmpty) 'promo_code': promoCode,
        if (useReward) 'use_reward': true,
        if (points > 0) 'points': points,
        if (customerId != null && customerId.isNotEmpty)
          'customer_id': customerId,
      },
    );
    return CartPricingPreview.fromJson(
      res is Map ? Map<String, dynamic>.from(res) : const {},
    );
  }

  Future<List<PosPaymentMethod>> listPaymentMethods() async {
    if (AppConfig.useDemoData) return const [];
    final res = await _api.get('/sales-orders/payment-methods');
    final items = (res is Map && res['items'] is List)
        ? res['items'] as List
        : (res is List ? res : const []);
    return items
        .whereType<Map>()
        .map((e) => PosPaymentMethod.fromJson(Map<String, dynamic>.from(e)))
        .where((m) => m.code.isNotEmpty)
        .toList();
  }

  /// Verifikasi (approve) pembayaran manual customer (transfer/QRIS statis).
  /// Menandai attempt terverifikasi → order lunas sesuai nominal.
  Future<void> verifyPaymentAttempt(
    String attemptId, {
    String note = '',
  }) async {
    await _api.post(
      '/sales-orders/payment-attempts/$attemptId/verify',
      body: {'notes': note},
    );
  }

  /// Tolak pembayaran manual customer (bukti tak valid). Customer bisa mengajukan
  /// ulang atau bayar di kasir.
  Future<void> rejectPaymentAttempt(
    String attemptId, {
    String note = '',
  }) async {
    await _api.post(
      '/sales-orders/payment-attempts/$attemptId/reject',
      body: {'notes': note},
    );
  }

  /// Ambil order lengkap (termasuk payment_methods & grand_total dari server).
  Future<PosOrder> getOrder(String orderId) async {
    final res = await _api.get('/sales-orders/$orderId');
    return PosOrder.fromJson(_asMap(res));
  }

  /// Promo aktif yang bisa dipilih kasir pada subtotal tertentu (tanpa ketik kode).
  /// GET /sales-orders/available-promos. Yang memenuhi syarat dulu, lalu yang belum.
  Future<List<PosPromoOption>> availablePromos({
    required int subtotal,
    String? customerId,
  }) async {
    final q = [
      'subtotal=$subtotal',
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

  /// Terapkan kode promo pada order kasir (server hitung diskon + total).
  /// POST /sales-orders/:id/apply-promo. Melempar bila kode tak valid.
  Future<PosOrder> applyPromo(String orderId, String code) async {
    BkSoundGate.markLocal(orderId);
    final res = await _api.post(
      '/sales-orders/$orderId/apply-promo',
      body: {'code': code},
    );
    return PosOrder.fromJson(_asMap(res));
  }

  /// Lepas promo dari order kasir. DELETE /sales-orders/:id/promo.
  Future<PosOrder> removePromo(String orderId) async {
    BkSoundGate.markLocal(orderId);
    final res = await _api.delete('/sales-orders/$orderId/promo');
    return PosOrder.fromJson(_asMap(res));
  }

  /// Tebus reward membership pada order kasir (server hitung diskon + reserve).
  /// POST /sales-orders/:id/apply-reward. Melempar bila tak ada reward/pelanggan.
  Future<PosOrder> applyReward(String orderId) async {
    BkSoundGate.markLocal(orderId);
    final res = await _api.post(
      '/sales-orders/$orderId/apply-reward',
      body: {},
    );
    return PosOrder.fromJson(_asMap(res));
  }

  /// Lepas reward dari order kasir. DELETE /sales-orders/:id/reward.
  Future<PosOrder> removeReward(String orderId) async {
    BkSoundGate.markLocal(orderId);
    final res = await _api.delete('/sales-orders/$orderId/reward');
    return PosOrder.fromJson(_asMap(res));
  }

  /// Tukar poin loyalti jadi diskon pada order kasir (Fase 1b). Server membatasi
  /// poin ke saldo & subtotal. POST /sales-orders/:id/apply-points.
  Future<PosOrder> applyPoints(String orderId, int points) async {
    BkSoundGate.markLocal(orderId);
    final res = await _api.post(
      '/sales-orders/$orderId/apply-points',
      body: {'points': points},
    );
    return PosOrder.fromJson(_asMap(res));
  }

  /// Lepas tukar poin dari order kasir. DELETE /sales-orders/:id/points.
  Future<PosOrder> removePoints(String orderId) async {
    BkSoundGate.markLocal(orderId);
    final res = await _api.delete('/sales-orders/$orderId/points');
    return PosOrder.fromJson(_asMap(res));
  }

  /// Saldo poin pelanggan di tenant (untuk opsi tukar poin di kasir).
  /// GET /admin/loyalty/points?customer_id=. {available, balance, rp_per_point}.
  Future<Map<String, dynamic>> pointsBalance(String customerId) async {
    final res = await _api.get(
      '/admin/loyalty/points?customer_id=${Uri.encodeQueryComponent(customerId)}',
    );
    return _asMap(res);
  }

  /// Riwayat transaksi kasir terbaru - hanya order walk-in (menu & direct-sale),
  /// dan sembunyikan order 'open' yang belum jadi transaksi.
  /// Riwayat kasir per rentang (today|week|month|all) - halaman + ringkasan
  /// seluruh rentang dari server. GET /sales-orders?range=… (paritas web).
  Future<({List<PosOrder> items, int total, int amount})> historyPage({
    required String range,
    String search = '',
    int limit = 50,
    int offset = 0,
  }) async {
    final q = search.trim().isEmpty
        ? ''
        : '&search=${Uri.encodeQueryComponent(search.trim())}';
    final res = await _api.get(
      '/sales-orders?kind=menu&range=$range&limit=$limit&offset=$offset$q',
    );
    final m = res is Map ? res : const {};
    final items = (m['items'] is List ? m['items'] as List : const [])
        .whereType<Map>()
        .map((e) => PosOrder.fromJson(Map<String, dynamic>.from(e)))
        .toList();
    int n(dynamic v) =>
        v is num ? v.round() : (num.tryParse('$v') ?? 0).round();
    return (items: items, total: n(m['total']), amount: n(m['total_amount']));
  }

  Future<List<PosOrder>> listRecentOrders({int limit = 40}) async {
    final res = await _api.get('/sales-orders?limit=$limit&kind=menu');
    final items = (res is Map && res['items'] is List)
        ? res['items'] as List
        : (res is List ? res : const []);
    return items
        .whereType<Map>()
        .map((e) => PosOrder.fromJson(Map<String, dynamic>.from(e)))
        .where((o) => o.status.toLowerCase() != 'open')
        .toList();
  }

  /// Daftar pesanan yang masih terbuka (open/pending_payment) - untuk bon
  /// berjalan (dine-in / self-order). GET /sales-orders/open.
  Future<List<PosOrder>> listOpenOrders() async {
    // limit 100 (= maks server; default 20 memotong hitungan/daftar).
    final res = await _api.get('/sales-orders/open?limit=100');
    final items = (res is Map && res['items'] is List)
        ? res['items'] as List
        : (res is List ? res : const []);
    return items
        .whereType<Map>()
        .map((e) => PosOrder.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// Tambah item (menu F&B) ke order yang sudah ada. Harga di-snapshot dari
  /// client (kasir tepercaya). POST /sales-orders/:id/items.
  /// [fnbItemId] menautkan ke katalog (potong stok + opsi menu: harga baris
  /// ber-opsi dihitung ulang server dari [choiceIds]).
  Future<void> addItem(
    String orderId, {
    required String name,
    required int qty,
    required int unitPrice,
    String? fnbItemId,
    List<String> choiceIds = const [],
  }) async {
    await _api.post(
      '/sales-orders/$orderId/items',
      body: {
        'item_name': name,
        'item_type': 'fnb',
        'quantity': qty,
        'unit_price': unitPrice,
        if (fnbItemId != null && fnbItemId.isNotEmpty) 'fnb_item_id': fnbItemId,
        if (choiceIds.isNotEmpty) 'choice_ids': choiceIds,
      },
    );
  }

  /// Ubah qty/opsi satu baris item bon terbuka (harga dihitung server).
  Future<void> updateItem(
    String orderId,
    String itemId, {
    required String name,
    required int qty,
    required int unitPrice,
    String? fnbItemId,
    List<String>? choiceIds,
  }) async {
    await _api.put(
      '/sales-orders/$orderId/items/$itemId',
      body: {
        'item_name': name,
        'item_type': 'fnb',
        'quantity': qty,
        'unit_price': unitPrice,
        if (fnbItemId != null && fnbItemId.isNotEmpty) 'fnb_item_id': fnbItemId,
        'choice_ids': ?choiceIds,
      },
    );
  }

  Future<void> deleteItem(String orderId, String itemId) async {
    BkSoundGate.markLocal(orderId);
    await _api.delete('/sales-orders/$orderId/items/$itemId');
  }

  /// Buat QR dinamis Bookinaja Pay untuk order (kasir). Idempoten: QR segar
  /// dengan nominal sama dipakai ulang oleh backend.
  /// [closeOnPaid]: server menutup bon saat QR lunas (walau HP kasir mati).
  Future<GatewayCheckout> autoQrisCheckout(
    String orderId, {
    bool closeOnPaid = false,
  }) async {
    BkSoundGate.markLocal(orderId);
    final res = await _api.post(
      '/sales-orders/$orderId/payment-checkout',
      body: {
        'method': 'bookinaja_qris',
        if (closeOnPaid) 'close_on_paid': true,
      },
    );
    return GatewayCheckout.fromJson(res);
  }

  /// Tutup order yang sudah lunas (balance 0). POST /sales-orders/:id/close.
  Future<void> closeOrder(String orderId) async {
    BkSoundGate.markLocal(orderId);
    await _api.post('/sales-orders/$orderId/close');
  }

  /// Lunasi tunai. [keepOpen] = catat pelunasan tapi biarkan bon tetap terbuka
  /// (prabayar bon berjalan) - item masih bisa ditambah, tutup menyusul.
  Future<void> settleCash(
    String orderId, {
    String method = 'cash',
    String? notes,
    bool keepOpen = false,
  }) async {
    BkSoundGate.markLocal(orderId);
    await _api.post(
      '/sales-orders/$orderId/settle-cash',
      body: {
        'payment_method': method,
        if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
        if (keepOpen) 'keep_open': true,
      },
    );
  }

  /// Unggah foto bukti pembayaran, kembalikan URL-nya.
  Future<String> uploadProof(String filePath) async {
    final res = await _api.uploadFile('/admin/upload', filePath);
    final url = (res is Map ? '${res['url'] ?? ''}' : '').trim();
    if (url.isEmpty) throw Exception('Upload bukti gagal (url kosong)');
    return url;
  }

  /// Batalkan order yang belum terbayar (open/pending_payment).
  /// Geser status penyiapan self-order (placed/preparing/ready). Mengembalikan
  /// order terbaru.
  Future<PosOrder> setFulfillment(String orderId, String status) async {
    BkSoundGate.markLocal(orderId);
    final res = await _api.post(
      '/sales-orders/$orderId/fulfillment',
      body: {'status': status},
    );
    return PosOrder.fromJson(Map<String, dynamic>.from(res as Map));
  }

  /// Hapus (soft-delete) order dari laporan/daftar. Butuh permission
  /// orders.delete (owner-only default). Alasan wajib diisi (untuk audit).
  Future<void> deleteOrder(String orderId, {required String reason}) async {
    BkSoundGate.markLocal(orderId);
    await _api.delete('/sales-orders/$orderId', body: {'reason': reason});
  }

  /// [background]=true untuk buang draft kasir di latar (tanpa keypad PIN Manajer).
  /// Catat refund (uang dikembalikan tenant: tunai/transfer). [cancel] =
  /// sekaligus batalkan pesanan (wajib refund penuh). PIN manajer bila diset.
  Future<void> refundOrder(
    String orderId, {
    required int amount,
    required String method,
    required String reason,
    bool cancel = false,
  }) async {
    BkSoundGate.markLocal(orderId);
    await _api.post(
      '/sales-orders/$orderId/refund',
      body: {
        'amount': amount,
        'method': method,
        'reason': reason,
        'cancel': cancel,
      },
    );
  }

  Future<void> cancelOrder(String orderId, {bool background = false}) async {
    BkSoundGate.markLocal(orderId);
    await _api.post(
      '/sales-orders/$orderId/cancel',
      skipManagerPin: background,
    );
  }

  /// Klaim QRIS Bookinaja Pay yg sudah dibayar tapi belum terdeteksi.
  Future<void> claimQris(
    String orderId, {
    required String proofUrl,
    String? note,
  }) async {
    BkSoundGate.markLocal(orderId);
    await _api.post(
      '/sales-orders/$orderId/qris-claim',
      body: {
        'proof_url': proofUrl,
        if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
      },
    );
  }

  /// Kirim pembayaran manual (transfer/QRIS) → menunggu verifikasi.
  /// [proofUrl] & [note] opsional.
  Future<void> submitManual(
    String orderId, {
    required String method,
    String? proofUrl,
    String? note,
    bool keepOpen = false,
  }) async {
    BkSoundGate.markLocal(orderId);
    await _api.post(
      '/sales-orders/$orderId/manual-payment',
      body: {
        'method': method,
        if (proofUrl != null && proofUrl.trim().isNotEmpty)
          'proof_url': proofUrl.trim(),
        if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
        if (keepOpen) 'keep_open': true,
      },
    );
  }
}
