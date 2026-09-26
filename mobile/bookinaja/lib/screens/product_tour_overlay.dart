import 'package:flutter/material.dart';

import '../repositories/settings_repository.dart';
import '../theme.dart';

/// First-run Product Tour (Lapis B) — coach overlay sekali-tampil yang
/// memperkenalkan area utama app setelah bisnis terbit. Package-free: urutan
/// kartu terpandu (bukan spotlight widget, karena nav pill ada di AdminShell
/// bersama). Selesai/lewati → markTourDone (server-side, lintas device).
///
/// Panggil [maybeShowProductTour] dari dashboard setelah data dimuat, dengan
/// syarat: owner + sudah terbit + belum pernah tour (tourDone == false).
Future<void> maybeShowProductTour(
  BuildContext context,
  SettingsRepository repo, {
  required bool shouldShow,
}) async {
  if (!shouldShow) return;
  // Beri satu frame agar dashboard selesai layout sebelum overlay tampil.
  await Future<void>.delayed(const Duration(milliseconds: 400));
  if (!context.mounted) return;

  var closed = false;
  Future<void> markDone() async {
    if (closed) return;
    closed = true;
    try {
      await repo.markTourDone();
    } catch (_) {
      // Non-kritis: tetap tutup.
    }
  }

  await showGeneralDialog<void>(
    context: context,
    barrierDismissible: false,
    barrierLabel: 'Panduan',
    barrierColor: Colors.black.withValues(alpha: 0.66),
    transitionDuration: const Duration(milliseconds: 220),
    pageBuilder: (_, _, _) => _TourDialog(onDone: markDone),
    transitionBuilder: (_, anim, _, child) => FadeTransition(
      opacity: anim,
      child: ScaleTransition(
        scale: Tween(begin: 0.96, end: 1.0).animate(
          CurvedAnimation(parent: anim, curve: Curves.easeOut),
        ),
        child: child,
      ),
    ),
  );
  await markDone();
}

class _TourStepData {
  final IconData icon;
  final String title;
  final String body;
  const _TourStepData(this.icon, this.title, this.body);
}

const _steps = <_TourStepData>[
  _TourStepData(
    Icons.dashboard_rounded,
    'Ini pusat kendalimu',
    'Ringkasan pemasukan, booking, dan aktivitas harian ada di layar utama.',
  ),
  _TourStepData(
    Icons.point_of_sale_rounded,
    'Kasir & transaksi',
    'Proses pembayaran walk-in dan pesanan langsung dari menu Kasir.',
  ),
  _TourStepData(
    Icons.bar_chart_rounded,
    'Laporan & pemasukan',
    'Pantau omzet, transaksi, dan rekap kas kapan pun di menu Laporan.',
  ),
  _TourStepData(
    Icons.storefront_rounded,
    'Tampilan bisnismu',
    'Ubah profil, halaman publik, dan pengaturan lain lewat menu Lainnya → Profil Bisnis.',
  ),
];

class _TourDialog extends StatefulWidget {
  final Future<void> Function() onDone;
  const _TourDialog({required this.onDone});
  @override
  State<_TourDialog> createState() => _TourDialogState();
}

class _TourDialogState extends State<_TourDialog> {
  final _pc = PageController();
  int _i = 0;

  @override
  void dispose() {
    _pc.dispose();
    super.dispose();
  }

  Future<void> _close() async {
    await widget.onDone();
    if (mounted) Navigator.of(context).pop();
  }

  void _next() {
    if (_i >= _steps.length - 1) {
      _close();
    } else {
      _pc.nextPage(
        duration: const Duration(milliseconds: 250),
        curve: Curves.easeOut,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Material(
          color: Colors.transparent,
          child: Container(
            constraints: const BoxConstraints(maxWidth: 380),
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 16),
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(BK.radius),
              border: Border.all(color: BK.line),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Text('Panduan · ${_i + 1}/${_steps.length}',
                        style: BKText.captionN.copyWith(
                            color: BK.accent, fontWeight: FontWeight.w800)),
                    const Spacer(),
                    TextButton(
                      onPressed: _close,
                      child: const Text('Lewati',
                          style: TextStyle(color: BK.ink2)),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                SizedBox(
                  height: 190,
                  child: PageView.builder(
                    controller: _pc,
                    itemCount: _steps.length,
                    onPageChanged: (v) => setState(() => _i = v),
                    itemBuilder: (_, i) {
                      final s = _steps[i];
                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Container(
                            width: 52,
                            height: 52,
                            decoration: BoxDecoration(
                              color: BK.accentSoft,
                              borderRadius: BorderRadius.circular(BK.rSm),
                            ),
                            child: Icon(s.icon, color: BK.accent, size: 26),
                          ),
                          const SizedBox(height: 14),
                          Text(s.title, style: BKText.titleSm),
                          const SizedBox(height: 6),
                          Text(s.body, style: BKText.hintN.copyWith(height: 1.4)),
                        ],
                      );
                    },
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    for (var i = 0; i < _steps.length; i++)
                      Container(
                        margin: const EdgeInsets.only(right: 6),
                        width: i == _i ? 18 : 6,
                        height: 6,
                        decoration: BoxDecoration(
                          color: i == _i ? BK.accent : BK.line,
                          borderRadius: BorderRadius.circular(999),
                        ),
                      ),
                    const Spacer(),
                    BKButton(
                      _i >= _steps.length - 1 ? 'Selesai' : 'Lanjut',
                      onPressed: _next,
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
