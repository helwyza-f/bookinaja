import 'dart:async';
import 'package:flutter/foundation.dart';
import '../data/sample_data.dart';
import '../models/booking.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../repositories/booking_repository.dart';
import '../repositories/pos_repository.dart';
import '../repositories/reports_repository.dart';
import '../models/pos_order.dart';
import '../ui/dashboard_tile.dart';

/// Ringkasan dashboard: omzet hari ini, sesi aktif, booking perlu perhatian.
class DashboardController extends ChangeNotifier {
  DashboardController(this._repo, {this.posRepo, this.reportsRepo}) {
    _realtimeSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
    // Koneksi pulih (reconnecting/connecting → connected) → muat ulang senyap,
    // agar Beranda yg dibuka saat offline tak tertinggal data kosong/basi.
    _statusSub = RealtimeBus.instance.status.listen((st) {
      final recovered = st == RealtimeConnectionState.connected &&
          _lastStatus != null && _lastStatus != RealtimeConnectionState.connected;
      _lastStatus = st;
      if (recovered) load(silent: true);
    });
  }
  StreamSubscription<RealtimeConnectionState>? _statusSub;
  RealtimeConnectionState? _lastStatus;
  final BookingRepository _repo;
  // Sumber POS — hanya dipakai di mode gabungan (booking_pos) agar Home juga
  // memuat omzet + order kasir yang perlu ditindak. Null di mode booking murni.
  final PosRepository? posRepo;
  final ReportsRepository? reportsRepo;

  bool loading = true;
  String? error;

  /// Naik tiap load SUKSES — widget lain (mis. kartu setup) bisa memuat ulang
  /// datanya sendiri sekali saat Beranda pulih dari offline.
  int loadEpoch = 0;

  int omzet = 0; // omzet booking (dari analytics-summary)
  int bookingsToday = 0;
  int needsAction = 0;
  int activeCount = 0;
  int upcomingCount = 0; // total booking akan datang (tak dipotong, untuk stat)
  List<LiveSession> live = const [];
  List<Booking> upcoming = const []; // beberapa booking berikutnya (soonest first)

  // ---- Izin (agar beranda degrade, bukan error, untuk staff izin terbatas) ----
  // Home selalu tampil untuk semua staff; tanpa cek izin, load() menembak
  // endpoint yang mungkin 403 → kartu "Gagal memuat". Flag ini melewati fetch
  // yang tak berizin sehingga Home tampil terbatas, bukan rusak.
  bool _canBookings = true;
  bool _canAnalytics = true;
  bool _canReports = true;
  bool _canPos = true;

  void setPermissions({required bool bookings, required bool analytics, required bool reports, required bool pos}) {
    _canBookings = bookings;
    _canAnalytics = analytics;
    _canReports = reports;
    _canPos = pos;
  }

  // ---- POS (mode booking_pos) ----
  /// Kasir aktif (booking_pos + posStandalone). Diselaraskan dari HomeShell.
  bool _kasirActive = false;
  bool get kasirActive => _kasirActive;

  /// Omzet POS standalone hari ini (kasir/self-order tanpa booking). analytics-
  /// summary hanya menjumlahkan grand_total booking, jadi tanpa ini omzet Home
  /// mengecil di mode gabungan. Dihitung dari selisih total laporan (booking+POS)
  /// dengan omzet booking.
  int posOmzet = 0;

  /// Order kasir yang masih terbuka (perlu ditindak: bon berjalan, belum bayar,
  /// atau menunggu verifikasi bukti). Sumber = daftar order terbuka — sama dengan
  /// "BUTUH PERHATIAN" di dashboard kasir, agar hitungannya konsisten lintas mode.
  List<PosOrder> posActionOrders = const [];
  int get posNeedsAction => posActionOrders.length;

  /// Omzet gabungan yang ditampilkan di hero: booking + POS standalone.
  int get omzetDisplay => omzet + posOmzet;

  /// Sesi live yang lewat jam selesai (< 24 jam) — perlu checkout/perpanjang.
  int get overtimeCount => live.where((s) => (s.remainingMin ?? 0) < 0).length;

