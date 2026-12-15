import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme.dart';
import '../ui/responsive.dart';

/// Slide perkenalan sekali-tampil untuk app khusus bisnis (pemasangan pertama,
/// sebelum landing bisnis). Ilustrasi = potongan UI Bookinaja dengan data
/// contoh (jadwal, struk, omzet), dibangun sebagai widget agar tajam & ringan.
class BusinessOnboardingScreen extends StatefulWidget {
  const BusinessOnboardingScreen({super.key, required this.onDone});
  final VoidCallback onDone;

  @override
  State<BusinessOnboardingScreen> createState() =>
      _BusinessOnboardingScreenState();
}

const _blue = BK.accent;
const _ink = BK.ink;
const _muted = BK.ink3;
const _body = Color(
  0xFF6B7486,
); // design-ok: teks ilustrasi onboarding, di antara ink2 & ink3
const _green = BK.live;
const _greenSoft = BK.liveSoft;
const _greenInk = Color(
  0xFF0F7A52,
); // design-ok: teks di atas liveSoft (kontras)
const _amber = BK.pend;
const _line = BK.line;

class _Slide {
  const _Slide(this.lead, this.accent, this.tail, this.body, this.art);
  final String lead, accent, tail, body;
  final Widget art;
}

class _BusinessOnboardingScreenState extends State<BusinessOnboardingScreen> {
  final _controller = PageController();
  int _page = 0;

  static const _slides = <_Slide>[
    _Slide(
      'Selamat datang di\n',
      'Bookinaja',
      '',
      'Booking dan kasir bisnismu, dalam satu aplikasi.',
      _WelcomeArt(),
    ),
    _Slide(
      'Booking ',
      'tanpa bentrok',
      '',
      'Pelanggan pesan sendiri 24 jam, dari per jam sampai tahunan. DP tercatat otomatis.',
      _BookingArt(),
    ),
    _Slide(
      'Kasir ',
      'cepat',
      ',\nstok terpantau',
      'Tunai, QRIS, atau transfer. Struk tercetak, stok berkurang otomatis.',
      _KasirArt(),
    ),
    _Slide(
      'Omzet & laporan\n',
      'langsung jadi',
      '',
      'Pantau omzet, menu terlaris, dan pelanggan setia tanpa rekap manual.',
      _ReportArt(),
    ),
  ];

  bool get _isLast => _page == _slides.length - 1;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _next() {
    if (_isLast) return widget.onDone();
    _controller.nextPage(
      duration: const Duration(milliseconds: 320),
      curve: Curves.easeOutCubic,
    );
  }

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark,
      child: Scaffold(
        backgroundColor: Colors.white,
        // Tablet/landscape: kolom onboarding dibatasi selebar pill nav & di-center
        // supaya judul, ilustrasi & tombol Lanjut tak melar selebar layar.
        body: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: kPillMaxWidth),
              child: Column(
                children: [
                  Align(
                    alignment: Alignment.centerRight,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(0, 4, 12, 0),
                      child: AnimatedOpacity(
                        opacity: _isLast ? 0 : 1,
                        duration: const Duration(milliseconds: 200),
                        child: TextButton(
                          onPressed: _isLast ? null : widget.onDone,
                          style: TextButton.styleFrom(foregroundColor: _muted),
                          child: const Text(
                            'Lewati',
                            style: TextStyle(fontWeight: FontWeight.w600),
                          ),
                        ),
                      ),
                    ),
                  ),
                  Expanded(
                    child: PageView.builder(
                      controller: _controller,
                      onPageChanged: (i) => setState(() => _page = i),
                      itemCount: _slides.length,
                      itemBuilder: (_, i) => _slide(_slides[i]),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(24, 4, 24, 16),
                    child: Column(
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            for (var i = 0; i < _slides.length; i++)
                              AnimatedContainer(
                                duration: const Duration(milliseconds: 240),
                                margin: const EdgeInsets.symmetric(
                                  horizontal: 3,
                                ),
                                width: i == _page ? 22 : 7,
                                height: 7,
                                decoration: BoxDecoration(
                                  color: i == _page ? _blue : BK.line,
                                  borderRadius: BorderRadius.circular(4),
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 20),
                        SizedBox(
                          width: double.infinity,
                          height: 56,
                          child: FilledButton(
                            style: FilledButton.styleFrom(
                              backgroundColor: _blue,
                              shape: const StadiumBorder(),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 24,
                              ),
                            ),
                            onPressed: _next,
                            child: Row(
                              children: [
                                Text(
                                  _isLast ? 'Mulai sekarang' : 'Lanjut',
                                  style: const TextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.w700,
                                    color: Colors.white,
                                  ),
                                ),
                                const Spacer(),
                                const Icon(
                                  Icons.arrow_forward_rounded,
                                  color: Colors.white,
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _slide(_Slide s) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 28),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SizedBox(height: 8),
          Text.rich(
            TextSpan(
              children: [
                TextSpan(text: s.lead),
                TextSpan(
                  text: s.accent,
                  style: const TextStyle(color: _blue),
                ),
                TextSpan(text: s.tail),
              ],
            ),
            style: const TextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w800,
              color: _ink,
              height: 1.18,
              letterSpacing: -.6,
            ),
          ),
          const SizedBox(height: 12),
          Text(
            s.body,
            style: const TextStyle(fontSize: 15, color: _body, height: 1.5),
          ),
          Expanded(
            child: Center(child: AspectRatio(aspectRatio: 1, child: s.art)),
          ),
        ],
      ),
    );
  }
}

// ---------- Bahan ilustrasi ----------

/// Panggung: glow biru lembut + kanvas 300×300 yang diskalakan ke ruang yang ada.
class _Stage extends StatelessWidget {
  const _Stage({required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return FittedBox(
      child: SizedBox(
        width: 300,
        height: 300,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            Positioned.fill(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: RadialGradient(
                    colors: [BK.accentSoft, BK.accentSoft.withValues(alpha: 0)],
                  ),
                ),
              ),
            ),
            ...children,
          ],
        ),
      ),
    );
  }
}

