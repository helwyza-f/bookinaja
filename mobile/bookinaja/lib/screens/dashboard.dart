import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../data/sample_data.dart';
import '../models/booking.dart';
import '../models/report.dart';
import '../models/pos_order.dart';
import '../repositories/reports_repository.dart';
import '../state/async_value.dart';
import '../state/auth_controller.dart';
import '../state/dashboard_controller.dart';
import '../state/pos_controller.dart';
import '../state/reports_controller.dart';
import '../state/admin_notifications_controller.dart';
import 'admin_notifications_screen.dart';
import '../models/subscription_view.dart';
import '../models/permissions.dart';
import '../theme.dart';
import '../ui/responsive.dart';
import '../widgets/grace_banner.dart';
import 'booking_detail.dart';
import 'paywall_screen.dart';
import 'create_booking.dart';
import 'kasir.dart';
import 'kasir_open_orders.dart';
import 'reports_screen.dart';
import 'expenses_screen.dart';
import 'subscription_screen.dart';
import 'onboarding_progress_screen.dart';
import '../repositories/settings_repository.dart';
import '../widgets/adaptive_page.dart';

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
        : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const _SectionLabel('AKSI CEPAT'),
            const SizedBox(height: 9),
            Row(children: _withGaps(quick)),
          ]);
    // Kartu setup — hanya owner (publish & setup = area owner).
    final setupBlock = auth.isOwner ? const _SetupStatusCard() : null;
    final listsBlock = _listsBlock(context, dash);

    final tablet = context.isTablet;
    // Tablet/landscape: dua kolom — kiri aksi & setup, kanan daftar sesi/agenda
    // — supaya lebar termanfaatkan (bukan sekadar konten ter-center).
    final Widget lower = tablet
        ? Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  if (quickBlock != null) ...[quickBlock, const SizedBox(height: 18)],
                  ?setupBlock,
                ]),
              ),
              const SizedBox(width: 20),
              Expanded(child: listsBlock),
            ],
          )
        : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            if (quickBlock != null) ...[quickBlock, const SizedBox(height: 18)],
            ?setupBlock,
            listsBlock,
          ]);

    return SafeArea(
      child: RefreshIndicator(
        color: BK.accent,
        onRefresh: () => context.read<DashboardController>().load(),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, kFloatingNavReserve),
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            const _Header(),
            const SizedBox(height: 14),
            _Hero(dash: dash),
            const SizedBox(height: 16),
            lower,
          ],
        ),
      ),
    );
  }

  /// Blok daftar (sesi aktif + berikutnya) — dipakai satu-kolom (HP) atau kolom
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
      if (dash.live.isNotEmpty) ...[
        _SectionLabel('SESI AKTIF', count: dash.live.length, countColor: BK.live),
        const SizedBox(height: 9),
        BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Column(children: [
            for (int i = 0; i < dash.live.length; i++) ...[
              _LiveRow(dash.live[i]),
              if (i < dash.live.length - 1) const Divider(height: 1, color: BK.line),
            ],
          ]),
        ),
        const SizedBox(height: 18),
      ],
      _SectionLabel('BERIKUTNYA', count: dash.upcoming.length),
      const SizedBox(height: 9),
      if (dash.upcoming.isEmpty)
        const _EmptyCard('Belum ada agenda berikutnya', 'Booking mendatang akan tampil di sini.')
      else
        BKCard(
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Column(children: [
            for (int i = 0; i < dash.upcoming.length; i++) ...[
              _UpcomingRow(dash.upcoming[i]),
              if (i < dash.upcoming.length - 1) const Divider(height: 1, color: BK.line),
            ],
          ]),
        ),
    ]);
  }
}

/// Chip langganan mungil di header saat grace aktif — tenang, bisa diabaikan,
/// warna ikut fase (Berakhir/Dibatasi/Terkunci). Tap → paywall kontekstual.
class _GraceChip extends StatelessWidget {
  final SubView view;
  const _GraceChip({required this.view});

  @override
  Widget build(BuildContext context) {
    final color = switch (view.tone) {
      SubTone.soft => BK.pend,
      SubTone.friction => const Color(0xFFEA6D24),
      SubTone.locked => BK.crit,
      _ => BK.pend,
    };
    final icon = view.tone == SubTone.locked ? Icons.lock_outline : Icons.error_outline;
    return GestureDetector(
      onTap: () => PaywallScreen.show(context),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(20)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, size: 13, color: color),
          const SizedBox(width: 5),
          Text(view.pill, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: color)),
        ]),
      ),
    );
  }
}

