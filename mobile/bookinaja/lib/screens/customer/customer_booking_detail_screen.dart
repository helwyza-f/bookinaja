import '../../models/menu_item.dart';
import '../../ui/option_picker_sheet.dart';
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../utils/calendar_link.dart';

import '../../theme.dart';
import '../../ui/mascot.dart';
import '../../ui/adaptive_sheet.dart';
import '../../ui/skeletons.dart';
import '../../ui/error_text.dart';
import '../../models/booking_detail.dart';
import '../../ui/detail_kit.dart';
import '../../realtime/realtime_bus.dart';
import '../../realtime/realtime_channels.dart';
import '../../realtime/realtime_client.dart';
import '../../realtime/realtime_event.dart';
import '../../repositories/customer_booking_repository.dart';
import '../../repositories/loyalty_repository.dart';
import 'loyalty_card_detail_screen.dart';
import '../../repositories/reviews_repository.dart';
import '../../models/review.dart';
import '../../ui/session_widgets.dart';
import '../../ui/toast.dart';
import 'customer_payment_screen.dart';
import 'review_form.dart';
import 'tenant_profile_screen.dart';
import 'review_widgets.dart';

/// Detail satu booking milik customer: jadwal, rincian pesanan, status & riwayat
/// pembayaran, plus aksi - lanjut bayar / batalkan / reschedule, dan live-session
/// (mulai/selesai/perpanjang, tambah F&B & add-on) saat sesi berjalan. Live via
/// realtime channel booking customer.
class CustomerBookingDetailScreen extends StatefulWidget {
  const CustomerBookingDetailScreen({super.key, required this.bookingId});
  final String bookingId;

  @override
  State<CustomerBookingDetailScreen> createState() => _CustomerBookingDetailScreenState();
}

class _CustomerBookingDetailScreenState extends State<CustomerBookingDetailScreen> {
  // State langsung (bukan FutureBuilder+Future.value yg rapuh soal rebuild dari
  // realtime): _data = detail terakhir, _error = gagal load awal. _data==null &&
  // _error==null → skeleton. setState(_data=...) dijamin memicu rebuild.
  BookingDetail? _data;
  Object? _error;
  bool _busy = false;

  // Realtime: dengarkan bus global, filter event booking ini, lalu refresh
  // senyap (tanpa spinner). Channel WS didaftarkan setelah customer_id diketahui.
  static const _rtSource = 'customer-booking-detail';
  StreamSubscription<RealtimeEvent>? _rtSub;
  Timer? _rtDebounce;
  Timer? _pollTimer;
  bool _rtStarted = false;

  @override
  void initState() {
    super.initState();
    _load();
    _rtSub = RealtimeBus.instance.events.listen(_onRealtimeEvent);
    // Jaring pengaman bila event realtime terlewat (WS sempat putus): selagi
    // booking belum final, poll senyap tiap 10 dtk agar aksi admin (verifikasi/
    // tolak/konfirmasi) terlihat tanpa pull-to-refresh. Realtime tetap jalur cepat.
    _pollTimer = Timer.periodic(const Duration(seconds: 10), (_) => _poll());
  }

  @override
  void dispose() {
    _rtSub?.cancel();
    _rtDebounce?.cancel();
    _pollTimer?.cancel();
    RealtimeClient.instance.clearChannels(source: _rtSource);
    super.dispose();
  }

  /// Muat awal (dengan skeleton bila belum ada data). Menyetel _data langsung →
  /// rebuild pasti terjadi.
  Future<void> _load() async {
    try {
      final d = await context.read<CustomerBookingRepository>().detail(widget.bookingId);
      if (mounted) setState(() { _data = d; _error = null; });
    } catch (e) {
      if (mounted) setState(() { _error = e; });
    }
  }

  void _poll() {
    if (!mounted) return;
    final d = _data;
    if (d != null) {
      // Stop poll HANYA bila benar-benar tuntas: status final + pembayaran beres +
      // tak ada verifikasi tertunda. Booking bisa 'completed' tapi pembayaran masih
      // 'menunggu verifikasi' (mis. verifikasi admin belum sinkron) → tetap poll.
      final settled = d.isPaymentSettled || d.balanceDue <= 0;
      if (d.isFinal && settled && !d.hasPendingVerification) return;
    }
    _bgRefresh();
  }

  Future<void> _refresh() => _load();

  /// Daftarkan channel WS milik customer untuk booking ini (sekali, setelah
  /// customer_id diketahui dari detail pertama).
  void _startRealtime(String customerId) {
    if (_rtStarted || customerId.isEmpty) return;
    _rtStarted = true;
    RealtimeClient.instance.setChannels(
      [customerBookingChannel(customerId, widget.bookingId)],
      source: _rtSource,
    );
  }

  void _onRealtimeEvent(RealtimeEvent event) {
    final type = event.type.toLowerCase();
    if (!(type.startsWith('booking.') ||
        type.startsWith('payment.') ||
        type.startsWith('session.') ||
        type.startsWith('order.'))) {
      return;
    }
    final id = '${event.refs['booking_id'] ?? event.entityId ?? ''}'.trim();
    if (id != widget.bookingId) return;
    // Debounce: satu aksi backend bisa memicu beberapa event beruntun.
    _rtDebounce?.cancel();
    _rtDebounce = Timer(const Duration(milliseconds: 350), _bgRefresh);
  }

