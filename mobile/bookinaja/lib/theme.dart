import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'ui/mascot.dart';
import 'utils/biz_time.dart';

/// Bookinaja design tokens - sinyal, bukan dekorasi.
class BK {
  static const accent = Color(0xFF2F6BFF);
  static const accentSoft = Color(0xFFE7EFFF);
  static const live = Color(0xFF12B76A);
  static const liveSoft = Color(0xFFE2F6EC);
  static const pend = Color(0xFFF5A524);
  static const pendSoft = Color(0xFFFDF1DC);
  static const crit = Color(0xFFF04438);
  static const critSoft = Color(0xFFFDE5E3);

  // Model "Makan" (F&B self-order). Dulu oranye hangat; kini disatukan ke biru
  // brand Bookinaja agar seluruh app konsisten (tak ada lagi state oranye).
  // Nama token dipertahankan supaya call-site tetap terbaca & mudah dibalik bila
  // kelak butuh hue Makan tersendiri.
  static const makan = accent;
  static const makanSoft = accentSoft;

  // Gradient aksen - hero/kartu aksi. Pakai `accentGradient` langsung agar
  // arah & warna seragam (dulu tersebar sbg literal [accent, 0xFF7AA2FF]).
  static const accentGradTop = Color(0xFF7AA2FF); // ujung terang
  static const accentDeep = Color(0xFF1C47C9); // ujung gelap / pressed
  static const List<Color> accentGradient = [accent, accentGradTop];
  // Shadow biru di bawah elemen aksen (tombol utama, hero).
  static const shadowAccent = Color(0x332F6BFF);

  // Loyalty / poin reward - emas. Terpisah dari status; khusus tier & poin.
  static const gold = Color(0xFFB8860B);
  static const goldSoft = Color(0xFFFBE2B0);

  // Friction - oranye-merah "perlu perhatian tapi bukan error" (mis. langkah
  // onboarding tertunda). Beda dari `crit` (gagal) & `pend` (menunggu).
  static const friction = Color(0xFFEA6D24);

  // Hero omzet (dashboard) & detail_kit - biru brand DALAM (premium), bukan hitam:
  // ujung atas accentDeep (#1C47C9) → bawah navy pekat (#12224A). Teks putih tetap
  // kontras, angka omzet menonjol, dan surface jelas terbaca sbg brand biru.
  static const heroTop = Color(0xFF1C47C9);
  static const heroBottom = Color(0xFF12224A);
  static const List<Color> heroGradient = [heroTop, heroBottom];
  static const shadowHero = Color(0x520D1526); // bayangan tinta ~32%

  // Overlay di atas foto/warna.
  //   scrim*     = gradasi hitam (teks putih di atas gambar, backdrop sheet).
  //   onImage*   = putih (teks/glass di atas gambar atau warna pekat).
  static const scrim = Color(0x33000000);
  static const scrimStrong = Color(0xAA000000);
  static const onImage = Color(0xEAFFFFFF);
  static const onImageSoft = Color(0x33FFFFFF);

  static const bg = Color(0xFFEEF1F6);
  static const card = Color(0xFFFFFFFF);
  static const card2 = Color(0xFFF3F5F9);
  static const line = Color(0xFFE2E6EE);
  static const ink = Color(0xFF0D1526);
  static const ink2 = Color(0xFF475069);
  static const ink3 = Color(0xFF8A93A8);

  static const radius = 18.0;

  // --- Skala spacing (kelipatan 4) - pakai untuk padding/gap konsisten. ---
  static const double s1 = 4;
  static const double s2 = 8;
  static const double s3 = 12;
  static const double s4 = 16;
  static const double s5 = 24;
  static const double s6 = 32;

