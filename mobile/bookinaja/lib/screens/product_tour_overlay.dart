import 'package:flutter/material.dart';

import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/tour_targets.dart';

/// First-run Product Tour (Lapis B) - versi SPOTLIGHT: melubangi scrim gelap di
/// atas widget nyata (via GlobalKey di [TourTargets]) lalu menampilkan tooltip
/// di dekatnya. Bila target tak terpasang/terlihat (mode/layar lain), langkah
/// degradasi jadi kartu tengah. Selesai/lewati → markTourDone (server-side).
///
/// Panggil dari dashboard setelah data dimuat: owner + terbit + belum tour.
Future<void> maybeShowProductTour(
  BuildContext context,
  SettingsRepository repo, {
  required bool shouldShow,
}) async {
  if (!shouldShow) return;
  await Future<void>.delayed(const Duration(milliseconds: 500));
  if (!context.mounted) return;

  var closed = false;
  Future<void> markDone() async {
    if (closed) return;
    closed = true;
    try {
      await repo.markTourDone();
    } catch (_) {}
  }

  await showGeneralDialog<void>(
    context: context,
    barrierDismissible: false,
    barrierLabel: 'Panduan',
    barrierColor: Colors.transparent, // scrim digambar sendiri (dgn lubang)
    transitionDuration: const Duration(milliseconds: 200),
    pageBuilder: (_, _, _) => _TourOverlay(onDone: markDone),
    transitionBuilder: (_, anim, _, child) =>
        FadeTransition(opacity: anim, child: child),
  );
  await markDone();
}

class _TourStepData {
  final GlobalKey? anchor; // null → kartu tengah
  final IconData icon;
  final String title;
  final String body;
  const _TourStepData({
    this.anchor,
    required this.icon,
    required this.title,
    required this.body,
  });
}

class _TourOverlay extends StatefulWidget {
  final Future<void> Function() onDone;
  const _TourOverlay({required this.onDone});
  @override
  State<_TourOverlay> createState() => _TourOverlayState();
}

class _TourOverlayState extends State<_TourOverlay> with WidgetsBindingObserver {
  late final List<_TourStepData> _steps;
  int _i = 0;

