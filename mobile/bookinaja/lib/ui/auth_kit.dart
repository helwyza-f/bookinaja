import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';
import '../theme.dart';
import 'haptics.dart';
import 'mascot.dart';

/// Design system auth - dipakai bersama layar login/register (staff & customer)
/// agar konsisten: header maskot beranimasi, field seragam, tombol + loading.

/// Regex email sederhana tapi masuk akal: ada local-part, `@`, domain bertitik.
/// Cukup menolak input jelas invalid (`a@`, `abc`) tanpa over-strict.
final RegExp _kEmailRe = RegExp(
  r'^[\w.!#$%&*+/=?^`{|}~-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$',
);

/// Validator email untuk Form auth. Kembalikan pesan error atau null bila valid.
/// [required] menentukan apakah kosong dianggap error.
String? bkValidateEmail(String? v, {bool required = true}) {
  final s = (v ?? '').trim();
  if (s.isEmpty) return required ? 'Email wajib diisi' : null;
  if (!_kEmailRe.hasMatch(s)) return 'Format email tidak valid';
  return null;
}

/// Kerangka layar auth: header (maskot sapaan + judul + subjudul) lalu konten
/// form yang bisa di-scroll. Maskot muncul dengan animasi lembut.
class BkAuthScaffold extends StatelessWidget {
  const BkAuthScaffold({
    super.key,
    required this.title,
    this.subtitle,
    required this.fields,
    this.pose = MascotPose.happy,
    this.heroAsset,
    this.showBack = false,
    this.footer,
    this.mascotSize = 96,
    this.compactHeader = false,
  });

  final String title;
  final String? subtitle;
  final List<Widget> fields;
  final MascotPose pose;

  /// Ilustrasi hero khusus (mis. 'assets/mascot/auth_customer.webp'). Bila diisi,
  /// menggantikan maskot pose generik di header.
  final String? heroAsset;
  final bool showBack;

  /// Ditempel di bawah (mis. link "Daftar"). Ikut scroll.
  final Widget? footer;
  final double mascotSize;

  /// Header ringkas: maskot kecil DI SAMPING judul (rata kiri) alih-alih
  /// lingkaran besar di tengah. Dipakai di layar padat-form (daftar) supaya
  /// aksi utama tak terdorong ke bawah lipatan di HP kecil.
  final bool compactHeader;

  @override
  Widget build(BuildContext context) {
    // Gaya "gradient header": header biru bergradasi (maskot + judul putih),
    // lalu form di panel putih melengkung yang menumpuk di bawahnya.
    final top = MediaQuery.paddingOf(context).top;
    final canPop = showBack || Navigator.of(context).canPop();
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: BK.card,
        body: SingleChildScrollView(
          child: Column(
            children: [
              Container(
                width: double.infinity,
                // Horizontal 4 = posisi tombol kembali AppBar; judul menambah 20 sendiri.
                padding: EdgeInsets.fromLTRB(4, top + 8, 4, 60),
                decoration: const BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                    colors: [BK.accentDeep, BK.accent, BK.accentGradTop],
                  ),
                ),
                child: Column(
                  children: [
                    SizedBox(
                      height: 44,
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: canPop
                            ? IconButton(
                                onPressed: () =>
                                    Navigator.of(context).maybePop(),
                                icon: const Icon(
                                  Icons.arrow_back_ios_new_rounded,
                                  size: 20,
                                  color: Colors.white,
                                ),
                                tooltip: 'Kembali',
                              )
                            : null,
                      ),
                    ),
                    const SizedBox(height: 8),
                    // Tile logo Bookinaja: kotak putih membulat berisi "B".
                    Container(
                      width: 76,
                      height: 76,
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(22),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: .16),
                            blurRadius: 24,
                            offset: const Offset(0, 10),
                          ),
                        ],
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: Transform.scale(
                        scale: 1.45,
                        child: Image.asset(
                          'assets/branding/splash_mark.png',
                          fit: BoxFit.cover,
                          semanticLabel: 'Bookinaja',
                        ),
                      ),
                    ),
                    const SizedBox(height: 18),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 20),
                      child: Text(
                        title,
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.w900,
                          color: Colors.white,
                          letterSpacing: -.3,
                        ),
                      ),
                    ),
                    if (subtitle != null) ...[
                      const SizedBox(height: 6),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 20),
                        child: Text(
                          subtitle!,
                          textAlign: TextAlign.center,
                          style: BKText.bodyN.copyWith(
                            color: Colors.white.withValues(alpha: .82),
                            height: 1.4,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              Transform.translate(
                offset: const Offset(0, -28),
                child: Container(
                  width: double.infinity,
                  decoration: const BoxDecoration(
                    color: BK.card,
                    borderRadius: BorderRadius.vertical(
                      top: Radius.circular(30),
                    ),
                  ),
                  padding: const EdgeInsets.fromLTRB(24, 30, 24, 8),
                  child: Center(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 440),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          ...fields.map(
                            (f) => SizedBox(width: double.infinity, child: f),
                          ),
                          if (footer != null) ...[
                            const SizedBox(height: 18),
                            footer!,
                          ],
                          SizedBox(
                            height: MediaQuery.paddingOf(context).bottom + 12,
                          ),
                        ],
                      ),
                    ),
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

/// Logo WhatsApp sebagai ikon depan field nomor (ukuran kotak = ikon Material).
class BkWhatsappIcon extends StatelessWidget {
  const BkWhatsappIcon({super.key, this.size = 20, this.color = BK.accent});

  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) => Center(
    widthFactor: 1,
    heightFactor: 1,
    child: SvgPicture.asset(
      'assets/branding/whatsapp-icon.svg',
      width: size,
      height: size,
      colorFilter: ColorFilter.mode(color, BlendMode.srcIn),
    ),
  );
}