  // --- Skala radius kanonik (radius=18 tetap default kartu). Nilai off-scale
  //     (9/11/13/15/17) sebaiknya dibulatkan ke rung terdekat saat disentuh. ---
  // Micro-radius - garis/progress/indikator mungil (serap 1..7).
  static const double r2 = 2;
  static const double r4 = 4;
  static const double r6 = 6;
  static const double r8 = 8; // chip mungil, badge
  static const double r10 = 10;
  static const double rSm = 12; // chip, thumbnail (serap 11/13)
  static const double r14 = 14;
  static const double r16 = 16;
  // radius = 18 → kartu default (didefinisikan di atas)
  static const double r20 = 20;
  static const double r22 = 22;
  static const double rLg = 24; // sheet, kartu besar
  static const double rPill = 999;

  // --- Elevasi berjenjang (shadow halus, senada nav lama). ---
  static const List<BoxShadow> elev1 = [
    BoxShadow(color: Color(0x0A0D1526), blurRadius: 10, offset: Offset(0, 2)),
  ];
  static const List<BoxShadow> elev2 = [
    BoxShadow(color: Color(0x140D1526), blurRadius: 18, offset: Offset(0, 6)),
  ];
  static const List<BoxShadow> elev3 = [
    BoxShadow(color: Color(0x1F0D1526), blurRadius: 28, offset: Offset(0, 12)),
  ];

  static ThemeData theme() {
    // Inter (di-bundle di assets/fonts, deklarasi di pubspec) sebagai font
    // tunggal app. Dipasang app-wide (ThemeData.fontFamily) supaya SEMUA teks -
    // termasuk gaya BKText yang const tanpa fontFamily - mewarisi Inter.
    const fam = 'Inter';
    final base = ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      fontFamily: fam,
    );
    return base.copyWith(
      scaffoldBackgroundColor: bg,
      colorScheme: base.colorScheme.copyWith(
        primary: accent,
        onPrimary: Colors.white, // eksplisit: teks/ikon di tombol aksi biru → putih
        surface: card,
        error: crit,
        onError: Colors.white, // teks di tombol destruktif merah → putih
      ),
      textTheme: base.textTheme.apply(
        bodyColor: ink,
        displayColor: ink,
        fontFamily: fam,
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: Colors.white,
        indicatorColor: accentSoft,
        labelTextStyle: WidgetStateProperty.all(
          const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
        ),
      ),
      // AppBar konsisten app-wide: FLAT & menyatu bg, tanpa tint M3 saat konten
      // scroll di bawahnya (default M3 memberi surfaceTint keunguan → bikin
      // sebagian layar app bar-nya "tiba-tiba berwarna" saat scroll, sebagian
      // tidak). Menyeragamkan 58+ layar yang belum override manual.
      appBarTheme: const AppBarTheme(
        backgroundColor: bg,
        foregroundColor: ink,
        surfaceTintColor: Colors.transparent,
        scrolledUnderElevation: 0,
        elevation: 0,
        // Tanpa statusBarColor: default AppBar memanggil setStatusBarColor
        // (usang di Android 15). Edge-to-edge → bar sudah transparan.
        systemOverlayStyle: SystemUiOverlayStyle(
          statusBarIconBrightness: Brightness.dark,
          statusBarBrightness: Brightness.light,
          systemNavigationBarIconBrightness: Brightness.dark,
        ),
      ),
    );
  }
}