/// Kartu setup di dashboard — tampil hanya selama bisnis BELUM tayang. Memuat
/// ringkasan onboarding sekali; begitu tenant diterbitkan, kartu ini hilang.
class _SetupStatusCard extends StatefulWidget {
  const _SetupStatusCard();
  @override
  State<_SetupStatusCard> createState() => _SetupStatusCardState();
}

class _SetupStatusCardState extends State<_SetupStatusCard> {
  OnboardingProgress? _p;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final res = await context.read<SettingsRepository>().getOnboardingProgress();
      if (mounted) setState(() => _p = OnboardingProgress.fromJson(res));
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final p = _p;
    if (p == null) return const SizedBox.shrink();

    final required = p.tasks.where((t) => t.required).toList();
    final done = required.where((t) => t.completed).length;
    final total = required.length;
    final ready = p.canPublish;

    // Mode kasir-saja: tak ada konsep "tayang" — kartu ini murni panduan setup
    // (produk, bayar, identitas). Sembunyi begitu semua langkah wajib beres.
    final posOnly = !context.watch<AuthController>().bookingEnabled;
    if (posOnly) {
      if (total > 0 && done >= total) return const SizedBox.shrink();
    } else {
      // Mode booking: sembunyi setelah bisnis diterbitkan.
      if (p.isPublished) return const SizedBox.shrink();
    }

    final IconData icon;
    final String title;
    final String subtitle;
    if (posOnly) {
      icon = Icons.checklist_rounded;
      title = 'Selesaikan setup kasir';
      subtitle = 'Lengkapi $done/$total langkah: produk & pembayaran';
    } else if (ready) {
      icon = Icons.rocket_launch_outlined;
      title = 'Siap terbit — bisnismu belum tayang';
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
                Text(title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: BK.ink)),
                const SizedBox(height: 1),
                Text(subtitle, style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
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
          decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(14), border: Border.all(color: BK.line)),
          child: const Icon(Icons.notifications_none_rounded, color: BK.ink2, size: 22),
        ),
        if (unread > 0)
          Positioned(
            top: -3,
            right: -3,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
              constraints: const BoxConstraints(minWidth: 17, minHeight: 17),
              decoration: BoxDecoration(color: BK.crit, borderRadius: BorderRadius.circular(9), border: Border.all(color: BK.bg, width: 1.5)),
              child: Text(unread > 99 ? '99+' : '$unread',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w800, height: 1.3)),
            ),
          ),
      ]),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header();

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthController>();
    final name = auth.account?.name ?? 'Admin';
    final ws = auth.workspace?.name ?? '';
    return Row(
      children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${_greeting()},', style: const TextStyle(fontSize: 12.5, color: BK.ink3, fontWeight: FontWeight.w500)),
            const SizedBox(height: 1),
            Text(name, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: BK.ink)),
            if (ws.isNotEmpty) ...[
              const SizedBox(height: 3),
              Row(children: [
                const Icon(Icons.storefront_outlined, size: 13, color: BK.ink3),
                const SizedBox(width: 4),
                Flexible(
                  child: Text(
                    '$ws · ${_today()}',
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 12, color: BK.ink3),
                  ),
                ),
              ]),
            ],
          ]),
        ),
        // Chip langganan di header — billing = urusan owner, staff tak lihat.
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
              decoration: BoxDecoration(color: BK.pendSoft, borderRadius: BorderRadius.circular(20)),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                const Icon(Icons.access_time, size: 13, color: BK.pend),
                const SizedBox(width: 5),
                Text(auth.trialDaysLeft == 0 ? 'Trial · hari ini' : 'Trial · ${auth.trialDaysLeft} hari',
                    style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: BK.pend)),
              ]),
            ),
          ),
          const SizedBox(width: 8),
        ],
        const SizedBox(width: 6),
        const _NotifBell(),
        const SizedBox(width: 8),
        PopupMenuButton<String>(
          onSelected: (v) {
            if (v == 'logout') context.read<AuthController>().logout();
            if (v == 'switch') context.read<AuthController>().switchWorkspace();
          },
          itemBuilder: (_) => const [
            PopupMenuItem(value: 'switch', child: Text('Ganti workspace')),
            PopupMenuItem(value: 'logout', child: Text('Keluar')),
          ],
          child: Container(
            width: 44,
            height: 44,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(14)),
            child: Text(name.isNotEmpty ? name[0].toUpperCase() : 'A', style: const TextStyle(color: BK.accent, fontWeight: FontWeight.w800, fontSize: 18)),
          ),
        ),
      ],
    );
  }
}