/// Field auth seragam. Validasi opsional, show/hide password, dan aksi
/// keyboard (next → submit) untuk alur yang enak.
class BkAuthField extends StatefulWidget {
  const BkAuthField({
    super.key,
    required this.controller,
    required this.label,
    this.icon,
    this.leading,
    this.isPassword = false,
    this.keyboardType,
    this.validator,
    this.enabled = true,
    this.textInputAction,
    this.onSubmitted,
    this.autofillHints,
    this.helperText,
    this.onChanged,
    this.suffix,
  });

  final TextEditingController controller;
  final String label;
  final IconData? icon;
  // Ikon depan kustom (mis. logo WhatsApp) - override [icon] bila diisi.
  final Widget? leading;
  final bool isPassword;
  final TextInputType? keyboardType;
  final String? Function(String?)? validator;
  final bool enabled;
  final TextInputAction? textInputAction;
  final VoidCallback? onSubmitted;
  final List<String>? autofillHints;
  final String? helperText;
  final ValueChanged<String>? onChanged;
  // Widget suffix kustom (mis. indikator validasi) - diabaikan bila isPassword
  // (slot dipakai tombol lihat/sembunyi password).
  final Widget? suffix;

  @override
  State<BkAuthField> createState() => _BkAuthFieldState();
}

class _BkAuthFieldState extends State<BkAuthField> {
  bool _obscure = true;

  @override
  Widget build(BuildContext context) {
    return TextFormField(
      controller: widget.controller,
      obscureText: widget.isPassword && _obscure,
      keyboardType: widget.keyboardType,
      enabled: widget.enabled,
      validator: widget.validator,
      autofillHints: widget.autofillHints,
      textInputAction: widget.textInputAction,
      onChanged: widget.onChanged,
      onFieldSubmitted: (_) => widget.onSubmitted?.call(),
      style: const TextStyle(fontSize: 14.5, color: BK.ink),
      decoration: InputDecoration(
        labelText: widget.label,
        helperText: widget.helperText,
        helperMaxLines: 3,
        floatingLabelBehavior: FloatingLabelBehavior.auto,
        floatingLabelStyle: BKText.bodySm.copyWith(
          fontWeight: FontWeight.w700,
          color: BK.accent,
        ),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 18,
        ),
        prefixIcon:
            widget.leading ?? Icon(widget.icon, size: 20, color: BK.accent),
        suffixIcon: widget.isPassword
            ? IconButton(
                icon: Icon(
                  _obscure
                      ? Icons.visibility_outlined
                      : Icons.visibility_off_outlined,
                  size: 20,
                  color: BK.ink3,
                ),
                onPressed: () => setState(() => _obscure = !_obscure),
                tooltip: _obscure
                    ? 'Tampilkan password'
                    : 'Sembunyikan password',
              )
            : widget.suffix,
        filled: true,
        fillColor: BK.card2,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide.none,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: BK.card2),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: BK.accent, width: 1.4),
        ),
        disabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: BK.card2),
        ),
      ),
    );
  }
}

