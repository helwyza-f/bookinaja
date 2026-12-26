import '../widgets/floating_nav_host.dart';
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../data/sample_data.dart';
import '../realtime/realtime_bus.dart';
import '../realtime/realtime_event.dart';
import '../realtime/realtime_client.dart';
import '../models/booking.dart';
import '../models/report.dart';
import '../models/pos_order.dart';
import '../repositories/reports_repository.dart';
import '../state/async_value.dart';
import '../state/auth_controller.dart';
import '../utils/catalog_labels.dart';
import '../state/dashboard_controller.dart';
import '../state/pos_controller.dart';
import '../state/reports_controller.dart';
import '../state/cash_controller.dart';
import '../state/admin_notifications_controller.dart';
import 'cash_session_sheet.dart';
import 'admin_notifications_screen.dart';
import '../models/subscription_view.dart';
import '../models/permissions.dart';
import '../theme.dart';
import '../ui/responsive.dart';
import '../ui/dashboard_tile.dart';
import '../widgets/grace_banner.dart';
import 'booking_detail.dart';
import 'paywall_screen.dart';
import 'create_booking.dart';
import 'kasir.dart';
import 'operations.dart';
import 'kasir_order_detail.dart';
import 'reports_screen.dart';
import 'expenses_screen.dart';
import 'fnb_menu_screen.dart';
import 'subscription_screen.dart';
import 'onboarding_progress_screen.dart';
import 'product_tour_overlay.dart';
import '../ui/tour_targets.dart';
import 'dinein_publish_screen.dart';
import '../repositories/settings_repository.dart';
import '../widgets/adaptive_page.dart';
import '../widgets/qris_balance_card.dart';
import '../utils/biz_time.dart';

class DashboardScreen extends StatelessWidget {
  const DashboardScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final dash = context.watch<DashboardController>();
    final auth = context.watch<AuthController>();
    // Mode kasir-saja: dashboard fokus omzet/transaksi kasir, tanpa booking.
    if (!auth.bookingEnabled) return const _KasirDashboard();

    final quick = _bookingQuick(context, auth);
    final quickBlock = quick.isEmpty
        ? null
        : KeyedSubtree(
            key: TourTargets.quickKey,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const _SectionLabel('AKSI CEPAT'),
              const SizedBox(height: 9),
              _quickStrip(quick),
            ]),
          );
    // Pengingat sesi kas - kini juga di Home mode booking_pos (bukan hanya
    // pos_only). Hanya relevan saat kasir + sesi kas aktif; muat setelan/sesi
    // (opt-in) di post-frame agar tak memicu notify di tengah build.
    final cash = context.watch<CashController>();
    if (auth.kasirEnabled) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final c = context.read<CashController>();
        c.bindTenant(auth.workspace?.slug ?? '');
        c.ensureLoaded();
      });
    }
    final needsShift = auth.kasirEnabled && cash.sessionEnabled && cash.session == null;
    final shiftBlock = needsShift ? const _OpenShiftCard() : null;
    // Kartu setup - hanya owner (publish & setup = area owner).
    final setupBlock = auth.isOwner ? const _SetupStatusCard() : null;
    final listsBlock = _listsBlock(context, dash);

    final tablet = context.isTablet;
    // Tablet/landscape: dua kolom - kiri aksi & setup, kanan daftar sesi/agenda
    // - supaya lebar termanfaatkan (bukan sekadar konten ter-center).
    final Widget lower = tablet
        ? Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  if (quickBlock != null) ...[quickBlock, const SizedBox(height: 18)],
                  if (shiftBlock != null) ...[shiftBlock, const SizedBox(height: 18)],
                  ?setupBlock,
                ]),
              ),
              const SizedBox(width: 20),
              Expanded(child: listsBlock),
            ],
          )
        : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            if (quickBlock != null) ...[quickBlock, const SizedBox(height: 18)],
            if (shiftBlock != null) ...[shiftBlock, const SizedBox(height: 18)],
            ?setupBlock,
            listsBlock,
          ]);

    return SafeArea(
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: kContentMaxWidth),
          child: RefreshIndicator(
            color: BK.accent,
            onRefresh: () => context.read<DashboardController>().load(),
            child: ListView(
              padding: EdgeInsets.fromLTRB(16, 10, 16, FloatingNavScope.reserveOf(context)),
              physics: const AlwaysScrollableScrollPhysics(),
              children: [
                const _Header(),
                const SizedBox(height: 14),
                KeyedSubtree(key: TourTargets.summaryKey, child: _Hero(dash: dash)),
                const SizedBox(height: 16),
                const QrisBalanceCard(),
                lower,
              ],
            ),
          ),
        ),
      ),
    );
  }

  /// Blok daftar (sesi aktif + berikutnya) - dipakai satu-kolom (HP) atau kolom
  /// kanan (tablet). Menangani state loading/error/data.
  Widget _listsBlock(BuildContext context, DashboardController dash) {
    if (dash.error != null && !dash.loading) {
      return _ErrorCard(onRetry: () => context.read<DashboardController>().load());
    }
    if (dash.loading) {
      return Column(crossAxisAlignment: CrossAxisAlignment.start, children: const [
        _SectionLabel('BERIKUTNYA'),
        SizedBox(height: 9),
        _ListSkeleton(),
      ]);
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      // Mode booking_pos: order kasir yang perlu ditindak (bon terbuka / belum
      // bayar / verifikasi bukti) ikut tampil di Home dengan baris aktual yang
      // bisa langsung ditap - bukan hanya di tab POS.
      // Kategori "Perlu ditindak" - urutan, teks & sumber SAMA dgn actionQueue
      // web: order kasir terbuka / belum ditutup / lewat waktu / lewat jadwal /
      // perlu refund. Jumlah count = needsActionTotal (badge hero).
      if (_actions(dash).isNotEmpty) ...[
        _SectionLabel('PERLU DITINDAK', count: dash.needsActionTotal, countColor: BK.pend),
        const SizedBox(height: 9),
        BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Column(children: [
            for (final (i, a) in _actions(dash).indexed) ...[
              _ActionItem(a),
              if (i < _actions(dash).length - 1) const Divider(height: 1, color: BK.line),
            ],
          ]),
        ),
        const SizedBox(height: 18),
      ],
      if (dash.live.isNotEmpty) ...[
        _SectionLabel('SESI AKTIF', count: dash.live.length, countColor: BK.live),
        const SizedBox(height: 9),
        // Tiap sesi = kartu sendiri berjarak (paritas tile web, space-y-2).
        Column(children: [
            for (int i = 0; i < dash.live.length && i < kDashRows; i++) ...[
              if (i > 0) const SizedBox(height: 8),
              _LiveRow(dash.live[i]),
            ],
            if (dash.live.length > kDashRows) ...[
              InkWell(
                onTap: () => _go(context, const OperationsScreen(showBackButton: true)),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                    Text('Lihat semua (${dash.live.length})',
                        style: BKText.caption.copyWith(fontWeight: FontWeight.w700, color: BK.accent)),
                    const Icon(Icons.chevron_right_rounded, size: 18, color: BK.accent),
                  ]),
                ),
              ),
            ],
          ]),
        const SizedBox(height: 18),
      ],
      _SectionLabel('BERIKUTNYA', count: dash.upcoming.length),
      const SizedBox(height: 9),
      if (dash.upcoming.isEmpty)
        const _EmptyCard('Belum ada agenda berikutnya', 'Booking mendatang akan tampil di sini.')
      else
        Column(children: [
          for (int i = 0; i < dash.upcoming.length; i++) ...[
            if (i > 0) const SizedBox(height: 8),
            _UpcomingRow(dash.upcoming[i]),
          ],
        ]),
    ]);
  }
}

/// Chip langganan mungil di header saat grace aktif - tenang, bisa diabaikan,
/// warna ikut fase (Berakhir/Dibatasi/Terkunci). Tap → paywall kontekstual.
class _GraceChip extends StatelessWidget {
  final SubView view;
  const _GraceChip({required this.view});

  @override
  Widget build(BuildContext context) {
    final color = switch (view.tone) {
      SubTone.soft => BK.pend,
      SubTone.friction => BK.friction,
      SubTone.locked => BK.crit,
      _ => BK.pend,
    };
    final icon = view.tone == SubTone.locked ? Icons.lock_outline : Icons.error_outline;
    return GestureDetector(
      onTap: () => PaywallScreen.show(context),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(BK.r20)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, size: 13, color: color),
          const SizedBox(width: 5),
          Text(view.pill, style: BKText.small.copyWith(color: color)),
        ]),
      ),
    );
  }
}

/// Kartu setup di dashboard - tampil hanya selama bisnis BELUM tayang. Memuat
/// ringkasan onboarding sekali; begitu tenant diterbitkan, kartu ini hilang.
class _SetupStatusCard extends StatefulWidget {
  const _SetupStatusCard();
  @override
  State<_SetupStatusCard> createState() => _SetupStatusCardState();
}

