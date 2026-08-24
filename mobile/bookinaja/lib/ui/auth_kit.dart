import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../theme.dart';
import 'haptics.dart';
import 'mascot.dart';

/// Design system auth — dipakai bersama layar login/register (staff & customer)
/// agar konsisten: header maskot beranimasi, field seragam, tombol + loading.

/// Regex email sederhana tapi masuk akal: ada local-part, `@`, domain bertitik.
/// Cukup menolak input jelas invalid (`a@`, `abc`) tanpa over-strict.
final RegExp _kEmailRe = RegExp(r'^[\w.!#$%&*+/=?^`{|}~-]+@[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$');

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
    this.showBack = false,
    this.footer,
    this.mascotSize = 96,
  });

  final String title;
  final String? subtitle;
  final List<Widget> fields;
  final MascotPose pose;
  final bool showBack;

  /// Ditempel di bawah (mis. link "Daftar"). Ikut scroll.
  final Widget? footer;
  final double mascotSize;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: showBack
          ? AppBar(backgroundColor: BK.bg, elevation: 0, foregroundColor: BK.ink)
          : null,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(24, 12, 24, 28),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _AnimatedMascotHeader(pose: pose, size: mascotSize),
                  const SizedBox(height: 18),
                  Text(title,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 23, fontWeight: FontWeight.w900, color: BK.ink)),
                  if (subtitle != null) ...[
                    const SizedBox(height: 6),
                    Text(subtitle!,
                        textAlign: TextAlign.center,
                        style: const TextStyle(fontSize: 13.5, color: BK.ink3, height: 1.4)),
                  ],
                  const SizedBox(height: 24),
                  ...fields,
                  if (footer != null) ...[
                    const SizedBox(height: 18),
                    footer!,
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _AnimatedMascotHeader extends StatefulWidget {
  const _AnimatedMascotHeader({required this.pose, required this.size});
  final MascotPose pose;
  final double size;

  @override
  State<_AnimatedMascotHeader> createState() => _AnimatedMascotHeaderState();
}

class _AnimatedMascotHeaderState extends State<_AnimatedMascotHeader>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c;

  @override
  void initState() {
    super.initState();
    _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 620))..forward();
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final scale = CurvedAnimation(parent: _c, curve: Curves.elasticOut);
    return Center(
      child: SizedBox(
        width: widget.size + 28,
        height: widget.size + 28,
        child: Stack(alignment: Alignment.center, children: [
          Container(
            width: widget.size + 28,
            height: widget.size + 28,
            decoration: BoxDecoration(color: BK.accent.withValues(alpha: .08), shape: BoxShape.circle),
          ),
          ScaleTransition(
            scale: scale,
            child: Mascot(pose: widget.pose, size: widget.size, tint: BK.accent),
          ),
        ]),
      ),
    );
  }
}

/// Field auth seragam. Validasi opsional, show/hide password, dan aksi
/// keyboard (next → submit) untuk alur yang enak.
class BkAuthField extends StatefulWidget {
  const BkAuthField({
    super.key,
    required this.controller,
    required this.label,
    required this.icon,
    this.isPassword = false,
    this.keyboardType,
    this.validator,
    this.enabled = true,
    this.textInputAction,
    this.onSubmitted,
    this.autofillHints,
  });

  final TextEditingController controller;
  final String label;
  final IconData icon;
  final bool isPassword;
  final TextInputType? keyboardType;
  final String? Function(String?)? validator;
  final bool enabled;
  final TextInputAction? textInputAction;
  final VoidCallback? onSubmitted;
  final List<String>? autofillHints;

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
      onFieldSubmitted: (_) => widget.onSubmitted?.call(),
      style: const TextStyle(fontSize: 14.5, color: BK.ink),
      decoration: InputDecoration(
        labelText: widget.label,
        prefixIcon: Icon(widget.icon, size: 20, color: BK.ink3),
        suffixIcon: widget.isPassword
            ? IconButton(
                icon: Icon(_obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                    size: 20, color: BK.ink3),
                onPressed: () => setState(() => _obscure = !_obscure),
                tooltip: _obscure ? 'Tampilkan password' : 'Sembunyikan password',
              )
            : null,
        filled: true,
        fillColor: BK.card,
        border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
        enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
        focusedBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent, width: 1.4)),
        disabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
      ),
    );
  }
}

