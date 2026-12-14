import 'dart:math' as math;
import 'dart:ui';
import 'package:flutter/material.dart';
import '../theme.dart';
import 'haptics.dart';
import 'sound.dart';
import '../state/pos_feed_controller.dart';
import 'mascot.dart';
import 'responsive.dart';

/// Aksi pada success screen (tombol).
class BkSuccessAction {
  const BkSuccessAction(this.label, {this.onTap, this.filled = true, this.icon});
  final String label;

  /// Dipanggil setelah screen ditutup. Bila null, hanya menutup screen.
  final VoidCallback? onTap;
  final bool filled;
  final IconData? icon;
}

/// Design system "momen menang" - layar sukses penuh dengan maskot beranimasi,
/// confetti lembut (tanpa dependency), angka hero opsional, dan aksi. Dipakai
/// untuk momen penting: pembayaran diterima, booking terbit, dsb. Untuk umpan
/// balik ringan (warning/info/error) tetap pakai `BkStatus.sheet`.
class BkSuccess {
  BkSuccess._();

  /// Tampilkan success screen penuh. Memicu haptic + suara sukses saat muncul.
  ///
  /// [heroLabel]/[heroValue] = angka besar (mis. "Kembalian" / "Rp12.000").
  /// [content] = kartu rincian opsional di bawah hero.
  static Future<T?> show<T>(
    BuildContext context, {
    required String title,
    String? message,
    String? heroLabel,
    String? heroValue,
    Widget? content,
    MascotPose pose = MascotPose.success,
    Color? accent,
    List<BkSuccessAction> actions = const [],
    bool celebrate = true,
  }) {
    return Navigator.of(context, rootNavigator: true).push<T>(
      PageRouteBuilder<T>(
        opaque: false,
        barrierColor: Colors.transparent,
        transitionDuration: const Duration(milliseconds: 260),
        reverseTransitionDuration: const Duration(milliseconds: 180),
        pageBuilder: (_, _, _) => _SuccessScreen<T>(
          title: title,
          message: message,
          heroLabel: heroLabel,
          heroValue: heroValue,
          content: content,
          pose: pose,
          // Default biru brand (bukan hijau) - jaga branding. Maskot ber-badge
          // centang sudah menandakan "sukses"; warna dominan tetap biru. Sukses
          // hijau hanya dipakai bila pemanggil eksplisit mengoper BK.live.
          accent: accent ?? BK.accent,
          actions: actions,
          celebrate: celebrate,
        ),
        transitionsBuilder: (_, anim, _, child) =>
            FadeTransition(opacity: anim, child: child),
      ),
    );
  }
}

class _SuccessScreen<T> extends StatefulWidget {
  const _SuccessScreen({
    required this.title,
    required this.message,
    required this.heroLabel,
    required this.heroValue,
    required this.content,
    required this.pose,
    required this.accent,
    required this.actions,
    required this.celebrate,
  });

  final String title;
  final String? message;
  final String? heroLabel;
  final String? heroValue;
  final Widget? content;
  final MascotPose pose;
  final Color accent;
  final List<BkSuccessAction> actions;
  final bool celebrate;

  @override
  State<_SuccessScreen<T>> createState() => _SuccessScreenState<T>();
}

// Centang mulai digambar pada 35% dari durasi masuk (720 ms).
const _checkDrawStart = Duration(milliseconds: 250);