class _SetupStatusCardState extends State<_SetupStatusCard> {
  // Guard agar tour hanya sekali per sesi app (bukan tiap rebuild/reload).
  static bool _tourShownThisSession = false;
  OnboardingProgress? _p;
  bool _fnbLoaded = false;
  bool _fnbPublished = false;
  // Ajakan "Kasir siap. Terima order?" bisa ditutup owner yang sengaja kasir-
  // only. Disimpan per-workspace (SharedPreferences) agar tak muncul lagi.
  bool _kasirNudgeDismissed = false;
  String? _wsSlug;
  bool _loading = false;
  int _seenEpoch = -1;

  static String _nudgeKey(String slug) => 'kasir_nudge_dismissed_$slug';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (_loading) return;
    _loading = true;
    try {
      await _doLoad();
    } finally {
      _loading = false;
    }
  }

  Future<void> _doLoad() async {
    // Ambil dependency dari context DULU (sebelum await) agar aman lintas async.
    final repo = context.read<SettingsRepository>();
    final kasir = context.read<AuthController>().kasirEnabled;
    _wsSlug = context.read<AuthController>().workspace?.slug;
    // Status "tutup ajakan" per-workspace - best-effort dari prefs.
    if (_wsSlug != null) {
      try {
        final prefs = await SharedPreferences.getInstance();
        if (mounted) {
          setState(() => _kasirNudgeDismissed =
              prefs.getBool(_nudgeKey(_wsSlug!)) ?? false);
        }
      } catch (_) {}
    }
    try {
      final res = await repo.getOnboardingProgress();
      final progress = OnboardingProgress.fromJson(res);
      if (mounted) setState(() => _p = progress);
      // First-run Product Tour (Lapis B): setelah bisnis terbit & belum pernah
      // tour. Sekali per sesi app (guard statis) - flag server mencegah muncul
      // lagi lintas device/sesi berikutnya.
      if (mounted && progress.isPublished && !progress.tourDone && !_tourShownThisSession) {
        _tourShownThisSession = true;
        await maybeShowProductTour(context, repo, shouldShow: true);
      }
    } catch (_) {}
    // Status tayang "Makan di tempat" - untuk next-best-action pos_only setelah
    // kasir siap. Best-effort; hanya relevan untuk tenant kasir.
    if (kasir) {
      try {
        final r = await repo.dineInReadiness();
        if (mounted) {
          setState(() {
            _fnbPublished = r['published'] == true;
            _fnbLoaded = true;
          });
        }
      } catch (_) {}
    }
  }

  Future<void> _dismissKasirNudge() async {
    setState(() => _kasirNudgeDismissed = true);
    final slug = _wsSlug;
    if (slug == null) return;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(_nudgeKey(slug), true);
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    // Buka app saat offline → progres gagal/kosong. Begitu Beranda berhasil
    // dimuat ulang (koneksi kembali), muat ulang progres juga - dulu kartu
    // "Bisnismu belum tayang · 0/0" tertinggal sampai app ditutup.
    final dash = context.watch<DashboardController>();
    final p = _p;
    final invalid = p == null || p.tasks.where((t) => t.required).isEmpty;
    if (invalid && dash.loadEpoch != _seenEpoch && dash.loadEpoch > 0 && !_loading) {
      _seenEpoch = dash.loadEpoch; // sekali per load sukses → tanpa loop
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _load();
      });
    }
    // Data tak valid (belum termuat / respons kosong) → jangan tampilkan
    // kartu setup palsu "0/0 langkah".
    if (invalid) return const SizedBox.shrink();

    final required = p.tasks.where((t) => t.required).toList();
    final done = required.where((t) => t.completed).length;
    final total = required.length;
    final ready = p.canPublish;

    // Mode kasir-saja: setelah setup wajib beres, kartu berubah jadi ajakan
    // langkah berikutnya (aktifkan "Makan di tempat" agar customer bisa self-
    // order). Bila sudah tayang → benar-benar selesai, kartu hilang.
    final posOnly = !context.watch<AuthController>().bookingEnabled;
    final labels = catalogLabels(context.read<AuthController>().businessCategory);
    final kasirSetupDone = posOnly && total > 0 && done >= total;
    if (posOnly) {
      // Sembunyi bila: sudah tayang "Makan di tempat", status fnb belum termuat
      // (hindari kedip), ATAU owner sengaja menutup ajakan (kasir-only).
      if (kasirSetupDone && (_fnbPublished || !_fnbLoaded || _kasirNudgeDismissed)) {
        return const SizedBox.shrink();
      }
    } else {
      // Mode booking: sembunyi setelah bisnis diterbitkan.
      if (p.isPublished) return const SizedBox.shrink();
    }

    // Next-best-action pos_only: kasir siap tapi belum terima order customer.
    // Hanya untuk bisnis ber-tempat-duduk (self-order) - no-seating tak ditawari.
    final offersSelf = context.read<AuthController>().offersSelfOrder;
    if (offersSelf && kasirSetupDone && !_fnbPublished) {
      return Padding(
        padding: const EdgeInsets.only(bottom: 18),
        child: GestureDetector(
          onTap: () async {
            await Navigator.of(context).push(adaptiveRoute(const DineInPublishScreen()));
            _load();
          },
          child: BKCard(
            color: BK.accentSoft,
            border: BK.accent,
            child: Row(children: [
              const Icon(Icons.room_service_outlined, color: BK.accent, size: 22),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Kasir siap. Terima order dari customer?',
                      style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
                  SizedBox(height: 1),
                  Text('Aktifkan "${selfOrderBoardLabel(context.read<AuthController>().businessCategory)}" agar customer bisa pesan sendiri (QR/app).',
                      style: BKText.hintN),
                ]),
              ),
              const Icon(Icons.arrow_forward_ios, size: 16, color: BK.ink3),
              // Tutup ajakan (owner sengaja kasir-only) - tak muncul lagi.
              GestureDetector(
                onTap: _dismissKasirNudge,
                behavior: HitTestBehavior.opaque,
                child: const Padding(
                  padding: EdgeInsets.only(left: 8),
                  child: Icon(Icons.close, size: 18, color: BK.ink3),
                ),
              ),
            ]),
          ),
        ),
      );
    }

    final IconData icon;
    final String title;
    final String subtitle;
    if (posOnly) {
      icon = Icons.checklist_rounded;
      title = 'Selesaikan setup kasir';
      subtitle = 'Lengkapi $done/$total langkah: ${labels.noun} & pembayaran';
    } else if (ready) {
      icon = Icons.rocket_launch_outlined;
      title = 'Siap terbit, bisnismu belum tayang';
      subtitle = 'Terbitkan agar muncul ke pelanggan';
    } else {
      icon = Icons.storefront_outlined;
      title = 'Bisnismu belum tayang';
      subtitle = 'Lengkapi $done/$total langkah wajib untuk terbit';
    }

    // Aksen "ajakan" hanya saat booking siap-terbit; pos_only tetap netral.
    final highlight = !posOnly && ready;

    return Padding(
      padding: const EdgeInsets.only(bottom: 18),
      child: GestureDetector(
        onTap: () async {
          await Navigator.of(context).push(adaptiveRoute(const OnboardingProgressScreen()));
          _load(); // refresh saat kembali (mungkin sudah terbit / selesai)
        },
        child: BKCard(
          color: highlight ? BK.accentSoft : BK.card,
          border: highlight ? BK.accent : BK.line,
          child: Row(children: [
            Icon(icon, color: BK.accent, size: 22),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: 1),
                Text(subtitle, style: BKText.hintN),
              ]),
            ),
            const Icon(Icons.arrow_forward_ios, size: 16, color: BK.ink3),
          ]),
        ),
      ),
    );
  }
}

/// Lonceng notifikasi staff dengan badge unread. Buka inbox tenant.
class _NotifBell extends StatelessWidget {
  const _NotifBell();

  @override
  Widget build(BuildContext context) {
    final unread = context.watch<AdminNotificationsController>().unread;
    return GestureDetector(
      onTap: () async {
        await Navigator.of(context).push(
          MaterialPageRoute<void>(builder: (_) => const AdminNotificationsScreen()),
        );
        if (context.mounted) context.read<AdminNotificationsController>().refresh();
      },
      child: Stack(clipBehavior: Clip.none, children: [
        Container(
          width: 44,
          height: 44,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.r14), border: Border.all(color: BK.line)),
          child: const Icon(Icons.notifications_none_rounded, color: BK.ink2, size: 22),
        ),
        if (unread > 0)
          Positioned(
            top: -3,
            right: -3,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
              constraints: const BoxConstraints(minWidth: 17, minHeight: 17),
              decoration: BoxDecoration(color: BK.crit, borderRadius: BorderRadius.circular(BK.r8), border: Border.all(color: BK.bg, width: 1.5)),
              child: Text(unread > 99 ? '99+' : '$unread',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w800, height: 1.3)),
            ),
          ),
      ]),
    );
  }
}

class _Header extends StatefulWidget {
  const _Header();

  @override
  State<_Header> createState() => _HeaderState();
}

