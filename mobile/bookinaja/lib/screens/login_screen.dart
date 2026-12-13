import '../app_policy.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../config.dart';
import '../theme.dart';
import '../ui/auth_kit.dart';
import '../ui/apple_auth_service.dart';
import '../ui/google_auth_service.dart';
import '../ui/status.dart';
import '../state/auth_controller.dart';
import 'signup_screen.dart';
import 'forgot_password_screen.dart';

/// Langkah 1: login account (email + password). Pilih workspace di layar berikutnya.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _formKey = GlobalKey<FormState>();
  bool _googleBusy = false;
  bool _appleBusy = false;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    final auth = context.read<AuthController>();
    final ok = await auth.login(
      email: _email.text.trim(),
      password: _password.text,
    );
    if (!mounted) return;
    if (ok) {
      // Tutup layar login (di-push di atas Landing) agar AuthGate menampilkan
      // WorkspacePicker / HomeShell. Tanpa ini, route login menutupi & stuck.
      Navigator.of(context).popUntil((r) => r.isFirst);
      return;
    }
    BkStatus.sheet<void>(
      context,
      kind: BkStatusKind.error,
      title: 'Gagal masuk',
      message: auth.error ?? 'Cek email & password lalu coba lagi.',
      primaryLabel: 'Coba lagi',
    );
  }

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
          title: 'Gagal masuk dengan Apple',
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
      if (idToken == null || !mounted) return; // dibatalkan
      final auth = context.read<AuthController>();
      final ok = await auth.loginStaffGoogle(idToken);
      if (!mounted) return;
      if (ok) {
        Navigator.of(context).popUntil((r) => r.isFirst);
      } else {
        BkStatus.sheet<void>(
          context,
          kind: BkStatusKind.error,
          title: 'Gagal masuk dengan Google',
          message: auth.error,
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

  @override
  Widget build(BuildContext context) {
    final submitting = context.watch<AuthController>().submitting;
    return Form(
      key: _formKey,
      child: BkAuthScaffold(
        heroAsset: 'assets/mascot/auth_business.webp',
        title: 'Masuk ke akun',
        subtitle: 'Owner atau staff.',
        showBack: true,
        fields: [
          BkAuthField(
            controller: _email,
            label: 'Email',
            icon: Icons.mail_outline,
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.next,
            autofillHints: const [AutofillHints.username, AutofillHints.email],
            validator: bkValidateEmail,
          ),
          const SizedBox(height: 12),
          BkAuthField(
            controller: _password,
            label: 'Password',
            icon: Icons.lock_outline,
            isPassword: true,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.password],
            onSubmitted: submitting ? null : _submit,
            validator: (v) =>
                (v == null || v.isEmpty) ? 'Password wajib diisi' : null,
          ),
          Align(
            alignment: Alignment.centerRight,
            child: TextButton(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) =>
                      ForgotPasswordScreen(initialEmail: _email.text.trim()),
                ),
              ),
              style: TextButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 4),
              ),
              child: Text(
                'Lupa password?',
                style: BKText.bodySm.copyWith(
                  fontWeight: FontWeight.w700,
                  color: BK.accent,
                ),
              ),
            ),
          ),
          const SizedBox(height: 8),
          BkAuthButton(
            label: 'Masuk ke workspace',
            loading: submitting,
            onPressed: _submit,
          ),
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
        footer: !AppPolicy.inAppBusinessSignup
            ? (AppPolicy.webSignupLink
                  ? Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          'Belum punya bisnis?',
                          style: BKText.bodyMdN.copyWith(color: BK.ink3),
                        ),
                        TextButton(
                          onPressed: AppPolicy.openWebSignup,
                          child: const Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                'Daftar di website',
                                style: TextStyle(
                                  fontWeight: FontWeight.w800,
                                  color: BK.accent,
                                ),
                              ),
                              SizedBox(width: 4),
                              Icon(
                                Icons.open_in_new_rounded,
                                size: 15,
                                color: BK.accent,
                              ),
                            ],
                          ),
                        ),
                      ],
                    )
                  : Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                      child: Text(
                        AppPolicy.businessSignupHint,
                        textAlign: TextAlign.center,
                        style: BKText.bodySm.copyWith(
                          color: BK.ink3,
                          height: 1.4,
                        ),
                      ),
                    ))
            : Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Text(
                    'Belum punya akun?',
                    style: BKText.bodyMdN.copyWith(color: BK.ink3),
                  ),
                  TextButton(
                    // Toggle ke Signup via pushReplacement → tak menumpuk Login/Signup
                    // berulang saat bolak-balik (entry bisa dari Landing atau Login).
                    onPressed: () => Navigator.of(context).pushReplacement(
                      MaterialPageRoute(builder: (_) => const SignupScreen()),
                    ),
                    child: const Text(
                      'Daftar',
                      style: TextStyle(
                        fontWeight: FontWeight.w800,
                        color: BK.accent,
                      ),
                    ),
                  ),
                ],
              ),
      ),
    );
  }
}