/// Skala tipografi kanonik - pakai di layar baru/tersentuh agar konsisten.
/// Warna default mengacu token ink/ink2/ink3 yang sudah ada.
class BKText {
  BKText._();
  static const h1 = TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: BK.ink, height: 1.15);
  static const h2 = TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: BK.ink, height: 1.2);
  static const h3 = TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: BK.ink, height: 1.25);
  static const body = TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500, color: BK.ink2, height: 1.4);
  static const bodyStrong = TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700, color: BK.ink, height: 1.4);
  static const caption = TextStyle(fontSize: 12, fontWeight: FontWeight.w500, color: BK.ink3, height: 1.35);
  static const label = TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 1, color: BK.ink3);

  // --- Skala diperluas (wave2) - menutup ukuran nyata di app. Ukuran
  //     DIPERTAHANKAN persis (tanpa pembulatan) agar migrasi tak mengubah
  //     tampilan. Berat & warna di bawah = default paling umum untuk ukuran itu;
  //     bila situs beda, override via `.copyWith(fontWeight:/color:/...)`.
  static const title = TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: BK.ink, height: 1.2);
  static const titleSm = TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: BK.ink, height: 1.25);
  static const bodyLg = TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: BK.ink, height: 1.35);
  static const bodyMd = TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: BK.ink, height: 1.3);
  static const bodySm = TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: BK.ink2, height: 1.3);
  static const hint = TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: BK.ink3, height: 1.35);
  static const small = TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: BK.ink, height: 1.3);
  static const micro = TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: BK.ink3, height: 1.2);

  // --- Varian berat-normal (w400) - teks isi non-tebal (paragraf, meta, hint).
  //     Ukuran dipertahankan persis; warna default netral (override bila beda).
  static const bodyLgN = TextStyle(fontSize: 14, fontWeight: FontWeight.w400, color: BK.ink2, height: 1.4);
  static const bodyN = TextStyle(fontSize: 13.5, fontWeight: FontWeight.w400, color: BK.ink2, height: 1.4);
  static const bodyMdN = TextStyle(fontSize: 13, fontWeight: FontWeight.w400, color: BK.ink2, height: 1.4);
  static const bodySmN = TextStyle(fontSize: 12.5, fontWeight: FontWeight.w400, color: BK.ink3, height: 1.35);
  static const captionN = TextStyle(fontSize: 12, fontWeight: FontWeight.w400, color: BK.ink3, height: 1.35);
  static const hintN = TextStyle(fontSize: 11.5, fontWeight: FontWeight.w400, color: BK.ink3, height: 1.35);
  static const smallN = TextStyle(fontSize: 11, fontWeight: FontWeight.w400, color: BK.ink3, height: 1.3);

  // --- Off-scale legacy (ukuran non-kanonik yg terlanjur dipakai). Semua
  //     heading tebal. Dipertahankan persis; pertimbangkan bulatkan saat revamp.
  static const t20 = TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: BK.ink, height: 1.15);
  static const t17 = TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: BK.ink, height: 1.2);
  static const t145 = TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: BK.ink, height: 1.25);
}

/// Format angka jadi "1.234.000".
String rupiah(int v) {
  final s = v.abs().toString();
  final buf = StringBuffer(v < 0 ? '-' : '');
  for (int i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) buf.write('.');
    buf.write(s[i]);
  }
  return buf.toString();
}

/// Label tanggal ringkas & manusiawi: Hari ini / Besok / Kemarin / "Sen, 25 Agu".
/// Dipakai kartu customer & admin biar konsisten (bukan dd/mm/yyyy mentah).
String bkDateShort(DateTime? d) {
  if (d == null) return '-';
  final now = bizNow();
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(d.year, d.month, d.day);
  final diff = day.difference(today).inDays;
  if (diff == 0) return 'Hari ini';
  if (diff == 1) return 'Besok';
  if (diff == -1) return 'Kemarin';
  const dow = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return '${dow[d.weekday - 1]}, ${d.day} ${mon[d.month - 1]}';
}

/// Status pill kecil - bentuk + warna (aman untuk aksesibilitas).
class Pill extends StatelessWidget {
  final String label;
  final Color fg;
  final Color bg;
  final bool live;
  const Pill(this.label, {super.key, required this.fg, required this.bg, this.live = false});

  factory Pill.live(String l) => Pill(l, fg: BK.live, bg: BK.liveSoft, live: true);
  factory Pill.pend(String l) => Pill(l, fg: BK.pend, bg: BK.pendSoft);
  factory Pill.crit(String l) => Pill(l, fg: BK.crit, bg: BK.critSoft);
  factory Pill.acc(String l) => Pill(l, fg: BK.accent, bg: BK.accentSoft);
  factory Pill.mut(String l) => Pill(l, fg: BK.ink3, bg: BK.card2);

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(20)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (live) ...[
          Container(width: 7, height: 7, decoration: BoxDecoration(color: fg, shape: BoxShape.circle)),
          const SizedBox(width: 5),
        ],
        Text(label, style: TextStyle(color: fg, fontSize: 11, fontWeight: FontWeight.w700)),
      ]),
    );
  }
}