/// Sapaan & tanggal di header ikut berganti saat lewat tengah malam / ganti
/// jam sapaan, dan saat app kembali ke depan (sebelumnya tetap tanggal lama
/// sampai app dibuka ulang).
class _HeaderState extends State<_Header> with WidgetsBindingObserver {
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _schedule();
  }

  void _schedule() {
    _tick?.cancel();
    final now = bizNow();
    // Bangun lagi di awal jam berikutnya: cukup untuk sapaan & ganti hari.
    final next = bizDate(now.year, now.month, now.day, now.hour + 1);
    _tick = Timer(next.difference(now) + const Duration(seconds: 1), () {
      if (!mounted) return;
      setState(() {});
      _schedule();
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      setState(() {});
      _schedule();
    }
  }

  @override
  void dispose() {
    _tick?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final name = auth.account?.name ?? 'Admin';
    final ws = auth.workspace?.name ?? '';
    return Row(
      children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${_greeting()},', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w500, color: BK.ink3)),
            const SizedBox(height: 1),
            Text(name, style: BKText.h1),
            if (ws.isNotEmpty) ...[
              const SizedBox(height: 3),
              Row(children: [
                const Icon(Icons.storefront_outlined, size: 13, color: BK.ink3),
                const SizedBox(width: 4),
                Flexible(
                  child: Text(
                    '$ws · ${_today()}',
                    overflow: TextOverflow.ellipsis,
                    style: BKText.captionN,
                  ),
                ),
              ]),
            ],
          ]),
        ),
        // Chip langganan di header - billing = urusan owner, staff tak lihat.
        // Grace (fase-aware) didahulukan; kalau tidak, tampilkan nudge trial.
        if (auth.isOwner && auth.graceActive) ...[
          _GraceChip(view: auth.subView),
          const SizedBox(width: 8),
        ] else if (auth.isOwner && auth.trialDaysLeft != null && auth.trialDaysLeft! <= 7) ...[
          GestureDetector(
            onTap: () => Navigator.of(context).push(
                adaptiveRoute(const SubscriptionScreen())),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
              decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(BK.r20)),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                const Icon(Icons.access_time, size: 13, color: BK.pend),
                const SizedBox(width: 5),
                Text(auth.trialDaysLeft == 0 ? 'Trial · hari ini' : 'Trial · ${auth.trialDaysLeft} hari',
                    style: BKText.small.copyWith(color: BK.pend)),
              ]),
            ),
          ),
          const SizedBox(width: 8),
        ],
        const _RealtimeDot(),
        const SizedBox(width: 6),
        const _NotifBell(),
      ],
    );
  }
}

/// Indikator status koneksi realtime (titik kecil). Hijau=live, kuning=menyambung
/// ulang, abu=tak terhubung. Tap → paksa sambung ulang. Membantu memastikan
/// auto-refresh memang bergantung pada koneksi yang hidup.
class _RealtimeDot extends StatelessWidget {
  const _RealtimeDot();
  @override
  Widget build(BuildContext context) {
    return StreamBuilder<RealtimeConnectionState>(
      stream: RealtimeBus.instance.status,
      initialData: RealtimeBus.instance.current,
      builder: (context, snap) {
        final s = snap.data ?? RealtimeConnectionState.idle;
        final (Color color, String label) = switch (s) {
          RealtimeConnectionState.connected => (BK.live, 'Realtime aktif'),
          RealtimeConnectionState.connecting => (BK.pend, 'Menyambung…'),
          RealtimeConnectionState.reconnecting => (BK.pend, 'Menyambung ulang…'),
          RealtimeConnectionState.idle => (BK.ink3, 'Realtime mati, ketuk untuk sambung'),
        };
        return Tooltip(
          message: label,
          child: GestureDetector(
            onTap: () => RealtimeClient.instance.reconnectNow(),
            behavior: HitTestBehavior.opaque,
            child: Padding(
              padding: const EdgeInsets.all(8),
              child: Container(
                width: 9,
                height: 9,
                decoration: BoxDecoration(
                  color: color,
                  shape: BoxShape.circle,
                  boxShadow: s == RealtimeConnectionState.connected
                      ? [BoxShadow(color: color.withValues(alpha: .5), blurRadius: 5, spreadRadius: 1)]
                      : null,
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}

/// Rupiah ringkas untuk chip sempit (mis. "Rp3,1jt", "Rp45rb") agar tak
/// terpotong di panel stat hero. Untuk angka hero besar tetap pakai [rupiah].
String _rpShort(int v) {
  if (v >= 1000000) {
    final j = v / 1000000;
    return 'Rp${j.toStringAsFixed(j >= 10 ? 0 : 1).replaceAll('.', ',')}jt';
  }
  if (v >= 1000) return 'Rp${(v / 1000).round()}rb';
  return 'Rp$v';
}

/// Badge pill kaca di pojok hero (mis. "3 perlu aksi"). [dot] = warna titik.
class _HeroBadge extends StatelessWidget {
  final String text;
  final Color dot;
  final IconData? icon;
  const _HeroBadge(this.text, {required this.dot, this.icon});
  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: .16),
        borderRadius: BorderRadius.circular(BK.rPill),
        border: Border.all(color: Colors.white.withValues(alpha: .22)),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (icon != null)
          Icon(icon, size: 13, color: Colors.white)
        else
          Container(
            width: 7, height: 7,
            decoration: BoxDecoration(
              color: dot, shape: BoxShape.circle,
              boxShadow: [BoxShadow(color: dot.withValues(alpha: .5), blurRadius: 4, spreadRadius: 1)],
            ),
          ),
        const SizedBox(width: 6),
        Text(text, style: BKText.hint.copyWith(fontWeight: FontWeight.w800, color: Colors.white)),
      ]),
    );
  }
}

/// Panel "kaca" berisi 3 stat sejajar dengan pembatas - nilai & label
/// ellipsis-safe (tak pernah terpotong). value null = skeleton.
class _HeroStatPanel extends StatelessWidget {
  final List<(String label, String? value)> stats;
  const _HeroStatPanel(this.stats);
  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: .12),
        borderRadius: BorderRadius.circular(BK.r14),
        border: Border.all(color: Colors.white.withValues(alpha: .16)),
      ),
      child: Row(children: [
        for (int i = 0; i < stats.length; i++)
          Expanded(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 11),
              decoration: BoxDecoration(
                border: i == 0
                    ? null
                    : Border(left: BorderSide(color: Colors.white.withValues(alpha: .16))),
              ),
              child: Column(children: [
                if (stats[i].$2 == null)
                  const _Pulse(child: _SkelBox(width: 34, height: 15, color: Colors.white24))
                else
                  Text(stats[i].$2!,
                      maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center,
                      style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w900, color: Colors.white, height: 1.1)),
                const SizedBox(height: 3),
                Text(stats[i].$1,
                    maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.center,
                    style: const TextStyle(color: Colors.white70, fontSize: 10, fontWeight: FontWeight.w600)),
              ]),
            ),
          ),
      ]),
    );
  }
}

/// Kerangka hero seragam: gradient per mode, label + angka besar, [badge] pojok,
/// [sub] opsional (mis. tren), lalu panel stat. Dipakai booking & kasir agar
/// satu bahasa visual.
class _HeroShell extends StatefulWidget {
  final List<Color> gradient;
  final Color shadow;
  final String label;
  final String? value; // null = loading
  // badge menerima status sembunyi agar angka sensitif di badge (mis. "10 struk")
  // ikut di-mask saat omzet disembunyikan.
  final Widget? Function(bool hidden)? badge;
  final Widget? sub;
  final List<(String, String?)> stats;
  // Bila true & value tersedia: tampilkan ikon mata untuk sembunyikan/tampilkan
  // nilai hero (omzet). Pilihan disimpan di prefs (shared key home_omzet_hidden)
  // agar konsisten antar mode & antar sesi.
  final bool maskable;
  // Bila true: saat disembunyikan, nilai stat panel ikut di-mask (hero kasir -
  // Transaksi/Diterima/Piutang bersifat finansial). Hero booking (stat operasional)
  // biarkan false agar hitungan booking tetap terlihat.
  final bool maskStats;
  const _HeroShell({
    required this.gradient,
    required this.shadow,
    required this.label,
    required this.value,
    required this.stats,
    this.badge,
    this.sub,
    this.maskable = false,
    this.maskStats = false,
  });

  @override
  State<_HeroShell> createState() => _HeroShellState();
}

class _HeroShellState extends State<_HeroShell> {
  static const _hideKey = 'home_omzet_hidden';
  bool _hidden = false;

  @override
  void initState() {
    super.initState();
    if (widget.maskable) {
      SharedPreferences.getInstance().then((p) {
        if (mounted) setState(() => _hidden = p.getBool(_hideKey) ?? false);
      });
    }
  }

  Future<void> _toggle() async {
    setState(() => _hidden = !_hidden);
    final p = await SharedPreferences.getInstance();
    await p.setBool(_hideKey, _hidden);
  }