/// Tombol utama auth — konsisten + loading + haptic ringan saat ditekan.
class BkAuthButton extends StatelessWidget {
  const BkAuthButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.loading = false,
    this.icon,
    this.filled = true,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool loading;
  final IconData? icon;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    void handle() {
      HapticFeedback.selectionClick();
      onPressed?.call();
    }

    final child = loading
        ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
        : Text(label, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15));

    if (filled) {
      return SizedBox(
        width: double.infinity,
        height: 52,
        child: FilledButton.icon(
          style: FilledButton.styleFrom(
            backgroundColor: BK.accent,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          ),
          onPressed: (loading || onPressed == null) ? null : handle,
          icon: (icon != null && !loading) ? Icon(icon, size: 20) : const SizedBox.shrink(),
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
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        ),
        onPressed: (loading || onPressed == null) ? null : handle,
        icon: (icon != null && !loading) ? Icon(icon, size: 20) : const SizedBox.shrink(),
        label: loading
            ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
            : Text(label, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: BK.ink)),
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
    return Row(children: [
      const Expanded(child: Divider(color: BK.line)),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12),
        child: Text(label, style: const TextStyle(fontSize: 12, color: BK.ink3, fontWeight: FontWeight.w600)),
      ),
      const Expanded(child: Divider(color: BK.line)),
    ]);
  }
}

/// Tombol "Lanjut dengan Google" — putih, border, ikon G. Tampil hanya bila
/// Google Sign-In dikonfigurasi (dicek pemanggil via AppConfig.googleEnabled).
class BkGoogleButton extends StatelessWidget {
  const BkGoogleButton({super.key, required this.onPressed, this.loading = false, this.label = 'Lanjut dengan Google'});
  final VoidCallback? onPressed;
  final bool loading;
  final String label;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: double.infinity,
      height: 52,
      child: OutlinedButton(
        style: OutlinedButton.styleFrom(
          backgroundColor: BK.card,
          side: const BorderSide(color: BK.line),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        ),
        onPressed: (loading || onPressed == null)
            ? null
            : () {
                BkHaptic.selection();
                onPressed!();
              },
        child: loading
            ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
            : Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                // Logo Google resmi (assets/branding/google_g.png). Fallback ke
                // badge "G" bila aset belum ada. Unduh logo resmi di:
                // developers.google.com/identity/branding-guidelines
                Image.asset(
                  'assets/branding/google_g.png',
                  width: 20,
                  height: 20,
                  errorBuilder: (_, _, _) => Container(
                    width: 22,
                    height: 22,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(4),
                      color: Colors.white,
                      border: Border.all(color: BK.line),
                    ),
                    child: const Text('G',
                        style: TextStyle(fontWeight: FontWeight.w900, fontSize: 14, color: Color(0xFF4285F4))),
                  ),
                ),
                const SizedBox(width: 10),
                Text(label, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: BK.ink)),
              ]),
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
    Widget seg(String label, IconData icon, bool selected, VoidCallback onTap) => Expanded(
          child: GestureDetector(
            onTap: () {
              BkHaptic.selection();
              onTap();
            },
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              padding: const EdgeInsets.symmetric(vertical: 11),
              decoration: BoxDecoration(
                color: selected ? BK.card : Colors.transparent,
                borderRadius: BorderRadius.circular(11),
                boxShadow: selected ? BK.elev1 : null,
              ),
              child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                Icon(icon, size: 17, color: selected ? BK.accent : BK.ink3),
                const SizedBox(width: 7),
                Text(label,
                    style: TextStyle(
                        fontWeight: FontWeight.w700, fontSize: 13.5, color: selected ? BK.ink : BK.ink3)),
              ]),
            ),
          ),
        );

    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(14)),
      child: Row(children: [
        seg(leftLabel, leftIcon, !rightSelected, () => onChanged(false)),
        seg(rightLabel, rightIcon, rightSelected, () => onChanged(true)),
      ]),
    );
  }
}