  /// Sesi lewat > 24 jam = lupa ditutup. Dipisah dari [live] (paritas web).
  List<LiveSession> staleSessions = const [];
  int get staleCount => staleSessions.length;

  /// Booking SELESAI tapi belum lunas (ikut terkirim di /bookings/pos/active) —
  /// piutang, bukan sesi. Item "Belum lunas" (paritas classified.unpaid web).
  List<Booking> unpaidDone = const [];
  int get unpaidCount => unpaidDone.length;

  /// Sesi berjalan yang lewat jam selesai (< 24 jam).
  List<LiveSession> get overtimeSessions => live.where((s) => (s.remainingMin ?? 0) < 0).toList();

  /// Belum dimulai padahal jam selesai sudah lewat (tandai no-show/mulai/batal).
  List<Booking> overdueBookings = const [];
  int get overdueCount => overdueBookings.length;

  /// Sudah bayar tapi booking gugur → refund manual.
  List<Booking> refundBookings = const [];
  int get refundCount => refundBookings.length;

  /// Total aksi menunggu untuk hero — RUMUS SAMA dgn web (jumlah item
  /// "Perlu ditindak"): order kasir + belum ditutup + lewat waktu + lewat
  /// jadwal + perlu refund.
  int get needsActionTotal => posNeedsAction + staleCount + overtimeCount + overdueCount + unpaidCount + refundCount;
  StreamSubscription<RealtimeEvent>? _realtimeSub;
  Timer? _refreshDebounce;

  /// Mode kasir-saja (`pos_only`) tak punya booking: dashboard ini tak dipakai
  /// (Home merender _KasirDashboard). Bila false, load()/realtime jadi no-op
  /// agar tak ada panggilan endpoint booking yang terbuang / bisa 404.
  bool _bookingMode = true;

  /// Selaraskan dengan Mode Aplikasi. Saat kembali ke mode booking, muat ulang;
  /// saat pindah ke pos_only, kosongkan agar tak menyisakan data basi.
  void setBookingMode(bool enabled) {
    if (enabled == _bookingMode) return;
    _bookingMode = enabled;
    if (enabled) {
      load();
    } else {
      _refreshDebounce?.cancel();
      omzet = bookingsToday = needsAction = activeCount = 0;
      staleSessions = const [];
      unpaidDone = const [];
      overdueBookings = const [];
      refundBookings = const [];
      posOmzet = 0;
      posActionOrders = const [];
      live = const [];
      upcoming = const [];
      loading = false;
      error = null;
      notifyListeners();
    }
  }

  /// Selaraskan status kasir (booking_pos). Saat mati, bersihkan agregat POS agar
  /// tak menyisakan angka/aksi kasir di tenant yang berpindah ke booking murni.
  void setKasirActive(bool active) {
    if (active == _kasirActive) return;
    _kasirActive = active;
    if (!active) {
      posOmzet = 0;
      posActionOrders = const [];
      notifyListeners();
    } else if (_bookingMode) {
      load(silent: true);
    }
  }

  void _onRealtimeEvent(RealtimeEvent event) {
    if (!_bookingMode) return;
    final type = event.type.toLowerCase();
    if (type.isEmpty) return;
    if (!(type.startsWith('booking.') || type.startsWith('payment.') || type.startsWith('session.') || type.startsWith('order.') || type.startsWith('device.'))) return;
    debugPrint('[realtime.dashboard] react $type → reload');
    // Patch lokal memberi update kartu instan, tapi agregat (omzet/needsAction/
    // activeCount) tak ikut terpatch — selalu jadwalkan reload untuk rekonsiliasi.
    if (_patchLocal(event)) notifyListeners();
    _scheduleReload();
  }

