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
        // Hero: panel tonal lembut (bukan biru pekat + glow) → kalem, maskot
        // terkurung dengan ruang napas, bukan penuh-lebar yang ramai.
        Expanded(
          child: Stack(
            children: [
              Positioned.fill(
                child: Container(
                  margin: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                  decoration: BoxDecoration(
                    color: BK.accentSoft,
                    borderRadius: BorderRadius.circular(28),
                  ),
                ),
              ),
              // Lewati — pojok kanan atas, pil halus (tak shouty).
              Positioned(
                top: 14,
                right: 24,
                child: TextButton(
                  onPressed: widget.onDone,
                  style: TextButton.styleFrom(
                    foregroundColor: BK.ink3,
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  child: const Text('Lewati', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13.5)),
                ),
              ),
              // Maskot terkurung (maks ~78% lebar, ruang napas atas-bawah).
              Positioned.fill(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(44, 56, 44, 40),
                  child: Center(
                    child: Image.asset(s.asset, fit: BoxFit.contain),
                  ),
                ),
              ),
            ],
          ),
        ),
        // Teks — tipografi lebih halus (bobot 800, bukan 900 "berteriak").
        Padding(
          padding: const EdgeInsets.fromLTRB(32, 28, 32, 0),
          child: Column(
            children: [
              Text(
                s.title,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 23, fontWeight: FontWeight.w800, color: BK.ink, height: 1.22, letterSpacing: -0.3),
              ),
              const SizedBox(height: 10),
              Text(
                s.body,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 14, color: BK.ink3, height: 1.55),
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
