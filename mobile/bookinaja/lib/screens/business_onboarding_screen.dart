import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme.dart';

/// Slide perkenalan sekali-tampil untuk app khusus bisnis (pemasangan pertama,
/// sebelum landing bisnis). Menjelaskan 3 pilar: booking, kasir, laporan.
/// Gaya sama dengan layar masuk: header gradasi biru + panel putih melengkung.
class BusinessOnboardingScreen extends StatefulWidget {
  const BusinessOnboardingScreen({super.key, required this.onDone});
  final VoidCallback onDone;

  @override
  State<BusinessOnboardingScreen> createState() =>
      _BusinessOnboardingScreenState();
}

class _Slide {
  const _Slide({
    required this.icon,
    required this.tag,
    required this.title,
    required this.body,
    required this.chips,
    this.logo = false,
  });
  final bool logo;
  final IconData icon;
  final String tag;
  final String title;
  final String body;
  final List<(IconData, String)> chips;
}

class _BusinessOnboardingScreenState extends State<BusinessOnboardingScreen> {
  final _controller = PageController();
  int _page = 0;

  static const _slides = <_Slide>[
    _Slide(
      logo: true,
      icon: Icons.storefront_rounded,
      tag: 'BOOKINAJA',
      title: 'Booking & kasir\ndalam satu aplikasi',
      body:
          'Untuk bisnis sewa, jasa, kafe, resto, dan toko. Pakai salah satu atau keduanya, semua tercatat di satu tempat.',
      chips: [
        (Icons.event_available_rounded, 'Booking'),
        (Icons.point_of_sale_rounded, 'Kasir'),
        (Icons.insights_rounded, 'Laporan'),
      ],
    ),
    _Slide(
      icon: Icons.event_available_rounded,
      tag: 'BOOKING',
      title: 'Booking online 24 jam,\njadwal tanpa bentrok',
      body:
          'Pelanggan pesan sendiri lewat website bisnismu. Jadwal, DP, dan pengingat tercatat otomatis.',
      chips: [
        (Icons.schedule_rounded, 'Per jam sampai tahunan'),
        (Icons.payments_outlined, 'DP & pelunasan'),
      ],
    ),
    _Slide(
      icon: Icons.point_of_sale_rounded,
      tag: 'KASIR',
      title: 'Kasir cepat,\nstok terpantau',
      body:
          'Catat penjualan dari HP: tunai, QRIS, atau transfer. Struk tercetak, stok berkurang otomatis.',
      chips: [
        (Icons.receipt_long_rounded, 'Struk & printer Bluetooth'),
        (Icons.inventory_2_outlined, 'Menu & stok'),
      ],
    ),
    _Slide(
      icon: Icons.insights_rounded,
      tag: 'LAPORAN',
      title: 'Omzet & laporan\nlangsung jadi',
      body:
          'Pantau omzet harian, menu terlaris, dan pelanggan setia, kapan saja tanpa rekap manual.',
      chips: [
        (Icons.trending_up_rounded, 'Omzet harian'),
        (Icons.people_alt_outlined, 'Data pelanggan'),
      ],
    ),
  ];

  bool get _isLast => _page == _slides.length - 1;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _next() {
    if (_isLast) {
      widget.onDone();
      return;
    }
    _controller.nextPage(
      duration: const Duration(milliseconds: 320),
      curve: Curves.easeOutCubic,
    );
  }

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    final bottom = MediaQuery.paddingOf(context).bottom;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: BK.card,
        body: Column(
          children: [
            Expanded(
              child: PageView.builder(
                controller: _controller,
                onPageChanged: (i) => setState(() => _page = i),
                itemCount: _slides.length,
                itemBuilder: (_, i) => _slide(_slides[i], top),
              ),
            ),
            Padding(
              padding: EdgeInsets.fromLTRB(24, 8, 24, bottom + 20),
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      for (var i = 0; i < _slides.length; i++)
                        AnimatedContainer(
                          duration: const Duration(milliseconds: 240),
                          margin: const EdgeInsets.symmetric(horizontal: 4),
                          width: i == _page ? 24 : 8,
                          height: 8,
                          decoration: BoxDecoration(
                            color: i == _page ? BK.accent : BK.line,
                            borderRadius: BorderRadius.circular(4),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 22),
                  SizedBox(
                    width: double.infinity,
                    height: 54,
                    child: FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: BK.accent,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                        ),
                      ),
                      onPressed: _next,
                      child: Text(
                        _isLast ? 'Mulai sekarang' : 'Lanjut',
                        style: BKText.title.copyWith(color: Colors.white),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _slide(_Slide s, double top) {
    return Column(
      children: [
        Expanded(
          child: Container(
            width: double.infinity,
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [BK.accentDeep, BK.accent, BK.accentGradTop],
              ),
            ),
            child: Stack(
              children: [
                Positioned(
                  top: top + 6,
                  right: 12,
                  child: TextButton(
                    onPressed: widget.onDone,
                    style: TextButton.styleFrom(
                      foregroundColor: Colors.white.withValues(alpha: .9),
                    ),
                    child: const Text(
                      'Lewati',
                      style: TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
                Positioned.fill(
                  child: Padding(
                    padding: EdgeInsets.fromLTRB(24, top + 40, 24, 40),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Container(
                          width: 112,
                          height: 112,
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(32),
                            boxShadow: [
                              BoxShadow(
                                color: Colors.black.withValues(alpha: .18),
                                blurRadius: 30,
                                offset: const Offset(0, 14),
                              ),
                            ],
                          ),
                          clipBehavior: Clip.antiAlias,
                          child: s.logo
                              ? Transform.scale(
                                  scale: 1.45,
                                  child: Image.asset(
                                    'assets/branding/splash_mark.png',
                                    fit: BoxFit.cover,
                                  ),
                                )
                              : Icon(s.icon, size: 54, color: BK.accent),
                        ),
                        const SizedBox(height: 26),
                        Wrap(
                          alignment: WrapAlignment.center,
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            for (final c in s.chips) _chip(c.$1, c.$2),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        Transform.translate(
          offset: const Offset(0, -28),
          child: Container(
            width: double.infinity,
            decoration: const BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.vertical(top: Radius.circular(30)),
            ),
            padding: const EdgeInsets.fromLTRB(28, 30, 28, 0),
            child: Column(
              children: [
                Text(
                  s.tag,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1.6,
                    color: BK.accent,
                  ),
                ),
                const SizedBox(height: 10),
                Text(
                  s.title,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 24,
                    fontWeight: FontWeight.w900,
                    color: BK.ink,
                    height: 1.2,
                    letterSpacing: -.3,
                  ),
                ),
                const SizedBox(height: 10),
                Text(
                  s.body,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 14.5,
                    color: BK.ink3,
                    height: 1.5,
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _chip(IconData icon, String label) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: .16),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: Colors.white.withValues(alpha: .28)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 16, color: Colors.white),
          const SizedBox(width: 6),
          Text(
            label,
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: Colors.white,
            ),
          ),
        ],
      ),
    );
  }
}