  /// Ambil ulang detail lalu ganti future dengan hasil yang sudah komplet,
  /// sehingga tak memunculkan spinner (beda dari [_refresh]).
  Future<void> _bgRefresh() async {
    try {
      final d = await context.read<CustomerBookingRepository>().detail(widget.bookingId);
      // setState(_data=d) → FutureBuilder-free, rebuild dijamin dari realtime.
      if (mounted) setState(() { _data = d; _error = null; });
    } catch (_) {
      // Abaikan; layar tetap menampilkan data terakhir yang valid.
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: const Text('Detail Booking', style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: Builder(
        builder: (context) {
          final d = _data;
          if (d == null) {
            if (_error != null) {
              return StateView(
                mascot: MascotPose.error,
                icon: Icons.wifi_off_rounded,
                color: BK.crit,
                title: 'Gagal memuat booking',
                hint: friendlyError(_error),
                action: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent),
                  onPressed: _refresh,
                  child: const Text('Coba lagi'),
                ),
              );
            }
            return const BKDetailSkeleton();
          }
          // Daftarkan channel realtime setelah customer_id diketahui (sekali).
          if (!_rtStarted && d.customerId.isNotEmpty) {
            WidgetsBinding.instance.addPostFrameCallback((_) => _startRealtime(d.customerId));
          }
          return RefreshIndicator(
            onRefresh: _refresh,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
              children: [
                _hero(d),
                if (d.tenantId.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  LoyaltyEarnStrip(
                    tenantId: d.tenantId,
                    earned: d.statusRaw == 'completed' && d.isPaymentSettled,
                    grandTotal: d.grandTotal,
                    rewardAttached: d.loyaltyRewardValue > 0,
                    // Pakai: booking berjalan & masih ada tagihan. Lepas: cukup berjalan.
                    canUseReward: _canEditNote(d) && d.balanceDue > 0,
                    canReleaseReward: _canEditNote(d),
                    onToggleReward: _busy
                        ? null
                        : (attach) => _runAction(
                              () => context.read<CustomerBookingRepository>().setLoyaltyReward(widget.bookingId, attach: attach),
                              success: attach ? 'Hadiah dipakai di booking ini' : 'Hadiah dilepas',
                            ),
                  ),
                ],
                if (d.needsRefund) ...[
                  const SizedBox(height: 12),
                  _refundBanner(d),
                ],
                if (_holdActive(d)) ...[
                  const SizedBox(height: 12),
                  _holdBanner(d),
                ],
                if (d.isActive && (d.enableFnb || d.enableAddons)) ...[
                  const SizedBox(height: 12),
                  _sessionExtras(d),
                ],
                // Hanya tampil bila tenant mengizinkan ubah-jadwal mandiri
                // (can_customer_reschedule dari backend). Tanpa ini tombol muncul
                // walau tenant matikan setting → gagal saat ditekan.
                if (d.canCustomerReschedule) ...[
                  const SizedBox(height: 12),
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                        foregroundColor: BK.accent, side: const BorderSide(color: BK.line), minimumSize: const Size.fromHeight(46)),
                    onPressed: () => _rescheduleSheet(d),
                    icon: const Icon(Icons.edit_calendar_outlined, size: 18),
                    label: const Text('Ubah jadwal', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ],
                // Simpan jadwal ke Google Calendar pelanggan (booking yang akan datang).
                if (_canAddToCalendar(d)) ...[
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                        foregroundColor: BK.ink2, side: const BorderSide(color: BK.line), minimumSize: const Size.fromHeight(46)),
                    onPressed: () => _addToCalendar(d),
                    icon: const Icon(Icons.event_available_outlined, size: 18),
                    label: const Text('Simpan ke Google Calendar', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ],
                // Satu baris "langkah berikutnya" untuk booking terkonfirmasi yang
                // menunggu waktu sesi (menggantikan kartu Langkah 1-2-3 yang tebal
                // & redundan dengan hint pembayaran + action bar).
                if (d.statusRaw == 'confirmed') ...[
                  const SizedBox(height: 10),
                  _hintLine(Icons.info_outline, _nextStep(d)),
                ],
                if (d.options.isNotEmpty || d.orders.isNotEmpty) ...[
                  _sectionLabel('Rincian'),
                  _itemsCard(d),
                ],
                if (d.cancelCutoffPassed) ...[
                  const SizedBox(height: 12),
                  _cutoffNote(d),
                ],
                if (d.customerNote.isNotEmpty || _canEditNote(d)) ...[
                  _sectionLabel('Pesan untuk bisnis'),
                  _noteCard(d),
                ],
                _sectionLabel('Pembayaran'),
                _paymentCard(d),
                if (d.attempts.isNotEmpty) ...[
                  _sectionLabel('Riwayat pembayaran'),
                  _attemptsCard(d),
                ],
                // Timeline aktivitas - komponen bersama (paritas admin): ikon/warna
                // per-event + lipat kejadian lama. Dulu hanya ada di web & admin.
                if (d.events.isNotEmpty) ...[
                  _sectionLabel('Timeline'),
                  DetailTimeline(entries: [for (final e in d.events) _bookingEntry(e)]),
                ],
                if (d.cancellationReason.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  _cancelReasonCard(d),
                ],
                if (d.statusRaw == 'completed') ...[
                  const SizedBox(height: 12),
                  _reviewCta(d),
                ],
                // Loop retensi: booking selesai/batal → "Booking lagi" balik ke tenant.
                if (d.tenantSlug.isNotEmpty && (d.statusRaw == 'completed' || d.statusRaw == 'cancelled')) ...[
                  const SizedBox(height: 12),
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                        foregroundColor: BK.accent,
                        side: const BorderSide(color: BK.accent),
                        minimumSize: const Size.fromHeight(46)),
                    onPressed: () => Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) => TenantProfileScreen(slug: d.tenantSlug, fallbackName: d.tenantName))),
                    icon: const Icon(Icons.replay_rounded, size: 18),
                    label: const Text('Booking lagi', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ],
              ],
            ),
          );
        },
      ),
      bottomNavigationBar: _data == null ? null : (_actionBar(_data!) ?? const SizedBox.shrink()),
    );
  }

  // --- Hero seragam (detail_kit): resource + status/pembayaran + jadwal + timer ---
  Widget _hero(BookingDetail d) {
    final status = _statusChip(d);
    return DetailHero(
      title: d.resourceName,
      subtitle: d.sessionLabel,
      chips: [
        DetailHeroChip(status.$1, dot: status.$2),
        DetailHeroChip(d.paymentLabel, dot: d.isPaymentSettled ? BK.live : BK.pend),
      ],
      tiles: d.hasSchedule
          ? [
              DetailHeroTile(Icons.event_outlined, 'Tanggal', d.dateLabel),
              DetailHeroTile(Icons.schedule, 'Jam', d.timeRangeLabel),
            ]
          : const [],
      footer: (d.isActive && d.endTime.isNotEmpty)
          ? Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: .15), borderRadius: BorderRadius.circular(BK.rSm)),
              child: SessionTimer(endIso: d.endTime),
            )
          : null,
    );
  }

  // Label + warna titik status untuk chip hero.
  (String, Color) _statusChip(BookingDetail d) {
    switch (d.statusRaw) {
      case 'active':
      case 'ongoing':
        return ('Berjalan', BK.live);
      case 'completed':
        return ('Selesai', BK.accent);
      case 'cancelled':
        return ('Dibatalkan', BK.crit);
      case 'no_show':
        return ('Tidak hadir', BK.crit);
      case 'confirmed':
        return ('Terkonfirmasi', BK.accent);
      default:
        return ('Menunggu', BK.pend);
    }
  }

  // Baris petunjuk ringkas (satu kalimat) - pengganti kartu Langkah.
  Widget _hintLine(IconData icon, String text) => Container(
        padding: const EdgeInsets.all(11),
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, size: 16, color: BK.ink3),
            const SizedBox(width: 8),
            Expanded(
              child: Text(text, style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.45)),
            ),
          ],
        ),
      );

  // --- Tambah pesanan saat sesi berjalan (F&B / add-on) ---
  Widget _sessionExtras(BookingDetail d) => Row(
        children: [
          if (d.enableFnb)
            Expanded(
              child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: BK.ink,
                  side: const BorderSide(color: BK.line),
                  backgroundColor: BK.card,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                ),
                onPressed: _busy ? null : () => _addFnb(),
                icon: const Icon(Icons.ramen_dining, size: 18, color: BK.accent),
                label: const Text('Tambah Menu', style: BKText.bodyMd),
              ),
            ),
          if (d.enableFnb && d.enableAddons) const SizedBox(width: 10),
          if (d.enableAddons)
            Expanded(
              child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  foregroundColor: BK.ink,
                  side: const BorderSide(color: BK.line),
                  backgroundColor: BK.card,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                ),
                onPressed: _busy ? null : () => _addAddon(d),
                icon: const Icon(Icons.add_circle_outline, size: 18, color: BK.accent),
                label: const Text('Add-on', style: BKText.bodyMd),
              ),
            ),
        ],
      );

  Future<void> _addFnb() async {
    final repo = context.read<CustomerBookingRepository>();
    var menu = <MenuItem>[];
    final cart = await showAdaptiveSheet<List<({String id, int qty})>>(
      context: context,
      backgroundColor: BK.bg,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (_) => CartPickerSheet<MenuItem>(
        title: 'Tambah Menu',
        load: () async => menu = await repo.fnbMenu(widget.bookingId),
        idOf: (m) => m.id,
        labelOf: (m) => m.name,
        priceOf: (m) => m.price,
        categoryOf: (m) => m.category,
      ),
    );
    if (cart == null || cart.isEmpty || !mounted) return;
    // Pilih opsi/varian (Gelas/Cup, ukuran) utk menu yang punya.
    final picked = await resolveMenuOptions(context, cart, menu);
    if (picked == null || picked.isEmpty || !mounted) return;
    final n = picked.fold(0, (s, e) => s + e.qty);
    await _runAction(() async {
      for (final e in picked) {
        await repo.addFnb(widget.bookingId, fnbItemId: e.id, quantity: e.qty, choiceIds: e.choiceIds);
      }
    }, success: '$n item menu ditambahkan');
  }

  Future<void> _addAddon(BookingDetail d) async {
    final repo = context.read<CustomerBookingRepository>();
    final picked = await showAdaptiveSheet<List<({String id, int qty})>>(
      context: context,
      backgroundColor: BK.bg,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (_) => CartPickerSheet<ResourceAddonSimple>(
        title: 'Tambah add-on',
        load: () async => d.resourceAddons,
        idOf: (a) => a.id,
        labelOf: (a) => a.name,
        priceOf: (a) => a.price,
      ),
    );
    if (picked == null || picked.isEmpty || !mounted) return;
    final n = picked.fold(0, (s, e) => s + e.qty);
    await _runAction(() async {
      for (final e in picked) {
        // Backend add-on menerima satu item_id per panggilan; ulang sejumlah qty.
        for (var k = 0; k < e.qty; k++) {
          await repo.addAddon(widget.bookingId, e.id);
        }
      }
    }, success: '$n add-on ditambahkan');
  }

  // Kalimat langkah berikutnya - mirror resolveNextStep, disesuaikan mobile
  // (aksi inline di layar ini, bukan halaman live terpisah).
  String _nextStep(BookingDetail d) {
    final p = d.paymentStatus;
    final s = d.statusRaw;
    if (p == 'awaiting_verification') {
      return 'Tunggu admin tenant menyelesaikan verifikasi pembayaranmu.';
    }
    if (d.depositAmount > 0 && p == 'pending') {
      return d.isFullMode
          ? 'Selesaikan pembayaran penuh dulu agar sesi bisa diaktifkan tepat waktu.'
          : 'Selesaikan DP dulu agar sesi bisa diaktifkan tepat waktu.';
    }
    if (s == 'pending' || s == 'confirmed') {
      return 'Saat sudah tiba di jadwal, tekan "Mulai sesi" untuk mengaktifkan.';
    }
    if (s == 'active' || s == 'ongoing') {
      return 'Pakai tombol di bawah untuk perpanjang durasi atau mengakhiri sesi.';
    }
    // Sisa nyata = total − dibayar (balanceDue = total − max(dibayar, DP)).
    final due = p == 'settled' ? 0 : (d.grandTotal - d.paidAmount).clamp(0, d.grandTotal);
    if (s == 'completed' && due > 0) {
      // Bayar online hanya untuk pending/partial_paid; selain itu dilunasi di lokasi.
      final online = p == 'pending' || p == 'partial_paid' || p == 'failed' || p == 'expired';
      return online
          ? 'Sesi selesai. Lanjutkan pelunasan lewat tombol pembayaran.'
          : 'Sesi selesai. Masih ada sisa tagihan Rp${rupiah(due)}, lunasi di tempat/kasir.';
    }
    if (s == 'completed') {
      return 'Booking selesai dan tidak ada langkah yang tertinggal.';
    }
    return 'Pantau status terbaru booking di halaman ini.';
  }

  // --- Banner batas waktu hold (pending belum bayar) ---
  // Slot tak lagi "akan dilepas otomatis" bila admin sudah override DP -
  // sesi diizinkan mulai tanpa bayar, backend pun tak meng-expire hold-nya.
  bool _holdActive(BookingDetail d) =>
      d.statusRaw == 'pending' &&
      !d.hasPaidDp &&
      !d.depositOverrideActive &&
      d.holdUntil != null &&
      d.holdUntil!.isAfter(DateTime.now());

  Widget _holdBanner(BookingDetail d) {
    final until = d.holdUntil!;
    final hh = until.hour.toString().padLeft(2, '0');
    final mm = until.minute.toString().padLeft(2, '0');
    final mins = until.difference(DateTime.now()).inMinutes;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: BK.pendSoft,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.pend.withValues(alpha: 0.4)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.lock_clock_outlined, color: BK.gold, size: 20),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Slot dikunci sementara',
                    style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800, color: BK.gold)),
                const SizedBox(height: 3),
                Text(
                  'Selesaikan pembayaran sebelum $hh:$mm${mins >= 0 ? ' (±$mins menit lagi)' : ''}, atau slot dilepas otomatis untuk orang lain.',
                  style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.5),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  // --- Banner "perlu refund" (kalah balapan slot) ---
  Widget _refundBanner(BookingDetail d) => Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: BK.critSoft,
          borderRadius: BorderRadius.circular(BK.radius),
          border: Border.all(color: BK.crit.withValues(alpha: 0.4)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(Icons.info_outline, color: BK.crit, size: 20),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Pembayaran akan direfund',
                      style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800, color: BK.crit)),
                  const SizedBox(height: 3),
                  Text(
                    d.needsRefundReason.isNotEmpty
                        ? d.needsRefundReason
                        : 'Slot keburu diambil booking lain. Tenant akan memproses pengembalian danamu.',
                    style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.5),
                  ),
                ],
              ),
            ),
          ],
        ),
      );

  // --- Ajakan/tampilan ulasan (booking selesai) ---
  Widget _reviewCta(BookingDetail d) => FutureBuilder<Review?>(
        future: context.read<ReviewsRepository>().forBooking(widget.bookingId),
        builder: (context, snap) {
          final existing = snap.data;
          return BKCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _cardTitle(Icons.rate_review_outlined, 'Ulasan'),
                const SizedBox(height: 10),
                if (existing != null) ...[
                  RatingStars(value: existing.rating, size: 20),
                  if (existing.comment.isNotEmpty) ...[
                    const SizedBox(height: 6),
                    Text(existing.comment, style: BKText.bodyMdN.copyWith(height: 1.45)),
                  ],
                  const SizedBox(height: 10),
                  OutlinedButton(
                    style: OutlinedButton.styleFrom(foregroundColor: BK.accent, side: const BorderSide(color: BK.line)),
                    onPressed: () => _openReview(existing),
                    child: const Text('Ubah ulasan'),
                  ),
                ] else ...[
                  const Text('Bagaimana pengalamanmu? Bantu tenant & customer lain dengan ulasanmu.',
                      style: BKText.bodyMdN),
                  const SizedBox(height: 10),
                  FilledButton.icon(
                    style: FilledButton.styleFrom(backgroundColor: BK.accent),
                    onPressed: () => _openReview(null),
                    icon: const Icon(Icons.star_outline_rounded, size: 18),
                    label: const Text('Beri ulasan', style: TextStyle(fontWeight: FontWeight.w800)),
                  ),
                ],
                if (d.tenantGooglePlaceId.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(foregroundColor: BK.accent, side: const BorderSide(color: BK.line)),
                    onPressed: () => launchUrl(
                      Uri.parse(
                        'https://search.google.com/local/writereview?placeid=${Uri.encodeQueryComponent(d.tenantGooglePlaceId)}',
                      ),
                      mode: LaunchMode.externalApplication,
                    ),
                    icon: const Icon(Icons.open_in_new_rounded, size: 16),
                    label: const Text('Ulas juga di Google Maps'),
                  ),
                ],
              ],
            ),
          );
        },
      );

  // --- Ubah jadwal (customer) ---
  Future<void> _rescheduleSheet(BookingDetail d) async {
    if (d.startLocal == null || d.endLocal == null) {
      BkToast.error(context, 'Jadwal tidak valid');
      return;
    }
    final repo = context.read<CustomerBookingRepository>();
    final picked = await showAdaptiveSheet<({DateTime start, DateTime end})>(
      context: context,
      isScrollControlled: true,
      backgroundColor: BK.bg,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
      ),
      builder: (_) => RescheduleSheet(
        detail: d,
        loadAvailability: (date) => repo.rescheduleAvailability(widget.bookingId, date),
      ),
    );
    if (picked == null || !mounted) return;
    try {
      await repo.reschedule(widget.bookingId, start: picked.start, end: picked.end);
      if (!mounted) return;
      BkToast.success(context, 'Jadwal diubah');
      await _bgRefresh();
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, friendlyError(e));
    }
  }

  Future<void> _openReview(Review? existing) async {
    final ok = await showReviewSheet(
      context,
      bookingId: widget.bookingId,
      initialRating: existing?.rating ?? 0,
      initialComment: existing?.comment ?? '',
    );
    if (ok && mounted) {
      BkToast.success(context, 'Terima kasih atas ulasannya');
      setState(() {});
    }
  }

  // Label seksi seragam (detail_kit) - dipakai di atas kartu.
  bool _canAddToCalendar(BookingDetail d) {
    if (const ['cancelled', 'completed', 'expired', 'no_show'].contains(d.statusRaw)) return false;
    final end = DateTime.tryParse(d.endTime);
    return end != null && end.isAfter(DateTime.now()) && DateTime.tryParse(d.startTime) != null;
  }

  Future<void> _addToCalendar(BookingDetail d) async {
    final uri = googleCalendarUri(
      title: '${d.resourceName} · ${d.tenantName.isEmpty ? 'Bookinaja' : d.tenantName}',
      start: DateTime.parse(d.startTime),
      end: DateTime.parse(d.endTime),
      details: 'Booking di ${d.tenantName.isEmpty ? 'Bookinaja' : d.tenantName}.',
      location: d.tenantName,
    );
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication) && mounted) {
      BkToast.error(context, 'Gagal membuka Google Calendar');
    }
  }

  Widget _sectionLabel(String t) => Padding(
        padding: const EdgeInsets.fromLTRB(2, 22, 2, 12),
        child: DetailSectionHeader(t),
      );

  // --- Rincian pesanan ---
  // Baris sama digabung + penyesuaian harga/diskon → sama dengan Rincian admin.
  Widget _itemsCard(BookingDetail d) {
    final keys = <String>[];
    final qty = <String, int>{};
    final sub = <String, int>{};
    final names = <String, String>{};
    for (final o in d.orderedLines) {
      final k = '${o.kind}::${o.name}';
      if (!qty.containsKey(k)) {
        keys.add(k);
        qty[k] = 0;
        sub[k] = 0;
        names[k] = o.name;
      }
      qty[k] = qty[k]! + o.quantity;
      sub[k] = sub[k]! + o.subtotal;
    }
    final hasAdj = d.ruleDiscount != 0 || d.discountAmount > 0;
    final itemsTotal = sub.values.fold<int>(0, (a, v) => a + v);
    final discLabel = d.promoCode.isNotEmpty
        ? 'Promo ${d.promoName.isNotEmpty ? d.promoName : d.promoCode}'
        : (d.loyaltyPointsUsed > 0 ? 'Tukar ${d.loyaltyPointsUsed} poin' : (d.loyaltyRewardValue > 0 ? 'Hadiah stempel' : 'Diskon'));
    Widget adj(String label, String value, Color color) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Row(children: [
            Expanded(child: Text(label, style: BKText.bodyN.copyWith(color: BK.ink))),
            Text(value, style: BKText.bodyStrong.copyWith(color: color)),
          ]),
        );
    return BKCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final k in keys) _lineRow(names[k]!, qty[k]!, sub[k]!),
          if (hasAdj) ...[
            const Divider(height: 18, color: BK.line),
            adj('Subtotal', 'Rp${rupiah(itemsTotal)}', BK.ink),
            if (d.ruleDiscount != 0)
              adj(d.ruleNames.isNotEmpty ? d.ruleNames : 'Aturan harga',
                  '${d.ruleDiscount < 0 ? '− ' : '+ '}Rp${rupiah(d.ruleDiscount.abs())}',
                  d.ruleDiscount < 0 ? BK.live : BK.ink),
            if (d.discountAmount > 0) adj(discLabel, '− Rp${rupiah(d.discountAmount)}', BK.live),
          ],
        ],
      ),
    );
  }

  Widget _lineRow(String name, int qty, int subtotal) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Text(qty > 1 ? '$name  ×$qty' : name,
                  style: BKText.bodyN.copyWith(color: BK.ink)),
            ),
            const SizedBox(width: 8),
            Text('Rp${rupiah(subtotal)}', style: BKText.bodyStrong),
          ],
        ),
      );

  // --- Pembayaran (ringkasan stat-tile seragam dgn sisi admin) ---
  Widget _paymentCard(BookingDetail d) => BKCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SummaryTiles([
              SummaryTile('Total', 'Rp${rupiah(d.grandTotal)}', BK.ink),
              SummaryTile('Dibayar', 'Rp${rupiah(d.paidAmount)}', BK.live),
              d.isPaymentSettled
                  ? const SummaryTile('Status', 'Lunas', BK.live)
                  : SummaryTile('Sisa', 'Rp${rupiah((d.grandTotal - d.paidAmount).clamp(0, d.grandTotal))}', BK.pend),
            ]),
            if (d.depositAmount > 0 && !d.isFullMode && !d.isPaymentSettled) ...[
              const SizedBox(height: 8),
              _row(d.depositTerm, 'Rp${rupiah(d.depositAmount)}'),
            ],
            if (d.hasPointsLocked || d.hasPointsRedeemed) ...[
              const SizedBox(height: 10),
              _pointsChip(d),
            ],
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
              child: Text(_paymentHint(d),
                  style: BKText.captionN.copyWith(color: BK.accent, height: 1.45)),
            ),
          ],
        ),
      );

  // Info tukar poin: saat dikunci (sudah jadi diskon, belum ditarik dari saldo)
  // vs sudah ditarik. Menjelaskan ke customer kenapa saldo poin belum berubah.
  Widget _pointsChip(BookingDetail d) {
    final locked = d.hasPointsLocked;
    final n = d.loyaltyPointsUsed;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(11),
      decoration: BoxDecoration(
        color: BK.gold.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: BK.gold.withValues(alpha: 0.35)),
      ),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(locked ? Icons.lock_clock_rounded : Icons.verified_rounded, size: 17, color: BK.gold),
        const SizedBox(width: 9),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(locked ? '$n poin dikunci untuk booking ini' : '$n poin terpakai',
                style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.ink)),
            const SizedBox(height: 2),
            Text(
              locked
                  ? 'Diskonnya sudah dipakai. Poin ditarik dari saldo saat sesi selesai & lunas; kalau batal, poin kembali utuh.'
                  : 'Poin sudah ditarik dari saldomu untuk diskon booking ini.',
              style: BKText.captionN.copyWith(color: BK.ink2, height: 1.4),
            ),
          ]),
        ),
      ]),
    );
  }

  // Kalimat penjelas status bayar - port paymentStatusMeta.hint di web.
  String _paymentHint(BookingDetail d) {
    if (d.isPaymentSettled) return 'Pembayaran booking sudah masuk di sistem.';
    // Booking terminal (batal/no-show/kedaluwarsa): tak ada tagihan tersisa untuk
    // dibayar - jangan ajak bayar.
    if (d.statusRaw == 'cancelled' || d.statusRaw == 'canceled') {
      return 'Booking dibatalkan. Tidak ada pembayaran yang perlu diselesaikan.';
    }
    if (d.statusRaw == 'no_show' || d.statusRaw == 'expired') {
      return 'Booking sudah tidak aktif. Tidak ada pembayaran yang perlu diselesaikan.';
    }
    switch (d.paymentStatus) {
      case 'awaiting_verification':
        return 'Pembayaran manualmu sudah dikirim dan sedang direview admin tenant.';
      case 'partial_paid':
        if (d.balanceDue > 0 && (d.statusRaw == 'completed' || d.statusRaw == 'active')) {
          return 'Sisa tagihan Rp${rupiah(d.balanceDue)}. Lunasi lewat tombol di bawah atau langsung di kasir.';
        }
        return 'DP sudah tercatat. Sisa tagihan bisa dilunasi setelah sesi selesai.';
      case 'expired':
        return 'Pembayaran sebelumnya lewat batas waktu. Mulai lagi dari halaman pembayaran.';
      case 'failed':
      case 'denied':
        return 'Pembayaran belum berhasil. Coba ulangi dengan metode yang sama atau pilih metode lain.';
      case 'pending':
        // Admin "jalankan tanpa DP" → tak perlu bayar di muka lagi.
        if (d.depositOverrideActive) {
          return 'Admin mengizinkan booking ini tanpa DP. Bayar Rp${rupiah((d.grandTotal - d.paidAmount).clamp(0, d.grandTotal))} langsung di tempat saat datang.';
        }
        if (d.statusRaw == 'confirmed') {
          return 'Booking sudah dikonfirmasi admin. Bayar ${d.depositAmount > 0 ? 'DP Rp${rupiah(d.depositAmount)}' : 'tagihan'} untuk mengamankan jadwalmu.';
        }
        return 'Selesaikan pembayaran sesuai metode yang dipilih agar booking bisa diproses.';
      default:
        // Bayar di tempat (mode none) & belum lunas → beri tahu sisa tagihannya.
        if (d.balanceDue > 0) {
          return 'Belum lunas. Sisa tagihan Rp${rupiah(d.balanceDue)}, bayar langsung di tempat/kasir saat datang.';
        }
        return 'Status pembayaran berubah otomatis setelah kamu bayar atau admin memverifikasi.';
    }
  }

  // Belum lunas dgn sisa tagihan → callout menonjol (amber), biar customer sadar.
  // Tak berlaku utk booking terminal (batal/no-show/kedaluwarsa): tak ada lagi
  // yang perlu dibayar.
  bool _hasOutstanding(BookingDetail d) =>
      !d.isPaymentSettled &&
      d.balanceDue > 0 &&
      d.statusRaw != 'cancelled' &&
      d.statusRaw != 'canceled' &&
      d.statusRaw != 'no_show' &&
      d.statusRaw != 'expired';

  // --- Riwayat bukti/percobaan pembayaran ---
  Widget _attemptsCard(BookingDetail d) {
    final list = [...d.pendingAttempts, ...d.historyAttempts];
    return BKCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final a in list) _attemptRow(a),
        ],
      ),
    );
  }

  Widget _attemptRow(PaymentAttempt a) {
    final pill = a.isVerified
        ? Pill.live(a.statusLabel)
        : a.isRejected
            ? Pill.crit(a.statusLabel)
            : Pill.pend(a.statusLabel);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 9),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Thumbnail bukti sebagai leading (ketuk perbesar) - di luar area teks
          // agar tak berebut lebar dengan pill status.
          if (a.hasProof) ...[
            GestureDetector(
              onTap: () => _viewProof(a.proofUrl),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(BK.r8),
                child: SizedBox(
                  width: 44,
                  height: 44,
                  child: Image.network(a.proofUrl, fit: BoxFit.cover,
                      errorBuilder: (ctx, _, _) => Container(
                            color: BK.card2,
                            alignment: Alignment.center,
                            child: const Icon(Icons.image_outlined, color: BK.ink3, size: 16),
                          )),
                ),
              ),
            ),
            const SizedBox(width: 10),
          ],
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Nominal + status pill di satu baris; nominal fleksibel, pill
                // menempel kanan. Hanya satu yang flex → tak overflow.
                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Expanded(
                    child: Text(
                      a.scopeLabel.isNotEmpty ? 'Rp${rupiah(a.amount)} · ${a.scopeLabel}' : 'Rp${rupiah(a.amount)}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800),
                    ),
                  ),
                  const SizedBox(width: 8),
                  pill,
                ]),
                const SizedBox(height: 2),
                Text(a.methodLabel, maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: BKText.captionN.copyWith(color: BK.ink2)),
                if (a.hasProof)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text('Ketuk bukti untuk perbesar', style: BKText.smallN.copyWith(color: BK.ink3)),
                  ),
                if (a.isRejected && a.adminNote.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text('Catatan: ${a.adminNote}', style: BKText.smallN.copyWith(color: BK.crit)),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  void _viewProof(String url) {
    showDialog<void>(
      context: context,
      barrierColor: Colors.black.withValues(alpha: .9),
      builder: (dctx) => GestureDetector(
        onTap: () => Navigator.of(dctx).pop(),
        child: Stack(children: [
          InteractiveViewer(
            minScale: 0.8,
            maxScale: 4,
            child: Center(
              child: Image.network(url, fit: BoxFit.contain,
                  errorBuilder: (ctx, _, _) =>
                      const Icon(Icons.broken_image_outlined, color: Colors.white70, size: 40)),
            ),
          ),
          Positioned(
            top: 40, right: 16,
            child: IconButton(
              icon: const Icon(Icons.close_rounded, color: Colors.white, size: 28),
              onPressed: () => Navigator.of(dctx).pop(),
            ),
          ),
        ]),
      ),
    );
  }

  Widget _cancelReasonCard(BookingDetail d) => BKCard(
        border: BK.critSoft,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _cardTitle(Icons.cancel_outlined, 'Alasan pembatalan', color: BK.crit),
            const SizedBox(height: 6),
            Text(d.cancellationReason, style: BKText.bodyMdN),
          ],
        ),
      );

  // --- Aksi bawah ---
  // Prioritas konteks: sesi aktif (perpanjang/selesai) > siap mulai (activate) >
  // pra-sesi (bayar/batal). Semua aksi juga di-gate ulang oleh backend.
  Widget? _actionBar(BookingDetail d) {
    if (d.isActive) return _sessionBar(d);
    if (d.canStart) {
      return _bar([
        Expanded(
          child: _primaryBtn(
            icon: Icons.play_arrow_rounded,
            label: 'Mulai sesi',
            onPressed: () => _runAction(() => context.read<CustomerBookingRepository>().activate(widget.bookingId),
                success: 'Sesi dimulai'),
          ),
        ),
      ]);
    }

    // Bayar ONLINE hanya untuk pembayaran di muka yg tertunda (mode full/partial
    // → payment_status 'pending', atau retry 'failed'/'expired'). Mode none
    // ('unpaid') = bayar di tempat; DP sudah masuk ('partial_paid') = sisa
    // dilunasi di lokasi. Gate pakai payment_status, BUKAN balanceDue (0 di full).
    // DP di-override admin → tak ada lagi pembayaran di muka (bayar di tempat).
    final needsUpfront = !d.depositOverrideActive &&
        (d.paymentStatus == 'pending' || d.paymentStatus == 'failed' || d.paymentStatus == 'expired');
    // DP sudah masuk tapi masih ada sisa (mis. setelah sesi selesai) → beri jalur
    // pelunasan mandiri. Dulu tak ada CTA sama sekali untuk 'partial_paid'.
    final needsSettle = d.paymentStatus == 'partial_paid' && d.balanceDue > 0;
    final canPay = d.statusRaw != 'cancelled' && !d.hasPendingVerification && (needsUpfront || needsSettle);
    final canCancel = d.canCustomerCancel;
    if (!canPay && !canCancel) {
      // Tak ada aksi bayar online, tapi masih ada sisa tagihan (bayar di tempat)
      // → sticky info-bar di bawah biar customer sadar (bukan tombol).
      if (_hasOutstanding(d)) return _outstandingBar(d);
      return null;
    }

    return _bar([
      if (canCancel)
        Expanded(
          child: OutlinedButton(
            style: OutlinedButton.styleFrom(
              foregroundColor: BK.crit,
              side: const BorderSide(color: BK.crit),
              padding: const EdgeInsets.symmetric(vertical: 13),
            ),
            onPressed: _busy ? null : () => _confirmCancel(d),
            child: const Text('Batalkan', style: TextStyle(fontWeight: FontWeight.w800)),
          ),
        ),
      if (canCancel && canPay) const SizedBox(width: 10),
      if (canPay)
        Expanded(
          flex: 2,
          child: _primaryBtn(
            icon: Icons.payments_outlined,
            label: needsSettle ? 'Lunasi sisa · Rp${rupiah(d.balanceDue)}' : 'Lanjutkan pembayaran',
            onPressed: _openPayment,
          ),
        ),
    ]);
  }

  Widget _sessionBar(BookingDetail d) => _bar([
        Expanded(
          child: OutlinedButton.icon(
            style: OutlinedButton.styleFrom(
              foregroundColor: BK.accent,
              side: const BorderSide(color: BK.accent),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
            ),
            onPressed: _busy ? null : () => _confirmExtend(d),
            icon: const Icon(Icons.more_time, size: 18),
            label: const FittedBox(
              fit: BoxFit.scaleDown,
              child: Text('Perpanjang', maxLines: 1, softWrap: false, style: TextStyle(fontWeight: FontWeight.w800)),
            ),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          flex: 2,
          child: _primaryBtn(
            icon: Icons.stop_circle_outlined,
            label: 'Selesai sesi',
            onPressed: () => _confirmComplete(d),
          ),
        ),
      ]);

  Widget _bar(List<Widget> children) => SafeArea(
        minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
        child: Row(children: children),
      );

  // Sticky info-bar: ada sisa tagihan tapi dibayar di tempat (tanpa aksi online).
  Widget _outstandingBar(BookingDetail d) => Container(
        decoration: const BoxDecoration(
          color: BK.pendSoft,
          border: Border(top: BorderSide(color: BK.pend)),
        ),
        child: SafeArea(
          minimum: const EdgeInsets.fromLTRB(16, 12, 16, 14),
          child: Row(
            children: [
              const Icon(Icons.info_outline_rounded, size: 20, color: BK.gold),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text('Belum lunas · Sisa Rp${rupiah(d.balanceDue)}',
                        style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                    const SizedBox(height: 1),
                    Text('Bayar langsung di tempat/kasir saat datang.',
                        style: BKText.captionN.copyWith(color: BK.ink2)),
                  ],
                ),
              ),
            ],
          ),
        ),
      );

  Widget _primaryBtn({required IconData icon, required String label, required VoidCallback onPressed}) =>
      FilledButton.icon(
        style: FilledButton.styleFrom(
          backgroundColor: BK.accent,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
        ),
        onPressed: _busy ? null : onPressed,
        icon: Icon(icon, size: 18),
        // FittedBox+single-line → label utuh & mengecil bila sempit, tak wrap
        // jadi 2 baris yang terpotong bentuk pill.
        label: FittedBox(
          fit: BoxFit.scaleDown,
          child: Text(label, maxLines: 1, softWrap: false, style: const TextStyle(fontWeight: FontWeight.w800)),
        ),
      );

  Future<void> _openPayment() async {
    await Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => CustomerPaymentScreen(bookingId: widget.bookingId)),
    );
    if (mounted) await _refresh();
  }

  /// Jalankan satu aksi mutasi: set busy, tampilkan snackbar sukses/gagal, lalu
  /// refresh detail. Dipakai activate/complete/extend/cancel agar seragam.
  Future<void> _runAction(Future<void> Function() op, {required String success}) async {
    setState(() => _busy = true);
    try {
      await op();
      if (!mounted) return;
      BkToast.success(context, success);
      await _refresh();
    } catch (e) {
      if (!mounted) return;
      BkToast.error(context, friendlyError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirmCancel(BookingDetail d) async {
    final reason = await _askCancel(d);
    if (reason == null || !mounted) return; // urung
    final repo = context.read<CustomerBookingRepository>();
    await _runAction(() => repo.cancel(widget.bookingId, reason: reason), success: 'Booking dibatalkan');
  }

  Future<void> _confirmComplete(BookingDetail d) async {
    final ok = await _confirmDialog(
      title: 'Selesaikan sesi?',
      body: d.balanceDue > 0
          ? 'Sisa tagihan Rp${rupiah(d.balanceDue)} akan ditagihkan untuk pelunasan.'
          : 'Sesi akan ditutup.',
      confirmLabel: 'Selesai',
    );
    if (ok != true || !mounted) return;
    final repo = context.read<CustomerBookingRepository>();
    await _runAction(() => repo.complete(widget.bookingId), success: 'Sesi selesai');
  }

  Future<void> _confirmExtend(BookingDetail d) async {
    final repo = context.read<CustomerBookingRepository>();
    final pick = await showAdaptiveSheet<ExtendPick>(
      context: context,
      backgroundColor: BK.bg,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (_) => ExtendSheet(detail: d, loadBusy: (date) => repo.availability(widget.bookingId, date)),
    );
    final units = pick?.count ?? 0;
    if (units <= 0 || !mounted) return;
    await _runAction(() => repo.extend(widget.bookingId, units), success: 'Durasi diperpanjang');
  }

  Future<bool?> _confirmDialog({
    required String title,
    required String body,
    required String confirmLabel,
  }) =>
      showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          backgroundColor: BK.card,
          title: Text(title),
          content: Text(body, style: BKText.bodyMdN),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Urung')),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: BK.accent),
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(confirmLabel),
            ),
          ],
        ),
      );

  /// Dialog konfirmasi batal. Return null = urung; string (bisa kosong bila tak
  /// wajib) = lanjut batalkan. Kalau [requireReason], teks wajib diisi.
  Widget _cutoffNote(BookingDetail d) {
    final wa = d.tenantWhatsapp.replaceAll(RegExp(r'\D'), '').replaceFirst(RegExp(r'^0'), '62');
    return BKCard(
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Icon(Icons.block_rounded, size: 18, color: BK.ink3),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(
              'Pembatalan mandiri hanya bisa sampai ${d.cancelCutoffHours} jam sebelum jadwal. '
              'Hubungi bisnis untuk membatalkan.',
              style: BKText.bodySm.copyWith(color: BK.ink2, height: 1.4),
            ),
            if (wa.isNotEmpty) ...[
              const SizedBox(height: 6),
              GestureDetector(
                onTap: () => launchUrl(
                  Uri.parse('https://wa.me/$wa?text=${Uri.encodeComponent('Halo, saya ingin membatalkan booking saya.')}'),
                  mode: LaunchMode.externalApplication,
                ),
                child: Text('Hubungi via WhatsApp →',
                    style: BKText.bodySm.copyWith(color: BK.live, fontWeight: FontWeight.w700)),
              ),
            ],
          ]),
        ),
      ]),
    );
  }

  bool _canEditNote(BookingDetail d) =>
      !const ['completed', 'cancelled', 'rejected', 'expired', 'no_show'].contains(d.statusRaw);

  Widget _noteCard(BookingDetail d) {
    final has = d.customerNote.isNotEmpty;
    final editable = _canEditNote(d);
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: editable && !_busy ? () => _editNote(d) : null,
      child: BKCard(
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Icon(Icons.chat_bubble_outline_rounded, size: 18, color: BK.ink3),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              has ? d.customerNote : 'Belum ada pesan',
              style: BKText.bodyMdN.copyWith(color: has ? BK.ink : BK.ink3, height: 1.4),
            ),
          ),
          if (editable) ...[
            const SizedBox(width: 8),
            Text(has ? 'Ubah' : 'Tambah',
                style: BKText.bodySm.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
          ],
        ]),
      ),
    );
  }

  Future<void> _editNote(BookingDetail d) async {
    final ctrl = TextEditingController(text: d.customerNote);
    final result = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Pesan untuk bisnis'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          minLines: 3,
          maxLines: 5,
          maxLength: 500,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(
            hintText: 'mis. datang lebih awal',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Batal')),
          FilledButton(onPressed: () => Navigator.pop(ctx, ctrl.text.trim()), child: const Text('Simpan')),
        ],
      ),
    );
    ctrl.dispose();
    if (result == null || !mounted || result == d.customerNote) return;
    final repo = context.read<CustomerBookingRepository>();
    await _runAction(() => repo.updateNote(widget.bookingId, result),
        success: result.isEmpty ? 'Pesan dihapus' : 'Pesan disimpan');
  }

  Future<String?> _askCancel(BookingDetail d) {
    final requireReason = d.cancelRequireReason;
    // Perjelas konsekuensi biaya: belum bayar → gratis; sudah bayar → refund
    // mengikuti kebijakan tenant.
    final unpaid = d.paidAmount <= 0;
    final consequence = unpaid
        ? 'Booking ini belum dibayar, pembatalan gratis, tanpa biaya.'
        : 'Kamu sudah membayar Rp${rupiah(d.paidAmount)}. Pengembalian dana mengikuti kebijakan tenant.';
    final ctrl = TextEditingController();
    return showDialog<String>(
      context: context,
      builder: (ctx) {
        String? err;
        return StatefulBuilder(
          builder: (ctx, setLocal) => AlertDialog(
            backgroundColor: BK.card,
            title: const Text('Batalkan booking?'),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(consequence, style: BKText.bodyMdN),
                const SizedBox(height: 6),
                const Text('Tindakan ini tidak bisa diurungkan.', style: BKText.smallN),
                const SizedBox(height: 12),
                TextField(
                  controller: ctrl,
                  maxLines: 3,
                  minLines: 1,
                  decoration: InputDecoration(
                    hintText: requireReason ? 'Alasan pembatalan (wajib)' : 'Alasan (opsional)',
                    errorText: err,
                    border: const OutlineInputBorder(),
                  ),
                ),
              ],
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Urung')),
              FilledButton(
                style: FilledButton.styleFrom(backgroundColor: BK.crit),
                onPressed: () {
                  final text = ctrl.text.trim();
                  if (requireReason && text.isEmpty) {
                    setLocal(() => err = 'Alasan wajib diisi');
                    return;
                  }
                  Navigator.pop(ctx, text);
                },
                child: const Text('Batalkan booking'),
              ),
            ],
          ),
        );
      },
    );
  }

  // --- helpers ---
  Widget _cardTitle(IconData icon, String title, {Color color = BK.ink2}) => Row(
        children: [
          Icon(icon, size: 16, color: color),
          const SizedBox(width: 6),
          Text(title, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: color)),
        ],
      );

  // Map TimelineEvent → entry (ikon/warna per jenis) - selaras timeline admin.
  DetailTimelineEntry _bookingEntry(TimelineEvent e) {
    final t = e.title.toLowerCase();
    IconData icon;
    Color color;
    if (t.contains('batal') || t.contains('cancel') || t.contains('tolak')) {
      (icon, color) = (Icons.block_rounded, BK.crit);
    } else if (t.contains('lunas') || t.contains('bayar') || t.contains('pembayaran')) {
      (icon, color) = (Icons.account_balance_wallet_rounded, BK.live);
    } else if (t.contains('mulai')) {
      (icon, color) = (Icons.play_arrow_rounded, BK.live);
    } else if (t.contains('selesai') || t.contains('akhir')) {
      (icon, color) = (Icons.check_circle_rounded, BK.live);
    } else if (t.contains('konfirmasi')) {
      (icon, color) = (Icons.verified_rounded, BK.accent);
    } else if (t.contains('dp') || t.contains('deposit')) {
      (icon, color) = (Icons.payments_rounded, BK.pend);
    } else {
      (icon, color) = (Icons.history_rounded, BK.ink3);
    }
    final sub = [
      if (e.actorName.isNotEmpty) e.actorName else e.actorType,
      if (e.description.isNotEmpty) e.description,
    ].where((s) => s.isNotEmpty).join(' · ');
    return DetailTimelineEntry(icon: icon, color: color, title: e.title, subtitle: sub.isEmpty ? null : sub, time: _when(e.createdAt));
  }

  static String _when(String iso) {
    final d = DateTime.tryParse(iso)?.toLocal();
    if (d == null) return '';
    final hm = '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
    final now = DateTime.now();
    if (d.year == now.year && d.month == now.month && d.day == now.day) return hm;
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return '${d.day} ${mon[d.month - 1]} $hm';
  }

  Widget _row(String k, String v, {bool strong = false, bool danger = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(child: Text(k, style: BKText.bodyMdN)),
            const SizedBox(width: 8),
            Text(
              v,
              style: TextStyle(
                fontSize: strong ? 15 : 13.5,
                fontWeight: strong ? FontWeight.w800 : FontWeight.w600,
                color: danger ? BK.crit : BK.ink,
              ),
            ),
          ],
        ),
      );
}

