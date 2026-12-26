import 'package:flutter/material.dart' show DateTimeRange;
import 'dart:async';
import 'package:flutter/foundation.dart';
import '../models/booking.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../repositories/booking_repository.dart';
import 'async_value.dart';
import '../utils/biz_time.dart';

/// Sumbu waktu untuk tab List booking (ortogonal thd filter resource).
/// Rentang waktu daftar - sama dengan web: Hari ini / 7 hari / Custom.
enum BookingListTime { today, week, custom }

/// Memuat & menyaring daftar booking.
class BookingsController extends ChangeNotifier {
  BookingsController(this._repo) {
    _realtimeSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
  }
  final BookingRepository _repo;

  AsyncValue<List<Booking>> _state = const AsyncValue.loading();
  AsyncValue<List<Booking>> get state => _state;

  String query = ''; // cari nama / kode
  // Tab List berorientasi RESOURCE (bukan status): filter per resource + waktu.
  // Status pembayaran tetap tampil sbg pill info per baris; aksinya di detail/POS.
  String resourceFilter = ''; // '' = semua resource
  BookingListTime timeMode = BookingListTime.today;
  DateTimeRange? customRange; // dipakai saat timeMode == custom (null = semua)
  // Urut "Terbaru dibuat": urut waktu dibuat (terbaru di atas), dan filter
  // waktu memakai tanggal dibuat - sama dengan web.
  bool sortByCreated = false;
  StreamSubscription<RealtimeEvent>? _realtimeSub;
  Timer? _refreshDebounce;

  // Jendela data yang dimuat dari server - per rentang yg dibutuhkan view aktif
  // (List = filter aktif, Kalender = bulan tampil, Okupansi = hari ini), bukan
  // seluruh histori booking. Default: hari ini.
  DateTimeRange? _window = _todayWindow();
  bool _windowByCreated = false;
  late String _windowKey = _keyOf(_window, false);

  static DateTimeRange _todayWindow() {
    final now = bizNow();
    final t = bizDate(now.year, now.month, now.day);
    return DateTimeRange(start: t, end: t.add(const Duration(days: 1)));
  }

  static String _keyOf(DateTimeRange? r, bool byCreated) =>
      r == null ? 'all|$byCreated' : '${r.start.toIso8601String()}|${r.end.toIso8601String()}|$byCreated';

  /// Pastikan data yang dimuat mencakup [range] ([start, end), null = tanpa
  /// batas tanggal, dibatasi server). Tak memuat ulang bila sama.
  void useWindow(DateTimeRange? range, {bool byCreated = false}) {
    final key = _keyOf(range, byCreated);
    if (key == _windowKey) return;
    _windowKey = key;
    _window = range;
    _windowByCreated = byCreated;
    load(silent: true);
  }

