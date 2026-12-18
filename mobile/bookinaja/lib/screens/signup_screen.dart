import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../config.dart';
import '../repositories/customers_repository.dart';
import '../theme.dart';
import '../ui/auth_kit.dart';
import '../ui/apple_auth_service.dart';
import '../app_policy.dart';
import '../ui/google_auth_service.dart';
import '../ui/mascot.dart';
import '../ui/signup_steps.dart';
import '../ui/status.dart';
import '../ui/toast.dart';
import '../state/auth_controller.dart';
import 'login_screen.dart';

/// Daftar akun staff/owner (account-first). Setelah submit, backend mengirim
/// link verifikasi ke email - user verifikasi lewat email lalu login. Verifikasi
/// tidak dilakukan di dalam app (berbasis link, bukan OTP).
class SignupScreen extends StatefulWidget {
  const SignupScreen({super.key});
  @override
  State<SignupScreen> createState() => _SignupScreenState();
}

class _SignupScreenState extends State<SignupScreen> {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _phone = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;
  bool _sent = false;
  bool _googleBusy = false;
  bool _appleBusy = false;
  // Status validasi No. WA: idle | validating | valid | invalid. Cek keaktifan
  // nomor (debounce 700ms) lewat /public/validate-phone (Fonnte), tanpa OTP.
  String _phoneStatus = 'idle';
  Timer? _phoneTimer;

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _phone.dispose();
    _password.dispose();
    _phoneTimer?.cancel();
    super.dispose();
  }

  void _onPhoneChanged(String v) {
    _phoneTimer?.cancel();
    final digits = v.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.length < 9) {
      setState(() => _phoneStatus = 'idle');
      return;
    }
    setState(() => _phoneStatus = 'validating');
    _phoneTimer = Timer(const Duration(milliseconds: 700), () async {
      try {
        final ok = await context.read<CustomersRepository>().validatePhone(
          v.trim(),
        );
        if (mounted) setState(() => _phoneStatus = ok ? 'valid' : 'invalid');
      } catch (_) {
        if (mounted) setState(() => _phoneStatus = 'invalid');
      }
    });
  }

  Widget? _phoneSuffix() {
    switch (_phoneStatus) {
      case 'validating':
        return const Padding(
          padding: EdgeInsets.all(14),
          child: SizedBox(
            width: 18,
            height: 18,
            child: CircularProgressIndicator(strokeWidth: 2),
          ),
        );
      case 'valid':
        return const Icon(Icons.check_circle_rounded, color: BK.live, size: 20);
      case 'invalid':
        return const Icon(Icons.cancel_rounded, color: BK.crit, size: 20);
      default:
        return null;
    }
  }

  Future<void> _submit() async {
    // Mismatch password kini divalidasi inline di field (validator) - cukup
    // panggil validate(); tak ada lagi sheet modal untuk error sepele.
    if (!_formKey.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      final loggedIn = await context.read<AuthController>().signupStaff(
        name: _name.text.trim(),
        email: _email.text.trim(),
        password: _password.text,
        phone: _phone.text.trim(),
      );
      if (!mounted) return;
      if (loggedIn) {
        // Verifikasi ditunda → langsung masuk; AuthGate menuntun pilih/buat
        // workspace. Verifikasi email jadi langkah di Setup sebelum Terbitkan.
        Navigator.of(context).popUntil((r) => r.isFirst);
      } else {
        // Fallback (backend tak menerbitkan token): layar verifikasi lama.
        setState(() => _sent = true);
        BkToast.success(
          context,
          'Akun dibuat',
          subtitle: 'Cek email untuk verifikasi.',
        );
      }
    } catch (e) {
      if (mounted) {
        BkStatus.sheet<void>(
          context,
          kind: BkStatusKind.error,
          title: 'Gagal mendaftar',
          message: '$e',
          primaryLabel: 'Tutup',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Daftar/masuk pakai Google - akun dibuat instan & sudah pre-verified oleh
  /// Google (tanpa tembok verifikasi email). Sukses → langsung masuk; AuthGate
  /// menampilkan pemilih/pembuatan workspace.
  Future<void> _apple() async {
    setState(() => _appleBusy = true);
    try {
      final cred = await AppleAuthService.signIn();
      if (cred == null || !mounted) return; // dibatalkan
      final auth = context.read<AuthController>();
      final ok = await auth.loginStaffApple(cred.idToken, name: cred.name);
      if (!mounted) return;
      if (ok) {
        Navigator.of(context).popUntil((r) => r.isFirst);
      } else {
        BkStatus.sheet<void>(
          context,
          kind: BkStatusKind.error,
          title: 'Gagal daftar dengan Apple',
          message: auth.error,
          primaryLabel: 'Tutup',
        );
      }
    } catch (e) {
      if (mounted) {
        BkStatus.sheet<void>(
          context,
          kind: BkStatusKind.error,
          title: 'Sign in with Apple gagal',
          message: '$e'.replaceFirst('Exception: ', ''),
          primaryLabel: 'Tutup',
        );
      }
    } finally {
      if (mounted) setState(() => _appleBusy = false);
    }
  }

  Future<void> _google() async {
    setState(() => _googleBusy = true);
    try {
      final idToken = await GoogleAuthService.signInIdToken();
      if (idToken == null || !mounted) return; // dibatalkan user
      final ok = await context.read<AuthController>().loginStaffGoogle(idToken);
      if (!mounted) return;
      if (ok) {
        Navigator.of(context).popUntil((r) => r.isFirst);
      } else {
        BkStatus.sheet<void>(
          context,
          kind: BkStatusKind.error,
          title: 'Gagal daftar dengan Google',
          message: context.read<AuthController>().error,
          primaryLabel: 'Tutup',
        );
      }
    } catch (e) {
      if (mounted) {
        BkStatus.sheet<void>(
          context,
          kind: BkStatusKind.error,
          title: 'Google Sign-In gagal',
          message: '$e',
          primaryLabel: 'Tutup',
        );
      }
    } finally {
      if (mounted) setState(() => _googleBusy = false);
    }
  }

  Future<void> _resend() async {
    try {
      await context.read<AuthController>().resendStaffEmailVerification(
        _email.text.trim(),
      );
      if (mounted) BkToast.success(context, 'Email verifikasi dikirim ulang');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal kirim ulang', subtitle: '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_sent) {
      return BkAuthScaffold(
        title: 'Cek email kamu',
        subtitle: 'Link verifikasi dikirim ke ${_email.text.trim()}.',
        pose: MascotPose.success,
        showBack: true,
        fields: [
          BkAuthButton(
            label: 'Kembali ke masuk',
            onPressed: () => Navigator.of(context).pushReplacement(
              MaterialPageRoute(builder: (_) => const LoginScreen()),
            ),
          ),
          const SizedBox(height: 10),
          TextButton(
            onPressed: _resend,
            child: const Text(
              'Belum menerima? Kirim ulang',
              style: BKText.bodyMd,
            ),
          ),
        ],
      );
    }
    return Form(
      key: _formKey,
      child: BkAuthScaffold(
        title: 'Buat akun bisnis',
        subtitle: 'Untuk owner atau staff.',
        showBack: true,
        compactHeader: true,
        footer: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Text(
              'Sudah punya akun?',
              style: BKText.bodyMdN.copyWith(color: BK.ink3),
            ),
            TextButton(
              // Toggle ke Login via pushReplacement (entry Signup bisa dari
              // Landing atau Login → tak menumpuk route berulang).
              onPressed: () => Navigator.of(context).pushReplacement(
                MaterialPageRoute(builder: (_) => const LoginScreen()),
              ),
              child: const Text(
                'Masuk',
                style: TextStyle(fontWeight: FontWeight.w800, color: BK.accent),
              ),
            ),
          ],
        ),
        fields: [
          const ReferralInviteBanner(),
          BkAuthField(
            controller: _name,
            label: 'Nama',
            icon: Icons.person_outline,
            keyboardType: TextInputType.name,
            textInputAction: TextInputAction.next,
            autofillHints: const [AutofillHints.name],
            validator: (v) =>
                (v == null || v.trim().isEmpty) ? 'Nama wajib diisi' : null,
          ),
          const SizedBox(height: 12),
          BkAuthField(
            controller: _email,
            label: 'Email',
            icon: Icons.mail_outline,
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.next,
            autofillHints: const [AutofillHints.email, AutofillHints.username],
            validator: bkValidateEmail,
          ),
          const SizedBox(height: 12),
          BkAuthField(
            controller: _phone,
            label: 'No. WhatsApp pribadi kamu (owner)',
            leading: const BkWhatsappIcon(),
            keyboardType: TextInputType.phone,
            textInputAction: TextInputAction.next,
            autofillHints: const [AutofillHints.telephoneNumber],
            onChanged: _onPhoneChanged,
            suffix: _phoneSuffix(),
            helperText: _phoneStatus == 'invalid'
                ? 'Nomor ini tidak aktif di WhatsApp.'
                : (_phoneStatus == 'valid'
                      ? 'Nomor WhatsApp aktif.'
                      : 'Untuk info akun & bantuan, tidak ditampilkan ke pelanggan. Nomor admin/toko diisi nanti.'),
            validator: (v) {
              if (v == null || v.trim().isEmpty)
                return 'No. WhatsApp wajib diisi';
              if (_phoneStatus != 'valid')
                return 'Pastikan nomor WhatsApp aktif dulu.';
              return null;
            },
          ),
          const SizedBox(height: 12),
          BkAuthField(
            controller: _password,
            label: 'Password',
            icon: Icons.lock_outline,
            isPassword: true,
            // Paritas web: tanpa konfirmasi password (ada tombol lihat/sembunyi).
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.newPassword],
            onSubmitted: _busy ? null : _submit,
            helperText: 'Minimal 6 karakter.',
            validator: (v) =>
                (v == null || v.length < 6) ? 'Minimal 6 karakter' : null,
          ),
          const SizedBox(height: 20),
          BkAuthButton(label: 'Daftar', loading: _busy, onPressed: _submit),
          if (AppConfig.googleEnabled || AppPolicy.appleSignIn) ...[
            const SizedBox(height: 22),
            BkSocialRow(
              onGoogle: AppConfig.googleEnabled ? _google : null,
              googleBusy: _googleBusy,
              onApple: AppPolicy.appleSignIn ? _apple : null,
              appleBusy: _appleBusy,
            ),
          ],
        ],
      ),
    );
  }
}