class _Hero extends StatelessWidget {
  final DashboardController dash;
  const _Hero({required this.dash});

  @override
  Widget build(BuildContext context) {
    final loading = dash.loading;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        gradient: const LinearGradient(colors: [BK.accent, Color(0xFF1C47C9)], begin: Alignment.topLeft, end: Alignment.bottomRight),
        borderRadius: BorderRadius.circular(BK.radius),
        boxShadow: const [BoxShadow(color: Color(0x332F6BFF), blurRadius: 18, offset: Offset(0, 8))],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(
          children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('RINGKASAN', style: TextStyle(color: Colors.white70, fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 1)),
                const SizedBox(height: 8),
                if (loading)
                  const _Pulse(child: _SkelBox(width: 150, height: 26, color: Colors.white24))
                else
                  Text(
                    '${dash.needsAction} perlu aksi',
                    style: const TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w800, height: 1.05),
                  ),
                const SizedBox(height: 5),
                if (loading)
                  const _Pulse(child: _SkelBox(width: 90, height: 12, color: Colors.white24))
                else
                  Text(
                    dash.needsAction == 0 ? 'Semua beres 🎉' : 'Cek booking masuk',
                    style: const TextStyle(color: Colors.white, fontSize: 12.5),
                  ),
              ]),
            ),
            const SizedBox(width: 12),
            Container(
              width: 46,
              height: 46,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: .18), borderRadius: BorderRadius.circular(14)),
              child: Icon(!loading && dash.needsAction == 0 ? Icons.check_rounded : Icons.notifications_active_outlined, color: Colors.white, size: 24),
            ),
          ],
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(child: _miniStat('Booking', loading ? null : '${dash.bookingsToday}', 'hari ini')),
            const SizedBox(width: 8),
            Expanded(child: _miniStat('Aktif', loading ? null : '${dash.activeCount}', 'sesi')),
            const SizedBox(width: 8),
            Expanded(child: _miniStat('Omzet', loading ? null : 'Rp${rupiah(dash.omzet)}', 'hari ini')),
          ],
        ),
      ]),
    );
  }
}

class _QuickAction extends StatelessWidget {
  final IconData icon;
  final String label;
  final Color color;
  final VoidCallback? onTap;
  const _QuickAction(this.icon, this.label, this.color, {this.onTap});
  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: InkWell(
        borderRadius: BorderRadius.circular(15),
        onTap: onTap,
        child: BKCard(
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 4),
          child: Column(children: [
            Container(
              width: 38,
              height: 38,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: color.withValues(alpha: .12), borderRadius: BorderRadius.circular(12)),
              child: Icon(icon, size: 19, color: color),
            ),
            const SizedBox(height: 7),
            Text(label, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: BK.ink2)),
          ]),
        ),
      ),
    );
  }
}

class _LiveRow extends StatelessWidget {
  final LiveSession s;
  const _LiveRow(this.s);
  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(11),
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
              await Navigator.of(context).push(MaterialPageRoute(builder: (_) => BookingDetailScreen(booking: b)));
              if (context.mounted) context.read<DashboardController>().load();
            },
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          Container(
            width: 38,
            height: 38,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: BK.liveSoft, borderRadius: BorderRadius.circular(11)),
            child: const Icon(Icons.play_arrow_rounded, color: BK.live, size: 22),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${s.resource} · ${s.customer}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5, color: BK.ink)),
              const SizedBox(height: 1),
              Text('${s.remaining} · selesai ${s.endsAt}', style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
            ]),
          ),
          const SizedBox(width: 6),
          _statusPill(BookingStatus.live),
        ]),
      ),
    );
  }
}

