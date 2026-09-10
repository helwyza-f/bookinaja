import 'package:flutter/material.dart';

import '../theme.dart';
import '../ui/mascot.dart';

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
  final MascotPose pose;
  final String title;
  final String body;
  const _OnboardingSlide({required this.pose, required this.title, required this.body});
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  final _controller = PageController();
  int _page = 0;

  // Dua slide, fokus OUTCOME (bukan daftar fitur). Pitch bisnis TIDAK di sini —
  // ada link "Punya bisnis?" di Landing. Onboarding consumer harus 1 fokus.
  static const _slides = <_OnboardingSlide>[
    _OnboardingSlide(
      pose: MascotPose.working,
      title: 'Pesan tanpa antre',
      body: 'Scan QR di meja atau buka link tempatnya — pilih menu / slot, bayar, beres. Tanpa antre, tanpa ribet.',
    ),
    _OnboardingSlide(
      pose: MascotPose.happy,
      title: 'Semua langgananmu, satu tempat',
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
    _controller.nextPage(duration: const Duration(milliseconds: 280), curve: Curves.easeOut);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      body: SafeArea(
        child: Column(
          children: [
            // Lewati — pojok kanan atas.
            Align(
              alignment: Alignment.centerRight,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(0, 8, 8, 0),
                child: TextButton(
                  onPressed: widget.onDone,
                  style: TextButton.styleFrom(foregroundColor: BK.ink3),
                  child: const Text('Lewati', style: TextStyle(fontWeight: FontWeight.w700)),
                ),
              ),
            ),
            Expanded(
              child: PageView.builder(
                controller: _controller,
                onPageChanged: (i) => setState(() => _page = i),
                itemCount: _slides.length,
                itemBuilder: (_, i) {
                  final s = _slides[i];
                  return Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 32),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Container(
                          padding: const EdgeInsets.all(28),
                          decoration: BoxDecoration(
                            color: BK.accentSoft,
                            shape: BoxShape.circle,
                          ),
                          child: Mascot(pose: s.pose, size: 148),
                        ),
                        const SizedBox(height: 40),
                        Text(
                          s.title,
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: BK.ink, height: 1.2),
                        ),
                        const SizedBox(height: 14),
                        Text(
                          s.body,
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontSize: 14.5, color: BK.ink2, height: 1.5),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
            // Indikator halaman.
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                for (int i = 0; i < _slides.length; i++)
                  AnimatedContainer(
                    duration: const Duration(milliseconds: 240),
                    margin: const EdgeInsets.symmetric(horizontal: 4),
                    width: i == _page ? 22 : 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: i == _page ? BK.accent : BK.line,
                      borderRadius: BorderRadius.circular(BK.r4),
                    ),
                  ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 28, 24, 20),
              // Di tablet/lebar, tombol tak melar penuh — dibatasi & ter-center.
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 420),
                  child: SizedBox(
                    width: double.infinity,
                    height: 52,
                    child: FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: BK.accent,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r16)),
                      ),
                      onPressed: _next,
                      child: Text(
                        _isLast ? 'Mulai' : 'Lanjut',
                        style: BKText.title.copyWith(color: Colors.white),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