class _SuccessScreenState<T> extends State<_SuccessScreen<T>>
    with TickerProviderStateMixin {
  late final AnimationController _in; // entrance (mascot + konten)
  late final AnimationController _confetti; // sekali jalan

  @override
  void initState() {
    super.initState();
    _in = AnimationController(vsync: this, duration: const Duration(milliseconds: 720));
    _confetti = AnimationController(vsync: this, duration: const Duration(milliseconds: 1700));
    // Umpan balik "menang" - sekali saat muncul.
    // Suara & haptic tepat saat centang mulai tergambar (bukan saat layar
    // muncul) agar bunyi "kring" pas dengan animasinya.
    // Redam kring realtime (order.menu.created/completed) dari transaksi ini.
    PosFeedController.muteIncomingSound();
    Future.delayed(_checkDrawStart, () {
      if (!mounted) return;
      BkHaptic.success();
      BkSound.play(BkSoundEvent.orderChime, force: true);
    });
    _in.forward();
    if (widget.celebrate) _confetti.forward();
  }

  @override
  void dispose() {
    _in.dispose();
    _confetti.dispose();
    super.dispose();
  }

  void _handle(BkSuccessAction a) {
    BkHaptic.light();
    Navigator.of(context).pop();
    a.onTap?.call();
  }

  @override
  Widget build(BuildContext context) {
    final mascotScale = CurvedAnimation(parent: _in, curve: const Interval(0, 0.6, curve: Curves.elasticOut));
    final ringScale = CurvedAnimation(parent: _in, curve: const Interval(0, 0.45, curve: Curves.easeOutBack));
    final bodyFade = CurvedAnimation(parent: _in, curve: const Interval(0.35, 1, curve: Curves.easeOut));
    final bodySlide = Tween<Offset>(begin: const Offset(0, 0.08), end: Offset.zero)
        .animate(CurvedAnimation(parent: _in, curve: const Interval(0.35, 1, curve: Curves.easeOutCubic)));

    final isTab = context.isTablet;
    // Mode RINGKAS: tablet tinggi-pendek (mis. landscape) → maskot mengecil,
    // ring disembunyikan, jarak & hero dipadatkan agar semua konten (termasuk
    // "Cetak nota") muat tanpa scroll.
    final compact = isTab && MediaQuery.sizeOf(context).height < 720;

    // Maskot + ring menyesuaikan tinggi viewport: mengecil di tablet kecil /
    // lanskap agar tombol utama terjangkau tanpa scroll. Ring & jarak ikut
    // proporsional dengan maskot (helper sama seperti Mascot internal).
    final mEff = compact ? 60.0 : Mascot.adaptiveSize(context, 104);
    final ratio = mEff / 104;
    final gapMascot = compact ? 10.0 : (22 * ratio).clamp(12.0, 22.0);

    Widget bodyContent = Column(
      mainAxisSize: isTab ? MainAxisSize.min : MainAxisSize.max,
      children: [
        if (!isTab) const Spacer(),
        // Maskot + ring lembut (ring disembunyikan di mode ringkas).
        SizedBox(
          width: compact ? mEff : 148 * ratio, height: compact ? mEff : 148 * ratio,
          child: Stack(alignment: Alignment.center, children: [
            if (!compact) ...[
              ScaleTransition(
                scale: ringScale,
                child: Container(
                  width: 148 * ratio, height: 148 * ratio,
                  decoration: BoxDecoration(color: widget.accent.withValues(alpha: .10), shape: BoxShape.circle),
                ),
              ),
              ScaleTransition(
                scale: ringScale,
                child: Container(
                  width: 112 * ratio, height: 112 * ratio,
                  decoration: BoxDecoration(color: widget.accent.withValues(alpha: .14), shape: BoxShape.circle),
                ),
              ),
            ],
            ScaleTransition(
              scale: mascotScale,
              child: _AnimatedCheck(progress: _in, size: mEff, color: widget.accent),
            ),
          ]),
        ),
        SizedBox(height: gapMascot),
        FadeTransition(
          opacity: bodyFade,
          child: SlideTransition(
            position: bodySlide,
            child: Column(children: [
              Text(widget.title, textAlign: TextAlign.center,
                  style: BKText.h1.copyWith(fontWeight: FontWeight.w900)),
              if (widget.message != null) ...[
                const SizedBox(height: 8),
                Text(widget.message!, textAlign: TextAlign.center,
                    style: BKText.bodyLgN.copyWith(color: BK.ink3, height: 1.4)),
              ],
              if (widget.heroValue != null) ...[
                SizedBox(height: compact ? 12 : 22),
                Container(
                  width: double.infinity,
                  padding: EdgeInsets.symmetric(vertical: compact ? 10 : 18, horizontal: 20),
                  decoration: BoxDecoration(
                    color: widget.accent.withValues(alpha: .10),
                    borderRadius: BorderRadius.circular(BK.rLg),
                  ),
                  child: Column(children: [
                    if (widget.heroLabel != null)
                      Text(widget.heroLabel!,
                          style: BKText.bodyMd.copyWith(
                              color: widget.accent, fontWeight: FontWeight.w700)),
                    const SizedBox(height: 4),
                    // Angka hero (mis. Kembalian) sengaja besar - info paling
                    // dicari kasir saat menerima tunai. Diperbesar agar menonjol.
                    Text(widget.heroValue!,
                        style: TextStyle(fontSize: compact ? 34 : 40, fontWeight: FontWeight.w900, color: widget.accent, height: 1.1)),
                  ]),
                ),
              ],
              if (widget.content != null) ...[
                const SizedBox(height: 14),
                widget.content!,
              ],
            ]),
          ),
        ),
        if (!isTab) const Spacer() else SizedBox(height: compact ? 14 : (32 * ratio).clamp(16.0, 32.0)),
        FadeTransition(
          opacity: bodyFade,
          child: _actionBar(),
        ),
      ],
    );

    if (isTab) {
      final card = ConstrainedBox(
        // Lebih lebar di tablet (khususnya landscape ringkas) agar kartu tak
        // tampak sempit/"gepeng" di layar lebar.
        constraints: BoxConstraints(maxWidth: compact ? 560 : 480),
        child: Container(
          padding: EdgeInsets.fromLTRB(32, compact ? 24 : 40, 32, compact ? 24 : 32),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(32),
            boxShadow: [
              BoxShadow(color: BK.ink.withValues(alpha: 0.08), blurRadius: 40, offset: const Offset(0, 10)),
            ],
          ),
          child: bodyContent,
        ),
      );
      // Landscape tablet (tinggi layar pendek): card bisa lebih tinggi dari
      // viewport → bungkus scroll + center. Center saat muat, scroll saat tak.
      bodyContent = SafeArea(
        child: LayoutBuilder(
          builder: (_, c) => SingleChildScrollView(
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: c.maxHeight),
              child: Center(
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 24),
                  child: card,
                ),
              ),
            ),
          ),
        ),
      );
    } else {
      bodyContent = SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(24, 12, 24, 20),
          child: bodyContent,
        ),
      );
    }

    return Scaffold(
      backgroundColor: Colors.transparent,
      body: Stack(children: [
        Positioned.fill(
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 12, sigmaY: 12),
            child: Container(color: BK.bg.withValues(alpha: 0.65)),
          ),
        ),
        if (widget.celebrate)
          Positioned.fill(
            child: IgnorePointer(
              child: AnimatedBuilder(
                animation: _confetti,
                builder: (_, _) => CustomPaint(
                  painter: _ConfettiPainter(_confetti.value, widget.accent),
                ),
              ),
            ),
          ),
        bodyContent,
      ]),
    );
  }

  Widget _actionBar() {
    final actions = widget.actions.isEmpty
        ? [const BkSuccessAction('Selesai')]
        : widget.actions;
    return Column(children: [
      for (int i = 0; i < actions.length; i++) ...[
        if (i > 0) const SizedBox(height: 10),
        SizedBox(
          width: double.infinity,
          height: 52,
          child: actions[i].filled
              ? FilledButton.icon(
                  style: FilledButton.styleFrom(
                    backgroundColor: widget.accent,
                    foregroundColor: Colors.white, // ikon + splash putih di atas accent
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                  ),
                  onPressed: () => _handle(actions[i]),
                  icon: actions[i].icon != null ? Icon(actions[i].icon, size: 20) : const SizedBox.shrink(),
                  // BKText.h3 default berwarna ink (gelap) → paksa putih di tombol terisi.
                  label: Text(actions[i].label, style: BKText.h3.copyWith(color: Colors.white)),
                )
              : OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: BK.ink,
                    side: const BorderSide(color: BK.line),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                  ),
                  onPressed: () => _handle(actions[i]),
                  icon: actions[i].icon != null ? Icon(actions[i].icon, size: 20) : const SizedBox.shrink(),
                  label: Text(actions[i].label, style: BKText.h3),
                ),
        ),
      ],
    ]);
  }
}