class _UpcomingRow extends StatelessWidget {
  final Booking b;
  const _UpcomingRow(this.b);
  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(11),
      onTap: () async {
        await Navigator.of(context).push(MaterialPageRoute(builder: (_) => BookingDetailScreen(booking: b)));
        if (context.mounted) context.read<DashboardController>().load();
      },
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 11),
        child: Row(children: [
          Container(
            width: 38,
            height: 38,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(11)),
            child: Text(b.resource.trim().isNotEmpty ? b.resource.trim()[0].toUpperCase() : '?', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: BK.accent)),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${b.resource} · ${b.customer}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5, color: BK.ink)),
              const SizedBox(height: 1),
              Text('${_when(b.startAt)} · ${_rel(b.startAt)}', style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
            ]),
          ),
          const SizedBox(width: 6),
          _statusPill(b.status),
        ]),
      ),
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
      Text(text, style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 1, color: BK.ink3)),
      if (count != null && count! > 0) ...[
        const SizedBox(width: 8),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 1),
          decoration: BoxDecoration(color: countColor.withValues(alpha: .12), borderRadius: BorderRadius.circular(999)),
          child: Text('$count', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: countColor)),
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
          decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(12)),
          child: const Icon(Icons.event_available_outlined, color: BK.ink3, size: 20),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: BK.ink)),
            const SizedBox(height: 2),
            Text(hint, style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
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
        const Text('Gagal memuat dashboard', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: BK.ink)),
        const SizedBox(height: 2),
        const Text('Periksa koneksi lalu coba lagi.', style: TextStyle(fontSize: 11.5, color: BK.ink3)),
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
  final h = DateTime.now().hour;
  if (h < 11) return 'Selamat pagi';
  if (h < 15) return 'Selamat siang';
  if (h < 18) return 'Selamat sore';
  return 'Selamat malam';
}

String _today() {
  final d = DateTime.now();
  const dow = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return '${dow[d.weekday - 1]}, ${d.day} ${mon[d.month - 1]}';
}

String _when(DateTime? d) {
  if (d == null) return '-';
  final hm = '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
  final now = DateTime.now();
  if (d.year == now.year && d.month == now.month && d.day == now.day) return hm;
  const dow = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  return '${dow[d.weekday - 1]} ${d.day} · $hm';
}

String _rel(DateTime? d) {
  if (d == null) return '';
  final mins = d.difference(DateTime.now()).inMinutes;
  if (mins < 60) return 'dalam ${mins < 1 ? 1 : mins}m';
  if (mins < 24 * 60) return 'dalam ${mins ~/ 60}j';
  return 'dalam ${mins ~/ (24 * 60)} hari';
}

Widget _miniStat(String label, String? value, String unit) {
  return Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
    decoration: BoxDecoration(color: Colors.white.withValues(alpha: .12), borderRadius: BorderRadius.circular(14)),
    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(label.toUpperCase(), style: const TextStyle(fontSize: 9.5, color: Colors.white70, fontWeight: FontWeight.w700, letterSpacing: .6)),
      const SizedBox(height: 5),
      if (value == null)
        const _Pulse(child: _SkelBox(width: 40, height: 16, color: Colors.white24))
      else
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text(value, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: Colors.white, height: 1)),
            const SizedBox(width: 4),
            Padding(
              padding: const EdgeInsets.only(bottom: 1),
              child: Text(unit, style: const TextStyle(fontSize: 10, color: Colors.white70, fontWeight: FontWeight.w600)),
            ),
          ]),
        ),
    ]),
  );
}

