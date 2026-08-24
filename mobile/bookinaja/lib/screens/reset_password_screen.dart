import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../ui/auth_kit.dart';
import '../ui/mascot.dart';
import '../ui/status.dart';
import '../state/auth_controller.dart';
import 'login_screen.dart';

/// Layar set password owner baru — dibuka dari deep-link email reset
/// (`.../admin/reset-password?token=…`). Token dipakai memanggil
/// POST /admin/password/reset/verify.
class ResetPasswordScreen extends StatefulWidget {
  const ResetPasswordScreen({super.key, required this.token});
  final String token;

  @override
  State<ResetPasswordScreen> createState() => _ResetPasswordScreenState();
}

class _ResetPasswordScreenState extends State<ResetPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      await context.read<AuthController>().verifyOwnerPasswordReset(
            token: widget.token,
            newPassword: _password.text,
          );
      if (!mounted) return;
      BkStatus.sheet<void>(
        context,
        kind: BkStatusKind.success,
        title: 'Password diperbarui',
        message: 'Silakan masuk dengan password barumu.',
        primaryLabel: 'Masuk',
      ).whenComplete(() {
        if (mounted) {
          Navigator.of(context).pushAndRemoveUntil(
            MaterialPageRoute(builder: (_) => const LoginScreen()),
            (r) => r.isFirst,
          );
        }
      });
    } catch (e) {
      if (mounted) {
        BkStatus.sheet<void>(context, kind: BkStatusKind.error,
            title: 'Gagal reset', message: 'Link mungkin kedaluwarsa (30 menit). Minta ulang. ($e)', primaryLabel: 'Tutup');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Form(
      key: _formKey,
      child: BkAuthScaffold(
        title: 'Atur password baru',
        subtitle: 'Buat password baru untuk akun owner-mu.',
        pose: MascotPose.thinking,
        showBack: true,
        fields: [
          BkAuthField(
            controller: _password,
            label: 'Password baru (min. 6 karakter)',
            icon: Icons.lock_outline,
            isPassword: true,
            textInputAction: TextInputAction.next,
            autofillHints: const [AutofillHints.newPassword],
            validator: (v) => (v == null || v.length < 6) ? 'Minimal 6 karakter' : null,
          ),
          const SizedBox(height: 12),
          BkAuthField(
            controller: _confirm,
            label: 'Ulangi password',
            icon: Icons.lock_outline,
            isPassword: true,
            textInputAction: TextInputAction.done,
            onSubmitted: _busy ? null : _submit,
            validator: (v) => (v != _password.text) ? 'Password tidak sama' : null,
          ),
          const SizedBox(height: 20),
          BkAuthButton(label: 'Simpan password', loading: _busy, onPressed: _submit),
        ],
      ),
    );
  }
}