  static String _ymd(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  /// Daftar resource unik dari data (untuk chip filter). Urut alfabet.
  List<String> get resources {
    final set = (_state.data ?? const [])
        .map((b) => b.resource.trim())
        .where((r) => r.isNotEmpty)
        .toSet()
        .toList()
      ..sort();
    return set;
  }

  List<Booking> get filtered {
    Iterable<Booking> list = _state.data ?? const [];
    if (resourceFilter.isNotEmpty) {
      list = list.where((b) => b.resource.trim() == resourceFilter);
    }
    final range = _activeRange();
    if (range != null) {
      list = list.where((b) {
        final d = sortByCreated ? (b.createdAt ?? b.startAt) : b.startAt;
        if (d == null) return false;
        return !d.isBefore(range.start) && d.isBefore(range.end);
      });
    }
    final q = query.trim().toLowerCase();
    if (q.isNotEmpty) {
      list = list.where((b) => b.customer.toLowerCase().contains(q) || b.code.toLowerCase().contains(q));
    }
    // Urut jadwal (paling awal dulu) - konteks operasional per resource.
    final out = list.toList()
      ..sort((a, b) => sortByCreated
          ? (b.createdAt ?? DateTime(0)).compareTo(a.createdAt ?? DateTime(0))
          : (a.startAt ?? DateTime(0)).compareTo(b.startAt ?? DateTime(0)));
    return out;
  }

  void setResource(String r) {
    resourceFilter = resourceFilter == r ? '' : r;
    notifyListeners();
  }

  /// Fokuskan tab List ke satu resource untuk hari ini (dipakai saat tap nama
  /// room di grid Okupansi). Set langsung (bukan toggle) + bersihkan pencarian.
  void focusResourceToday(String r) {
    resourceFilter = r;
    timeMode = BookingListTime.today;
    query = '';
    notifyListeners();
  }

  /// Rentang aktif [start, end). "7 hari" = 7 hari ke depan untuk urut jadwal,
  /// 7 hari terakhir untuk "Terbaru dibuat" (booking dibuat tak mungkin di masa depan).
  /// Rentang aktif publik (utk label konteks di UI).
  DateTimeRange? get activeRange => _activeRange();

  DateTimeRange? _activeRange() {
    final now = bizNow();
    final today = bizDate(now.year, now.month, now.day);
    switch (timeMode) {
      case BookingListTime.today:
        return DateTimeRange(start: today, end: today.add(const Duration(days: 1)));
      case BookingListTime.week:
        return sortByCreated
            ? DateTimeRange(start: today.subtract(const Duration(days: 6)), end: today.add(const Duration(days: 1)))
            : DateTimeRange(start: today, end: today.add(const Duration(days: 7)));
      case BookingListTime.custom:
        final r = customRange;
        if (r == null) return null;
        final s = bizDate(r.start.year, r.start.month, r.start.day);
        final e = bizDate(r.end.year, r.end.month, r.end.day).add(const Duration(days: 1));
        return DateTimeRange(start: s, end: e);
    }
  }

  void setCustomRange(DateTimeRange? r) {
    timeMode = BookingListTime.custom;
    customRange = r;
    notifyListeners();
  }

  void setSortByCreated(bool v) {
    sortByCreated = v;
    notifyListeners();
  }

  void setTimeMode(BookingListTime m) {
    timeMode = m;
    notifyListeners();
  }

  void setQuery(String q) {
    query = q;
    notifyListeners();
  }

  /// Sisipkan booking baru di atas daftar (dipakai flow buat booking / demo).
  void addLocal(Booking b) {
    final current = List<Booking>.from(_state.data ?? const []);
    current.insert(0, b);
    _state = AsyncValue.data(current);
    notifyListeners();
  }

  void _onRealtimeEvent(RealtimeEvent event) {
    final type = event.type.toLowerCase();
    if (type.isEmpty) return;
    if (!(type.startsWith('booking.') || type.startsWith('payment.') || type.startsWith('session.') || type.startsWith('order.'))) return;
    debugPrint('[realtime.bookings] react $type → reload');
    final patched = _patchLocal(event);
    if (patched) {
      notifyListeners();
      return;
    }
    _scheduleReload();
  }

  bool _patchLocal(RealtimeEvent event) {
    final id = '${event.refs['booking_id'] ?? event.entityId ?? ''}'.trim();
    if (id.isEmpty || _state.data == null) return false;

    final summary = event.summary;
    final code = '${summary['booking_code'] ?? summary['code'] ?? ''}'.trim();
    final customer = '${summary['customer_name'] ?? summary['customer'] ?? ''}'.trim();
    final resource = '${summary['resource_name'] ?? summary['resource'] ?? ''}'.trim();
    final statusRaw = '${summary['status'] ?? ''}'.trim().toLowerCase();
    final paymentStatus = '${summary['payment_status'] ?? ''}'.trim().toLowerCase();
    final total = _intOrNull(summary['grand_total'] ?? summary['total']);
    final paid = _intOrNull(summary['paid_amount'] ?? summary['paid']);
    final startTime = _dateOf(summary['start_time']);

    final current = List<Booking>.from(_state.data ?? const []);
    var changed = false;
    final next = <Booking>[];
    for (final item in current) {
      if (item.id != id) {
        next.add(item);
        continue;
      }
      changed = true;
      final patched = item.copyWith(
        code: code.isNotEmpty ? code : null,
        customer: customer.isNotEmpty ? customer : null,
        resource: resource.isNotEmpty ? resource : null,
        status: _bookingStatusFromEvent(item, statusRaw, paymentStatus),
        total: (total != null && total > 0) ? total : null,
        paid: paid,
        startAt: startTime ?? item.startAt,
        payStatus: paymentStatus.isNotEmpty ? paymentStatus : null,
      );
      next.add(patched);
    }
    if (!changed) return false;
    _state = AsyncValue.data(next);
    return true;
  }

  BookingStatus _bookingStatusFromEvent(Booking current, String statusRaw, String paymentStatus) {
    if (statusRaw.isNotEmpty) {
      return bookingStatusFrom(statusRaw, paymentStatus: paymentStatus.isNotEmpty ? paymentStatus : null);
    }
    return current.status;
  }

  int? _intOrNull(dynamic v) {
    if (v == null) return null;
    if (v is num) return v.round();
    return int.tryParse('$v');
  }
  DateTime? _dateOf(dynamic v) => DateTime.tryParse('${v ?? ''}')?.biz;

  void _scheduleReload() {
    _refreshDebounce?.cancel();
    _refreshDebounce = Timer(const Duration(milliseconds: 350), () {
      load(silent: true);
    });
  }

  /// [silent] = refresh di latar tanpa mengosongkan daftar ke skeleton (dipakai
  /// reload dari event realtime, agar tak berkedip). Bila gagal saat silent &
  /// masih ada data, pertahankan data lama daripada memunculkan layar error.
  Future<void> load({bool silent = false}) async {
    if (!silent || !_state.hasData) {
      _state = const AsyncValue.loading();
      notifyListeners();
    }
    try {
      final w = _window;
      final key = _windowKey;
      final data = await _repo.listAll(
        from: w == null ? null : _ymd(w.start),
        to: w == null ? null : _ymd(w.end.subtract(const Duration(days: 1))),
        by: _windowByCreated ? 'created' : null,
      );
      if (key != _windowKey) return; // jendela sudah berganti; respons usang
      _state = AsyncValue.data(data);
    } catch (e) {
      if (!silent || !_state.hasData) _state = AsyncValue.error(e);
    }
    notifyListeners();
  }

  @override
  void dispose() {
    _refreshDebounce?.cancel();
    _realtimeSub?.cancel();
    super.dispose();
  }
}