Widget _statusPill(BookingStatus status) {
  final (label, fg, bg) = switch (status) {
    BookingStatus.live => ('Live', BK.live, BK.liveSoft),
    BookingStatus.review => ('Review', BK.pend, BK.pendSoft),
    BookingStatus.dp => ('DP', BK.accent, BK.accentSoft),
    BookingStatus.paid => ('Lunas', BK.live, BK.liveSoft),
    BookingStatus.cancelled => ('Batal', BK.crit, BK.critSoft),
    BookingStatus.noShow => ('No-show', BK.ink3, BK.card2),
    BookingStatus.pending => ('Pending', BK.ink3, BK.card2),
  };
  return Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
    decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
    child: Text(label, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: fg, letterSpacing: .3)),
  );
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
      if (auth.canAny(const [Perm.reportsRead, Perm.analyticsRead]))
        _QuickAction(Icons.bar_chart, 'Laporan', const Color(0xFF6366F1),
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
      create: (ctx) => ReportsController(ctx.read<ReportsRepository>()),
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

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _yesterday ??= _loadYesterday();
    _openOrders ??= _loadOpenOrders();
  }

  Future<ReportBundle> _loadYesterday() async {
    final repo = context.read<ReportsRepository>();
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final yesterday = today.subtract(const Duration(days: 1));
    return repo.bundle(from: yesterday, to: yesterday);
  }

  Future<List<PosOrder>> _loadOpenOrders() => context.read<PosController>().fetchOpenOrders();

  @override
  Widget build(BuildContext context) {
    final reports = context.watch<ReportsController>();
    final auth = context.watch<AuthController>();
    final state = reports.stateFor(ReportPeriod.today);
    // Aksi cepat kasir gated per izin peran (owner selalu lolos).
    final quick = <Widget>[
      if (auth.can(Perm.posRead))
        _QuickAction(Icons.shopping_cart_outlined, 'Kasir', BK.live, onTap: () {
          if (guardCanTransact(context, action: 'order kasir')) _go(context, const KasirScreen());
        }),
      if (auth.can(Perm.posRead))
        _QuickAction(Icons.receipt_long_outlined, 'Order', BK.accent,
            onTap: () => _go(context, const KasirOpenOrdersScreen())),
      if (auth.canAny(const [Perm.reportsRead, Perm.analyticsRead]))
        _QuickAction(Icons.bar_chart, 'Laporan', const Color(0xFF6366F1),
            onTap: () => _go(context, const ReportsScreen())),
      if (auth.can(Perm.expensesRead))
        _QuickAction(Icons.payments_outlined, 'Biaya', BK.crit,
            onTap: () => _go(context, const ExpensesScreen())),
    ];
    return SafeArea(
      child: RefreshIndicator(
        color: BK.accent,
        onRefresh: () => reports.refresh(ReportPeriod.today),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, kFloatingNavReserve),
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            const _Header(),
            const SizedBox(height: 14),
            _KasirHero(state: state, yesterday: _yesterday),
            const SizedBox(height: 16),
            if (quick.isNotEmpty) ...[
              const _SectionLabel('AKSI CEPAT'),
              const SizedBox(height: 9),
              Row(children: _withGaps(quick)),
              const SizedBox(height: 18),
            ],
            // Panduan setup (mode kasir-saja) — owner-only.
            if (auth.isOwner) const _SetupStatusCard(),
            state.when(
              loading: () => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: const [
                _SectionLabel('TRANSAKSI TERAKHIR'),
                SizedBox(height: 9),
                _ListSkeleton(),
              ]),
              error: (e) => _ErrorCard(onRetry: () => reports.refresh(ReportPeriod.today)),
              data: (b) {
                final txns = b.transactions.where((t) => t.type == 'pos').toList();
                return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  if (_hasAttention(b)) ...[
                    const _SectionLabel('BUTUH PERHATIAN'),
                    const SizedBox(height: 9),
                    _AttentionBlock(bundle: b, openOrders: _openOrders),
                    const SizedBox(height: 18),
                  ],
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
            ),
          ],
        ),
      ),
    );
  }
}

