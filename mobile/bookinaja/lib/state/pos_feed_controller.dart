import 'dart:async';
import 'package:flutter/foundation.dart';

import '../models/pos_action_item.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_channels.dart';
import '../realtime/realtime_client.dart';
import '../realtime/realtime_event.dart';
import '../repositories/pos_feed_repository.dart';
import '../ui/sound.dart';
import 'async_value.dart';

/// State POS "action desk" - daftar transaksi (booking + sales-order) yang
/// perlu ditindak, beranchor **per transaksi**. Menggantikan pendekatan lama
/// yang beranchor per-resource (bug: 2 transaksi pada resource sama menyatu
/// jadi satu kartu).
class PosFeedController extends ChangeNotifier {
  PosFeedController(this._repo) {
    _realtimeSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
  }

  final PosFeedRepository _repo;

  /// Jendela "akan datang" untuk lane Siap (6 jam, samakan dengan POS web).
  static const int windowMinutes = 360;

  AsyncValue<List<PosActionItem>> _state = const AsyncValue.loading();
  AsyncValue<List<PosActionItem>> get state => _state;
  List<PosActionItem> get items => _state.data ?? const [];

  String _tenantSlug = '';
  bool _posOnly = false;
  StreamSubscription<RealtimeEvent>? _realtimeSub;
  Timer? _refreshDebounce;

  void setMode({required bool posOnly}) {
    _posOnly = posOnly;
  }

  void bindTenant(String tenantSlug) {
    final slug = tenantSlug.trim();
    if (slug.isEmpty || slug == _tenantSlug) return;
    _tenantSlug = slug;
    RealtimeClient.instance.setChannels([
      tenantBookingsChannel(slug),
      tenantOrdersChannel(slug),
      tenantDashboardChannel(slug),
    ], source: 'pos');
  }

  /// Item setelah filter pencarian (customer / resource / no HP). Saat
  /// [includeBookings] false (mode pos_only), anchor booking disembunyikan -
  /// hanya sales-order yang tampil.
  List<PosActionItem> filtered(String query, {bool includeBookings = true, bool includeSalesOrders = true}) {
    final q = query.trim().toLowerCase();
    return items.where((it) {
      if (!includeBookings && it.kind == 'booking') return false;
      // Mode booking murni (booking_only): sales-order/POS tak berlaku - jangan
      // tampilkan bon kasir yang bocor dari feed.
      if (!includeSalesOrders && it.isSalesOrder) return false;
      if (q.isEmpty) return true;
      return it.customerName.toLowerCase().contains(q) ||
          it.resourceName.toLowerCase().contains(q) ||
          it.customerPhone.toLowerCase().contains(q) ||
          it.orderNumber.toLowerCase().contains(q) ||
          it.tableLabel.toLowerCase().contains(q);
    }).toList();
  }

  /// Kelompokkan item terfilter ke 4 lane, tiap lane tersortir prioritas→waktu.
  ({
    List<PosActionItem> prioritas,
    List<PosActionItem> live,
    List<PosActionItem> siap,
    List<PosActionItem> lainnya,
  }) lanes({String query = '', bool includeBookings = true, bool includeSalesOrders = true}) {
    final now = DateTime.now();
    final prioritas = <PosActionItem>[];
    final live = <PosActionItem>[];
    final siap = <PosActionItem>[];
    final lainnya = <PosActionItem>[];

    for (final it in filtered(query, includeBookings: includeBookings, includeSalesOrders: includeSalesOrders)) {
      switch (it.lane(now, windowMinutes)) {
        case PosActionLane.prioritas:
          prioritas.add(it);
        case PosActionLane.live:
          live.add(it);
        case PosActionLane.siap:
          siap.add(it);
        case PosActionLane.lainnya:
          lainnya.add(it);
      }
    }

    prioritas.sort(_compare);
    live.sort(_compare);
    siap.sort(_compare);
    lainnya.sort(_compare);
    return (prioritas: prioritas, live: live, siap: siap, lainnya: lainnya);
  }

  int _compare(PosActionItem a, PosActionItem b) {
    if (a.priority != b.priority) return a.priority.compareTo(b.priority);
    final ad = a.scheduledAt ?? a.endTime;
    final bd = b.scheduledAt ?? b.endTime;
    if (ad == null && bd == null) return 0;
    if (ad == null) return 1;
    if (bd == null) return -1;
    return ad.compareTo(bd);
  }

  Future<void> load({bool? posOnly}) async {
    final effectivePosOnly = posOnly ?? _posOnly;
    _posOnly = effectivePosOnly;
    _state = const AsyncValue.loading();
    notifyListeners();
    try {
      _state = AsyncValue.data(await _repo.actionFeed(windowMinutes: windowMinutes, posOnly: effectivePosOnly));
    } catch (e) {
      _state = AsyncValue.error(e);
    }
    notifyListeners();
  }

  /// Bungkam suara "pesanan masuk" sampai waktu ini - dipasang saat kasir
  /// melakukan aksi lokal (bayar/buka bon), supaya event realtime dari aksi
  /// sendiri tak ikut berbunyi. Statis: PosController tak perlu referensi
  /// instance feed.
  static DateTime _muteNotifyUntil = DateTime.fromMillisecondsSinceEpoch(0);

  /// Panggil setelah aksi tulis lokal (checkout, buka/ubah bon) agar notify
  /// pesanan masuk tidak berbunyi untuk aksi sendiri.
  static void muteIncomingSound([Duration window = const Duration(seconds: 5)]) {
    _muteNotifyUntil = DateTime.now().add(window);
  }

  /// Event yang berarti "transaksi/booking BARU masuk" → layak bunyi notify.
  bool _isIncomingNew(String type) =>
      type.endsWith('.created') ||
      type == 'payment.received' ||
      type == 'payment.succeeded';

  void _onRealtimeEvent(RealtimeEvent event) {
    final type = event.type.toLowerCase();
    if (type.isEmpty) return;
    if (!_isRelevantEvent(type, event)) return;
    debugPrint('[realtime.posfeed] react $type → reload');
    if (_isIncomingNew(type) && DateTime.now().isAfter(_muteNotifyUntil)) {
      BkSound.play(BkSoundEvent.notify);
    }
    _scheduleReload();
  }

  bool _isRelevantEvent(String type, RealtimeEvent event) {
    if (type.startsWith('booking.') ||
        type.startsWith('payment.') ||
        type.startsWith('session.') ||
        type.startsWith('order.')) {
      return true;
    }
    final channel = (event.channel ?? '').toLowerCase();
    return channel.contains(':bookings') ||
        channel.contains(':orders') ||
        channel.contains(':dashboard');
  }

  void _scheduleReload() {
    _refreshDebounce?.cancel();
    _refreshDebounce = Timer(const Duration(milliseconds: 350), load);
  }

  @override
  void dispose() {
    RealtimeClient.instance.clearChannels(source: 'pos');
    _refreshDebounce?.cancel();
    _realtimeSub?.cancel();
    super.dispose();
  }
}