  bool _patchLocal(RealtimeEvent event) {
    final type = event.type.toLowerCase();
    final summary = event.summary;

    if (type.startsWith('booking.') || type.startsWith('payment.') || type.startsWith('session.')) {
      final id = '${event.refs['booking_id'] ?? event.entityId ?? ''}'.trim();
      if (id.isEmpty) return false;
      final current = List<Booking>.from(upcoming);
      final idx = current.indexWhere((b) => b.id == id);
      if (idx >= 0) {
        current[idx] = current[idx].copyWith(
          customer: _stringOf(summary['customer_name'], current[idx].customer),
          resource: _stringOf(summary['resource_name'], current[idx].resource),
          status: _statusFrom(summary, current[idx].status),
          total: _intOf(summary['grand_total'], current[idx].total),
          paid: _intOf(summary['paid_amount'], current[idx].paid),
          startAt: _dateOf(summary['start_time']) ?? current[idx].startAt,
          payStatus: _stringOf(summary['payment_status'], current[idx].payStatus),
        );
        upcoming
          ..clear()
          ..addAll(current);
        return true;
      }
      return false;
    }
    return false;
  }

  BookingStatus _statusFrom(Map<String, dynamic> summary, BookingStatus fallback) {
    final raw = '${summary['status'] ?? ''}'.trim();
    final pay = '${summary['payment_status'] ?? ''}'.trim();
    if (raw.isEmpty && pay.isEmpty) return fallback;
    return bookingStatusFrom(raw, paymentStatus: pay.isEmpty ? null : pay);
  }

  int _intOf(dynamic value, int fallback) => value is num ? value.round() : int.tryParse(value?.toString() ?? '') ?? fallback;
  String _stringOf(dynamic value, String fallback) {
    final s = value?.toString().trim() ?? '';
    return s.isEmpty ? fallback : s;
  }
  DateTime? _dateOf(dynamic value) => DateTime.tryParse(value?.toString() ?? '')?.toLocal();

  void _scheduleReload() {
    _refreshDebounce?.cancel();
    _refreshDebounce = Timer(const Duration(milliseconds: 350), () {
      load(silent: true);
    });
  }