class _KasirHero extends StatelessWidget {
  final AsyncValue<ReportBundle> state;
  final Future<ReportBundle>? yesterday;
  const _KasirHero({required this.state, required this.yesterday});
  @override
  Widget build(BuildContext context) {
    final b = state.data;
    final loading = state.isLoading;
    final ready = !loading && b != null;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        gradient: const LinearGradient(colors: [BK.accent, Color(0xFF1C47C9)], begin: Alignment.topLeft, end: Alignment.bottomRight),
        borderRadius: BorderRadius.circular(BK.radius),
        boxShadow: const [BoxShadow(color: Color(0x332F6BFF), blurRadius: 18, offset: Offset(0, 8))],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('OMZET HARI INI', style: TextStyle(color: Colors.white70, fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 1)),
              const SizedBox(height: 8),
              if (!ready)
                const _Pulse(child: _SkelBox(width: 150, height: 26, color: Colors.white24))
              else
                Text('Rp${rupiah(b.omzet)}', style: const TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w800, height: 1.05)),
              const SizedBox(height: 6),
              if (!ready)
                const _Pulse(child: _SkelBox(width: 120, height: 11, color: Colors.white24))
              else
                FutureBuilder<ReportBundle>(
                  future: yesterday,
                  builder: (context, snap) {
                    if (snap.connectionState != ConnectionState.done) {
                      return const _Pulse(child: _SkelBox(width: 120, height: 11, color: Colors.white24));
                    }
                    final y = snap.data;
                    if (y == null) return const SizedBox.shrink();
                    final diff = b.omzet - y.omzet;
                    final pct = y.omzet <= 0 ? 0 : ((diff / y.omzet) * 100).round();
                    final prefix = diff >= 0 ? '+' : '-';
                    final trend = diff == 0 ? 'Sama dengan kemarin' : '$prefix${'Rp${rupiah(diff.abs())}'} vs kemarin';
                    final pctText = y.omzet <= 0 ? '' : ' ($prefix$pct%)';
                    return Text(
                      '$trend$pctText',
                      style: const TextStyle(color: Colors.white70, fontSize: 11.5, fontWeight: FontWeight.w600),
                    );
                  },
                ),
            ]),
          ),
          const SizedBox(width: 12),
          Container(
            width: 46,
            height: 46,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: Colors.white.withValues(alpha: .18), borderRadius: BorderRadius.circular(14)),
            child: const Icon(Icons.point_of_sale_rounded, color: Colors.white, size: 24),
          ),
        ]),
        const SizedBox(height: 14),
        Row(children: [
          Expanded(child: _miniStat('Transaksi', ready ? '${b.transaksi}' : null, 'hari ini')),
          const SizedBox(width: 8),
          Expanded(child: _miniStat('Diterima', ready ? 'Rp${rupiah(b.diterima)}' : null, 'masuk')),
          const SizedBox(width: 8),
          Expanded(child: _miniStat('Piutang', ready ? 'Rp${rupiah(b.piutang)}' : null, 'sisa')),
        ]),
      ]),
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
      if (_cleanLabel(txn.paymentMethod).isNotEmpty) _humanPaymentMethod(txn.paymentMethod),
      if (_cleanLabel(txn.paymentStatus).isNotEmpty) _humanPaymentStatus(txn.paymentStatus),
      if (txn.date != null) _humanClock(txn.date!),
    ].join(' · ');
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 11),
      child: Row(
        children: [
          Container(
            width: 34,
            height: 34,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(11)),
            child: const Icon(Icons.receipt_long_outlined, color: BK.accent, size: 18),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: BK.ink)),
              if (meta.isNotEmpty) ...[
                const SizedBox(height: 2),
                Text(meta, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: BK.ink3)),
              ],
            ]),
          ),
          const SizedBox(width: 8),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('Rp${rupiah(txn.total)}', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: BK.ink)),
            if (txn.outstanding > 0) ...[
              const SizedBox(height: 2),
              Text('Sisa Rp${rupiah(txn.outstanding)}', style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: BK.crit)),
            ],
          ]),
        ],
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
        final tiles = <Widget>[
          if (bundle.piutang > 0)
            _AttentionTile(
              icon: Icons.hourglass_bottom_rounded,
              title: 'Piutang',
              value: 'Rp${rupiah(bundle.piutang)}',
              hint: 'Perlu ditagih / diselesaikan',
              color: BK.pend,
            ),
          if (open.isNotEmpty)
            _AttentionTile(
              icon: Icons.receipt_long_rounded,
              title: 'Bon terbuka',
              value: '${open.length}',
              hint: 'Perlu ditangani',
              color: BK.crit,
            ),
        ];

        final pending = <Widget>[
          for (final t in attentionTxns.take(2)) _AttentionTxnRow(t),
          for (final o in open.take(2)) _AttentionOrderRow(o),
        ];

        if (tiles.isEmpty && pending.isEmpty) {
          return const BKCard(
            padding: EdgeInsets.all(14),
            child: Text('Tidak ada item yang perlu perhatian khusus.', style: TextStyle(fontSize: 12, color: BK.ink3)),
          );
        }

        return BKCard(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (tiles.isNotEmpty) ...[
                Wrap(spacing: 10, runSpacing: 10, children: tiles),
                if (pending.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  const Divider(height: 1, color: BK.line),
                  const SizedBox(height: 10),
                ],
              ],
              if (pending.isNotEmpty)
                Column(
                  children: [
                    for (int i = 0; i < pending.length; i++) ...[
                      pending[i],
                      if (i < pending.length - 1) const SizedBox(height: 10),
                    ],
                  ],
                ),
            ],
          ),
        );
      },
    );
  }
}

