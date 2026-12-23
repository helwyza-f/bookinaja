import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../theme.dart';
import '../../ui/slot_picker.dart';
import '../../ui/toast.dart';
import '../../ui/error_text.dart';
import '../../ui/mascot.dart';
import '../../models/bogo_promo.dart';
import '../../models/discovery.dart';
import '../../models/price_units.dart';
import '../../state/auth_controller.dart';
import '../../state/my_bookings_controller.dart';
import '../../state/customer_booking_controller.dart';
import '../../repositories/customer_reservation_repository.dart';
import '../../state/customer_shell_tab.dart';
import 'customer_payment_screen.dart';
import 'customer_booking_detail_screen.dart';
import 'customer_auth_screen.dart';
import '../../ui/analytics.dart';
import '../../ui/active_pricing_banner.dart';
import '../../ui/responsive.dart';
import '../../widgets/booking_questions_fields.dart';
import '../../widgets/package_group_view.dart';

/// Alur booking customer untuk satu resource: paket → jadwal → slot → durasi →
/// add-on → promo → ringkasan. Struktur & interaksi mengikuti sisi admin
/// (create_booking.dart), kecuali input data customer - customer sudah login,
/// jadi nama/nomor diambil dari akun.
class CustomerBookingFlow extends StatefulWidget {
  final TenantProfile tenant;
  final TenantResource resource;
  final DateTime? initialDate;
  final int? initialStartMinutes; // jam-mulai slot yg di-tap di PDP (peek)
  const CustomerBookingFlow({
    super.key,
    required this.tenant,
    required this.resource,
    this.initialDate,
    this.initialStartMinutes,
  });

  @override
  State<CustomerBookingFlow> createState() => _CustomerBookingFlowState();
}

class _CustomerBookingFlowState extends State<CustomerBookingFlow> {
  late final CustomerBookingController _c;
  final _promo = TextEditingController();
  final _points = TextEditingController();
  final _note = TextEditingController();
  final _dateScroll = ScrollController();

  static const double _dateItemExtent = 62 + 8; // lebar chip + separator

  // Auto-scroll ke step yang baru terungkap - hanya reveal pertama (mengikuti
  // admin), supaya mengubah pilihan lama tidak menyentak halaman.
  final _scheduleKey = GlobalKey();
  final _durationKey = GlobalKey();
  bool _scrolledSchedule = false;
  bool _initDone =
      false; // build pertama → jangan auto-scroll walau paket pre-selected

  // Label promo BOGO aktif (badge "Beli 1 gratis 1 di jam sama"); kosong = tak ada.
  List<String> _bogoLabels = const [];
  // Promo BOGO aktif (nama + waktu berlaku) untuk explainer; null = tak ada.
  BogoPromo? _bogoPromo;

