import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../theme.dart';
import '../ui/auth_kit.dart';
import '../ui/mascot.dart';
import '../ui/status.dart';
import '../ui/toast.dart';
import '../state/auth_controller.dart';

/// Daftar akun staff/owner (account-first). Setelah submit, backend mengirim
/// link verifikasi ke email — user verifikasi lewat email lalu login. Verifikasi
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
  final _password = TextEditingController();
  final _confirmPassword = TextEditingController();
  bool _busy = false;
  bool _sent = false;

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _password.dispose();
    _confirmPassword.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    // Mismatch password kini divalidasi inline di field (validator) — cukup
    // panggil validate(); tak ada lagi sheet modal untuk error sepele.
    if (!_formKey.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      final msg = await context.read<AuthController>().signupStaff(
        name: _name.text.trim(),
        email: _email.text.trim(),
        password: _password.text,
      );
      if (!mounted) return;
      setState(() => _sent = true);
      BkToast.success(context, 'Akun dibuat', subtitle: msg);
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
            onPressed: () => Navigator.of(context).pop(),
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
            Text('Sudah punya akun?', style: BKText.bodyMdN.copyWith(color: BK.ink3)),
            TextButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('Masuk',
                  style: TextStyle(fontWeight: FontWeight.w800, color: BK.accent)),
            ),
          ],
        ),
        fields: [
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
            controller: _password,
            label: 'Password',
            icon: Icons.lock_outline,
            isPassword: true,
            textInputAction: TextInputAction.next,
            autofillHints: const [AutofillHints.newPassword],
            helperText: 'Minimal 6 karakter, campur huruf & angka.',
            validator: (v) =>
                (v == null || v.length < 6) ? 'Minimal 6 karakter' : null,
          ),
          const SizedBox(height: 12),
          BkAuthField(
            controller: _confirmPassword,
            label: 'Konfirmasi password',
            icon: Icons.lock_outline,
            isPassword: true,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.newPassword],
            onSubmitted: _busy ? null : _submit,
            validator: (v) =>
                (v != _password.text) ? 'Password belum cocok — cek lagi.' : null,
          ),
          const SizedBox(height: 20),
          BkAuthButton(
            label: 'Daftar',
            loading: _busy,
            onPressed: _submit,
          ),
        ],
      ),
    );
  }
}