  // Mode sembunyi: ganti SEMUA digit & pemisah ribuan dengan '*' (tanpa titik),
  // jadi "Rp1.000" → "Rp*****". "Rp" dipertahankan.
  String _mask(String v) => v.replaceAll(RegExp(r'[\d.,]'), '*');

  @override
  Widget build(BuildContext context) {
    final w = widget;
    final masking = w.maskable && _hidden;
    final shown = (masking && w.value != null) ? _mask(w.value!) : w.value;
    // Mask nilai stat finansial (hero kasir) saat disembunyikan; label tetap.
    final stats = (masking && w.maskStats)
        ? [for (final s in w.stats) (s.$1, s.$2 == null ? null : _mask(s.$2!))]
        : w.stats;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        gradient: LinearGradient(colors: w.gradient, begin: Alignment.topLeft, end: Alignment.bottomRight),
        borderRadius: BorderRadius.circular(BK.rLg),
        boxShadow: [BoxShadow(color: w.shadow, blurRadius: 24, offset: const Offset(0, 10))],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        // Baris atas: label + ikon mata, lalu badge di kanan. Badge dipindah ke
        // sini (bukan di samping angka) agar nilai omzet dapat LEBAR PENUH di
        // bawah → tak perlu scaledown yang bikin angka jelek.
        Row(children: [
          Text(w.label, style: BKText.micro.copyWith(color: Colors.white70, letterSpacing: 1)),
          if (w.maskable && w.value != null)
            // Area tap diperbesar (ikon 16 + padding) agar mudah dipencet; padding
            // kiri menggantikan jarak ke label, kanan/atas/bawah menegativkan margin.
            GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: _toggle,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(8, 6, 10, 6),
                child: Icon(
                  _hidden ? Icons.visibility_off_outlined : Icons.visibility_outlined,
                  size: 16, color: Colors.white70,
                ),
              ),
            ),
          const Spacer(),
          if (w.badge != null) w.badge!(_hidden) ?? const SizedBox.shrink(),
        ]),
        const SizedBox(height: 8),
        if (shown == null)
          const _Pulse(child: _SkelBox(width: 160, height: 30, color: Colors.white24))
        else
          // Ukuran tetap, lebar penuh (badge sudah pindah ke atas) → tak terpotong
          // untuk nominal wajar, tanpa menyusut.
          Text(shown,
              maxLines: 1, softWrap: false, overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Colors.white, fontSize: 30, fontWeight: FontWeight.w900, height: 1.02, letterSpacing: -.5)),
        if (w.sub != null) ...[const SizedBox(height: 7), w.sub!],
        const SizedBox(height: 16),
        _HeroStatPanel(stats),
      ]),
    );
  }
}

class _Hero extends StatelessWidget {
  final DashboardController dash;
  const _Hero({required this.dash});

  @override
  Widget build(BuildContext context) {
    final loading = dash.loading;
    // Sesi live yang sudah lewat waktu ikut dihitung "perlu aksi" - kalau tidak,
    // hero bisa bilang "Semua beres" padahal ada sesi overtime menganga.
    final needs = dash.needsActionTotal;
    return _HeroShell(
      gradient: BK.heroGradient,
      shadow: BK.shadowHero,
      label: 'OMZET HARI INI',
      maskable: true,
      // omzetDisplay = booking + POS standalone (kasir/self-order) di mode
      // booking_pos; di booking murni posOmzet=0 → sama dengan omzet booking.
      value: loading ? null : 'Rp${rupiah(dash.omzetDisplay)}',
      // Badge operasional (perlu aksi) tak sensitif → tak di-mask saat sembunyi.
      badge: loading
          ? null
          : (_) => (needs > 0
              ? _HeroBadge('$needs perlu aksi', dot: BK.pend)
              : const _HeroBadge('Semua beres', dot: BK.live, icon: Icons.check_rounded)),
      // Triad temporal yang koheren (hari ini → sekarang → berikutnya). "Perlu
      // aksi" tak diulang di sini karena sudah jadi badge di pojok hero.
      stats: [
        ('Booking', loading ? null : '${dash.bookingsToday}'),
        ('Berlangsung', loading ? null : '${dash.activeCount}'),
        ('Akan datang', loading ? null : '${dash.upcomingCount}'),
      ],
    );
  }
}

/// Aksi cepat: kartu lebar-tetap dalam strip horizontal yang bisa di-scroll -
/// berapa pun jumlahnya tak pernah terpotong (beda dari row sama-lebar dulu).
class _QuickAction extends StatelessWidget {
  final IconData icon;
  final String label;
  final Color color;
  final VoidCallback? onTap;
  const _QuickAction(this.icon, this.label, this.color, {this.onTap});
  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 82,
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.r16),
        onTap: onTap,
        child: BKCard(
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 6),
          child: Column(children: [
            Container(
              width: 42,
              height: 42,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: color.withValues(alpha: .12), borderRadius: BorderRadius.circular(BK.rSm)),
              child: Icon(icon, size: 21, color: color),
            ),
            const SizedBox(height: 8),
            Text(label,
                maxLines: 1, overflow: TextOverflow.ellipsis,
                style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
          ]),
        ),
      ),
    );
  }
}

/// Bungkus daftar quick action jadi strip horizontal scrollable.
Widget _quickStrip(List<Widget> items) => SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.symmetric(horizontal: 2),
      physics: const BouncingScrollPhysics(),
      child: Row(children: _withGaps(items)),
    );

class _LiveRow extends StatelessWidget {
  final LiveSession s;
  const _LiveRow(this.s);
  @override
  Widget build(BuildContext context) {
    final (label, tone) = liveTime(s.remainingMin);
    final strip = switch (tone) { LiveTone.over => BK.crit, LiveTone.soon => BK.pend, LiveTone.ok => BK.accent };
    return _TileCard(
      strip: strip,
      onTap: s.id.isEmpty
          ? null
          : () async {
              final b = Booking(
                id: s.id,
                code: s.code,
                customer: s.customer,
                resource: s.resource,
                time: s.endsAt,
                status: BookingStatus.live,
                total: 0,
                paid: 0,
              );
              await Navigator.of(context).push(adaptiveRoute(BookingDetailScreen(booking: b)));
              if (context.mounted) context.read<DashboardController>().load(silent: true); // senyap: tanpa skeleton
            },
      child: Builder(builder: (context) {
          final range = s.startAt != null && s.endAt != null
              ? '${hhmm(s.startAt)}–${hhmm(s.endAt)} · '
              : (s.endAt != null ? 's.d. ${hhmm(s.endAt)} · ' : '');
          return Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${s.customer} · ${s.resource}', maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
                const SizedBox(height: 2),
                Text.rich(
                  TextSpan(children: [
                    TextSpan(text: range),
                    TextSpan(
                      text: label,
                      style: tone == LiveTone.ok ? null : TextStyle(fontWeight: FontWeight.w800, color: strip),
                    ),
                  ]),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.hintN,
                ),
              ]),
            ),
            const SizedBox(width: 6),
            payPillBadge(payPill(total: s.total, paid: s.paid, payStatus: s.payStatus)),
          ]);
        }),
    );
  }
}

/// Tile dashboard: kartu sendiri dgn strip warna penuh di kiri (status waktu)
/// - padanan `border-l-4` + kartu berjarak di web.
class _TileCard extends StatelessWidget {
  final Color strip;
  final VoidCallback? onTap;
  final Widget child;
  const _TileCard({required this.strip, required this.child, this.onTap});
  @override
  Widget build(BuildContext context) => Material(
        color: BK.card,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(BK.r10),
          side: const BorderSide(color: BK.line),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: IntrinsicHeight(
            child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Container(width: 4, color: strip),
              Expanded(
                child: Padding(padding: const EdgeInsets.fromLTRB(14, 12, 12, 12), child: child),
              ),
            ]),
          ),
        ),
      );
}

typedef _Act = ({String kind, String label, int count, String detail, IconData icon, Color color});

/// Item "Perlu ditindak" - urutan & teks sama dgn actionQueue web.
List<_Act> _actions(DashboardController d) => [
      if (d.posNeedsAction > 0)
        (kind: 'pos', label: 'Order kasir terbuka', count: d.posNeedsAction, detail: 'Bon berjalan, belum dibayar, atau bukti bayar menunggu dicek.', icon: Icons.schedule_rounded, color: BK.accent),
      if (d.overtimeCount > 0)
        (kind: 'overtime', label: 'Sesi lewat waktu', count: d.overtimeCount, detail: 'Sudah melewati jam selesai, cek untuk closing.', icon: Icons.error_outline, color: BK.crit),
      if (d.overdueCount > 0)
        (kind: 'overdue', label: 'Lewat jadwal', count: d.overdueCount, detail: 'Belum dimulai padahal jadwal sudah lewat, tandai tidak hadir, mulai, atau batalkan.', icon: Icons.event_busy_outlined, color: BK.pend),
      if (d.unpaidCount > 0)
        (kind: 'unpaid', label: 'Belum lunas', count: d.unpaidCount, detail: 'Booking sudah selesai tapi masih ada tagihan.', icon: Icons.account_balance_wallet_outlined, color: BK.pend),
      if (d.refundCount > 0)
        (kind: 'refund', label: 'Perlu refund', count: d.refundCount, detail: 'Pelanggan sudah bayar tapi booking tidak berlaku.', icon: Icons.account_balance_wallet_outlined, color: BK.crit),
    ];

