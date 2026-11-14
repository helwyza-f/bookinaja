import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../repositories/loyalty_repository.dart';
import '../state/auth_controller.dart';
import '../widgets/feature_gate_wall.dart';
import '../theme.dart';
import '../ui/responsive.dart';
import '../ui/skeletons.dart';
import 'kasir_scan_screen.dart';
import 'loyalty_setup_screen.dart';

/// Dashboard Program Loyalti (layar pertama menu). Dua keadaan:
/// - Belum ada program → ajakan + galeri tipe + CTA "Pilih tipe program".
/// - Program aktif → pratinjau kartu + metrik + aksi cepat + aktivitas terbaru.
/// Pemilih tipe + form config ada di LoyaltySetupScreen.
class LoyaltySettingsScreen extends StatefulWidget {
  const LoyaltySettingsScreen({super.key});

  @override
  State<LoyaltySettingsScreen> createState() => _LoyaltySettingsScreenState();
}

class _LoyaltySettingsScreenState extends State<LoyaltySettingsScreen> {
  LoyaltyDashboard? _data;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final d = await context.read<LoyaltyRepository>().dashboard();
      if (!mounted) return;
      setState(() {
        _data = d;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _data = const LoyaltyDashboard();
        _loading = false;
      });
    }
  }

  Future<void> _openSetup() async {
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => const LoyaltySetupScreen()),
    );
    if (changed == true) _load();
  }

  void _openScan() {
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => const KasirScanScreen()),
    );
  }

  @override
  Widget build(BuildContext context) {
    final prog = _data?.program;
    return TabletCentered(
      background: BK.bg,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          surfaceTintColor: Colors.transparent,
          scrolledUnderElevation: 0,
          elevation: 0,
          title: Text('Program Loyalti', style: BKText.title),
          actions: [
            if (prog != null)
              Padding(
                padding: const EdgeInsets.only(right: 12),
                child: Center(
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: prog.active
                          ? BK.live.withValues(alpha: 0.14)
                          : BK.line.withValues(alpha: 0.5),
                      borderRadius: BorderRadius.circular(BK.rPill),
                    ),
                    child: Text(prog.active ? 'Aktif' : 'Nonaktif',
                        style: BKText.captionN.copyWith(
                          color: prog.active ? BK.live : BK.ink3,
                          fontWeight: FontWeight.w800,
                        )),
                  ),
                ),
              ),
          ],
        ),
        // Fitur Pro: tenant tanpa membership → layar gate (paritas stok/staf).
        body: !context.watch<AuthController>().hasFeature('membership_enabled')
            ? const FeatureGateWall(
                title: 'Program loyalti pelanggan',
                description:
                    'Kartu stempel, member & reward agar pelanggan balik lagi. Aktif mulai paket Pro.',
                planLabel: 'Pro',
              )
            : _loading
            ? const Padding(
                padding: EdgeInsets.fromLTRB(16, 12, 16, 0),
                child: BKSettingsSkeleton())
            : RefreshIndicator(
                onRefresh: _load,
                child: prog == null ? _emptyState() : _activeDashboard(prog),
              ),
      ),
    );
  }

  // ---- Keadaan A: belum ada program ----
  Widget _emptyState() {
    const gallery = [
      ['Stempel', 'Kumpulkan, tukar hadiah', true],
      ['Poin', 'Poin dari belanja', true],
      ['Tier', 'Segera hadir', false],
      ['Kupon', 'Segera hadir', false],
    ];
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 100),
      children: [
        Container(
          padding: const EdgeInsets.all(22),
          decoration: BoxDecoration(
            color: BK.accentSoft,
            borderRadius: BorderRadius.circular(BK.rLg),
          ),
          child: Column(children: [
            Container(
              width: 48,
              height: 48,
              decoration: const BoxDecoration(color: BK.card, shape: BoxShape.circle),
              child: const Icon(Icons.workspace_premium_rounded, color: BK.accent, size: 26),
            ),
            const SizedBox(height: 12),
            Text('Buat pelanggan balik lagi',
                textAlign: TextAlign.center,
                style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
            const SizedBox(height: 4),
            Text(
                'Kartu loyalti bikin pelanggan mengumpulkan progres dan datang lagi untuk hadiahnya.',
                textAlign: TextAlign.center,
                style: BKText.bodyMdN.copyWith(color: BK.ink2, height: 1.5)),
            const SizedBox(height: 16),
            BKButton.primary('Pilih tipe program',
                expand: true, size: BKSize.lg, onPressed: _openSetup),
          ]),
        ),
        const SizedBox(height: 22),
        Text('Tipe tersedia', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
        const SizedBox(height: 10),
        Wrap(
          spacing: 10,
          runSpacing: 10,
          children: [
            for (final g in gallery)
              _galleryCard(g[0] as String, g[1] as String, g[2] as bool),
          ],
        ),
      ],
    );
  }

  Widget _galleryCard(String label, String blurb, bool available) {
    final w = (MediaQuery.of(context).size.width.clamp(0, 560) - 32 - 10) / 2;
    return Opacity(
      opacity: available ? 1 : 0.6,
      child: InkWell(
        onTap: available ? _openSetup : null,
        borderRadius: BorderRadius.circular(BK.r16),
        child: Container(
          width: w,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: available ? BK.accentSoft : BK.card2,
            borderRadius: BorderRadius.circular(BK.r16),
            border: Border.all(color: available ? BK.accent : BK.line),
          ),
          child: Row(children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(label, style: BKText.bodyStrong),
                  const SizedBox(height: 3),
                  Text(blurb, style: BKText.captionN.copyWith(color: BK.ink3)),
                ],
              ),
            ),
            Icon(available ? Icons.check_circle_rounded : Icons.lock_outline_rounded,
                size: available ? 18 : 15,
                color: available ? BK.accent : BK.ink3),
          ]),
        ),
      ),
    );
  }

  // ---- Keadaan B: program aktif ----
  Widget _activeDashboard(LoyaltyProgram prog) {
    final d = _data!;
    final target = prog.target;
    final dots = target.clamp(1, 10);
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 100),
      children: [
        // Pratinjau kartu
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.rLg),
            border: Border.all(color: prog.active ? BK.live : BK.line),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(children: [
                const Icon(Icons.workspace_premium_rounded, size: 20, color: BK.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(prog.name.isEmpty ? 'Kartu Loyalti' : prog.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                ),
                Text(prog.kind == 'points' ? 'Poin' : 'Stempel',
                    style: BKText.captionN.copyWith(color: BK.ink3)),
              ]),
              const SizedBox(height: 12),
              if (prog.kind == 'points')
                Text(
                    'Tiap belanja Rp${rupiah(prog.earnPerAmount)} → ${prog.earnPoints} poin',
                    style: BKText.captionN.copyWith(color: BK.ink2))
              else ...[
                Wrap(
                  spacing: 7,
                  runSpacing: 7,
                  children: [
                    for (int i = 0; i < dots; i++)
                      Container(
                        width: 24,
                        height: 24,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: i < 2 ? BK.accent : BK.card2,
                          border: Border.all(color: i < 2 ? BK.accent : BK.line, width: 1.3),
                        ),
                        child: i < 2
                            ? const Icon(Icons.check_rounded, size: 14, color: Colors.white)
                            : null,
                      ),
                  ],
                ),
                const SizedBox(height: 10),
                Text('$target stempel → ${prog.rewardLabel.isEmpty ? 'hadiah' : prog.rewardLabel}',
                    style: BKText.captionN.copyWith(color: BK.ink2)),
              ],
            ],
          ),
        ),
        const SizedBox(height: 14),
        // Metrik
        Row(children: [
          _stat('Pemegang', '${d.cardholders}'),
          const SizedBox(width: 10),
          _stat(prog.kind == 'points' ? 'Poin/bln' : 'Stempel/bln', '${d.stampsMonth}'),
          const SizedBox(width: 10),
          _stat(prog.kind == 'points' ? 'Ditukar' : 'Ditebus', '${d.redeemedTotal}'),
        ]),
        const SizedBox(height: 14),
        // Aksi cepat
        Row(children: [
          _action(Icons.edit_rounded, 'Edit program', _openSetup),
          const SizedBox(width: 10),
          _action(Icons.qr_code_scanner_rounded, 'Scan kartu', _openScan),
        ]),
        const SizedBox(height: 22),
        Text('Aktivitas terbaru', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
        const SizedBox(height: 6),
        if (d.recent.isEmpty)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(vertical: 22),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(BK.rSm),
              border: Border.all(color: BK.line),
            ),
            child: Center(
                child: Text('Belum ada aktivitas.',
                    style: BKText.bodyMdN.copyWith(color: BK.ink3))),
          )
        else
          for (final a in d.recent)
            _activityRow(a, prog.kind == 'points' ? 'poin' : 'stempel'),
      ],
    );
  }

  Widget _stat(String label, String value) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: BK.card2,
          borderRadius: BorderRadius.circular(BK.rSm),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: BKText.captionN.copyWith(color: BK.ink3)),
            const SizedBox(height: 4),
            Text(value,
                style: BKText.h2.copyWith(fontWeight: FontWeight.w900, color: BK.ink)),
          ],
        ),
      ),
    );
  }

  Widget _action(IconData icon, String label, VoidCallback onTap) {
    return Expanded(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(BK.rSm),
        child: Container(
          height: 56,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: BK.line),
          ),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 20, color: BK.accent),
              const SizedBox(height: 3),
              Text(label, style: BKText.captionN.copyWith(fontWeight: FontWeight.w700)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _activityRow(LoyaltyActivity a, String unit) {
    final pos = a.delta >= 0;
    final who = a.customerName.isEmpty ? 'Pelanggan' : a.customerName;
    final (action, icon, tint) = _activityMeta(a, unit, pos);
    final amount = '${pos ? '+' : '−'}${a.delta.abs().round()} $unit';
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 11),
      decoration: const BoxDecoration(
        border: Border(top: BorderSide(color: BK.line)),
      ),
      child: Row(children: [
        Container(
          width: 32, height: 32,
          decoration: BoxDecoration(color: tint.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(BK.rSm)),
          child: Icon(icon, size: 17, color: tint),
        ),
        const SizedBox(width: 11),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(who, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.ink)),
            const SizedBox(height: 1),
            Text('$action · ${_timeAgo(a.at)}', style: BKText.captionN.copyWith(color: BK.ink3)),
          ]),
        ),
        const SizedBox(width: 8),
        Text(amount, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: pos ? BK.live : BK.ink)),
      ]),
    );
  }

  // Aksi + ikon + warna per jenis entri ledger (kind-aware poin/stempel).
  (String, IconData, Color) _activityMeta(LoyaltyActivity a, String unit, bool pos) {
    switch (a.reason) {
      case 'redeem_points':
        return ('Tukar $unit jadi diskon', Icons.redeem_rounded, BK.gold);
      case 'redeem_reward':
        return ('Tebus hadiah', Icons.card_giftcard_rounded, BK.gold);
      case 'earn_booking':
      case 'earn_sale':
        return ('Dapat $unit dari transaksi', Icons.shopping_bag_rounded, BK.live);
      case 'earn_manual':
        return ('Dapat $unit dari kasir', Icons.add_rounded, BK.live);
      case 'reverse':
        return pos ? ('$unit dikembalikan', Icons.undo_rounded, BK.live) : ('$unit ditarik (batal)', Icons.remove_rounded, BK.ink3);
      default:
        return pos ? ('Dapat $unit', Icons.add_rounded, BK.live) : ('Pakai $unit', Icons.redeem_rounded, BK.gold);
    }
  }

  String _timeAgo(DateTime? at) {
    if (at == null) return '';
    final m = DateTime.now().difference(at).inMinutes;
    if (m < 1) return 'baru';
    if (m < 60) return '$m mnt';
    final h = m ~/ 60;
    if (h < 24) return '$h jam';
    return '${h ~/ 24} hr';
  }
}