List<TxnRow> _attentionTxns(ReportBundle b) => b.transactions
    .where((t) => t.outstanding > 0 || (t.paymentStatus.isNotEmpty && t.paymentStatus != 'paid' && t.paymentStatus != 'settled'))
    .toList();

class _AttentionTile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String value;
  final String hint;
  final Color color;

  const _AttentionTile({
    required this.icon,
    required this.title,
    required this.value,
    required this.hint,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: const BoxConstraints(minWidth: 150),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: color.withValues(alpha: .08), borderRadius: BorderRadius.circular(16)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 20, color: color),
          const SizedBox(width: 10),
          Flexible(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: color)),
              const SizedBox(height: 1),
              Text(value, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: BK.ink)),
              const SizedBox(height: 1),
              Text(hint, style: const TextStyle(fontSize: 10.5, color: BK.ink3)),
            ]),
          ),
        ],
      ),
    );
  }
}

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
      if (_cleanLabel(txn.paymentMethod).isNotEmpty) _humanPaymentMethod(txn.paymentMethod),
      if (_cleanLabel(txn.paymentStatus).isNotEmpty) _humanPaymentStatus(txn.paymentStatus),
      if (txn.date != null) _humanClock(txn.date!),
    ].join(' · ');
    return Row(
      children: [
        Container(
          width: 34,
          height: 34,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(11)),
          child: const Icon(Icons.error_outline_rounded, color: BK.pend, size: 18),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.8, fontWeight: FontWeight.w700, color: BK.ink)),
            if (meta.isNotEmpty) ...[
              const SizedBox(height: 2),
              Text(meta, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11, color: BK.ink3)),
            ],
          ]),
        ),
        const SizedBox(width: 10),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text('Rp${rupiah(txn.total)}', style: const TextStyle(fontSize: 12.8, fontWeight: FontWeight.w800, color: BK.ink)),
          if (txn.outstanding > 0) ...[
            const SizedBox(height: 2),
            Text('Sisa Rp${rupiah(txn.outstanding)}', style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: BK.crit)),
          ],
        ]),
      ],
    );
  }

}

class _AttentionOrderRow extends StatelessWidget {
  final PosOrder order;
  const _AttentionOrderRow(this.order);

  @override
  Widget build(BuildContext context) {
    final title = _cleanLabel(order.orderNumber).isNotEmpty ? _cleanLabel(order.orderNumber) : 'Bon terbuka';
    final meta = [
      if (order.items.isNotEmpty) '${order.items.fold<int>(0, (a, l) => a + l.quantity)} item',
      if (_cleanLabel(order.paymentMethod).isNotEmpty) _humanPaymentMethod(order.paymentMethod),
      if (_cleanLabel(order.paymentStatus).isNotEmpty) _humanPaymentStatus(order.paymentStatus),
      if (order.createdAt != null) _humanClock(order.createdAt!),
    ].join(' · ');
    final amount = order.balanceDue > 0 ? order.balanceDue : order.grandTotal;
    return Row(
      children: [
        Container(
          width: 34,
          height: 34,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(11)),
          child: const Icon(Icons.receipt_long_rounded, color: BK.crit, size: 18),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.8, fontWeight: FontWeight.w700, color: BK.ink)),
            if (meta.isNotEmpty) ...[
              const SizedBox(height: 2),
              Text(meta, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11, color: BK.ink3)),
            ],
          ]),
        ),
        const SizedBox(width: 10),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text('Rp${rupiah(amount)}', style: const TextStyle(fontSize: 12.8, fontWeight: FontWeight.w800, color: BK.ink)),
          const SizedBox(height: 2),
          const Text('Bon terbuka', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: BK.crit)),
        ]),
      ],
    );
  }
}

String _humanPaymentMethod(String raw) {
  final s = raw.toLowerCase();
  if (s == 'cash') return 'Tunai';
  if (s.contains('qris')) return 'QRIS';
  if (s.contains('transfer') || s.contains('bank')) return 'Transfer';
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
  final l = d.toLocal();
  return '${l.hour.toString().padLeft(2, '0')}.${l.minute.toString().padLeft(2, '0')}';
}

String _cleanLabel(String raw) {
  final s = raw.trim();
  if (s.isEmpty) return '';
  if (s == '-' || s.toLowerCase() == 'null' || s == '—') return '';
  return s;
}
