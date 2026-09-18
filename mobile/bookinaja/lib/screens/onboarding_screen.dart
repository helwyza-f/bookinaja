import 'package:flutter/material.dart';

import '../theme.dart';

/// Slide intro sekali-tampil untuk pemasangan pertama, sebelum LandingScreen.
/// Menjelaskan nilai app dalam beberapa layar; selesai/lewati → [onDone] yang
/// menandai flag "sudah lihat intro" lalu mengalihkan ke landing.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key, required this.onDone});
  final VoidCallback onDone;

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingSlide {
  final String asset;
  final String title;
  final String body;
  const _OnboardingSlide({required this.asset, required this.title, required this.body});
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  final _controller = PageController();
  int _page = 0;

  // Dua slide, fokus OUTCOME (bukan daftar fitur). Pitch bisnis TIDAK di sini —
  // ada link "Punya bisnis?" di Landing. Onboarding consumer harus 1 fokus.
  static const _slides = <_OnboardingSlide>[
    _OnboardingSlide(
      asset: 'assets/mascot/onboard_discover.webp',
      title: 'Temukan & pesan\ntanpa antre',
      body: 'Scan QR di meja atau buka link tempatnya — pilih menu / slot, bayar, beres. Tanpa antre, tanpa ribet.',
    ),
    _OnboardingSlide(
      asset: 'assets/mascot/onboard_book.webp',
      title: 'Semua langgananmu,\nsatu tempat',
      body: 'Bukti pesanan, riwayat, dan tempat favoritmu tersimpan rapi — tinggal pesan lagi sekali ketuk.',
    ),
  ];

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  bool get _isLast => _page == _slides.length - 1;

  void _next() {
    if (_isLast) {
      widget.onDone();
      return;
    }
    _controller.nextPage(duration: const Duration(milliseconds: 320), curve: Curves.easeOutCubic);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            Expanded(
              child: PageView.builder(
                controller: _controller,
                onPageChanged: (i) => setState(() => _page = i),
                itemCount: _slides.length,
                itemBuilder: (_, i) => _slide(_slides[i]),
              ),
            ),
            _footer(),
          ],
        ),
      ),
    );
  }

  Widget _slide(_OnboardingSlide s) {
    return Column(
      children: [
        // Hero: panel gradient penuh-lebar dengan glow + ilustrasi melayang.
        Expanded(
          child: Stack(
            children: [
              Positioned.fill(
                child: Container(
                  decoration: const BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: BK.accentGradient,
                    ),
                    borderRadius: BorderRadius.vertical(bottom: Radius.circular(40)),
                  ),
                ),
              ),
              // Glow lembut di belakang mascot.
              Positioned.fill(
                child: Center(
                  child: Container(
                    width: 300,
                    height: 300,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: Colors.white.withValues(alpha: 0.16),
                    ),
                  ),
                ),
              ),
              // Lewati — pojok kanan atas di atas hero.
              Positioned(
                top: 6,
                right: 8,
                child: TextButton(
                  onPressed: widget.onDone,
                  style: TextButton.styleFrom(foregroundColor: Colors.white.withValues(alpha: 0.92)),
                  child: const Text('Lewati', style: TextStyle(fontWeight: FontWeight.w800)),
                ),
              ),
              Positioned.fill(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(24, 40, 24, 16),
                  child: Center(
                    child: Image.asset(s.asset, fit: BoxFit.contain),
                  ),
                ),
              ),
            ],
          ),
        ),
        // Teks.
        Padding(
          padding: const EdgeInsets.fromLTRB(28, 26, 28, 0),
          child: Column(
            children: [
              Text(
                s.title,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 25, fontWeight: FontWeight.w900, color: BK.ink, height: 1.18, letterSpacing: -0.4),
              ),
              const SizedBox(height: 12),
              Text(
                s.body,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 14.5, color: BK.ink2, height: 1.5),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _footer() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Column(
            children: [
              // Indikator halaman.
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  for (int i = 0; i < _slides.length; i++)
                    AnimatedContainer(
                      duration: const Duration(milliseconds: 240),
                      margin: const EdgeInsets.symmetric(horizontal: 4),
                      width: i == _page ? 24 : 8,
                      height: 8,
                      decoration: BoxDecoration(
                        color: i == _page ? BK.accent : BK.line,
                        borderRadius: BorderRadius.circular(BK.r4),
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
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r16)),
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
      ),
    );
  }
}