  @override
  void initState() {
    super.initState();
    // Ikut perubahan metrik layar (rotasi/resize/split-screen) → hitung ulang
    // rect target agar spotlight & tooltip tetap pas.
    WidgetsBinding.instance.addObserver(this);
    final all = <_TourStepData>[
      _TourStepData(
        anchor: TourTargets.summaryKey,
        icon: Icons.dashboard_rounded,
        title: 'Ini pusat kendalimu',
        body: 'Ringkasan pemasukan & aktivitas harian tampil di bagian atas.',
      ),
      _TourStepData(
        anchor: TourTargets.quickKey,
        icon: Icons.bolt_rounded,
        title: 'Aksi cepat',
        body: 'Pintasan tugas yang paling sering kamu pakai ada di sini.',
      ),
      _TourStepData(
        anchor: TourTargets.navKey,
        icon: Icons.explore_rounded,
        title: 'Semua menu utama',
        body: 'Booking, kasir, laporan, dan lainnya ada di bar navigasi ini. '
            'Tombol tengah = aksi utama (buat baru).',
      ),
      const _TourStepData(
        icon: Icons.storefront_rounded,
        title: 'Tampilan bisnismu',
        body: 'Ubah profil & halaman publik lewat menu Lainnya → Profil Bisnis.',
      ),
    ];
    // Saring langkah beranchor yang widget-nya tak terpasang saat ini.
    _steps = all
        .where((s) => s.anchor == null || _rectFor(s.anchor!) != null)
        .toList();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeMetrics() {
    // Metrik berubah (rotasi/resize). Target di tree utama relayout pada frame
    // ini; jadwalkan rebuild SETELAH frame agar rect yang dibaca sudah baru.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) setState(() {});
    });
  }

  Rect? _rectFor(GlobalKey key) {
    final ctx = key.currentContext;
    if (ctx == null) return null;
    final box = ctx.findRenderObject();
    if (box is! RenderBox || !box.hasSize) return null;
    final origin = box.localToGlobal(Offset.zero);
    final r = origin & box.size;
    if (r.width <= 0 || r.height <= 0) return null;
    return r;
  }

  Future<void> _close() async {
    await widget.onDone();
    if (mounted) Navigator.of(context).pop();
  }

  void _next() {
    if (_i >= _steps.length - 1) {
      _close();
    } else {
      setState(() => _i++);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_steps.isEmpty) {
      // Tak ada apa pun untuk disorot → tutup senyap.
      WidgetsBinding.instance.addPostFrameCallback((_) => _close());
      return const SizedBox.shrink();
    }
    final step = _steps[_i];
    final size = MediaQuery.of(context).size;
    final rect = step.anchor == null ? null : _rectFor(step.anchor!);
    const pad = 8.0;
    final hole = rect == null
        ? null
        : Rect.fromLTRB(
            (rect.left - pad).clamp(0, size.width),
            (rect.top - pad).clamp(0, size.height),
            (rect.right + pad).clamp(0, size.width),
            (rect.bottom + pad).clamp(0, size.height),
          );

    return Material(
      type: MaterialType.transparency,
      child: Stack(
        children: [
          // Scrim dengan lubang; tap area = lanjut.
          Positioned.fill(
            child: GestureDetector(
              onTap: _next,
              child: CustomPaint(
                painter: _SpotlightPainter(hole),
              ),
            ),
          ),
          // Ring di sekeliling lubang.
          if (hole != null)
            Positioned(
              left: hole.left,
              top: hole.top,
              width: hole.width,
              height: hole.height,
              child: IgnorePointer(
                child: Container(
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: BK.accent, width: 2),
                  ),
                ),
              ),
            ),
          // Kartu tooltip.
          _tooltip(context, size, hole, step),
        ],
      ),
    );
  }

  Widget _tooltip(BuildContext context, Size size, Rect? hole, _TourStepData step) {
    const cardW = 320.0;
    final w = cardW.clamp(0.0, size.width - 24);
    double? top;
    double left = (size.width - w) / 2;
    Alignment fallback = Alignment.center;

    if (hole != null) {
      final belowSpace = size.height - hole.bottom;
      if (belowSpace > 240) {
        top = hole.bottom + 14;
      } else {
        top = (hole.top - 14 - 210).clamp(24.0, size.height - 24);
      }
      left = (hole.center.dx - w / 2).clamp(12.0, size.width - w - 12);
    }

    final card = Container(
      width: w,
      padding: const EdgeInsets.fromLTRB(18, 16, 18, 14),
      decoration: BoxDecoration(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.line),
        boxShadow: BK.elev3,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(step.icon, color: BK.accent, size: 20),
              const SizedBox(width: 8),
              Text('Panduan · ${_i + 1}/${_steps.length}',
                  style: BKText.captionN
                      .copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
              const Spacer(),
              TextButton(
                onPressed: _close,
                style: TextButton.styleFrom(
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  minimumSize: const Size(0, 32),
                ),
                child: const Text('Lewati', style: TextStyle(color: BK.ink2)),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(step.title, style: BKText.titleSm),
          const SizedBox(height: 6),
          Text(step.body, style: BKText.hintN.copyWith(height: 1.4)),
          const SizedBox(height: 14),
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
    );

    if (top == null) {
      return Align(alignment: fallback, child: card);
    }
    return Positioned(top: top, left: left, child: card);
  }
}

/// Menggambar scrim gelap dengan lubang rounded-rect (spotlight).
class _SpotlightPainter extends CustomPainter {
  final Rect? hole;
  const _SpotlightPainter(this.hole);

  @override
  void paint(Canvas canvas, Size size) {
    final scrim = Paint()..color = const Color(0xA6020617); // design-ok: scrim overlay tur, slate-950 ~65%
    final full = Rect.fromLTWH(0, 0, size.width, size.height);
    if (hole == null) {
      canvas.drawRect(full, scrim);
      return;
    }
    final path = Path()
      ..addRect(full)
      ..addRRect(RRect.fromRectAndRadius(hole!, const Radius.circular(14)))
      ..fillType = PathFillType.evenOdd;
    canvas.drawPath(path, scrim);
  }

  @override
  bool shouldRepaint(covariant _SpotlightPainter old) => old.hole != hole;
}