/// Strip progres loyalti inline di detail booking: tampilkan kartu loyalti
/// pelanggan di tenant ini (poin/stempel) agar earn tak "diam-diam". Diambil
/// dari daftar kartu customer; tak muncul bila belum ada program/kartu.
class LoyaltyEarnStrip extends StatefulWidget {
  const LoyaltyEarnStrip({
    super.key,
    required this.tenantId,
    required this.earned,
    this.grandTotal = 0,
    this.rewardAttached = false,
    this.canUseReward = false,
    this.canReleaseReward = false,
    this.onToggleReward,
  });
  final bool rewardAttached;
  final bool canUseReward;
  final bool canReleaseReward;
  /// attach=true → pakai hadiah; false → lepas. null = sedang sibuk.
  final void Function(bool attach)? onToggleReward;
  final String tenantId;
  final bool earned;
  final int grandTotal; // nilai akhir booking → hitung kontribusi poin transaksi ini

  @override
  State<LoyaltyEarnStrip> createState() => _LoyaltyEarnStripState();
}

class _LoyaltyEarnStripState extends State<LoyaltyEarnStrip> {
  LoyaltyCardView? _card;
  bool _done = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final cards = await context.read<LoyaltyRepository>().cards();
      if (!mounted) return;
      LoyaltyCardView? match;
      for (final c in cards) {
        if (c.tenantId == widget.tenantId) {
          match = c;
          break;
        }
      }
      setState(() {
        _card = match;
        _done = true;
      });
    } catch (_) {
      if (mounted) setState(() => _done = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = _card;
    if (!_done || c == null || (c.kind != 'points' && c.kind != 'stamp')) {
      return const SizedBox.shrink();
    }
    final isPoints = c.kind == 'points';
    final total = (c.progressTarget ?? 1).round().clamp(1, 1 << 30);
    final filled = (c.progressCurrent ?? 0).round().clamp(0, total);
    final valueRp = isPoints ? c.pointsValueRp : 0;

    // Headline = KONTRIBUSI transaksi ini (bukan saldo total). Poin dari booking =
    // floor(grand_total / earn_per_amount) × earn_points (persis engine). Saldo
    // total jadi info sekunder di subtitle agar tak rancu.
    String headline;
    String sub;
    if (isPoints) {
      final thisEarn = (c.earnPerAmount > 0 && widget.grandTotal >= c.earnPerAmount)
          ? (widget.grandTotal ~/ c.earnPerAmount) * c.earnPoints
          : 0;
      final saldo = 'Saldo loyaltimu: ${c.pointsBalance} poin'
          '${valueRp > 0 ? ' · ≈ Rp${rupiah(valueRp)}' : ''}';
      if (thisEarn > 0) {
        headline = widget.earned
            ? '+$thisEarn poin dari transaksi ini'
            : 'Akan dapat +$thisEarn poin';
        sub = saldo;
      } else {
        headline = '${c.pointsBalance} poin';
        sub = 'Transaksi ini belum menambah poin.';
      }
    } else if (widget.rewardAttached) {
      headline = '$filled/$total stempel';
      sub = 'Hadiah stempel sedang dipakai di booking ini 🎁';
    } else {
      headline = '$filled/$total stempel';
      sub = c.rewardReady
          ? 'Hadiah siap ditebus 🎁'
          : widget.earned
              ? 'Kartu loyaltimu bertambah dari transaksi ini.'
              : 'Selesaikan & lunasi transaksi untuk menambah stempel.';
    }
    return Material(
      color: BK.gold.withValues(alpha: 0.10),
      borderRadius: BorderRadius.circular(BK.radius),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.radius),
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => LoyaltyCardDetailScreen(card: c)),
        ),
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BK.radius),
            border: Border.all(color: BK.gold.withValues(alpha: 0.35)),
          ),
          child: Row(children: [
            Container(
              width: 38,
              height: 38,
              decoration: BoxDecoration(
                color: BK.gold.withValues(alpha: 0.18),
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: const Icon(Icons.stars_rounded, size: 20, color: BK.gold),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Loyalti',
                    style: BKText.micro.copyWith(color: BK.gold, letterSpacing: 0.6)),
                const SizedBox(height: 2),
                Text(headline,
                    style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.ink)),
                const SizedBox(height: 2),
                Text(sub, style: BKText.captionN.copyWith(color: BK.ink2, height: 1.35)),
              ]),
            ),
            if (!isPoints && (_showUse(c) || _showRelease))
              TextButton(
                onPressed: widget.onToggleReward == null
                    ? null
                    : () => widget.onToggleReward!(!widget.rewardAttached),
                child: Text(widget.rewardAttached ? 'Lepas' : 'Pakai',
                    style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.gold)),
              )
            else
              const Icon(Icons.chevron_right_rounded, size: 20, color: BK.gold),
          ]),
        ),
      ),
    );
  }

  bool _showUse(LoyaltyCardView c) => widget.canUseReward && c.rewardReady && !widget.rewardAttached;
  bool get _showRelease => widget.canReleaseReward && widget.rewardAttached;
}
