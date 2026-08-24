import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../ui/auth_kit.dart';
import '../ui/mascot.dart';
import '../ui/status.dart';
import '../ui/toast.dart';
import '../state/auth_controller.dart';

/// Lupa password akun (owner & staff): masukkan email → backend kirim link
/// reset ke email → deep-link buka [ResetPasswordScreen]. Pesan sengaja samar
/// (tak membocorkan keterdaftaran email).
class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key, this.initialEmail = ''});
  final String initialEmail;

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _email = TextEditingController(
    text: widget.initialEmail,
  );
  bool _busy = false;
  bool _sent = false;
  bool _resending = false;

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      await context.read<AuthController>().requestPasswordReset(
        _email.text.trim(),
      );
      if (mounted) setState(() => _sent = true);
    } catch (e) {
      if (mounted) {
        BkStatus.sheet<void>(
          context,
          kind: BkStatusKind.error,
          title: 'Gagal memproses',
          message: '$e',
          primaryLabel: 'Tutup',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resend() async {
    if (_resending) return;
    setState(() => _resending = true);
    try {
      await _submit();
      if (mounted) {
        BkToast.success(context, 'Link reset dikirim ulang');
      }
    } finally {
      if (mounted) setState(() => _resending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_sent) {
      return BkAuthScaffold(
        title: 'Cek email kamu',
        subtitle: 'Kalau terdaftar, link reset dikirim ke ${_email.text.trim()}.',
        pose: MascotPose.success,
        showBack: true,
        fields: [
          BkAuthButton(
            label: 'Kembali ke masuk',
            onPressed: () => Navigator.of(context).pop(),
          ),
          const SizedBox(height: 10),
          TextButton(
            onPressed: _resending ? null : _resend,
            child: Text(
              _resending ? 'Mengirim ulang...' : 'Belum menerima? Kirim ulang',
              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
            ),
          ),
        ],
      );
    }
    return Form(
      key: _formKey,
      child: BkAuthScaffold(
        title: 'Lupa password',
        subtitle: 'Kami kirim link reset ke emailmu.',
        pose: MascotPose.thinking,
        showBack: true,
        fields: [
          BkAuthField(
            controller: _email,
            label: 'Email',
            icon: Icons.mail_outline,
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.email, AutofillHints.username],
            onSubmitted: _busy ? null : _submit,
            validator: bkValidateEmail,
          ),
          const SizedBox(height: 20),
          BkAuthButton(
            label: 'Kirim link reset',
            loading: _busy,
            onPressed: _submit,
          ),
        ],
      ),
    );
  }
}