/// Daftar lengkap satu kategori "Perlu ditindak" (Belum ditutup / Lewat
/// waktu / Lewat jadwal / Perlu refund / Order kasir). Data = DashboardController
/// (ikut ter-refresh saat kembali dari detail). Paritas halaman web
/// /admin/dashboard/perlu-ditindak?kind=…
class _ActionListScreen extends StatelessWidget {
  final String kind;
  final String title;
  const _ActionListScreen({required this.kind, required this.title});

  static const _hints = {
    'pos': 'Bon berjalan, belum dibayar, atau bukti bayar menunggu dicek.',
    'overtime': 'Sudah melewati jam selesai, akhiri atau perpanjang sesi.',
    'overdue': 'Belum dimulai padahal jadwal sudah lewat, tandai tidak hadir, mulai, atau batalkan.',
    'unpaid': 'Sesi sudah selesai tapi tagihan belum lunas, buka lalu catat pelunasan.',
    'refund': 'Pelanggan sudah bayar tapi booking tidak berlaku, kembalikan dana.',
  };

  @override
  Widget build(BuildContext context) {
    final d = context.watch<DashboardController>();
    final List<Widget> tiles = switch (kind) {
      'pos' => [for (final o in d.posActionOrders) BKCard(padding: const EdgeInsets.symmetric(horizontal: 14), child: _AttentionOrderRow(o))],
      'overtime' => [for (final s in d.overtimeSessions) _LiveRow(s)],
      'overdue' => [for (final b in d.overdueBookings) _UpcomingRow(b, strip: BK.pend)],
      'unpaid' => [for (final b in d.unpaidDone) _UpcomingRow(b, strip: BK.crit)],
      'refund' => [for (final b in d.refundBookings) _UpcomingRow(b, strip: BK.crit)],
      _ => const <Widget>[],
    };
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Text(title, style: BKText.title),
        ),
        body: RefreshIndicator(
          onRefresh: () => context.read<DashboardController>().load(silent: true),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
            children: [
              Text(_hints[kind] ?? '', style: BKText.captionN),
              const SizedBox(height: 12),
              _SectionLabel(title.toUpperCase(), count: tiles.length),
              const SizedBox(height: 9),
              if (tiles.isEmpty)
                const _EmptyCard('Semua beres', 'Tidak ada yang perlu ditindak di sini.')
              else
                for (final (i, t) in tiles.indexed) ...[
                  if (i > 0) const SizedBox(height: 8),
                  t,
                ],
            ],
          ),
        ),
      ),
    );
  }
}

class _ActionItem extends StatelessWidget {
  final _Act a;
  const _ActionItem(this.a);
  @override
  Widget build(BuildContext context) {
    final soft = a.color == BK.crit ? BK.critSoft : (a.color == BK.accent ? BK.accentSoft : BK.pendSoft);
    return InkWell(
      // Buka daftar khusus kategori ini (judul = label), paritas web
      // /admin/dashboard/perlu-ditindak?kind=…
      onTap: () => _go(context, _ActionListScreen(kind: a.kind, title: a.label)),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          Container(
            width: 36,
            height: 36,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: soft, borderRadius: BorderRadius.circular(BK.rSm)),
            child: Icon(a.icon, size: 18, color: a.color),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Flexible(child: Text(a.label, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong)),
                const SizedBox(width: 6),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                  decoration: BoxDecoration(color: soft, borderRadius: BorderRadius.circular(BK.rPill)),
                  child: Text('${a.count}', style: BKText.micro.copyWith(color: a.color)),
                ),
              ]),
              const SizedBox(height: 2),
              Text(a.detail, maxLines: 2, overflow: TextOverflow.ellipsis, style: BKText.hintN),
            ]),
          ),
          const Icon(Icons.chevron_right_rounded, size: 18, color: BK.ink3),
        ]),
      ),
    );
  }
}

class _UpcomingRow extends StatelessWidget {
  final Booking b;
  final Color strip;
  const _UpcomingRow(this.b, {this.strip = BK.pend});
  @override
  Widget build(BuildContext context) {
    return _TileCard(
      strip: strip,
      onTap: () async {
        await Navigator.of(context).push(adaptiveRoute(BookingDetailScreen(booking: b)));
        if (context.mounted) context.read<DashboardController>().load(silent: true); // senyap: tanpa skeleton
      },
      child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${b.customer} · ${b.resource}', maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text(b.startAt == null ? '-' : '${whenLabel(b.startAt!)} · ${relLabel(b.startAt!)}',
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hintN),
            ]),
          ),
          const SizedBox(width: 6),
          payPillBadge(payPill(
            total: b.total,
            paid: b.paid,
            payStatus: b.payStatus,
            cancelled: b.status == BookingStatus.cancelled || b.status == BookingStatus.noShow,
            needsRefund: b.needsRefund,
          )),
        ]),
    );
  }
}

// ── Bagian kecil yang dipakai ulang ──────────────────────────────────────────

class _SectionLabel extends StatelessWidget {
  final String text;
  final int? count;
  final Color countColor;
  const _SectionLabel(this.text, {this.count, this.countColor = BK.accent});
  @override
  Widget build(BuildContext context) {
    return Row(children: [
      Text(text, style: BKText.label),
      if (count != null && count! > 0) ...[
        const SizedBox(width: 8),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
          decoration: BoxDecoration(color: countColor.withValues(alpha: .12), borderRadius: BorderRadius.circular(BK.rPill)),
          child: Text('$count', style: BKText.micro.copyWith(color: countColor)),
        ),
      ],
      const SizedBox(width: 10),
      const Expanded(child: Divider(color: BK.line)),
    ]);
  }
}

class _EmptyCard extends StatelessWidget {
  final String title, hint;
  const _EmptyCard(this.title, this.hint);
  @override
  Widget build(BuildContext context) {
    return BKCard(
      child: Row(children: [
        Container(
          width: 40,
          height: 40,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
          child: const Icon(Icons.event_available_outlined, color: BK.ink3, size: 20),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: BKText.bodyMd),
            const SizedBox(height: 2),
            Text(hint, style: BKText.hintN),
          ]),
        ),
      ]),
    );
  }
}

class _ErrorCard extends StatelessWidget {
  final VoidCallback onRetry;
  const _ErrorCard({required this.onRetry});
  @override
  Widget build(BuildContext context) {
    return BKCard(
      child: Column(children: [
        const Icon(Icons.wifi_off_rounded, color: BK.crit, size: 28),
        const SizedBox(height: 8),
        const Text('Gagal memuat dashboard', style: BKText.bodyStrong),
        const SizedBox(height: 2),
        const Text('Periksa koneksi lalu coba lagi.', style: BKText.hintN),
        const SizedBox(height: 12),
        SizedBox(
          width: double.infinity,
          child: FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 12)),
            onPressed: onRetry,
            child: const Text('Coba lagi', style: TextStyle(fontWeight: FontWeight.w700)),
          ),
        ),
      ]),
    );
  }
}

class _ListSkeleton extends StatelessWidget {
  const _ListSkeleton();
  @override
  Widget build(BuildContext context) {
    return _Pulse(
      child: BKCard(
        padding: const EdgeInsets.symmetric(horizontal: 14),
        child: Column(
          children: [
            for (int i = 0; i < 3; i++) ...[
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 11),
                child: Row(children: [
                  const _SkelBox(width: 38, height: 38, radius: 11),
                  const SizedBox(width: 11),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: const [
                      _SkelBox(width: 160, height: 12),
                      SizedBox(height: 6),
                      _SkelBox(width: 90, height: 10),
                    ]),
                  ),
                  const SizedBox(width: 6),
                  const _SkelBox(width: 46, height: 18, radius: 999),
                ]),
              ),
              if (i < 2) const Divider(height: 1, color: BK.line),
            ],
          ],
        ),
      ),
    );
  }
}

class _SkelBox extends StatelessWidget {
  final double width, height, radius;
  final Color? color;
  const _SkelBox({required this.width, required this.height, this.radius = 7, this.color});
  @override
  Widget build(BuildContext context) {
    return Container(
      width: width,
      height: height,
      decoration: BoxDecoration(color: color ?? BK.card2, borderRadius: BorderRadius.circular(radius)),
    );
  }
}

/// Efek denyut halus untuk placeholder loading.
class _Pulse extends StatefulWidget {
  final Widget child;
  const _Pulse({required this.child});
  @override
  State<_Pulse> createState() => _PulseState();
}

class _PulseState extends State<_Pulse> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 900))..repeat(reverse: true);
  late final Animation<double> _a = Tween(begin: .45, end: 1.0).animate(CurvedAnimation(parent: _c, curve: Curves.easeInOut));

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FadeTransition(opacity: _a, child: widget.child);
}