class _Card extends StatelessWidget {
  const _Card({
    required this.child,
    this.padding = const EdgeInsets.all(12),
    this.radius = 16,
  });
  final Widget child;
  final EdgeInsets padding;
  final double radius;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: padding,
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(radius),
        boxShadow: [
          BoxShadow(
            color: BK.accentDeep.withValues(alpha: .13),
            blurRadius: 26,
            offset: const Offset(0, 10),
          ),
          BoxShadow(
            color: BK.accentDeep.withValues(alpha: .07),
            blurRadius: 2,
            offset: const Offset(0, 1),
          ),
        ],
      ),
      child: child,
    );
  }
}

class _Ic extends StatelessWidget {
  const _Ic(this.icon, this.color);
  final IconData icon;
  final Color color;
  @override
  Widget build(BuildContext context) => Container(
    width: 30,
    height: 30,
    decoration: BoxDecoration(
      color: color,
      borderRadius: BorderRadius.circular(9),
    ),
    child: Icon(icon, size: 17, color: Colors.white),
  );
}

class _Pill extends StatelessWidget {
  const _Pill(this.text, this.bg, this.fg);
  final String text;
  final Color bg, fg;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
    decoration: BoxDecoration(
      color: bg,
      borderRadius: BorderRadius.circular(99),
    ),
    child: Text(
      text,
      style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: fg),
    ),
  );
}

const _k = TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: _ink);
const _m = TextStyle(fontSize: 11.5, color: _muted);

Widget _notif(IconData icon, Color c, String title, String sub) => _Card(
  padding: const EdgeInsets.fromLTRB(10, 10, 14, 10),
  child: Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      _Ic(icon, c),
      const SizedBox(width: 9),
      Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(title, style: _k),
          Text(sub, style: _m),
        ],
      ),
    ],
  ),
);

class _WelcomeArt extends StatelessWidget {
  const _WelcomeArt();
  @override
  Widget build(BuildContext context) {
    return _Stage(
      children: [
        Positioned(
          left: 98,
          top: 100,
          child: _Card(
            padding: EdgeInsets.zero,
            radius: 30,
            child: SizedBox(
              width: 104,
              height: 104,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(30),
                child: Transform.scale(
                  scale: 1.45,
                  child: Image.asset(
                    'assets/branding/splash_mark.png',
                    fit: BoxFit.cover,
                  ),
                ),
              ),
            ),
          ),
        ),
        Positioned(
          left: 0,
          top: 22,
          child: _notif(
            Icons.event_available_rounded,
            _blue,
            'Booking baru',
            'Studio 1A · 14:00',
          ),
        ),
        const Positioned(
          right: 0,
          top: 50,
          child: _Card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Omzet hari ini', style: _m),
                SizedBox(height: 2),
                Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(text: 'Rp 1,2 jt  ', style: _k),
                      TextSpan(
                        text: '↑18%',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: _green,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        const Positioned(
          left: 8,
          bottom: 34,
          child: _Card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Struk #0142', style: _m),
                SizedBox(height: 2),
                Text('Rp 45.000', style: _k),
                SizedBox(height: 5),
                _Pill('Lunas', _greenSoft, _greenInk),
              ],
            ),
          ),
        ),
        Positioned(
          right: 4,
          bottom: 30,
          child: _notif(
            Icons.payments_rounded,
            _amber,
            'DP masuk',
            'Rp 140.000',
          ),
        ),
      ],
    );
  }
}

class _BookingArt extends StatelessWidget {
  const _BookingArt();