/// Peran warna komponen (button & card). Satu sumbu makna lintas komponen.
enum BKTone { primary, neutral, danger, success, makan }

/// Kartu standar + varian. Semua radius/warna/elevasi dari token BK.
/// Konstruktor default `BKCard(color:, border:)` tetap kompatibel mundur.
class BKCard extends StatelessWidget {
  final Widget child;
  final EdgeInsets padding;
  final Color _bg;
  final Color? _borderCol; // null → tanpa border
  final double _borderWidth;
  final List<BoxShadow>? _shadow;
  final double _radius;

  const BKCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(14),
    Color? color,
    Color? border,
  })  : _bg = color ?? BK.card,
        _borderCol = border ?? BK.line,
        _borderWidth = 1,
        _shadow = null,
        _radius = BK.radius;

  /// Bg `card2`, tanpa border - untuk blok bersarang di dalam kartu lain.
  const BKCard.inset({super.key, required this.child, this.padding = const EdgeInsets.all(14)})
      : _bg = BK.card2,
        _borderCol = null,
        _borderWidth = 1,
        _shadow = null,
        _radius = BK.radius;

  /// Putih + shadow `elev2`, tanpa border - untuk sheet / item mengambang.
  const BKCard.elevated({super.key, required this.child, this.padding = const EdgeInsets.all(14)})
      : _bg = BK.card,
        _borderCol = null,
        _borderWidth = 1,
        _shadow = BK.elev2,
        _radius = BK.radius;

  /// Border ber-warna untuk highlight (pilihan aktif / peringatan).
  /// `primary` → border accent; `danger` → border+bg crit lembut.
  const BKCard.outline({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(14),
    BKTone tone = BKTone.primary,
  })  : _bg = tone == BKTone.danger ? BK.critSoft : BK.card,
        _borderCol = tone == BKTone.danger ? BK.crit : BK.accent,
        _borderWidth = 1.5,
        _shadow = null,
        _radius = BK.radius;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: padding,
      decoration: BoxDecoration(
        color: _bg,
        borderRadius: BorderRadius.circular(_radius),
        border: _borderCol == null ? null : Border.all(color: _borderCol, width: _borderWidth),
        boxShadow: _shadow,
      ),
      child: child,
    );
  }
}

/// Varian bentuk button.
///   solid   = terisi penuh (aksi utama)
///   soft    = bg lembut + fg warna (aksi sekunder ber-emphasis)
///   outline = garis (aksi sekunder netral)
///   ghost   = transparan (aksi tersier)
enum BKVariant { solid, soft, outline, ghost }

/// Ukuran button - padding & radius berjenjang.
enum BKSize { sm, md, lg }

/// Button bertoken - ganti 235 `styleFrom` ad-hoc. Ubah tinggi/bentuk/warna
/// tombol seluruh app cukup dari sini. Otomatis handle pressed/disabled/loading.
///
///   BKButton.primary('Simpan', onPressed: _save)
///   BKButton('Bayar', size: BKSize.lg, expand: true, onPressed: _pay)
///   BKButton.danger('Batalkan', variant: BKVariant.soft, onPressed: _cancel)
class BKButton extends StatelessWidget {
  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final BKTone tone;
  final BKVariant variant;
  final BKSize size;
  final bool expand; // lebar penuh (CTA)
  final bool loading; // spinner + auto-disable

  const BKButton(
    this.label, {
    super.key,
    this.onPressed,
    this.icon,
    this.tone = BKTone.primary,
    this.variant = BKVariant.solid,
    this.size = BKSize.md,
    this.expand = false,
    this.loading = false,
  });

  const BKButton.primary(
    this.label, {
    super.key,
    this.onPressed,
    this.icon,
    this.variant = BKVariant.solid,
    this.size = BKSize.md,
    this.expand = false,
    this.loading = false,
  }) : tone = BKTone.primary;

