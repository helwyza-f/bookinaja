import 'dart:io';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:path_provider/path_provider.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';

import '../repositories/reports_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';

/// Rekap Bulanan — kartu 9:16 yang layak di-screenshot / dibagikan ke Story.
/// Paritas web /admin/reports/recap (desain & isi sama). Sumber:
/// GET /reports/monthly-recap?month=YYYY-MM.
class MonthlyRecapScreen extends StatefulWidget {
  const MonthlyRecapScreen({super.key});
  @override
  State<MonthlyRecapScreen> createState() => _MonthlyRecapScreenState();
}

const _months = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

String _rp(num v) {
  final s = v.round().toString();
  final b = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) b.write('.');
    b.write(s[i]);
  }
  return 'Rp $b';
}

String _num(num v) => _rp(v).substring(3);

class _MonthlyRecapScreenState extends State<MonthlyRecapScreen> {
  late DateTime _month;
  Future<Map<String, dynamic>>? _future;
  bool _hideRevenue = true;
  bool _sharing = false;
  final _cardKey = GlobalKey();
  final _recapKey = GlobalKey<RecapCardState>();

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    // Awal bulan (tgl 1–3) → default bulan lalu yang sudah lengkap.
    _month = now.day <= 3
        ? DateTime(now.year, now.month - 1)
        : DateTime(now.year, now.month);
    _load();
  }

  String get _key =>
      '${_month.year}-${_month.month.toString().padLeft(2, '0')}';
  bool get _isCurrent {
    final n = DateTime.now();
    return _month.year == n.year && _month.month == n.month;
  }

  void _load() {
    _future = context.read<ReportsRepository>().monthlyRecap(_key);
  }

  void _shift(int d) {
    setState(() {
      _month = DateTime(_month.year, _month.month + d);
      _load();
    });
  }

  Future<void> _share() async {
    setState(() => _sharing = true);
    try {
      await _recapKey.currentState?.finish();
      final boundary =
          _cardKey.currentContext!.findRenderObject() as RenderRepaintBoundary;
      final img = await boundary.toImage(
        pixelRatio: 1080 / boundary.size.width,
      );
      final data = await img.toByteData(format: ui.ImageByteFormat.png);
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/rekap-$_key.png');
      await file.writeAsBytes(data!.buffer.asUint8List(), flush: true);
      await SharePlus.instance.share(
        ShareParams(files: [XFile(file.path, mimeType: 'image/png')]),
      );
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal membagikan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text('Rekap Bulanan', style: BKText.h2),
      ),
      body: FutureBuilder<Map<String, dynamic>>(
        future: _future,
        builder: (context, snap) {
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
            children: [
              Row(
                children: [
                  IconButton(
                    onPressed: () => _shift(-1),
                    icon: const Icon(Icons.chevron_left_rounded),
                  ),
                  Expanded(
                    child: Text(
                      '${_months[_month.month - 1]} ${_month.year}',
                      textAlign: TextAlign.center,
                      style: BKText.title,
                    ),
                  ),
                  IconButton(
                    onPressed: _isCurrent ? null : () => _shift(1),
                    icon: const Icon(Icons.chevron_right_rounded),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 360),
                  child: AspectRatio(
                    aspectRatio: 9 / 16,
                    child: snap.connectionState != ConnectionState.done
                        ? Container(
                            decoration: BoxDecoration(
                              color: BK.card2,
                              borderRadius: BorderRadius.circular(BK.r20),
                            ),
                            child: const Center(
                              child: CircularProgressIndicator(),
                            ),
                          )
                        : snap.hasError
                        ? Center(
                            child: Text(
                              'Gagal memuat: ${snap.error}',
                              style: BKText.bodyMdN,
                            ),
                          )
                        : RepaintBoundary(
                            key: _cardKey,
                            child: RecapCard(
                              key: _recapKey,
                              data: snap.data ?? const {},
                              monthLabel:
                                  '${_months[_month.month - 1]} ${_month.year}',
                              hideRevenue: _hideRevenue,
                              partial: _isCurrent,
                            ),
                          ),
                  ),
                ),
              ),
              const SizedBox(height: 4),
              Center(
                child: TextButton.icon(
                  onPressed: () => _recapKey.currentState?.replay(),
                  icon: const Icon(Icons.replay_rounded, size: 16),
                  label: const Text('Putar ulang'),
                ),
              ),
              SwitchListTile.adaptive(
                value: !_hideRevenue,
                onChanged: (v) => setState(() => _hideRevenue = !v),
                contentPadding: EdgeInsets.zero,
                title: Text('Tampilkan omzet', style: BKText.bodyMd),
                subtitle: Text(
                  'Matikan bila tak ingin angka omzet ikut dibagikan',
                  style: BKText.hintN,
                ),
              ),
              const SizedBox(height: 8),
              FilledButton.icon(
                onPressed: snap.hasData && !_sharing ? _share : null,
                style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  minimumSize: const Size.fromHeight(48),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(BK.r14),
                  ),
                ),
                icon: _sharing
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: BK.card,
                        ),
                      )
                    : const Icon(Icons.ios_share_rounded),
                label: const Text('Bagikan ke Story / WA'),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// Kartu rekap (dirender juga jadi PNG). Desain sama dgn canvas web.
/// Animasi saat dibuka: angka menghitung naik, elemen muncul bertahap, orb
/// cahaya melayang, kilau berkelip & konfeti. Sebelum dibagikan panggil
/// [RecapCardState.finish] agar gambar = keadaan akhir.
class RecapCard extends StatefulWidget {
  final Map<String, dynamic> data;
  final String monthLabel;
  final bool hideRevenue;
  final bool partial;
  const RecapCard({
    super.key,
    required this.data,
    required this.monthLabel,
    required this.hideRevenue,
    this.partial = false,
  });
  @override
  State<RecapCard> createState() => RecapCardState();
}

class RecapCardState extends State<RecapCard>
    with SingleTickerProviderStateMixin {
  // Animasi hanya intro sekali (1,6 dtk) lalu diam — tak ada loop terus-menerus
  // supaya ringan di HP kelas bawah. Latar digambar statis sekali.
  late final AnimationController _intro = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1600),
  )..forward();

  /// Lompat ke frame akhir (utk capture PNG).
  Future<void> finish() async {
    _intro.value = 1;
    await WidgetsBinding.instance.endOfFrame;
  }

  void replay() => _intro.forward(from: 0);

  @override
  void didUpdateWidget(covariant RecapCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.data != widget.data) _intro.forward(from: 0);
  }

  @override
  void dispose() {
    _intro.dispose();
    super.dispose();
  }

  num _n(String k) => widget.data[k] is num
      ? widget.data[k] as num
      : (num.tryParse('${widget.data[k] ?? ''}') ?? 0);
  String _s(String k) => '${widget.data[k] ?? ''}'.trim();

  /// Interval 0..1 dari intro dgn kurva easeOutCubic.
  double _seg(double a, double b) => Curves.easeOutCubic.transform(
    ((_intro.value - a) / (b - a)).clamp(0.0, 1.0),
  );

  Widget _reveal(double a, Widget child, double u) {
    final t = _seg(a, a + 0.3);
    return Opacity(
      opacity: t,
      child: Transform.translate(
        offset: Offset(0, (1 - t) * 18 * u),
        child: child,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final bookings = _n('bookings');
    final orders = _n('orders');
    final prevMain = bookings > 0 ? _n('prev_bookings') : _n('prev_orders');
    final main = bookings > 0 ? bookings : orders;
    final mainLabel = bookings > 0 ? 'booking' : 'pesanan';
    final growth = prevMain > 0
        ? ((main - prevMain) / prevMain * 100).round()
        : null;
    final hour = _n('busiest_hour').toInt();
    final daily = [
      for (final e
          in (widget.data['daily'] is List
              ? widget.data['daily'] as List
              : const []))
        e is num ? e.toDouble() : 0.0,
    ];

    // Omzet (bila ditampilkan) didahulukan supaya tak terpotong batas 4 kotak.
    final stats = <(String, num, bool)>[
      if (!widget.hideRevenue) ('omzet', _n('revenue'), true),
      ('pelanggan dilayani', _n('customers'), false),
      ('pelanggan baru', _n('new_customers'), false),
      if (bookings > 0 && _n('hours') > 0) ('jam terpakai', _n('hours'), false),
      if (bookings > 0 && orders > 0) ('pesanan kasir', orders, false),
    ].take(4).toList();

    final highlights = <(IconData, String, String)>[
      if (_s('top_resource').isNotEmpty)
        (Icons.star_rounded, 'Paling diminati', _s('top_resource')),
      if (_s('top_item').isNotEmpty)
        (Icons.local_fire_department_rounded, 'Terlaris', _s('top_item')),
      if (_s('busiest_day').isNotEmpty)
        (
          Icons.schedule_rounded,
          'Paling ramai',
          '${_s('busiest_day')}${hour >= 0 ? ', ${hour.toString().padLeft(2, '0')}.00' : ''}',
        ),
      if (_s('top_customer').isNotEmpty && _n('top_customer_visits') > 1)
        (
          Icons.favorite_rounded,
          'Pelanggan setia',
          '${_s('top_customer')} · ${_n('top_customer_visits')}×',
        ),
    ].take(3).toList();

    const white = BK.card;
    final dim = BK.card.withValues(alpha: 0.72);
    return LayoutBuilder(
      builder: (context, cons) {
        final u = cons.maxWidth / 360;
        return ClipRRect(
          borderRadius: BorderRadius.circular(BK.r20),
          child: CustomPaint(
            // Latar statis: dicache di layer sendiri, tak digambar ulang per frame.
            painter: _RecapBgPainter(u: u),
            isComplex: true,
            willChange: false,
            // Konfeti: repaint dipicu langsung oleh controller (tanpa rebuild).
            foregroundPainter: _ConfettiPainter(intro: _intro, u: u),
            child: AnimatedBuilder(
              animation: _intro,
              builder: (context, _) {
                final count = _seg(0.15, 0.75);
                return Padding(
                  padding: EdgeInsets.all(24 * u),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _reveal(
                        0.0,
                        Row(
                          children: [
                            Container(
                              padding: EdgeInsets.symmetric(
                                horizontal: 9 * u,
                                vertical: 4 * u,
                              ),
                              decoration: BoxDecoration(
                                color: BK.card.withValues(alpha: 0.14),
                                borderRadius: BorderRadius.circular(BK.r20),
                              ),
                              child: Text(
                                '✦ REKAP ${widget.monthLabel.toUpperCase()}${widget.partial ? ' · SEJAUH INI' : ''}',
                                style: TextStyle(
                                  color: white,
                                  fontSize: 10 * u,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 1.2,
                                ),
                              ),
                            ),
                          ],
                        ),
                        u,
                      ),
                      SizedBox(height: 10 * u),
                      _reveal(
                        0.05,
                        Text(
                          _s('tenant_name'),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: white,
                            fontSize: 24 * u,
                            fontWeight: FontWeight.w900,
                            height: 1.1,
                          ),
                        ),
                        u,
                      ),
                      const Spacer(flex: 2),
                      _reveal(
                        0.12,
                        ShaderMask(
                          shaderCallback: (r) => const LinearGradient(
                            colors: [BK.card, BK.goldSoft],
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                          ).createShader(r),
                          child: Text(
                            _num(main * count),
                            style: TextStyle(
                              color: white,
                              fontSize: 80 * u,
                              fontWeight: FontWeight.w900,
                              height: 1,
                              letterSpacing: -3,
                            ),
                          ),
                        ),
                        u,
                      ),
                      _reveal(
                        0.2,
                        Text(
                          '$mainLabel bulan ini',
                          style: TextStyle(
                            color: white,
                            fontSize: 18 * u,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        u,
                      ),
                      if (growth != null && growth != 0) ...[
                        SizedBox(height: 10 * u),
                        Transform.scale(
                          alignment: Alignment.centerLeft,
                          scale: Curves.elasticOut.transform(
                            _seg(0.55, 0.85).clamp(0.0, 1.0),
                          ),
                          child: Container(
                            padding: EdgeInsets.symmetric(
                              horizontal: 10 * u,
                              vertical: 5 * u,
                            ),
                            decoration: BoxDecoration(
                              color: (growth > 0 ? BK.live : BK.crit)
                                  .withValues(alpha: 0.28),
                              borderRadius: BorderRadius.circular(BK.r20),
                              border: Border.all(
                                color: (growth > 0 ? BK.live : BK.crit)
                                    .withValues(alpha: 0.6),
                              ),
                            ),
                            child: Text(
                              '${growth > 0 ? '▲' : '▼'} ${growth.abs()}% dari bulan lalu',
                              style: TextStyle(
                                color: white,
                                fontSize: 12 * u,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                        ),
                      ],
                      const Spacer(),
                      if (daily.any((e) => e > 0))
                        _reveal(
                          0.3,
                          _DailyBars(daily: daily, grow: _seg(0.3, 0.85), u: u),
                          u,
                        ),
                      SizedBox(height: 14 * u),
                      Wrap(
                        spacing: 10 * u,
                        runSpacing: 10 * u,
                        children: [
                          for (int i = 0; i < stats.length; i++)
                            _reveal(
                              0.35 + i * 0.07,
                              Container(
                                width: (cons.maxWidth - 48 * u - 10 * u) / 2,
                                padding: EdgeInsets.symmetric(horizontal: 12 * u, vertical: 9 * u),
                                decoration: BoxDecoration(
                                  color: BK.card.withValues(alpha: 0.1),
                                  borderRadius: BorderRadius.circular(BK.r14),
                                  border: Border.all(
                                    color: BK.card.withValues(alpha: 0.14),
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    FittedBox(
                                      fit: BoxFit.scaleDown,
                                      alignment: Alignment.centerLeft,
                                      child: Text(
                                        stats[i].$3
                                            ? _rp(stats[i].$2 * _seg(0.4, 0.9))
                                            : _num(
                                                stats[i].$2 * _seg(0.4, 0.9),
                                              ),
                                        style: TextStyle(
                                          color: white,
                                          fontSize: 22 * u,
                                          fontWeight: FontWeight.w900,
                                        ),
                                      ),
                                    ),
                                    Text(
                                      stats[i].$1,
                                      style: TextStyle(
                                        color: dim,
                                        fontSize: 11 * u,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              u,
                            ),
                        ],
                      ),
                      SizedBox(height: 10 * u),
                      if (highlights.isNotEmpty)
                        Container(
                          padding: EdgeInsets.symmetric(
                            horizontal: 12 * u,
                            vertical: 4 * u,
                          ),
                          decoration: BoxDecoration(
                            color: BK.card.withValues(alpha: 0.07),
                            borderRadius: BorderRadius.circular(BK.r14),
                            border: Border.all(
                              color: BK.card.withValues(alpha: 0.1),
                            ),
                          ),
                          child: Column(
                            children: [
                              for (int i = 0; i < highlights.length; i++) ...[
                                if (i > 0)
                                  Divider(
                                    height: 1,
                                    color: BK.card.withValues(alpha: 0.1),
                                  ),
                                _reveal(
                                  0.6 + i * 0.08,
                                  Padding(
                                    padding: EdgeInsets.symmetric(
                                      vertical: 6 * u,
                                    ),
                                    child: Row(
                                      children: [
                                        Container(
                                          width: 24 * u,
                                          height: 24 * u,
                                          decoration: BoxDecoration(
                                            color: BK.goldSoft.withValues(
                                              alpha: 0.16,
                                            ),
                                            shape: BoxShape.circle,
                                          ),
                                          child: Icon(
                                            highlights[i].$1,
                                            color: BK.goldSoft,
                                            size: 14 * u,
                                          ),
                                        ),
                                        SizedBox(width: 10 * u),
                                        Text(
                                          highlights[i].$2,
                                          style: TextStyle(
                                            color: dim,
                                            fontSize: 12 * u,
                                            fontWeight: FontWeight.w600,
                                          ),
                                        ),
                                        SizedBox(width: 10 * u),
                                        Expanded(
                                          child: Text(
                                            highlights[i].$3,
                                            textAlign: TextAlign.right,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(
                                              color: white,
                                              fontSize: 13 * u,
                                              fontWeight: FontWeight.w800,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  u,
                                ),
                              ],
                            ],
                          ),
                        ),
                      const Spacer(),
                      SizedBox(height: 12 * u),
                      _reveal(
                        0.8,
                        Row(
                          children: [
                            Expanded(
                              child: FittedBox(
                                fit: BoxFit.scaleDown,
                                alignment: Alignment.centerLeft,
                                child: Text(
                                  _s('tenant_slug').isNotEmpty
                                      ? '${_s('tenant_slug')}.bookinaja.com'
                                      : 'Terima kasih!',
                                  maxLines: 1,
                                  style: TextStyle(
                                    color: dim,
                                    fontSize: 11 * u,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            ),
                            SizedBox(width: 10 * u),
                            Container(
                              padding: EdgeInsets.symmetric(
                                horizontal: 8 * u,
                                vertical: 4 * u,
                              ),
                              decoration: BoxDecoration(
                                color: BK.card.withValues(alpha: 0.12),
                                borderRadius: BorderRadius.circular(BK.r20),
                              ),
                              child: Text(
                                '✦ Bookinaja',
                                style: TextStyle(
                                  color: white,
                                  fontSize: 10 * u,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ),
                          ],
                        ),
                        u,
                      ),
                    ],
                  ),
                );
              },
            ),
          ),
        );
      },
    );
  }
}

/// Latar kartu statis: gradasi + 3 orb cahaya + kilau tetap. Digambar sekali.
class _RecapBgPainter extends CustomPainter {
  final double u;
  _RecapBgPainter({required this.u});

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    canvas.drawRect(
      rect,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [BK.heroTop, BK.heroBottom],
        ).createShader(rect),
    );
    void orb(Offset c, double r, Color col) {
      canvas.drawCircle(
        c,
        r,
        Paint()
          ..shader = RadialGradient(
            colors: [col, col.withValues(alpha: 0)],
          ).createShader(Rect.fromCircle(center: c, radius: r)),
      );
    }

    orb(
      Offset(size.width * 0.88, size.height * 0.13),
      190 * u,
      BK.accentGradTop.withValues(alpha: 0.45),
    );
    orb(
      Offset(size.width * 0.1, size.height * 0.56),
      160 * u,
      BK.accent.withValues(alpha: 0.35),
    );
    orb(
      Offset(size.width * 0.78, size.height * 0.95),
      150 * u,
      BK.gold.withValues(alpha: 0.22),
    );

    final rnd = math.Random(7);
    for (int i = 0; i < 7; i++) {
      // Hanya di zona kosong kanan-atas (tak menimpa teks).
      final p = Offset(
        size.width * (0.6 + rnd.nextDouble() * 0.35),
        size.height * (0.12 + rnd.nextDouble() * 0.3),
      );
      final r = (2 + rnd.nextDouble() * 3) * u;
      final path = Path()
        ..moveTo(p.dx, p.dy - r * 2)
        ..quadraticBezierTo(p.dx, p.dy, p.dx + r * 2, p.dy)
        ..quadraticBezierTo(p.dx, p.dy, p.dx, p.dy + r * 2)
        ..quadraticBezierTo(p.dx, p.dy, p.dx - r * 2, p.dy)
        ..quadraticBezierTo(p.dx, p.dy, p.dx, p.dy - r * 2);
      canvas.drawPath(
        path,
        Paint()
          ..color = BK.card.withValues(alpha: 0.2 + rnd.nextDouble() * 0.4),
      );
    }
  }

  @override
  bool shouldRepaint(covariant _RecapBgPainter old) => old.u != u;
}

/// Konfeti ringan (18 keping) jatuh saat intro lalu menetap tipis di atas.
class _ConfettiPainter extends CustomPainter {
  final Animation<double> intro;
  final double u;
  _ConfettiPainter({required this.intro, required this.u})
    : super(repaint: intro);

  static const _colors = [
    BK.goldSoft,
    BK.accentGradTop,
    BK.live,
    BK.card,
    BK.pend,
  ];

  @override
  void paint(Canvas canvas, Size size) {
    final v = intro.value;
    final rnd = math.Random(11);
    final paint = Paint();
    for (int i = 0; i < 18; i++) {
      final x0 = rnd.nextDouble() * size.width;
      final delay = rnd.nextDouble() * 0.25;
      final restY = rnd.nextDouble() * size.height * 0.26;
      final t = ((v - delay) / 0.75).clamp(0.0, 1.0);
      final y = -20 * u + (restY + 20 * u) * Curves.easeOutCubic.transform(t);
      final x = x0 + math.sin((t * 3 + i) * math.pi) * 8 * u;
      paint.color = _colors[i % _colors.length].withValues(
        alpha: 0.85 * (1 - t),
      );
      canvas.save();
      canvas.translate(x, y);
      canvas.rotate((t * 3 + i) * math.pi / 3);
      canvas.drawRect(
        Rect.fromCenter(center: Offset.zero, width: 7 * u, height: 3.5 * u),
        paint,
      );
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(covariant _ConfettiPainter old) =>
      old.u != u || old.intro != intro;
}

/// Grafik mini aktivitas harian (booking + pesanan per tanggal); puncak = emas.
class _DailyBars extends StatelessWidget {
  final List<double> daily;
  final double grow;
  final double u;
  const _DailyBars({required this.daily, required this.grow, required this.u});

  @override
  Widget build(BuildContext context) {
    final maxV = daily.fold<double>(0, (m, e) => e > m ? e : m);
    final peak = daily.indexOf(maxV);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'AKTIVITAS HARIAN',
          style: TextStyle(
            color: BK.card.withValues(alpha: 0.6),
            fontSize: 9 * u,
            fontWeight: FontWeight.w800,
            letterSpacing: 1.2,
          ),
        ),
        SizedBox(height: 6 * u),
        SizedBox(
          height: 40 * u,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              for (int i = 0; i < daily.length; i++) ...[
                if (i > 0) SizedBox(width: 2 * u),
                Expanded(
                  child: Container(
                    height: maxV <= 0
                        ? 2 * u
                        : (3 * u + (37 * u) * (daily[i] / maxV) * grow),
                    decoration: BoxDecoration(
                      color: i == peak
                          ? BK.goldSoft
                          : BK.card.withValues(
                              alpha: daily[i] > 0 ? 0.45 : 0.12,
                            ),
                      borderRadius: BorderRadius.circular(2 * u),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }
}