  // Dipanggil tiap build (post-frame): scroll ke section yang baru muncul.
  void _autoScroll(CustomerBookingController c) {
    if (!_initDone) {
      _initDone = true;
      if (c.pkg != null) _scrolledSchedule = true;
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (c.pkg != null && !_scrolledSchedule) {
        _scrolledSchedule = true;
        _scrollTo(_scheduleKey);
      }
    });
  }

  void _scrollTo(GlobalKey key) {
    final ctx = key.currentContext;
    if (ctx == null) return;
    Scrollable.ensureVisible(
      ctx,
      duration: const Duration(milliseconds: 400),
      curve: Curves.easeOutCubic,
      alignment: 0.02,
    );
  }

  @override
  void initState() {
    super.initState();
    _c = CustomerBookingController(
      context.read<CustomerReservationRepository>(),
      tenant: widget.tenant,
      resource: widget.resource,
      initialDate: widget.initialDate,
      initialStartMin: widget.initialStartMinutes,
    );
    // Nomor HP customer login → harga member & pasangan BOGO tampil di preview.
    _c.customerPhone = context.read<AuthController>().customer?.phone ?? '';
    _loadBogoBadge();
    // Funnel TTFV: mulai menyusun booking (build start).
    AnalyticsService.instance.log('booking_build_start', {
      'tenant': widget.tenant.slug,
    });
    // Kalau paket cuma satu, controller sudah pre-select → muat slot untuk
    // tanggal awal (dari peek PDP bila ada, else hari ini).
    if (_c.pkg != null) _c.setDate(_c.date);
    // Geser strip tanggal ke tanggal terpilih (mis. dari peek PDP) agar terlihat.
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => _scrollToSelectedDate(),
    );
  }

  void _scrollToSelectedDate() {
    if (!_dateScroll.hasClients) return;
    final today = DateTime.now();
    final index = _c.date
        .difference(DateTime(today.year, today.month, today.day))
        .inDays;
    if (index <= 0) return;
    final target = (index * _dateItemExtent).clamp(
      0.0,
      _dateScroll.position.maxScrollExtent,
    );
    _dateScroll.animateTo(
      target,
      duration: const Duration(milliseconds: 300),
      curve: Curves.easeOut,
    );
  }

  @override
  void dispose() {
    _promo.dispose();
    _points.dispose();
    _note.dispose();
    _dateScroll.dispose();
    _c.dispose();
    super.dispose();
  }

  /// CTA "Ke pembayaran" → buka review konfirmasi (sheet di HP, center dialog di
  /// tablet). Baru setelah dikonfirmasi, jalankan commit + navigasi pembayaran.
  Future<void> _confirmAndSubmit(CustomerBookingController c) async {
    final proceed = context.isTablet
        ? await showDialog<bool>(
            context: context,
            builder: (ctx) => Dialog(
              backgroundColor: BK.bg,
              insetPadding: const EdgeInsets.all(24),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(BK.r20),
              ),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 460),
                child: _confirmReview(ctx, c, grabber: false),
              ),
            ),
          )
        : await showModalBottomSheet<bool>(
            context: context,
            backgroundColor: BK.bg,
            isScrollControlled: true,
            shape: const RoundedRectangleBorder(
              borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
            ),
            builder: (ctx) => _confirmReview(ctx, c, grabber: true),
          );
    if (proceed == true && mounted) await _submit();
  }

  /// Isi review konfirmasi: jadwal + rincian harga + syarat slot-lock + CTA.
  Widget _confirmReview(
    BuildContext ctx,
    CustomerBookingController c, {
    required bool grabber,
  }) {
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (grabber)
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: 12),
                  decoration: BoxDecoration(
                    color: BK.line,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
            Row(
              children: [
                Text('Konfirmasi booking', style: BKText.title),
                const Spacer(),
                IconButton(
                  onPressed: () => Navigator.pop(ctx, false),
                  icon: const Icon(Icons.close_rounded, color: BK.ink3),
                  visualDensity: VisualDensity.compact,
                ),
              ],
            ),
            const SizedBox(height: 4),
            Flexible(
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (c.startAt != null) ...[
                      _scheduleSummary(c),
                      const SizedBox(height: 12),
                    ],
                    _summary(c),
                    const SizedBox(height: 12),
                    _slotLockNote(c),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: BK.accent,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 15),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(BK.r14),
                ),
              ),
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(
                c.payNow
                    ? 'Lanjut ke pembayaran · Rp${rupiah(c.hasDeposit ? (c.amountDueNow ?? 0) : c.displayTotal)}'
                    : 'Buat booking · bayar di tempat',
                style: BKText.bodyLg.copyWith(
                  fontWeight: FontWeight.w800,
                  color: Colors.white,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _noteField(CustomerBookingController c) => TextField(
        controller: _note,
        minLines: 2,
        maxLines: 4,
        maxLength: 500,
        textCapitalization: TextCapitalization.sentences,
        onChanged: (v) => c.customerNote = v,
        style: BKText.bodyMdN,
        decoration: InputDecoration(
          hintText: 'mis. datang lebih awal',
          hintStyle: BKText.bodySm.copyWith(color: BK.ink3),
          filled: true,
          fillColor: BK.card,
          counterText: '',
          contentPadding: const EdgeInsets.all(14),
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(BK.rSm),
            borderSide: const BorderSide(color: BK.line),
          ),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(BK.rSm),
            borderSide: const BorderSide(color: BK.line),
          ),
        ),
      );

  Future<void> _submit() async {
    final missing = _c.checkQuestions();
    if (missing != null) {
      BkToast.warning(context, 'Lengkapi dulu: $missing');
      return;
    }
    var cust = context.read<AuthController>().customer;
    if (cust == null) {
      // Guest boleh menyusun booking sampai sini; login digate di titik commit
      // (bukan di depan) - memberi akun untuk retensi & mengisi nama/telepon.
      AnalyticsService.instance.log('auth_gate_shown', {'flow': 'booking'});
      await Navigator.of(
        context,
      ).push(MaterialPageRoute(builder: (_) => const CustomerAuthScreen()));
      if (!mounted) return;
      cust = context.read<AuthController>().customer;
      if (cust == null) {
        BkToast.info(context, 'Masuk dulu untuk menyelesaikan booking');
        return;
      }
      AnalyticsService.instance.log('auth_success', {'flow': 'booking'});
    }
    final created = await _c.submit(
      customerName: cust.name,
      customerPhone: cust.phone,
    );
    if (!mounted) return;
    if (created == null || created.id.isEmpty) {
      final err = _c.submitException;
      if (isSlotConflict(err)) {
        // Slot keburu diambil orang lain - segarkan ketersediaan (setDate juga
        // mereset pilihan slot) lalu minta customer pilih ulang.
        await _c.setDate(_c.date);
        if (!mounted) return;
        BkToast.warning(
          context,
          'Jam ini barusan terisi',
          subtitle: 'Ketersediaan diperbarui. Pilih jam lain, ya.',
        );
        return;
      }
      BkToast.error(
        context,
        'Gagal membuat booking',
        subtitle: friendlyError(err),
      );
      return;
    }
    // Funnel TTFV: nilai pertama tercapai - booking terkonfirmasi dari app
    // customer (dibedakan dari booking sisi admin via source).
    AnalyticsService.instance.log('order_confirmed', {
      'type': 'booking',
      'source': 'customer',
    });
    final myBookings = context.read<MyBookingsController>();
    unawaited(myBookings.loadAll());
    // Hanya tenant dengan tagihan di muka (DP/lunas: mode partial/full) yang
    // butuh bayar sekarang. Mode "none" (tanpa DP, bayar di tempat) langsung ke
    // detail booking - pelunasan baru tersedia setelah sesi selesai.
    final mode = _c.preview?.paymentMode.toLowerCase() ?? '';
    final payNow = mode == 'partial' || mode == 'full';
    // Booking sudah dibuat → bersihkan stack flow (resource detail + form) & buka
    // tab "Booking Saya", lalu tumpuk detail booking. Back dari detail kembali ke
    // list, BUKAN ke resource detail (booking sudah jadi, flow tak relevan lagi).
    final nav = Navigator.of(context);
    final bookingId = created.id;
    CustomerShellTab.go(CustomerShellTab.bookings);
    nav.popUntil((r) => r.isFirst);
    nav
        .push(
          MaterialPageRoute(
            builder: (_) => CustomerBookingDetailScreen(bookingId: bookingId),
          ),
        )
        .then((_) => myBookings.loadAll());
    // Ada tagihan di muka (DP/lunas) → tumpuk layar pembayaran di atas detail;
    // back dari payment mendarat di detail booking.
    if (payNow) {
      nav.push(
        MaterialPageRoute(
          builder: (_) => CustomerPaymentScreen(bookingId: bookingId),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider.value(
      value: _c,
      child: Consumer<CustomerBookingController>(
        builder: (context, c, _) {
          _autoScroll(c);
          return Scaffold(
            backgroundColor: BK.bg,
            appBar: AppBar(
              backgroundColor: BK.bg,
              elevation: 0,
              foregroundColor: BK.ink,
              title: Text(c.resource.name, style: BKText.title),
            ),
            body: ListView(
              padding: const EdgeInsets.fromLTRB(16, 6, 16, 24),
              children: [
                if (c.tenant.id.isNotEmpty)
                  ActivePricingBanner(
                    tenantId: c.tenant.id,
                    margin: const EdgeInsets.only(bottom: 14),
                  ),
                if (_bogoLabels.isNotEmpty) _bogoBadge(_bogoLabels.first),
                _label('PAKET'),
                if (c.packages.isEmpty)
                  Padding(
                    padding: EdgeInsets.only(top: 4),
                    child: Text(
                      'Unit ini belum punya paket yang bisa dibooking. Coba unit lain.',
                      style: BKText.bodyMdN.copyWith(color: BK.ink3),
                    ),
                  )
                else
                  _packages(c),
                if (c.pkg != null) ...[
                  Container(key: _scheduleKey),
                  _label('JADWAL'),
                  _dateRow(c),
                  Padding(
                    padding: const EdgeInsets.only(top: 8, left: 2, bottom: 14),
                    child: Text(_fullDate(c.date), style: BKText.bodySm),
                  ),
                  if (c.busyLoading)
                    _slotSkeleton()
                  else if (c.isInterday)
                    _interdayNote(c)
                  else
                    _slotSection(c),
                  AnimatedSize(
                    duration: const Duration(milliseconds: 220),
                    curve: Curves.easeOut,
                    alignment: Alignment.topCenter,
                    child: c.hasSchedule
                        ? Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Container(key: _durationKey),
                              _durationBlock(c),
                              if (c.startAt != null) ...[
                                const SizedBox(height: 14),
                                _scheduleSummary(c),
                              ],
                              if (c.rangeConflict) _conflictNote(),
                              if (c.addons.isNotEmpty) ...[
                                _label('ADD-ON'),
                                _addonsRow(c),
                              ],
                              if (c.questions.isNotEmpty) ...[
                                _label('PERTANYAAN BOOKING'),
                                BKCard(
                                  padding: const EdgeInsets.fromLTRB(14, 14, 14, 0),
                                  child: BookingQuestionsFields(
                                    questions: c.questions,
                                    value: c.answers,
                                    onChanged: c.setAnswers,
                                    showErrors: c.showQuestionErrors,
                                  ),
                                ),
                              ],
                              _label('PESAN UNTUK BISNIS (OPSIONAL)'),
                              _noteField(c),
                              _label('PROMO (OPSIONAL)'),
                              _promoRow(c),
                              if (c.rewardReady && !c.hasPoints && !(c.promo?.valid ?? false)) ...[
                                _label('HADIAH LOYALTI'),
                                _rewardRow(c),
                              ],
                              if (c.canRedeemPoints && !c.hasReward) ...[
                                _label('TUKAR POIN (OPSIONAL)'),
                                _pointsRow(c),
                              ],
                              // RINGKASAN & syarat slot-lock dipindah ke sheet/dialog
                              // konfirmasi (dibuka dari CTA "Ke pembayaran") agar
                              // scroll tak padat & ada gate review sebelum bayar.
                              const SizedBox(height: 8),
                            ],
                          )
                        : const SizedBox(width: double.infinity),
                  ),
                ],
              ],
            ),
            bottomNavigationBar: c.hasSchedule
                ? _submitBar(c)
                : null,
          );
        },
      ),
    );
  }

  // Judul seksi seragam (PAKET, JADWAL, SLOT MULAI, DURASI, dst) - satu gaya
  // agar hierarki tak "campur" antara step bernomor & label polos.
  Widget _label(String t) => Padding(
    padding: const EdgeInsets.fromLTRB(2, 24, 2, 10),
    child: Text(
      t,
      style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1),
    ),
  );

  Widget _packages(CustomerBookingController c) => PackageGroupView<TenantPackage>(
    packages: c.packages,
    selected: c.pkg,
    groupOf: (p) => p.group,
    nameOf: (p) => p.name,
    builder: (visible, label) => Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (final p in visible)
          _choice(
            '${label(p)} · Rp${rupiah(p.price)}/${p.unitLabel}',
            c.pkg?.id == p.id,
            () => c.selectPackage(p),
          ),
      ],
    ),
  );

  Widget _addonsRow(CustomerBookingController c) => Wrap(
    spacing: 8,
    runSpacing: 8,
    children: [
      for (final a in c.addons)
        _choice(
          '${a.name} · Rp${rupiah(a.price)}',
          c.selectedAddonIds.contains(a.id),
          () => c.toggleAddon(a.id),
        ),
    ],
  );

  // Strip 30 hari + tombol kalender untuk tanggal jauh (mengikuti admin).
  Widget _dateRow(CustomerBookingController c) => Row(
    children: [
      Expanded(
        child: SizedBox(
          height: 72,
          child: ListView.separated(
            controller: _dateScroll,
            scrollDirection: Axis.horizontal,
            itemCount: 30,
            separatorBuilder: (_, _) => const SizedBox(width: 8),
            itemBuilder: (_, i) {
              final now = DateTime.now();
              final d = DateTime(
                now.year,
                now.month,
                now.day,
              ).add(Duration(days: i));
              final on =
                  c.date.year == d.year &&
                  c.date.month == d.month &&
                  c.date.day == d.day;
              // Tandai awal bulan baru agar batas bulan jelas saat scroll.
              final newMonth = i > 0 && d.day == 1;
              return InkWell(
                borderRadius: BorderRadius.circular(BK.rSm),
                onTap: () => c.setDate(d),
                child: Container(
                  width: 62,
                  decoration: BoxDecoration(
                    color: on ? BK.accent : BK.card,
                    borderRadius: BorderRadius.circular(BK.rSm),
                    border: Border.all(color: on ? BK.accent : BK.line),
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text(
                          i == 0
                              ? 'Hari ini'
                              : i == 1
                              ? 'Besok'
                              : (newMonth ? _mon(d.month) : _dow(d.weekday)),
                          style: BKText.small.copyWith(
                            fontWeight: FontWeight.w600,
                            color: on
                                ? Colors.white70
                                : (newMonth && i > 1 ? BK.accent : BK.ink3),
                          ),
                        ),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        '${d.day}',
                        style: BKText.h2.copyWith(
                          color: on ? Colors.white : BK.ink,
                          height: 1,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ),
      const SizedBox(width: 8),
      InkWell(
        borderRadius: BorderRadius.circular(BK.rSm),
        onTap: () => _pickDate(c),
        child: Container(
          width: 52,
          height: 72,
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: BK.line),
          ),
          child: const Icon(
            Icons.calendar_month_outlined,
            size: 24,
            color: BK.accent,
          ),
        ),
      ),
    ],
  );

  Future<void> _pickDate(CustomerBookingController c) async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: c.date.isBefore(now) ? now : c.date,
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: now.add(const Duration(days: 365)),
      helpText: 'Pilih tanggal booking',
    );
    if (picked != null) c.setDate(picked);
  }

  // Skeleton saat memuat ketersediaan - tinggi mirip picker (tab + label + grid)
  // supaya ganti tanggal tak menyentak (selaras admin).
  /// Paket inter-hari: tanpa pilih jam - mulai di jam buka tenant. Teks
  /// paritas dengan web (bookings/[id]) & admin (create_booking).
  Widget _interdayNote(CustomerBookingController c) {
    final String? problem = c.isClosedDay
        ? 'Tutup di tanggal ini. Pilih tanggal lain.'
        : c.interdayStartPast
            ? kInterdayPastCopy
            : null;
    final bad = problem != null;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: bad ? BK.critSoft : BK.accentSoft,
        borderRadius: BorderRadius.circular(BK.rSm),
      ),
      child: Row(
        children: [
          Icon(
            bad ? Icons.error_outline : Icons.info_outline,
            size: 18,
            color: bad ? BK.crit : BK.accent,
          ),
          const SizedBox(width: 9),
          Expanded(
            child: Text(
              problem ?? interdayStartCopy(c.unitLabel, c.openTimeLabel),
              style: BKText.caption.copyWith(
                fontWeight: FontWeight.w600,
                color: bad ? BK.crit : BK.accent,
              ),
            ),
          ),
        ],
      ),
    );
  }

  /// Server (preview) menyatakan rentang terpilih menabrak booking lain.
  Widget _conflictNote() => Padding(
        padding: const EdgeInsets.only(top: 10),
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: BK.critSoft,
            borderRadius: BorderRadius.circular(BK.rSm),
          ),
          child: Row(
            children: [
              const Icon(Icons.event_busy, size: 18, color: BK.crit),
              const SizedBox(width: 9),
              Expanded(
                child: Text(
                  kRangeConflictCopy,
                  style: BKText.caption.copyWith(
                    fontWeight: FontWeight.w600,
                    color: BK.crit,
                  ),
                ),
              ),
            ],
          ),
        ),
      );

  Widget _slotSkeleton() {
    Widget box(double h, {double w = double.infinity, double r = BK.rSm}) =>
        Container(
          width: w,
          height: h,
          decoration: BoxDecoration(
            color: BK.card2,
            borderRadius: BorderRadius.circular(r),
          ),
        );
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          box(48, r: BK.r14),
          const SizedBox(height: 14),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              box(12, w: 120, r: BK.r6),
              box(20, w: 70, r: BK.r20),
            ],
          ),
          const SizedBox(height: 10),
          GridView.builder(
            padding: EdgeInsets.zero,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: 8,
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 4,
              mainAxisExtent: 42,
              crossAxisSpacing: 8,
              mainAxisSpacing: 8,
            ),
            itemBuilder: (_, i) => box(42),
          ),
        ],
      ),
    );
  }

  // Grid slot 4 kolom + badge ketersediaan (mengikuti admin).
  Widget _slotSection(CustomerBookingController c) {
    final slots = c.slots;
    if (slots.isEmpty) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _label('SLOT MULAI'),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(BK.radius),
              border: Border.all(color: BK.line),
            ),
            child: const Text(
              'Belum ada slot untuk tanggal ini. Coba tanggal lain.',
              style: BKText.bodySmN,
            ),
          ),
        ],
      );
    }
    return BkSlotPicker(
      slots: [
        for (final s in slots)
          (
            label: s.label,
            startMin: s.startMin,
            available: s.available,
            past: s.past,
          ),
      ],
      selected: c.slot,
      spanMinutes: c.unitMinutes * c.duration,
      onSelect: c.selectSlot,
      onNextDay: () => c.setDate(DateTime(c.date.year, c.date.month, c.date.day + 1)),
    );
  }

  // Pilihan durasi sebagai option chips horizontal (mengikuti admin).
  Widget _durationBlock(CustomerBookingController c) {
    final maxDur = c.maxDuration;
    final reason = c.maxDurationCapReason;
    final capHint = reason == 'busy'
        ? 'Maks $maxDur ${c.unitLabel}, dibatasi jadwal yang sudah terisi setelahnya.'
        : (reason == 'close' && maxDur <= 3)
        ? 'Maks $maxDur ${c.unitLabel}, sampai jam tutup.'
        : null;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            _label('DURASI (${c.unitLabel})'),
            const Spacer(),
            Container(
              margin: const EdgeInsets.only(top: 8),
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
              decoration: BoxDecoration(
                color: BK.accentSoft,
                borderRadius: BorderRadius.circular(BK.r20),
              ),
              child: Text(
                'maks $maxDur ${c.unitLabel}',
                style: BKText.small.copyWith(color: BK.accent),
              ),
            ),
          ],
        ),
        SizedBox(
          height: 56,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: maxDur,
            separatorBuilder: (_, i) => const SizedBox(width: 8),
            itemBuilder: (_, i) {
              final val = i + 1;
              final on = c.duration == val;
              return GestureDetector(
                onTap: () => c.setDuration(val),
                child: Container(
                  width: 62,
                  decoration: BoxDecoration(
                    color: on ? BK.accent : BK.card,
                    borderRadius: BorderRadius.circular(BK.rSm),
                    border: Border.all(
                      color: on ? BK.accent : BK.line,
                      width: on ? 1.5 : 1,
                    ),
                    boxShadow: on
                        ? [
                            BoxShadow(
                              color: BK.accent.withValues(alpha: .30),
                              blurRadius: 8,
                              offset: const Offset(0, 3),
                            ),
                          ]
                        : null,
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(
                        '$val',
                        style: BKText.h2.copyWith(
                          color: on ? Colors.white : BK.ink,
                          height: 1,
                        ),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        c.unitLabel,
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                          color: on ? Colors.white70 : BK.ink3,
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
        if (capHint != null)
          Padding(
            padding: const EdgeInsets.only(top: 8, left: 2),
            child: Row(
              children: [
                Icon(
                  reason == 'busy'
                      ? Icons.block_flipped
                      : Icons.nightlight_round,
                  size: 13,
                  color: BK.ink3,
                ),
                const SizedBox(width: 5),
                Expanded(
                  child: Text(
                    capHint,
                    style: BKText.captionN.copyWith(color: BK.ink3),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }

  // Menit → label manusiawi. 75 → "1j 15m", 60 → "1 jam", 45 → "45 menit".
  String _humanMinutes(int m) {
    if (m <= 0) return '';
    if (m < 60) return '$m menit';
    final h = m ~/ 60, rem = m % 60;
    if (rem == 0) return h == 1 ? '1 jam' : '$h jam';
    return '${h}j ${rem}m';
  }

  // Kartu rangkuman jadwal: waktu mulai → selesai (mengikuti admin).
  Widget _scheduleSummary(CustomerBookingController c) {
    final s = c.startAt!, e = c.endAt!;
    String hm(DateTime t) =>
        '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
    return Padding(
      padding: const EdgeInsets.only(top: 16),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: BK.accentSoft,
          borderRadius: BorderRadius.circular(BK.radius),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(Icons.schedule, size: 15, color: BK.accent),
                SizedBox(width: 7),
                Text(
                  'RANGKUMAN JADWAL',
                  style: BKText.small.copyWith(
                    fontWeight: FontWeight.w800,
                    color: BK.accent,
                    letterSpacing: 0.8,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'MULAI',
                        style: TextStyle(
                          fontSize: 9.5,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 0.6,
                          color: BK.ink3,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(hm(s), style: BKText.h1.copyWith(height: 1)),
                      const SizedBox(height: 3),
                      Text(
                        _fullDate(s),
                        style: BKText.smallN.copyWith(color: BK.ink2),
                      ),
                    ],
                  ),
                ),
                const Padding(
                  padding: EdgeInsets.only(top: 16),
                  child: Icon(
                    Icons.arrow_forward_rounded,
                    size: 16,
                    color: BK.ink3,
                  ),
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      const Text(
                        'SELESAI',
                        style: TextStyle(
                          fontSize: 9.5,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 0.6,
                          color: BK.ink3,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        hm(e),
                        style: BKText.h1.copyWith(color: BK.accent, height: 1),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        _fullDate(e),
                        style: BKText.smallN.copyWith(color: BK.ink2),
                        textAlign: TextAlign.end,
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const Divider(height: 22, color: BK.line),
            Row(
              children: [
                const Icon(
                  Icons.check_circle_outline,
                  size: 15,
                  color: BK.live,
                ),
                const SizedBox(width: 7),
                Expanded(
                  child: Text(
                    c.isInterday
                        ? 'Sewa ${c.duration} ${c.unitLabel}'
                        : 'Sesi ${hm(s)}–${hm(e)} · ${_humanMinutes(c.unitMinutes * c.duration)}',
                    style: BKText.captionN.copyWith(
                      fontWeight: FontWeight.w700,
                      color: BK.ink2,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  /// Bottom sheet daftar promo aktif tenant. Pilih → isi kode & validasi.
  Future<void> _showPromoList(CustomerBookingController c) async {
    final repo = context.read<CustomerReservationRepository>();
    final selected = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: BK.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
      ),
      builder: (ctx) =>
          FutureBuilder<
            List<({String code, String name, String description, String label})>
          >(
            future: repo.activePromos(
              tenantId: c.tenant.id,
              resourceId: c.resource.id,
            ),
            builder: (ctx, snap) {
              Widget body;
              if (snap.connectionState != ConnectionState.done) {
                body = const Padding(
                  padding: EdgeInsets.fromLTRB(20, 8, 20, 24),
                  child: Column(
                    children: [
                      BKSkeleton(
                        width: double.infinity,
                        height: 64,
                        radius: 14,
                      ),
                      SizedBox(height: 10),
                      BKSkeleton(
                        width: double.infinity,
                        height: 64,
                        radius: 14,
                      ),
                    ],
                  ),
                );
              } else if (snap.hasError) {
                body = const StateView(
                  mascot: MascotPose.error,
                  icon: Icons.wifi_off_rounded,
                  color: BK.crit,
                  title: 'Gagal memuat promo',
                  hint: 'Coba tutup lalu buka lagi.',
                );
              } else {
                final promos = snap.data ?? const [];
                if (promos.isEmpty) {
                  body = const StateView(
                    mascot: MascotPose.empty,
                    icon: Icons.local_offer_outlined,
                    title: 'Belum ada promo',
                    hint: 'Belum ada promo aktif untuk unit ini.',
                  );
                } else {
                  body = Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      for (final p in promos)
                        Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(BK.rSm),
                            border: Border.all(color: BK.line),
                          ),
                          child: ListTile(
                            leading: const Icon(
                              Icons.local_offer_outlined,
                              color: BK.accent,
                            ),
                            title: Text(
                              p.name.isEmpty ? p.code : p.name,
                              style: BKText.bodyLg.copyWith(
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            subtitle: Text(
                              [
                                if (p.label.isNotEmpty) p.label,
                                if (p.description.isNotEmpty) p.description,
                              ].join(' · '),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: BKText.captionN,
                            ),
                            trailing: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 6,
                              ),
                              decoration: BoxDecoration(
                                color: BK.accentSoft,
                                borderRadius: BorderRadius.circular(BK.r8),
                              ),
                              child: Text(
                                p.code,
                                style: BKText.caption.copyWith(
                                  fontWeight: FontWeight.w800,
                                  color: BK.accent,
                                ),
                              ),
                            ),
                            onTap: () => Navigator.pop(ctx, p.code),
                          ),
                        ),
                    ],
                  );
                }
              }
              return SafeArea(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Text('Promo tersedia', style: BKText.title),
                      const SizedBox(height: 12),
                      body,
                    ],
                  ),
                ),
              );
            },
          ),
    );
    if (selected != null && selected.isNotEmpty) {
      _promo.text = selected;
      c.applyPromo(selected);
    }
  }

  /// Info: slot belum terkunci sampai DP dibayar (aturan first-confirmed-wins).
  Widget _slotLockNote(CustomerBookingController c) {
    // Bayar nanti (mode none): booking langsung terkonfirmasi, tanpa batas bayar.
    final payLater = !c.payNow;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: payLater ? BK.liveSoft : BK.pendSoft,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(
            color: (payLater ? BK.live : BK.pend).withValues(alpha: 0.35)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(payLater ? Icons.check_circle_outline_rounded : Icons.lock_clock_outlined,
              size: 18, color: payLater ? BK.live : BK.gold),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              payLater
                  ? 'Booking langsung terkonfirmasi. Tidak ada uang muka, bayar di tempat saat datang.'
                  : 'Setelah booking dibuat, slot dikunci untukmu selama 15 menit. Selesaikan pembayaran sebelum batas itu, atau slot otomatis dilepas untuk orang lain.',
              style: BKText.captionN.copyWith(color: BK.ink2, height: 1.5),
            ),
          ),
        ],
      ),
    );
  }

  Widget _promoRow(CustomerBookingController c) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Row(
        children: [
          Expanded(
            child: TextField(
              controller: _promo,
              textCapitalization: TextCapitalization.characters,
              enabled: !(c.promo?.valid ?? false),
              decoration: InputDecoration(
                hintText: 'KODE PROMO',
                isDense: true,
                filled: true,
                fillColor: BK.card,
                contentPadding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 12,
                ),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(BK.rSm),
                  borderSide: const BorderSide(color: BK.line),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(BK.rSm),
                  borderSide: const BorderSide(color: BK.line),
                ),
              ),
            ),
          ),
          const SizedBox(width: 8),
          if (c.promo?.valid ?? false)
            OutlinedButton(
              style: OutlinedButton.styleFrom(
                foregroundColor: BK.crit,
                side: const BorderSide(color: BK.line),
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 13,
                ),
              ),
              onPressed: () {
                _promo.clear();
                c.applyPromo('');
              },
              child: const Text('Hapus'),
            )
          else
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: BK.accent,
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 13,
                ),
              ),
              onPressed: c.checkingPromo
                  ? null
                  : () => c.applyPromo(_promo.text),
              child: c.checkingPromo
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Colors.white,
                      ),
                    )
                  : const Text(
                      'Pakai',
                      style: TextStyle(fontWeight: FontWeight.w700),
                    ),
            ),
        ],
      ),
      if (!(c.promo?.valid ?? false))
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            style: TextButton.styleFrom(
              padding: const EdgeInsets.only(top: 4),
              foregroundColor: BK.accent,
            ),
            onPressed: () => _showPromoList(c),
            icon: const Icon(Icons.local_offer_outlined, size: 16),
            label: const Text('Lihat promo tersedia', style: BKText.bodyMd),
          ),
        ),
      if (c.promo != null && !c.promo!.valid && c.promo!.message.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 6, left: 2),
          child: Text(
            c.promo!.message,
            style: BKText.captionN.copyWith(color: BK.crit),
          ),
        ),
      if (c.promo?.valid ?? false)
        Padding(
          padding: const EdgeInsets.only(top: 6, left: 2),
          child: Text(
            'Promo ${c.promo!.label} aktif · potongan Rp${rupiah(c.promo!.discount)}',
            style: BKText.caption.copyWith(
              fontWeight: FontWeight.w600,
              color: BK.live,
            ),
          ),
        ),
    ],
  );

  /// Terapkan tukar poin + micro-feedback. Toast hanya saat benar-benar terpakai.
  void _applyPoints(CustomerBookingController c, int points) {
    // Di bawah ambang minimum → beri tahu, jangan diam-diam ter-reset ke 0.
    if (points > 0 && points < c.effectiveMinRedeem && mounted) {
      BkToast.error(context, 'Minimal ${c.effectiveMinRedeem} poin per penukaran');
      return;
    }
    c.setPointsToRedeem(points);
    if (c.hasPoints && mounted) {
      BkToast.success(context, 'Poin dipakai 🎉',
          subtitle: 'Hemat Rp${rupiah(c.pointsDiscount)}');
    }
  }

  /// Tebus hadiah stempel - kartu penuh → diskon ber-cap (XOR promo/poin).
  Widget _rewardRow(CustomerBookingController c) {
    if (c.hasReward) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: BK.gold.withValues(alpha: 0.10),
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: BK.gold.withValues(alpha: 0.4)),
        ),
        child: Row(children: [
          const Icon(Icons.redeem_rounded, size: 18, color: BK.gold),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
                '${c.rewardFullyFree ? "Sesi ini gratis 🎉" : "Hadiah stempel"} · −Rp${rupiah(c.rewardDiscount)}',
                style: BKText.bodyMd.copyWith(color: BK.ink, fontWeight: FontWeight.w700)),
          ),
          TextButton(
            style: TextButton.styleFrom(foregroundColor: BK.crit),
            onPressed: () => c.setUseReward(false),
            child: const Text('Lepas'),
          ),
        ]),
      );
    }
    return SizedBox(
      width: double.infinity,
      child: Material(
        color: BK.gold.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(BK.rSm),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.rSm),
          onTap: () {
            c.setUseReward(true);
            if (mounted) {
              BkToast.success(context, 'Hadiah dipakai 🎉',
                  subtitle: 'Hemat Rp${rupiah(c.rewardDiscount)}');
            }
          },
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(children: [
              const Icon(Icons.card_giftcard_rounded, size: 18, color: BK.gold),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(c.rewardFullyFree ? 'Tebus: ${c.rewardLabel}' : 'Tebus hadiah stempel',
                      style: BKText.bodyMd.copyWith(color: BK.ink, fontWeight: FontWeight.w800)),
                  Text(
                      c.rewardFullyFree
                          ? 'Kartu penuh 🎉 · sesi ini gratis'
                          : 'Kartu penuh 🎉 · potongan Rp${rupiah(c.rewardDiscountPreview)}',
                      style: BKText.captionN.copyWith(color: BK.ink2)),
                ]),
              ),
            ]),
          ),
        ),
      ),
    );
  }

  Widget _pointsRow(CustomerBookingController c) {
    final applied = c.hasPoints;
    if (applied) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: BK.line),
        ),
        child: Row(
          children: [
            const Icon(Icons.stars_rounded, size: 18, color: BK.accent),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                'Tukar ${c.pointsToRedeem} poin · −Rp${rupiah(c.pointsDiscount)}',
                style: BKText.bodyMd.copyWith(color: BK.live, fontWeight: FontWeight.w600),
              ),
            ),
            OutlinedButton(
              style: OutlinedButton.styleFrom(
                foregroundColor: BK.crit,
                side: const BorderSide(color: BK.line),
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
              ),
              onPressed: () {
                _points.clear();
                c.clearPoints();
              },
              child: const Text('Hapus'),
            ),
          ],
        ),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _points,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                  hintText: 'Jumlah poin',
                  isDense: true,
                  filled: true,
                  fillColor: BK.card,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.rSm),
                    borderSide: const BorderSide(color: BK.line),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(BK.rSm),
                    borderSide: const BorderSide(color: BK.line),
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: BK.accent,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
              ),
              onPressed: () => _applyPoints(c, int.tryParse(_points.text.trim()) ?? 0),
              child: const Text('Pakai', style: TextStyle(fontWeight: FontWeight.w700)),
            ),
          ],
        ),
        Padding(
          padding: const EdgeInsets.only(top: 6, left: 2),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  'Saldo ${c.pointsBalance} poin · 1 poin = Rp${rupiah(c.rpPerPoint)}'
                  '${c.minRedeemPoints > 0 ? ' · min ${c.minRedeemPoints}' : ''}',
                  style: BKText.captionN.copyWith(color: BK.ink2),
                ),
              ),
              if (c.maxRedeemablePoints > 0)
                TextButton(
                  style: TextButton.styleFrom(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    foregroundColor: BK.accent,
                  ),
                  onPressed: () {
                    final max = c.maxRedeemablePoints;
                    _points.text = '$max';
                    _applyPoints(c, max);
                  },
                  child: Text('Pakai maks (${c.maxRedeemablePoints})', style: BKText.bodyMd),
                ),
            ],
          ),
        ),
      ],
    );
  }

  Future<void> _loadBogoBadge() async {
    if (widget.tenant.id.isEmpty) return;
    final repo = context.read<CustomerReservationRepository>();
    final promos = await repo.activeBogoPromos(widget.tenant.id);
    if (!mounted) return;
    setState(() {
      _bogoPromo = promos.isNotEmpty ? promos.first : null;
      _bogoLabels = promos.map((p) => '${p.bogoLabel} di jam sama').toList();
    });
  }

  Widget _bogoBadge(String label) => GestureDetector(
        onTap: () => _showBogoExplainer(label),
        child: Container(
          margin: const EdgeInsets.only(bottom: 14),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(
            color: BK.liveSoft,
            borderRadius: BorderRadius.circular(BK.rSm),
          ),
          child: Row(
            children: [
              const Icon(Icons.card_giftcard_rounded, size: 18, color: BK.live),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  label,
                  style: BKText.bodySm.copyWith(
                    color: BK.live,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              const Icon(Icons.info_outline_rounded, size: 16, color: BK.live),
            ],
          ),
        ),
      );

  // Penjelasan cara kerja promo BOGO (beli N gratis M lintas-booking). Dibuka
  // dari badge agar customer paham: promonya otomatis saat pesan >1 lapangan di
  // slot yang sama - bukan tombol/kode.
  void _showBogoExplainer(String label) {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 18, 20, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Icon(Icons.card_giftcard_rounded,
                      size: 22, color: BK.live),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                        _bogoPromo?.name.trim().isNotEmpty == true
                            ? _bogoPromo!.name.trim()
                            : label,
                        style: BKText.titleSm
                            .copyWith(fontWeight: FontWeight.w800)),
                  ),
                ],
              ),
              if (_bogoPromo != null) ...[
                const SizedBox(height: 6),
                Row(
                  children: [
                    const Icon(Icons.schedule_rounded,
                        size: 15, color: BK.ink3),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text('Berlaku: ${_bogoPromo!.scheduleLabel}',
                          style: BKText.bodySm.copyWith(color: BK.ink3)),
                    ),
                  ],
                ),
              ],
              const SizedBox(height: 14),
              Text('Cara pakai',
                  style: BKText.bodySm.copyWith(
                      color: BK.ink3,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.4)),
              const SizedBox(height: 8),
              _bogoStep(1, 'Pesan lapangan pertama seperti biasa.'),
              _bogoStep(
                  2,
                  'Pesan lapangan lagi di tanggal, jam mulai & durasi yang '
                  'sama persis (lapangan boleh beda).'),
              _bogoStep(
                  3,
                  'Lapangan berikutnya otomatis GRATIS, potongan muncul di '
                  'ringkasan sebelum bayar. Tak perlu kode.'),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: BK.liveSoft,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: Text(
                  'Cocok untuk main bareng: ajak teman atau pesan 2 lapangan '
                  'sekaligus di jam yang sama.',
                  style: BKText.bodySm.copyWith(color: BK.live),
                ),
              ),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: () => Navigator.of(ctx).pop(),
                  child: const Text('Mengerti'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _bogoStep(int n, String text) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 22,
              height: 22,
              alignment: Alignment.center,
              decoration: const BoxDecoration(
                color: BK.live,
                shape: BoxShape.circle,
              ),
              child: Text('$n',
                  style: BKText.bodySm.copyWith(
                      color: Colors.white, fontWeight: FontWeight.w800)),
            ),
            const SizedBox(width: 10),
            Expanded(child: Text(text, style: BKText.bodySm)),
          ],
        ),
      );

  Widget _summary(CustomerBookingController c) => BKCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _sumRow(
          c.pkg!.name,
          'Rp${rupiah(c.pkg!.price * c.duration)}',
          sub: '${c.duration} ${c.unitLabel} × Rp${rupiah(c.pkg!.price)}',
        ),
        for (final a in c.addons.where(
          (a) => c.selectedAddonIds.contains(a.id),
        )) ...[
          const SizedBox(height: 8),
          _sumRow(a.name, 'Rp${rupiah(a.price)}'),
        ],
        if (c.preview?.hasRuleEffect ?? false) ...[
          const SizedBox(height: 8),
          _sumRow(
            c.preview!.appliedRules.map((r) => r.name).join(' • '),
            '${c.preview!.ruleDiscount < 0 ? '− ' : '+ '}Rp${rupiah(c.preview!.ruleDiscount.abs())}',
            valueColor: c.preview!.ruleDiscount < 0 ? BK.live : BK.ink2,
          ),
        ],
        if (c.preview?.bogoFree ?? false) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: BK.liveSoft,
              borderRadius: BorderRadius.circular(BK.rSm),
            ),
            child: Row(
              children: [
                const Icon(Icons.card_giftcard_rounded, size: 18, color: BK.live),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    c.preview!.bogoPromoName.trim().isEmpty
                        ? 'Lapangan ini GRATIS (promo beli 1 gratis 1)'
                        : 'Lapangan ini GRATIS: ${c.preview!.bogoPromoName}',
                    style: BKText.bodySm.copyWith(
                      color: BK.live,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
        // Nudge: lapangan ini bayar, tapi 1 booking identik lagi → GRATIS.
        if (!(c.preview?.bogoFree ?? false) &&
            (c.preview?.bogoNextFree ?? false)) ...[
          const SizedBox(height: 10),
          GestureDetector(
            onTap: () => _showBogoExplainer(
              _bogoLabels.isNotEmpty
                  ? _bogoLabels.first
                  : 'Beli 1 gratis 1 di jam sama',
            ),
            child: Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: BK.liveSoft,
                borderRadius: BorderRadius.circular(BK.rSm),
              ),
              child: Row(
                children: [
                  const Icon(Icons.card_giftcard_rounded,
                      size: 18, color: BK.live),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Pesan 1 lapangan lagi di tanggal, jam & durasi yang '
                      'sama → lapangan itu GRATIS 🎉',
                      style: BKText.bodySm.copyWith(
                        color: BK.live,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const Icon(Icons.info_outline_rounded,
                      size: 16, color: BK.live),
                ],
              ),
            ),
          ),
        ],
        if (c.pricingRuleSeen && (c.previewing || c.previewFailed)) ...[
          const SizedBox(height: 8),
          Text(
            c.previewing
                ? 'Memeriksa harga akhir…'
                : 'Harga akhir dikonfirmasi saat booking dibuat.',
            style: BKText.captionN,
          ),
        ],
        if (c.promo?.valid ?? false) ...[
          const SizedBox(height: 8),
          _sumRow(
            'Promo ${c.promo!.label}',
            '− Rp${rupiah(c.promo!.discount)}',
            valueColor: BK.live,
          ),
        ],
        if (c.hasPoints && c.pointsDiscount > 0) ...[
          const SizedBox(height: 8),
          _sumRow(
            'Diskon poin (${c.pointsToRedeem})',
            '− Rp${rupiah(c.pointsDiscount)}',
            valueColor: BK.live,
          ),
        ],
        if (c.hasReward && c.rewardDiscount > 0) ...[
          const SizedBox(height: 8),
          _sumRow(
            'Hadiah: ${c.rewardLabel}',
            '− Rp${rupiah(c.rewardDiscount)}',
            valueColor: BK.live,
          ),
        ],
        const Divider(height: 22, color: BK.line),
        Row(
          children: [
            Text(
              'Total',
              style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800),
            ),
            const Spacer(),
            Text(
              'Rp${rupiah(c.displayTotal)}',
              style: BKText.h2.copyWith(color: BK.accent),
            ),
          ],
        ),
        if (c.hasDeposit) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: BK.accentSoft,
              borderRadius: BorderRadius.circular(BK.rSm),
            ),
            child: Column(
              children: [
                Row(
                  children: [
                    Text(
                      'Bayar sekarang (DP)',
                      style: BKText.bodyMd.copyWith(
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const Spacer(),
                    Text(
                      'Rp${rupiah(c.amountDueNow ?? 0)}',
                      style: BKText.titleSm.copyWith(
                        fontWeight: FontWeight.w900,
                        color: BK.accent,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                Row(
                  children: [
                    const Text('Sisa dibayar di lokasi', style: BKText.hintN),
                    const Spacer(),
                    Text(
                      'Rp${rupiah(c.preview!.balanceDue)}',
                      style: BKText.hint.copyWith(
                        fontWeight: FontWeight.w700,
                        color: BK.ink2,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ],
    ),
  );

  Widget _submitBar(CustomerBookingController c) => SafeArea(
    child: Container(
      decoration: const BoxDecoration(
        color: BK.bg,
        border: Border(top: BorderSide(color: BK.line)),
      ),
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  c.hasDeposit ? 'Bayar sekarang (DP)' : 'Total booking',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.micro.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 2),
                Text(
                  'Rp${rupiah(c.hasDeposit ? (c.amountDueNow ?? 0) : c.displayTotal)}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.h2.copyWith(
                    fontWeight: FontWeight.w900,
                    color: BK.accent,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: BK.accent,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 13),
              disabledBackgroundColor: BK.line,
              disabledForegroundColor: BK.ink3,
            ),
            onPressed: c.canSubmit ? () => _confirmAndSubmit(c) : null,
            child: c.submitting
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: Colors.white,
                    ),
                  )
                : Text(
                    c.payNow ? 'Ke pembayaran' : 'Lanjut',
                    style: BKText.bodyLg.copyWith(
                      fontWeight: FontWeight.w800,
                      color: c.canSubmit ? Colors.white : BK.ink3,
                    ),
                  ),
          ),
        ],
      ),
    ),
  );

  // ---------- widget kecil ----------

  Widget _choice(String label, bool on, VoidCallback onTap) => Material(
    color: on ? BK.accentSoft : BK.card,
    borderRadius: BorderRadius.circular(BK.rSm),
    child: InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(BK.rSm),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: on ? BK.accent : BK.line),
        ),
        child: Text(
          label,
          style: BKText.bodySm.copyWith(color: on ? BK.accent : BK.ink2),
        ),
      ),
    ),
  );

  Widget _sumRow(
    String title,
    String value, {
    String? sub,
    Color? valueColor,
  }) => Row(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: BKText.bodyStrong),
            if (sub != null) ...[
              const SizedBox(height: 2),
              Text(sub, style: BKText.hintN),
            ],
          ],
        ),
      ),
      const SizedBox(width: 10),
      Text(
        value,
        style: BKText.bodyStrong.copyWith(color: valueColor ?? BK.ink),
      ),
    ],
  );

  String _dow(int weekday) =>
      const ['', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'][weekday];
  String _mon(int month) => const [
    '',
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
  ][month];
  String _fullDate(DateTime d) =>
      '${_dow(d.weekday)}, ${d.day} ${_mon(d.month)} ${d.year}';
}