  /// Aksi sekunder netral - garis abu.
  const BKButton.secondary(
    this.label, {
    super.key,
    this.onPressed,
    this.icon,
    this.size = BKSize.md,
    this.expand = false,
    this.loading = false,
  })  : tone = BKTone.neutral,
        variant = BKVariant.outline;

  const BKButton.ghost(
    this.label, {
    super.key,
    this.onPressed,
    this.icon,
    this.tone = BKTone.primary,
    this.size = BKSize.md,
    this.expand = false,
    this.loading = false,
  }) : variant = BKVariant.ghost;

  const BKButton.danger(
    this.label, {
    super.key,
    this.onPressed,
    this.icon,
    this.variant = BKVariant.solid,
    this.size = BKSize.md,
    this.expand = false,
    this.loading = false,
  }) : tone = BKTone.danger;

  Color get _main => switch (tone) {
        BKTone.primary => BK.accent,
        BKTone.neutral => BK.ink,
        BKTone.danger => BK.crit,
        BKTone.success => BK.live,
        BKTone.makan => BK.makan,
      };
  Color get _soft => switch (tone) {
        BKTone.primary => BK.accentSoft,
        BKTone.neutral => BK.card2,
        BKTone.danger => BK.critSoft,
        BKTone.success => BK.liveSoft,
        BKTone.makan => BK.makanSoft,
      };
  double get _padV => switch (size) { BKSize.sm => 10.0, BKSize.md => 14.0, BKSize.lg => 16.0 };
  double get _padH => switch (size) { BKSize.sm => 14.0, BKSize.md => 20.0, BKSize.lg => 24.0 };
  double get _rad => switch (size) { BKSize.sm => BK.rSm, BKSize.md => BK.r14, BKSize.lg => BK.r16 };
  double get _fs => switch (size) { BKSize.sm => 12.5, BKSize.md => 13.5, BKSize.lg => 15 };

  @override
  Widget build(BuildContext context) {
    // Warna dasar per (variant, tone).
    final Color baseBg = switch (variant) {
      BKVariant.solid => tone == BKTone.neutral ? BK.card2 : _main,
      BKVariant.soft => _soft,
      BKVariant.outline => BK.card,
      BKVariant.ghost => Colors.transparent,
    };
    final Color baseFg = switch (variant) {
      BKVariant.solid => tone == BKTone.neutral ? BK.ink : Colors.white,
      BKVariant.ghost => tone == BKTone.neutral ? BK.ink2 : _main,
      _ => tone == BKTone.neutral ? BK.ink : _main,
    };
    // Bg saat ditekan.
    final Color pressedBg = switch (variant) {
      BKVariant.solid => tone == BKTone.primary
          ? BK.accentDeep
          : Color.alphaBlend(Colors.black.withValues(alpha: .10), baseBg),
      _ => _soft,
    };
    final Color? sideColor = variant == BKVariant.outline ? (tone == BKTone.neutral ? BK.line : _main) : null;

    final style = ButtonStyle(
      backgroundColor: WidgetStateProperty.resolveWith((s) {
        if (s.contains(WidgetState.disabled)) {
          return variant == BKVariant.solid ? BK.line : Colors.transparent;
        }
        if (s.contains(WidgetState.pressed)) return pressedBg;
        return baseBg;
      }),
      foregroundColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.disabled) ? BK.ink3 : baseFg),
      overlayColor: WidgetStateProperty.all(Colors.transparent),
      side: sideColor == null
          ? null
          : WidgetStateProperty.resolveWith((s) => BorderSide(
              color: s.contains(WidgetState.disabled) ? BK.line : sideColor, width: 1.5)),
      shape: WidgetStateProperty.all(RoundedRectangleBorder(borderRadius: BorderRadius.circular(_rad))),
      padding: WidgetStateProperty.all(EdgeInsets.symmetric(vertical: _padV, horizontal: _padH)),
      textStyle: WidgetStateProperty.all(TextStyle(fontSize: _fs, fontWeight: FontWeight.w800)),
      minimumSize: WidgetStateProperty.all(Size.zero),
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
      elevation: WidgetStateProperty.all(0),
    );

    final Widget? lead = loading
        ? SizedBox(
            width: _fs + 1,
            height: _fs + 1,
            child: CircularProgressIndicator(strokeWidth: 2.4, color: baseFg),
          )
        : (icon != null ? Icon(icon, size: _fs + 3) : null);

    final content = Row(
      mainAxisSize: expand ? MainAxisSize.max : MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        if (lead != null) ...[lead, const SizedBox(width: 8)],
        Text(label),
      ],
    );

    final btn = TextButton(style: style, onPressed: loading ? null : onPressed, child: content);
    return expand ? SizedBox(width: double.infinity, child: btn) : btn;
  }
}