/// Confetti lembut sekali jalan - partikel jatuh + berputar, warna sekeluarga
/// dengan accent. Ringan (CustomPainter, satu controller), tanpa dependency.
class _ConfettiPainter extends CustomPainter {
  _ConfettiPainter(this.t, this.accent) : super();
  final double t; // 0..1
  final Color accent;

  static final _rng = math.Random(7);
  static final List<_Particle> _particles = List.generate(
    28,
    (_) => _Particle(
      x: _rng.nextDouble(),
      delay: _rng.nextDouble() * 0.25,
      speed: 0.7 + _rng.nextDouble() * 0.6,
      drift: (_rng.nextDouble() - 0.5) * 0.3,
      size: 6 + _rng.nextDouble() * 6,
      rot: _rng.nextDouble() * math.pi,
      hue: _rng.nextInt(4),
    ),
  );

  @override
  void paint(Canvas canvas, Size size) {
    if (t <= 0) return;
    final palette = [accent, BK.accent, BK.pend, Colors.white];
    final paint = Paint();
    for (final p in _particles) {
      final local = ((t - p.delay) / (1 - p.delay)).clamp(0.0, 1.0);
      if (local <= 0) continue;
      final prog = local * p.speed;
      final dy = (-0.1 + prog * 1.25) * size.height;
      if (dy > size.height + 20) continue;
      final dx = (p.x + math.sin(prog * math.pi * 2) * p.drift) * size.width;
      final fade = (1 - local).clamp(0.0, 1.0);
      paint.color = palette[p.hue % palette.length].withValues(alpha: 0.9 * fade);
      canvas.save();
      canvas.translate(dx, dy);
      canvas.rotate(p.rot + prog * 6);
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromCenter(center: Offset.zero, width: p.size, height: p.size * 0.5),
          const Radius.circular(1.5),
        ),
        paint,
      );
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_ConfettiPainter old) => old.t != t;
}