String _greeting() {
  final h = bizNow().hour;
  if (h < 11) return 'Selamat pagi';
  if (h < 15) return 'Selamat siang';
  if (h < 18) return 'Selamat sore';
  return 'Selamat malam';
}

String _today() {
  final d = bizNow();
  const dow = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return '${dow[d.weekday - 1]}, ${d.day} ${mon[d.month - 1]}';
}

void _go(BuildContext c, Widget page) => Navigator.of(c).push(adaptiveRoute(page));

/// Sisipkan jarak 9px antar quick action (masing-masing Expanded).
List<Widget> _withGaps(List<Widget> items) {
  final out = <Widget>[];
  for (var i = 0; i < items.length; i++) {
    out.add(items[i]);
    if (i < items.length - 1) out.add(const SizedBox(width: 9));
  }
  return out;
}

/// Quick action dashboard booking, gated per izin peran (owner selalu lolos).
List<Widget> _bookingQuick(BuildContext context, AuthController auth) => [
      if (auth.bookingEnabled && auth.can(Perm.bookingsCreate))
        _QuickAction(Icons.add, 'Booking', BK.accent, onTap: () {
          if (guardCanTransact(context, action: 'booking baru')) _go(context, const CreateBookingScreen());
        }),
      if (auth.kasirEnabled && auth.can(Perm.posRead))
        _QuickAction(Icons.shopping_cart_outlined, 'Kasir', BK.live, onTap: () {
          if (guardCanTransact(context, action: 'order kasir')) _go(context, const KasirScreen());
        }),
      if (auth.kasirEnabled && context.watch<CashController>().sessionEnabled)
        _QuickAction(Icons.account_balance_wallet_outlined, 'Kas', BK.pend,
            onTap: () => _go(context, const CashScreen())),
      if (auth.canAny(const [Perm.reportsCashier, Perm.reportsBooking]))
        _QuickAction(Icons.bar_chart, 'Laporan', const Color(0xFF6366F1), // design-ok: aksen varian one-off
            onTap: () => _go(context, const ReportsScreen())),
      if (auth.can(Perm.expensesRead))
        _QuickAction(Icons.payments_outlined, 'Biaya', BK.crit,
            onTap: () => _go(context, const ExpensesScreen())),
    ];

// ============================================================================
// Dashboard mode kasir-saja (pos_only): fokus omzet/transaksi kasir, tanpa
// apa pun berbau booking. Sumber data = ReportsController (bundle hari ini).
// ============================================================================

class _KasirDashboard extends StatelessWidget {
  const _KasirDashboard();
  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      // Izin laporan penuh → overview /reports. Hanya dashboard.read → ringkasan
      // via endpoint dashboard (summaryOnly, tak sentuh /reports → tak 403).
      // Tak punya keduanya → tak auto-fetch (UI tampilkan state terkunci).
      create: (ctx) {
        final a = ctx.read<AuthController>();
        // Laporan penjualan kanal mana pun → overview /reports (backend kunci
        // kanal); biaya hanya dgn laporan keuangan.
        final canReports = a.canAny(const [Perm.reportsBooking, Perm.reportsCashier]);
        final canDash = a.can(Perm.dashboardRead);
        return ReportsController(
          ctx.read<ReportsRepository>(),
          autoLoad: canReports || canDash,
          summaryOnly: !canReports && canDash,
          fullReports: a.can(Perm.reportsFinance),
        );
      },
      child: const _KasirDashboardView(),
    );
  }
}

class _KasirDashboardView extends StatefulWidget {
  const _KasirDashboardView();
  @override
  State<_KasirDashboardView> createState() => _KasirDashboardViewState();
}

class _KasirDashboardViewState extends State<_KasirDashboardView> {
  Future<ReportBundle>? _yesterday;
  Future<List<PosOrder>>? _openOrders;
  StreamSubscription<RealtimeEvent>? _realtimeSub;
  StreamSubscription<RealtimeConnectionState>? _statusSub;
  RealtimeConnectionState? _lastRtStatus;
  String? _boundSlug; // workspace yang datanya sedang dimuat

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final slug = context.read<AuthController>().workspace?.slug ?? '';
    // Ganti workspace → muat ulang (jangan pertahankan future milik tenant lama).
    // Tanpa ini `??=` menahan data workspace sebelumnya sampai State dibuang.
    if (slug != _boundSlug) {
      final isSwitch = _boundSlug != null; // bukan mount pertama
      final auth = context.read<AuthController>();
      _boundSlug = slug;
      // Muat hanya yang berizin - staff tanpa reports.read/pos.read tetap dapat
      // dashboard terbatas, bukan 403.
      _yesterday = (auth.canAny(const [Perm.reportsBooking, Perm.reportsCashier]) || auth.can(Perm.dashboardRead))
          ? _loadYesterday()
          : null;
      _openOrders = auth.can(Perm.posRead) ? _loadOpenOrders() : Future.value(const <PosOrder>[]);
      if (isSwitch && context.read<ReportsController>().canLoad) {
        context.read<ReportsController>().refresh();
      }
    }
    // Setelan/sesi kas (opt-in) - supaya dashboard bisa mengingatkan bila fitur
    // sesi kas aktif tapi belum ada shift dibuka hari ini. bindTenant membuang
    // state kas milik workspace lama saat berpindah.
    context.read<CashController>().bindTenant(slug);
    context.read<CashController>().ensureLoaded();