/// Input OTP bergaya kotak per-digit (segmented) - konsep seperti kode e-mail:
/// tiap digit punya kotaknya sendiri, kotak aktif ter-highlight aksen, dan
/// state error mewarnai semua kotak merah. Terikat ke satu [controller] biasa
/// sehingga logika verifikasi lama (baca `controller.text`) tetap jalan.
class BkOtpField extends StatefulWidget {
  const BkOtpField({
    super.key,
    required this.controller,
    this.length = 6,
    this.hasError = false,
    this.enabled = true,
    this.autofocus = true,
    this.onChanged,
    this.onCompleted,
  });

  final TextEditingController controller;
  final int length;
  final bool hasError;
  final bool enabled;
  final bool autofocus;
  final ValueChanged<String>? onChanged;

  /// Dipanggil sekali saat semua digit terisi - enak untuk auto-verifikasi.
  final ValueChanged<String>? onCompleted;

  @override
  State<BkOtpField> createState() => _BkOtpFieldState();
}

class _BkOtpFieldState extends State<BkOtpField> {
  late final FocusNode _focus;
  String _lastValue = '';

  @override
  void initState() {
    super.initState();
    _focus = FocusNode();
    widget.controller.addListener(_onChanged);
    _lastValue = widget.controller.text;
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onChanged);
    _focus.dispose();
    super.dispose();
  }

  void _onChanged() {
    final v = widget.controller.text;
    if (v == _lastValue) return; // hanya reaksi pada perubahan teks nyata
    _lastValue = v;
    setState(() {});
    widget.onChanged?.call(v);
    if (v.length == widget.length) {
      _focus.unfocus();
      widget.onCompleted?.call(v);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = widget.controller.text;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: widget.enabled ? () => _focus.requestFocus() : null,
      child: Stack(
        children: [
          Row(
            children: [
              for (int i = 0; i < widget.length; i++) ...[
                if (i > 0) const SizedBox(width: 8),
                Expanded(child: _box(i, text)),
              ],
            ],
          ),
          // Field asli transparan menumpuk di atas kotak: menangkap ketukan,
          // keyboard, paste, dan autofill kode OTP - tapi tak terlihat.
          Positioned.fill(
            child: Opacity(
              opacity: 0,
              child: TextField(
                controller: widget.controller,
                focusNode: _focus,
                enabled: widget.enabled,
                autofocus: widget.autofocus,
                keyboardType: TextInputType.number,
                textInputAction: TextInputAction.done,
                showCursor: false,
                enableInteractiveSelection: false,
                autofillHints: const [AutofillHints.oneTimeCode],
                inputFormatters: [
                  FilteringTextInputFormatter.digitsOnly,
                  LengthLimitingTextInputFormatter(widget.length),
                ],
                style: const TextStyle(color: Colors.transparent, height: 1),
                cursorColor: Colors.transparent,
                decoration: const InputDecoration(
                  counterText: '',
                  border: InputBorder.none,
                  contentPadding: EdgeInsets.zero,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _box(int i, String text) {
    final filled = i < text.length;
    final char = filled ? text[i] : '';
    // Kotak "aktif" = posisi digit berikutnya yang akan diisi (saat fokus).
    final isCursor =
        _focus.hasFocus && i == text.length && text.length < widget.length;

    final Color border;
    double width = 1.4;
    if (widget.hasError) {
      border = BK.crit;
      width = 1.6;
    } else if (isCursor) {
      border = BK.accent;
      width = 1.8;
    } else if (filled) {
      border = BK.accent;
    } else {
      border = BK.line;
    }

    return AspectRatio(
      aspectRatio: 0.82,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 140),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: border, width: width),
        ),
        child: Text(
          char,
          style: BKText.h1.copyWith(color: widget.hasError ? BK.crit : BK.ink),
        ),
      ),
    );
  }
}

/// Tombol utama auth - konsisten + loading + haptic ringan saat ditekan.
class BkAuthButton extends StatelessWidget {
  const BkAuthButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.loading = false,
    this.icon,
    this.leading,
    this.background,
    this.filled = true,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool loading;
  final IconData? icon;
  // Ikon leading kustom (mis. logo brand WhatsApp) - override [icon] bila diisi.
  final Widget? leading;
  // Warna latar khusus (mis. hijau WhatsApp) - hanya untuk varian filled.
  final Color? background;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    void handle() {
      HapticFeedback.selectionClick();
      onPressed?.call();
    }

    final child = loading
        ? const SizedBox(
            width: 18,
            height: 18,
            child: CircularProgressIndicator(
              strokeWidth: 2,
              color: Colors.white,
            ),
          )
        : Text(
            label,
            // BKText.titleSm mem-bake warna gelap (BK.ink) → di atas bg accent
            // harus di-override putih, kalau tidak teks CTA jadi hitam.
            style: BKText.titleSm.copyWith(
              fontWeight: FontWeight.w800,
              color: filled ? Colors.white : null,
            ),
          );

    if (filled) {
      return SizedBox(
        width: double.infinity,
        height: 52,
        child: FilledButton.icon(
          style: FilledButton.styleFrom(
            backgroundColor: background ?? BK.accent,
            foregroundColor: Colors.white,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(BK.r14),
            ),
          ),
          onPressed: (loading || onPressed == null) ? null : handle,
          icon: loading
              ? const SizedBox.shrink()
              : (leading ??
                    (icon != null
                        ? Icon(icon, size: 20)
                        : const SizedBox.shrink())),
          label: child,
        ),
      );
    }
    return SizedBox(
      width: double.infinity,
      height: 52,
      child: OutlinedButton.icon(
        style: OutlinedButton.styleFrom(
          foregroundColor: BK.ink,
          side: const BorderSide(color: BK.line),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(BK.r14),
          ),
        ),
        onPressed: (loading || onPressed == null) ? null : handle,
        icon: (icon != null && !loading)
            ? Icon(icon, size: 20)
            : const SizedBox.shrink(),
        label: loading
            ? const SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            : Text(
                label,
                style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800),
              ),
      ),
    );
  }
}