/// Status kosong / error / loading yang seragam & branded.
class StateView extends StatelessWidget {
  final IconData icon;
  final String title;
  final String? hint;
  final Color color;
  final Widget? action;
  /// Bila diisi, maskot menggantikan badge ikon (fallback ikon otomatis bila
  /// aset belum ada). Empty/error state jadi lebih hidup.
  final MascotPose? mascot;
  const StateView({
    super.key,
    required this.icon,
    required this.title,
    this.hint,
    this.color = BK.accent,
    this.action,
    this.mascot,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          if (mascot != null)
            Mascot(pose: mascot!, size: 104, tint: color)
          else
            Container(
              width: 56, height: 56,
              decoration: BoxDecoration(color: color.withValues(alpha: .12), borderRadius: BorderRadius.circular(16)),
              child: Icon(icon, color: color),
            ),
          const SizedBox(height: 14),
          Text(title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: BK.ink)),
          if (hint != null) ...[
            const SizedBox(height: 6),
            Text(hint!, textAlign: TextAlign.center, style: const TextStyle(color: BK.ink3, fontSize: 13)),
          ],
          if (action != null) ...[const SizedBox(height: 16), action!],
        ]),
      ),
    );
  }
}

/// Skeleton list saat loading.
class LoadingList extends StatelessWidget {
  final int count;
  const LoadingList({super.key, this.count = 5});
  @override
  Widget build(BuildContext context) {
    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: count,
      separatorBuilder: (_, i) => const SizedBox(height: 10),
      itemBuilder: (_, i) => Container(
        height: 68,
        decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), border: Border.all(color: BK.line)),
        child: const Padding(
          padding: EdgeInsets.all(12),
          child: Row(children: [
            _Shimmer(w: 44, h: 44, r: 12),
            SizedBox(width: 11),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
              _Shimmer(w: 140, h: 12, r: 6), SizedBox(height: 8), _Shimmer(w: 90, h: 10, r: 6),
            ])),
          ]),
        ),
      ),
    );
  }
}

class _Shimmer extends StatelessWidget {
  final double w, h, r;
  const _Shimmer({required this.w, required this.h, required this.r});
  @override
  Widget build(BuildContext context) => BKSkeleton(width: w, height: h, radius: r);
}

/// Placeholder skeleton beranimasi (shimmer sweep) - pengganti loading spinner.
/// Pakai untuk membentuk kerangka konten saat memuat.
class BKSkeleton extends StatefulWidget {
  final double? width;
  final double height;
  final double radius;
  const BKSkeleton({super.key, this.width, this.height = 12, this.radius = 8});

  @override
  State<BKSkeleton> createState() => _BKSkeletonState();
}

class _BKSkeletonState extends State<BKSkeleton> with SingleTickerProviderStateMixin {
  late final AnimationController _c =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 1200))..repeat();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _c,
      builder: (context, child) {
        final t = _c.value;
        return Container(
          width: widget.width,
          height: widget.height,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(widget.radius),
            gradient: LinearGradient(
              begin: Alignment.centerLeft,
              end: Alignment.centerRight,
              colors: const [Color(0xFFE7EBF2), Color(0xFFF5F7FA), Color(0xFFE7EBF2)],
              stops: [
                (t - 0.3).clamp(0.0, 1.0),
                t.clamp(0.0, 1.0),
                (t + 0.3).clamp(0.0, 1.0),
              ],
            ),
          ),
        );
      },
    );
  }
}