    _realtimeSub ??= RealtimeBus.instance.events.listen((event) {
      final type = event.type.toLowerCase();
      if (type.isEmpty) return;
      if (type.startsWith('order.') || type.startsWith('payment.')) {
        if (mounted && context.read<AuthController>().can(Perm.posRead)) {
          setState(() { _openOrders = _loadOpenOrders(); });
        }
      }
    });
    // Koneksi realtime pulih (mis. API di-deploy ulang / HP sempat offline) →
    // event selama putus terlewat; muat ulang bon terbuka & ringkasan agar
    // bon yg sudah batal/lunas tak tertinggal di "Butuh perhatian".
    _statusSub ??= RealtimeBus.instance.status.listen((st) {
      final recovered = st == RealtimeConnectionState.connected &&
          _lastRtStatus != null && _lastRtStatus != RealtimeConnectionState.connected;
      _lastRtStatus = st;
      if (!recovered || !mounted) return;
      if (context.read<AuthController>().can(Perm.posRead)) {
        setState(() { _openOrders = _loadOpenOrders(); });
      }
      final reports = context.read<ReportsController>();
      if (reports.canLoad) reports.refresh();
    });
  }

  @override
  void dispose() {
    _realtimeSub?.cancel();
    _statusSub?.cancel();
    super.dispose();
  }

  Future<ReportBundle> _loadYesterday() async {
    final repo = context.read<ReportsRepository>();
    final auth = context.read<AuthController>();
    final now = bizNow();
    final today = bizDate(now.year, now.month, now.day);
    final yesterday = today.subtract(const Duration(days: 1));
    // Staff dashboard-only (tanpa reports.read) pakai endpoint ringkasan agar
    // tak menembak /reports (403).
    if (!auth.canAny(const [Perm.reportsBooking, Perm.reportsCashier]) && auth.can(Perm.dashboardRead)) {
      return repo.dashboardSummary(from: yesterday, to: yesterday);
    }
    final (bundle, _) =
        await repo.overview(from: yesterday, to: yesterday, withExpenses: auth.can(Perm.reportsFinance));
    return bundle;
  }

  Future<List<PosOrder>> _loadOpenOrders() => context.read<PosController>().fetchOpenOrders();

  @override
  Widget build(BuildContext context) {
    final reports = context.watch<ReportsController>();
    final auth = context.watch<AuthController>();
    final cash = context.watch<CashController>();
    final canReports = auth.canAny(const [Perm.reportsBooking, Perm.reportsCashier]); // baris transaksi butuh ini
    final canDash = auth.can(Perm.dashboardRead); // ringkasan omzet (Home)
    final canSummary = canReports || canDash; // boleh lihat ringkasan omzet
    final state = reports.overview;
    // Fitur sesi kas aktif tapi belum ada shift dibuka → ingatkan di dashboard.
    // Tanpa float awal, kas fisik mustahil direkonsiliasi di tutup buku.
    final needsShift = cash.sessionEnabled && cash.session == null;
    // Aksi cepat kasir gated per izin peran (owner selalu lolos). "Kasir" (buat
    // order), "Pesanan", & "Laporan" sudah jadi tombol tengah / destinasi nav -
    // tak diulang di sini agar tak redundan. Sisakan yang tak ada di nav: Menu
    // F&B (sering diubah kasir) & Biaya.
    final catLabels = catalogLabels(auth.businessCategory);
    final quick = <Widget>[
      if (auth.can(Perm.fnbRead))
        _QuickAction(
            catLabels.isFnb ? Icons.ramen_dining_outlined : Icons.sell_outlined,
            catLabels.title,
            BK.accent,
            onTap: () => _go(context, const FnbMenuScreen())),
      if (cash.sessionEnabled)
        _QuickAction(Icons.account_balance_wallet_outlined, 'Kas', BK.pend,
            onTap: () => _go(context, const CashScreen())),
      if (auth.can(Perm.expensesRead))
        _QuickAction(Icons.payments_outlined, 'Biaya', BK.crit,
            onTap: () => _go(context, const ExpensesScreen())),
    ];

    // Blok kiri: aksi cepat + kartu setup/kas. Blok kanan: butuh perhatian +
    // transaksi terakhir. Di tablet keduanya berdampingan (seperti dashboard
    // booking) agar lebar termanfaatkan; di HP menumpuk satu kolom.
    final leftBlock = Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (quick.isNotEmpty) ...[
        const _SectionLabel('AKSI CEPAT'),
        const SizedBox(height: 9),
        _quickStrip(quick),
        const SizedBox(height: 18),
      ],
      if (auth.isOwner) const _SetupStatusCard(),
      if (needsShift) ...[
        const _OpenShiftCard(),
        const SizedBox(height: 18),
      ],
    ]);

    // Baris "Transaksi terakhir" butuh reports.read (baca baris /reports). Staff
    // dashboard-only tetap lihat omzet di hero, tapi daftar transaksi terkunci.
    final rightBlock = !canReports
        ? const _EmptyCard('Transaksi terkunci', 'Perlu izin "Lihat laporan" untuk melihat daftar transaksi.')
        : state.when(
      loading: () => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: const [
        _SectionLabel('TRANSAKSI TERAKHIR'),
        SizedBox(height: 9),
        _ListSkeleton(),
      ]),
      error: (e) => _ErrorCard(onRetry: () => reports.refresh()),
      data: (b) {
        final txns = b.transactions
            .where((t) {
              if (t.type != 'pos') return false;
              final p = t.paymentStatus.toLowerCase();
              return t.outstanding <= 0 && (p == 'paid' || p == 'settled');
            })
            .toList();
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          // Blok "Butuh perhatian" dirender bila report bundle menandai perlu
          // perhatian (piutang / txn belum lunas) ATAU ada bon terbuka dari
          // sumber live (_openOrders). Bon terbuka tidak tercatat di /reports,
          // jadi gate tak boleh hanya bergantung pada bundle `b`.
          FutureBuilder<List<PosOrder>>(
            future: _openOrders,
            builder: (context, snap) {
              final open = snap.data ?? const <PosOrder>[];
              if (!_hasAttention(b) && open.isEmpty) return const SizedBox.shrink();
              return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                const _SectionLabel('BUTUH PERHATIAN'),
                const SizedBox(height: 9),
                _AttentionBlock(bundle: b, openOrders: _openOrders),
                const SizedBox(height: 18),
              ]);
            },
          ),
          _SectionLabel('TRANSAKSI TERAKHIR', count: txns.length),
          const SizedBox(height: 9),
          if (txns.isEmpty)
            const _EmptyCard('Belum ada transaksi', 'Transaksi kasir hari ini akan tampil di sini.')
          else
            BKCard(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: Column(children: [
                for (int i = 0; i < txns.length && i < 8; i++) ...[
                  _KasirTxnRow(txns[i]),
                  if (i < txns.length - 1 && i < 7) const Divider(height: 1, color: BK.line),
                ],
              ]),
            ),
        ]);
      },
    );

    final tablet = context.isTablet;
    final Widget lower = tablet
        ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Expanded(child: leftBlock),
            const SizedBox(width: 20),
            Expanded(child: rightBlock),
          ])
        : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [leftBlock, rightBlock]);

    return SafeArea(
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: kContentMaxWidth),
          child: RefreshIndicator(
            color: BK.accent,
            onRefresh: () async {
              if (reports.canLoad) await reports.refresh();
              if (mounted && auth.can(Perm.posRead)) {
                setState(() { _openOrders = _loadOpenOrders(); });
              }
            },
            child: ListView(
              padding: EdgeInsets.fromLTRB(16, 10, 16, FloatingNavScope.reserveOf(context)),
              physics: const AlwaysScrollableScrollPhysics(),
              children: [
                const _Header(),
                const SizedBox(height: 14),
                _KasirHero(state: state, yesterday: _yesterday, locked: !canSummary),
                const SizedBox(height: 16),
                const QrisBalanceCard(),
                lower,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _KasirHero extends StatelessWidget {
  final AsyncValue<ReportBundle> state;
  final Future<ReportBundle>? yesterday;
  final bool locked; // tanpa izin reports.read → omzet disembunyikan
  const _KasirHero({required this.state, required this.yesterday, this.locked = false});
  @override
  Widget build(BuildContext context) {
    if (locked) {
      return const _HeroShell(
        gradient: BK.heroGradient,
        shadow: BK.shadowHero,
        label: 'OMZET HARI INI',
        value: 'Perlu izin laporan',
        stats: [('Transaksi', '-'), ('Diterima', '-'), ('Piutang', '-')],
      );
    }
    final b = state.data;
    final loading = state.isLoading;
    final ready = !loading && b != null;
    // Tren omzet vs kemarin (data sudah ada di kasir) - jadi sub-label hero.
    final Widget? sub = !ready
        ? null
        : FutureBuilder<ReportBundle>(
            future: yesterday,
            builder: (context, snap) {
              if (snap.connectionState != ConnectionState.done) {
                return const _Pulse(child: _SkelBox(width: 120, height: 11, color: Colors.white24));
              }
              final y = snap.data;
              if (y == null) return const SizedBox.shrink();
              // Jangan tampilkan tren sebelum ada transaksi hari ini: pagi hari
              // omzet 0 vs kemarin sehari-penuh selalu jadi "-100%" yang palsu &
              // menghukum. Juga butuh basis (kemarin > 0) agar persen bermakna.
              if (b.transaksi == 0 || y.omzet <= 0) return const SizedBox.shrink();
              final diff = b.omzet - y.omzet;
              final pct = y.omzet == 0 ? 0.0 : (diff / y.omzet * 100);
              final up = diff >= 0;
              return Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: .18),
                  borderRadius: BorderRadius.circular(BK.rPill),
                ),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Icon(up ? Icons.trending_up_rounded : Icons.trending_down_rounded,
                      color: Colors.white, size: 13),
                  const SizedBox(width: 4),
                  Text('${up ? '+' : '-'}${pct.abs().toStringAsFixed(1)}% vs kemarin',
                      style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: Colors.white)),
                ]),
              );
            },
          );
    return _HeroShell(
      // Satu bahasa visual dengan hero booking (heroGradient tinta) - mode
      // dibedakan lewat nama workspace, nav, & label stat, bukan warna hero.
      gradient: BK.heroGradient,
      shadow: BK.shadowHero,
      label: 'OMZET HARI INI',
      maskable: true,
      maskStats: true,
      value: ready ? 'Rp${rupiah(b.omzet)}' : null,
      // "N struk" sembunyikan jumlahnya jadi "•• struk" saat omzet disembunyikan.
      badge: ready
          ? (hidden) => _HeroBadge(hidden ? '•• struk' : '${b.transaksi} struk',
              dot: BK.live, icon: Icons.receipt_long_rounded)
          : null,
      sub: sub,
      stats: [
        ('Transaksi', ready ? '${b.transaksi}' : null),
        ('Diterima', ready ? _rpShort(b.diterima) : null),
        ('Piutang', ready ? _rpShort(b.piutang) : null),
      ],
    );
  }
}

/// Ajakan buka shift kas - tampil di dashboard kasir saat fitur sesi kas aktif
/// tapi belum ada shift dibuka hari ini. Tap → buka sheet kas (buka shift).
class _OpenShiftCard extends StatelessWidget {
  const _OpenShiftCard();
  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: () => showCashSheet(context),
      child: BKCard(
        color: BK.pendSoft,
        border: BK.pend,
        child: Row(children: [
          const Icon(Icons.play_circle_outline_rounded, color: BK.pend, size: 22),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Kas belum dibuka hari ini', style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
              SizedBox(height: 1),
              Text('Buka shift dulu supaya kas bisa dihitung saat tutup buku.',
                  style: BKText.hintN),
            ]),
          ),
          const Icon(Icons.arrow_forward_ios, size: 16, color: BK.pend),
        ]),
      ),
    );
  }
}

class _KasirTxnRow extends StatelessWidget {
  final TxnRow txn;
  const _KasirTxnRow(this.txn);
  @override
  Widget build(BuildContext context) {
    final customer = _cleanLabel(txn.customer);
    final ref = _cleanLabel(txn.ref);
    final resource = _cleanLabel(txn.resource);
    final title = customer.isNotEmpty ? customer : (ref.isNotEmpty ? ref : 'Pesanan');
    final meta = [
      if (ref.isNotEmpty && ref != title) ref,
      if (resource.isNotEmpty) resource,
      if (_cleanLabel(txn.paymentMethod).isNotEmpty) _humanPaymentMethod(txn.paymentMethod, label: txn.paymentMethodLabel),
      if (_cleanLabel(txn.paymentStatus).isNotEmpty) _humanPaymentStatus(txn.paymentStatus),
      if (txn.date != null) _humanClock(txn.date!),
    ].join(' · ');
    return InkWell(
      onTap: txn.id.isEmpty ? null : () => _go(context, KasirOrderDetailScreen(orderId: txn.id)),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(
        children: [
          Container(
            width: 38,
            height: 38,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
            child: const Icon(Icons.receipt_long_outlined, color: BK.accent, size: 19),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: BKText.bodyStrong),
              if (meta.isNotEmpty) ...[
                const SizedBox(height: 2),
                Text(meta, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hintN),
              ],
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('Rp${rupiah(txn.total)}', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
            if (txn.outstanding > 0) ...[
              const SizedBox(height: 2),
              Text('Sisa Rp${rupiah(txn.outstanding)}', style: BKText.micro.copyWith(fontWeight: FontWeight.w700, color: BK.crit)),
            ],
          ]),
        ],
        ),
      ),
    );
  }

}