class _Particle {
  _Particle({
    required this.x,
    required this.delay,
    required this.speed,
    required this.drift,
    required this.size,
    required this.rot,
    required this.hue,
  });
  final double x, delay, speed, drift, size, rot;
  final int hue;
}

/// Lingkaran + centang yang tergambar (stroke draw) - pengganti maskot.
class _AnimatedCheck extends StatelessWidget {
  const _AnimatedCheck({required this.progress, required this.size, required this.color});
  final Animation<double> progress;
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final draw = CurvedAnimation(parent: progress, curve: const Interval(0.35, 0.8, curve: Curves.easeOutCubic));
    return SizedBox(
      width: size,
      height: size,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: color,
          shape: BoxShape.circle,
          boxShadow: [BoxShadow(color: color.withValues(alpha: .35), blurRadius: 18, offset: const Offset(0, 8))],
        ),
        child: AnimatedBuilder(
          animation: draw,
          builder: (_, _) => CustomPaint(painter: _CheckPainter(draw.value)),
        ),
      ),
    );
  }
}

class _CheckPainter extends CustomPainter {
  _CheckPainter(this.t);
  final double t;

  @override
  void paint(Canvas canvas, Size size) {
    if (t <= 0) return;
    final w = size.width;
    final path = Path()
      ..moveTo(w * 0.28, w * 0.52)
      ..lineTo(w * 0.44, w * 0.67)
      ..lineTo(w * 0.73, w * 0.37);
    final paint = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = w * 0.09
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    for (final m in path.computeMetrics()) {
      canvas.drawPath(m.extractPath(0, m.length * t.clamp(0.0, 1.0)), paint);
    }
  }

  @override
  bool shouldRepaint(_CheckPainter old) => old.t != t;
}