  Widget _row(String time, String title, String sub, Color c, Color bg) =>
      Padding(
        padding: const EdgeInsets.only(top: 8),
        child: Row(
          children: [
            SizedBox(width: 40, child: Text(time, style: _m)),
            Expanded(
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 8,
                ),
                decoration: BoxDecoration(
                  color: bg,
                  borderRadius: BorderRadius.circular(8),
                  border: Border(left: BorderSide(color: c, width: 3.5)),
                ),
                child: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(text: title, style: _k),
                      TextSpan(text: '  ·  $sub', style: _m),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      );

  @override
  Widget build(BuildContext context) {
    return _Stage(
      children: [
        Positioned(
          left: 12,
          right: 12,
          top: 26,
          child: _Card(
            padding: const EdgeInsets.all(14),
            child: Column(
              children: [
                const Row(
                  children: [
                    Icon(Icons.calendar_month_rounded, size: 18, color: _blue),
                    SizedBox(width: 6),
                    Text('Sab, 14 Des', style: _k),
                    Spacer(),
                    Text('3 booking', style: _m),
                  ],
                ),
                const SizedBox(height: 4),
                _row('13.00', 'Studio 1A', 'Budi', _blue, BK.accentSoft),
                _row('15.00', 'Lapangan 2', 'Rina', _amber, BK.pendSoft),
                _row('17.00', '1 Bedroom', '1 bulan', _green, _greenSoft),
              ],
            ),
          ),
        ),
        Positioned(
          right: 0,
          bottom: 26,
          child: _notif(
            Icons.check_rounded,
            _green,
            'DP diterima',
            'Rp 140.000 · Rina',
          ),
        ),
      ],
    );
  }
}

class _KasirArt extends StatelessWidget {
  const _KasirArt();

  Widget _item(String name, String qty, String price) => Padding(
    padding: const EdgeInsets.only(bottom: 7),
    child: Row(
      children: [
        Text(name, style: const TextStyle(fontSize: 13, color: _ink)),
        Text('  ×$qty', style: _m),
        const Spacer(),
        Text(price, style: _k),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    return _Stage(
      children: [
        Positioned(
          left: 16,
          right: 16,
          top: 22,
          child: _Card(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _item('Kopi Susu Aren', '2', '36.000'),
                _item('Croissant', '1', '22.000'),
                Container(
                  height: 1,
                  margin: const EdgeInsets.symmetric(vertical: 6),
                  color: _line,
                ),
                const Row(
                  children: [
                    Text('Total', style: _k),
                    Spacer(),
                    Text(
                      'Rp 58.000',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: _blue,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                const Row(
                  children: [
                    _Pill('Tunai', BK.card2, _body),
                    SizedBox(width: 6),
                    _Pill('QRIS', _blue, Colors.white),
                    SizedBox(width: 6),
                    _Pill('Transfer', BK.card2, _body),
                  ],
                ),
              ],
            ),
          ),
        ),
        Positioned(
          left: 0,
          bottom: 30,
          child: _notif(
            Icons.inventory_2_rounded,
            _amber,
            'Stok menipis',
            'Croissant tinggal 4',
          ),
        ),
      ],
    );
  }
}

class _ReportArt extends StatelessWidget {
  const _ReportArt();
  @override
  Widget build(BuildContext context) {
    const bars = [.40, .55, .48, .66, .72, 1.0, .84];
    const days = ['Sn', 'Sl', 'Rb', 'Km', 'Jm', 'Sb', 'Mg'];
    return _Stage(
      children: [
        Positioned(
          left: 14,
          right: 14,
          top: 22,
          child: _Card(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Omzet minggu ini', style: _m),
                const SizedBox(height: 2),
                const Row(
                  children: [
                    Text(
                      'Rp 8,4 jt',
                      style: TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w800,
                        color: _ink,
                      ),
                    ),
                    Spacer(),
                    _Pill('↑ 18%', _greenSoft, _greenInk),
                  ],
                ),
                const SizedBox(height: 12),
                SizedBox(
                  height: 80,
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      for (var i = 0; i < bars.length; i++) ...[
                        if (i > 0) const SizedBox(width: 7),
                        Expanded(
                          child: FractionallySizedBox(
                            heightFactor: bars[i],
                            child: DecoratedBox(
                              decoration: BoxDecoration(
                                color: i == 5 ? _blue : BK.accentSoft,
                                borderRadius: BorderRadius.circular(5),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 5),
                Row(
                  children: [
                    for (var i = 0; i < days.length; i++) ...[
                      if (i > 0) const SizedBox(width: 7),
                      Expanded(
                        child: Text(
                          days[i],
                          textAlign: TextAlign.center,
                          style: _m,
                        ),
                      ),
                    ],
                  ],
                ),
              ],
            ),
          ),
        ),
        const Positioned(
          right: 0,
          bottom: 18,
          child: _Card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Terlaris', style: _m),
                SizedBox(height: 2),
                Text('1. Kopi Susu Aren', style: _k),
                Text('142 terjual', style: _m),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