  static String _ymd(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

  /// [silent] = rekonsiliasi di latar tanpa menampilkan skeleton (dipakai reload
  /// dari event realtime). Kartu tetap tampil dengan angka lama sampai data baru
  /// tiba; kegagalan silent dibiarkan (tak menimpa data ke layar error).
  Future<void> load({bool silent = false}) async {
    if (!_bookingMode) return; // pos_only: dashboard ini tak dipakai
    if (!silent) {
      loading = true;
      error = null;
      notifyListeners();
    }
    try {
      // Fetch hanya yang berizin (staff tanpa analytics.read/bookings.read tetap
      // dapat Home terbatas alih-alih 403). summaryToday→analytics.read;
      // activeSessions & listAll→bookings.read.
      final r = await Future.wait([
        _canAnalytics ? _repo.summaryToday() : Future.value(null),
        _canBookings ? _repo.activeSessions() : Future.value(const <LiveSession>[]),
        // Jendela 60 hari ke belakang (perlu tindakan/refund) s.d. 30 hari ke
        // depan (akan datang) — bukan seluruh histori booking.
        _canBookings
            ? _repo.listAll(from: _ymd(DateTime.now().subtract(const Duration(days: 60))), to: _ymd(DateTime.now().add(const Duration(days: 30))))
            : Future.value(const <Booking>[]),
      ]);
      final s = r[0] as ({int omzet, int bookingsToday})?;
      omzet = s?.omzet ?? 0;
      bookingsToday = s?.bookingsToday ?? 0;
      final fromPos = r[1] as List<LiveSession>;
      unpaidDone = fromPos.where((s) => !s.isRunning).map((s) => Booking(
            id: s.id,
            code: s.code,
            customer: s.customer,
            resource: s.resource,
            time: '',
            status: BookingStatus.done,
            total: s.total,
            paid: s.paid,
            startAt: s.startAt,
            endAt: s.endAt,
            payStatus: s.payStatus,
          )).toList()
        ..sort((a, b) => (a.startAt ?? DateTime(0)).compareTo(b.startAt ?? DateTime(0)));
      final allLive = fromPos.where((s) => s.isRunning).toList();
      bool stale(LiveSession s) => (s.remainingMin ?? 0) < -kStaleSessionMin;
      staleSessions = allLive.where(stale).toList()
        ..sort((a, b) => (a.remainingMin ?? 0).compareTo(b.remainingMin ?? 0));
      // Paling mendesak dulu (lewat → hampir habis → sisanya), paritas web.
      live = allLive.where((s) => !stale(s)).toList()
        ..sort((a, b) => (a.remainingMin ?? 1 << 30).compareTo(b.remainingMin ?? 1 << 30));
      activeCount = live.length;
      final bookings = r[2] as List<Booking>;
      final nowTs = DateTime.now();
      // Terlama dulu (paling lama terbengkalai di atas), paritas web.
      overdueBookings = bookings.where((b) =>
          (b.status == BookingStatus.pending || b.status == BookingStatus.dp ||
              b.status == BookingStatus.review || b.status == BookingStatus.paid) &&
          b.endAt != null && b.endAt!.isBefore(nowTs)).toList()
        ..sort((a, b) => (a.startAt ?? nowTs).compareTo(b.startAt ?? nowTs));
      refundBookings = bookings.where((b) => b.needsRefund).toList()
        ..sort((a, b) => (a.startAt ?? nowTs).compareTo(b.startAt ?? nowTs));
      needsAction = overdueCount + refundCount;
      // "Akan datang": belum mulai (start > now), bukan sesi live / batal.
      // Ambil beberapa yang paling dekat saja — home cuma glance.
      // Kecualikan id yang sudah ada di SESI AKTIF (sesi dimulai lebih awal dari
      // jam terjadwal → startAt masih di depan tapi sudah live), supaya satu
      // booking tak muncul di dua section sekaligus.
      final now = DateTime.now();
      final liveIds = allLive.map((s) => s.id).where((id) => id.isNotEmpty).toSet();
      upcoming = bookings
          .where((b) => b.startAt != null && b.startAt!.isAfter(now) &&
              b.status != BookingStatus.live && b.status != BookingStatus.cancelled &&
              !liveIds.contains(b.id))
          .toList()
        ..sort((a, b) => a.startAt!.compareTo(b.startAt!));
      upcomingCount = upcoming.length;
      if (upcoming.length > kDashRows) upcoming = upcoming.sublist(0, kDashRows);
      error = null; // sukses (juga reload senyap) → pulih dari offline
      loadEpoch++;
    } catch (e) {
      if (!silent) error = e.toString();
    }
    // Mode booking_pos: muat sisi POS (omzet standalone + order perlu ditindak)
    // agar Home menampilkan gambaran gabungan, bukan booking saja. Best-effort:
    // kegagalan/izin kurang tak menimpa data booking yang sudah tampil.
    await _loadPos();
    loading = false;
    notifyListeners();
  }

  /// Muat agregat POS untuk mode booking_pos. Dipisah agar kegagalannya (mis.
  /// staff tanpa izin laporan) tak menggagalkan seluruh dashboard.
  Future<void> _loadPos() async {
    if (!_bookingMode || !_kasirActive) return;
    final pos = posRepo;
    final reports = reportsRepo;
    if (pos != null && _canPos) {
      try {
        // Semua order terbuka dianggap perlu ditindak (bon berjalan / belum
        // bayar / menunggu verifikasi) — konsisten dengan dashboard kasir.
        posActionOrders = await pos.listOpenOrders();
      } catch (_) {
        // Biarkan daftar lama; jangan kosongkan agar badge tak berkedip.
      }
    }
    // Omzet POS = total laporan (booking + POS) − omzet booking. Endpoint laporan
    // butuh izin reports.read; bila 403/gagal, posOmzet tetap 0 → hero jatuh ke
    // omzet booking (perilaku lama) alih-alih menampilkan angka salah.
    if (reports != null && _canReports) {
      try {
        final now = DateTime.now();
        final today = DateTime(now.year, now.month, now.day);
        final (bundle, _) = await reports.overview(from: today, to: today);
        final combined = bundle.omzet;
        posOmzet = combined > omzet ? combined - omzet : 0;
      } catch (_) {
        posOmzet = 0;
      }
    }
  }

  @override
  void dispose() {
    _refreshDebounce?.cancel();
    _realtimeSub?.cancel();
    _statusSub?.cancel();
    super.dispose();
  }
}