bool _hasAttention(ReportBundle b) =>
    b.piutang > 0 ||
    _attentionTxns(b).isNotEmpty;

class _AttentionBlock extends StatelessWidget {
  final ReportBundle bundle;
  final Future<List<PosOrder>>? openOrders;
  const _AttentionBlock({required this.bundle, required this.openOrders});

  @override
  Widget build(BuildContext context) {
    final attentionTxns = _attentionTxns(bundle);
    return FutureBuilder<List<PosOrder>>(
      future: openOrders,
      builder: (context, snap) {
        final open = snap.data ?? const <PosOrder>[];
        
        final openIds = open.map((o) => o.id).toSet();
        final openRefs = open.map((o) => o.orderNumber).toSet();

        final deduplicatedTxns = attentionTxns.where((t) {
          if (t.id.isNotEmpty && openIds.contains(t.id)) return false;
          if (t.ref.isNotEmpty && openRefs.contains(t.ref)) return false;
          return true;
        }).toList();

        final rows = <Widget>[
          for (final o in open) _AttentionOrderRow(o),
          for (final t in deduplicatedTxns) _AttentionTxnRow(t),
        ].take(4).toList();

        if (rows.isEmpty) {
          return const BKCard(
            padding: EdgeInsets.all(14),
            child: Text('Tidak ada item yang perlu perhatian khusus.', style: BKText.captionN),
          );
        }

        // Wrapper identik dgn kartu "Transaksi terakhir" (padding horizontal +
        // baris ber-padding vertikal sendiri) supaya tinggi kedua kartu selaras.
        return BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (int i = 0; i < rows.length; i++) ...[
                rows[i],
                if (i < rows.length - 1) const Divider(height: 1, color: BK.line),
              ],
            ],
          ),
        );
      },
    );
  }
}

List<TxnRow> _attentionTxns(ReportBundle b) => b.transactions
    .where((t) {
      // Dashboard kasir hanya untuk pos_only → jangan tampilkan baris booking
      // (yang tak punya order id, tak bisa ditap). Sama dgn "Transaksi terakhir".
      if (t.type != 'pos') return false;
      final s = t.status.toLowerCase();
      if (s == 'cancelled' || s == 'void' || s == 'batal') return false;
      
      final p = t.paymentStatus.toLowerCase();
      if (p == 'cancelled' || p == 'void' || p == 'batal') return false;
      
      return t.outstanding > 0 || (p.isNotEmpty && p != 'paid' && p != 'settled');
    })
    .toList();


class _AttentionTxnRow extends StatelessWidget {
  final TxnRow txn;
  const _AttentionTxnRow(this.txn);

  @override
  Widget build(BuildContext context) {
    final customer = _cleanLabel(txn.customer);
    final ref = _cleanLabel(txn.ref);
    final resource = _cleanLabel(txn.resource);
    final title = customer.isNotEmpty ? customer : (ref.isNotEmpty ? ref : 'Transaksi');
    final meta = [
      if (customer.isNotEmpty && customer != title) customer,
      if (resource.isNotEmpty) resource,
      if (_cleanLabel(txn.paymentMethod).isNotEmpty) _humanPaymentMethod(txn.paymentMethod, label: txn.paymentMethodLabel),
      if (_cleanLabel(txn.paymentStatus).isNotEmpty) _humanPaymentStatus(txn.paymentStatus),
      if (txn.date != null) _humanClock(txn.date!),
    ].join(' · ');
    return InkWell(
      onTap: txn.id.isEmpty ? null : () => _go(context, KasirOrderDetailScreen(orderId: txn.id)),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(
          children: [
            Container(
              width: 38,
              height: 38,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
              child: const Icon(Icons.error_outline_rounded, color: BK.pend, size: 19),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.8, fontWeight: FontWeight.w700, color: BK.ink)),
                if (meta.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(meta, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.smallN),
                ],
              ]),
            ),
            const SizedBox(width: 10),
            Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text('Rp${rupiah(txn.total)}', style: const TextStyle(fontSize: 12.8, fontWeight: FontWeight.w800, color: BK.ink)),
              if (txn.outstanding > 0) ...[
                const SizedBox(height: 2),
                Text('Sisa Rp${rupiah(txn.outstanding)}', style: BKText.micro.copyWith(fontWeight: FontWeight.w700, color: BK.crit)),
              ],
            ]),
          ],
        ),
      ),
    );
  }
}

class _AttentionOrderRow extends StatelessWidget {
  final PosOrder order;
  const _AttentionOrderRow(this.order);

  @override
  Widget build(BuildContext context) {
    // Judul: nama pemesan bila ada; kalau tidak, nomor bon ringkas ("Bon #F9F586")
    // - bukan nomor SO panjang yang teknis.
    final customer = _cleanLabel(order.customerName);
    final num = _cleanLabel(order.orderNumber);
    final shortNum = num.contains('-') ? num.split('-').last : num;
    final title = customer.isNotEmpty
        ? customer
        : (shortNum.isNotEmpty ? 'Bon #$shortNum' : 'Bon terbuka');
    // Status ringkas + warnanya sesuai keadaan aktual (perlu verifikasi vs bon
    // terbuka vs lunas-tapi-terbuka) - tak lagi selalu "Bon terbuka".
    final needsVerify = order.attempts.any((a) => a.isPending);
    final (String stateLabel, Color stateColor) = needsVerify
        ? ('Perlu verifikasi', BK.pend)
        : order.isPrepaidSettled
            ? (order.tableLabel.trim().isNotEmpty || order.isSelfOrder ? 'Lunas · belum diantar' : 'Lunas · terbuka', BK.live)
            : ('Bon terbuka', BK.crit);
    final meta = [
      if (order.items.isNotEmpty) '${order.items.fold<int>(0, (a, l) => a + l.quantity)} item',
      if (_cleanLabel(order.paymentMethod).isNotEmpty) _humanPaymentMethod(order.paymentMethod),
      if (order.createdAt != null) _humanClock(order.createdAt!),
    ].join(' · ');
    final amount = order.balanceDue > 0 ? order.balanceDue : order.grandTotal;
    return InkWell(
      onTap: () => _go(context, KasirOrderDetailScreen(orderId: order.id)),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(
          children: [
        Container(
          width: 38,
          height: 38,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
          child: Icon(Icons.receipt_long_rounded, color: stateColor, size: 19),
        ),
        const SizedBox(width: 11),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.bodyStrong),
            if (meta.isNotEmpty) ...[
              const SizedBox(height: 1),
              Text(meta, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.hintN),
            ],
          ]),
        ),
        const SizedBox(width: 10),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text('Rp${rupiah(amount)}', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 2),
          Text(stateLabel, style: BKText.small.copyWith(color: stateColor)),
        ]),
      ],
        ),
      ),
    );
  }
}

/// Nama metode ramah untuk daftar transaksi. [label] = display_name tenant
/// (mis. "QRIS EDC") dipakai untuk kode custom yang tak dikenali, agar tak
/// bocor sebagai "custom_xxxx".
String _humanPaymentMethod(String raw, {String label = ''}) {
  final s = raw.toLowerCase();
  if (s == 'cash') return 'Tunai';
  if (s.contains('qris')) return 'QRIS';
  if (s.contains('transfer') || s.contains('bank')) return 'Transfer';
  final l = label.trim();
  if (l.isNotEmpty && l.toLowerCase() != s) return l;
  return raw;
}

String _humanPaymentStatus(String raw) {
  final s = raw.toLowerCase();
  if (s == 'paid' || s == 'settled') return 'Lunas';
  if (s == 'unpaid' || s == 'pending' || s == 'pending_payment') return 'Belum bayar';
  if (s == 'partial_paid') return 'DP';
  if (s == 'awaiting_verification') return 'Menunggu verifikasi';
  if (s == 'cancelled') return 'Dibatalkan';
  return raw;
}

String _humanClock(DateTime d) {
  final l = d.biz;
  return '${l.hour.toString().padLeft(2, '0')}.${l.minute.toString().padLeft(2, '0')}';
}

String _cleanLabel(String raw) {
  final s = raw.trim();
  if (s.isEmpty) return '';
  if (s == '-' || s.toLowerCase() == 'null' || s == '-') return '';
  return s;
}