/// Pemisah "atau" di antara login utama dan tombol Google.
class BkAuthDivider extends StatelessWidget {
  const BkAuthDivider({super.key, this.label = 'atau'});
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        const Expanded(child: Divider(color: BK.line)),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Text(
            label,
            style: BKText.caption.copyWith(fontWeight: FontWeight.w600),
          ),
        ),
        const Expanded(child: Divider(color: BK.line)),
      ],
    );
  }
}

/// Tombol "Lanjut dengan Google" - putih, border, ikon G. Tampil hanya bila
/// Google Sign-In dikonfigurasi (dicek pemanggil via AppConfig.googleEnabled).
class BkGoogleButton extends StatefulWidget {
  const BkGoogleButton({
    super.key,
    required this.onPressed,
    this.loading = false,
    this.label = 'Sign in with Google',
  });
  final VoidCallback? onPressed;
  final bool loading;
  final String label;

  @override
  State<BkGoogleButton> createState() => _BkGoogleButtonState();
}

class _BkGoogleButtonState extends State<BkGoogleButton> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    const assetPath = 'assets/branding/google-icon-logo-svgrepo-com.svg';
    return SizedBox(
      width: double.infinity,
      height: 52,
      child: Semantics(
        button: true,
        label: widget.label,
        enabled: !widget.loading && widget.onPressed != null,
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            borderRadius: BorderRadius.circular(BK.r14),
            onTapDown: (_) {
              if (!widget.loading && widget.onPressed != null) {
                setState(() => _pressed = true);
              }
            },
            onTapCancel: () {
              if (_pressed) setState(() => _pressed = false);
            },
            onTap: (widget.loading || widget.onPressed == null)
                ? null
                : () async {
                    setState(() => _pressed = false);
                    BkHaptic.selection();
                    widget.onPressed!();
                  },
            child: ClipRRect(
              borderRadius: BorderRadius.circular(BK.r14),
              child: Stack(
                fit: StackFit.expand,
                children: [
                  Container(
                    decoration: BoxDecoration(
                      color: BK.card,
                      border: Border.all(color: BK.line),
                    ),
                  ),
                  AnimatedSlide(
                    duration: const Duration(milliseconds: 160),
                    curve: Curves.easeOutCubic,
                    offset: _pressed ? const Offset(0, 0.02) : Offset.zero,
                    child: Center(
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          SvgPicture.asset(
                            assetPath,
                            width: 18,
                            height: 18,
                            fit: BoxFit.contain,
                            semanticsLabel: 'Google',
                          ),
                          const SizedBox(width: 10),
                          Text(
                            widget.label,
                            style: BKText.titleSm.copyWith(
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  if (widget.loading)
                    Container(
                      color: Colors.white.withValues(alpha: 0.55),
                      child: const Center(
                        child: SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        ),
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
}

/// Baris tombol masuk sosial bulat (Google, Apple) di bawah pemisah "atau".
class BkSocialRow extends StatelessWidget {
  const BkSocialRow({
    super.key,
    this.onGoogle,
    this.googleBusy = false,
    this.onApple,
    this.appleBusy = false,
  });
  final VoidCallback? onGoogle;
  final bool googleBusy;
  final VoidCallback? onApple;
  final bool appleBusy;

  @override
  Widget build(BuildContext context) {
    final buttons = <Widget>[
      if (onGoogle != null)
        _BkSocialCircle(
          label: 'Masuk dengan Google',
          busy: googleBusy,
          onTap: onGoogle!,
          child: SvgPicture.asset(
            'assets/branding/google-icon-logo-svgrepo-com.svg',
            width: 24,
            height: 24,
          ),
        ),
      if (onApple != null)
        _BkSocialCircle(
          label: 'Masuk dengan Apple',
          busy: appleBusy,
          onTap: onApple!,
          child: const Icon(Icons.apple, size: 28, color: Colors.black),
        ),
    ];
    if (buttons.isEmpty) return const SizedBox.shrink();
    return Column(
      children: [
        const BkAuthDivider(label: 'atau lanjut dengan'),
        const SizedBox(height: 16),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            for (var i = 0; i < buttons.length; i++) ...[
              if (i > 0) const SizedBox(width: 20),
              buttons[i],
            ],
          ],
        ),
      ],
    );
  }
}

class _BkSocialCircle extends StatelessWidget {
  const _BkSocialCircle({
    required this.label,
    required this.child,
    required this.onTap,
    this.busy = false,
  });
  final String label;
  final Widget child;
  final VoidCallback onTap;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: label,
      child: Material(
        color: BK.card,
        shape: const CircleBorder(side: BorderSide(color: BK.line)),
        elevation: 0,
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: busy
              ? null
              : () {
                  BkHaptic.selection();
                  onTap();
                },
          child: SizedBox(
            width: 60,
            height: 60,
            child: Center(
              child: busy
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : child,
            ),
          ),
        ),
      ),
    );
  }
}

/// Segmented toggle 2-opsi untuk mode auth (mis. WhatsApp / Email).
class BkAuthSegment extends StatelessWidget {
  const BkAuthSegment({
    super.key,
    required this.leftLabel,
    required this.leftIcon,
    required this.rightLabel,
    required this.rightIcon,
    required this.rightSelected,
    required this.onChanged,
  });

  final String leftLabel, rightLabel;
  final IconData leftIcon, rightIcon;
  final bool rightSelected;
  final ValueChanged<bool> onChanged;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: BK.card2,
        borderRadius: BorderRadius.circular(BK.r14),
      ),
      child: Stack(
        children: [
          AnimatedAlign(
            duration: const Duration(milliseconds: 220),
            curve: Curves.easeOutCubic,
            alignment: rightSelected
                ? Alignment.centerRight
                : Alignment.centerLeft,
            child: FractionallySizedBox(
              widthFactor: 0.5,
              child: Container(
                height: 42,
                decoration: BoxDecoration(
                  color: BK.card,
                  borderRadius: BorderRadius.circular(BK.rSm),
                  boxShadow: BK.elev1,
                ),
              ),
            ),
          ),
          Row(
            children: [
              Expanded(
                child: _SegmentHit(
                  label: leftLabel,
                  icon: leftIcon,
                  selected: !rightSelected,
                  onTap: () => onChanged(false),
                ),
              ),
              Expanded(
                child: _SegmentHit(
                  label: rightLabel,
                  icon: rightIcon,
                  selected: rightSelected,
                  onTap: () => onChanged(true),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _SegmentHit extends StatelessWidget {
  const _SegmentHit({
    required this.label,
    required this.icon,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final IconData icon;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: () {
        BkHaptic.selection();
        onTap();
      },
      child: SizedBox(
        height: 42,
        child: Center(
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 17, color: selected ? BK.accent : BK.ink3),
              const SizedBox(width: 7),
              Text(
                label,
                style: BKText.bodyStrong.copyWith(
                  color: selected ? BK.ink : BK.ink3,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
