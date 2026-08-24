import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../ui/auth_kit.dart';
import '../ui/mascot.dart';
import '../ui/status.dart';
import '../ui/toast.dart';
import '../state/auth_controller.dart';

/// Lupa password owner: masukkan email → backend kirim link reset (verifikasi
/// dilakukan lewat link di email, bukan di app). Reset staff belum didukung
/// backend; pesan sengaja samar (tak membocorkan keterdaftaran email).
class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key, this.initialEmail = ''});
  final String initialEmail;

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _email = TextEditingController(text: widget.initialEmail);
  bool _busy = false;
  bool _sent = false;

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      await context.read<AuthController>().requestOwnerPasswordReset(_email.text.trim());
      if (mounted) setState(() => _sent = true);
    } catch (e) {
      if (mounted) {
        BkStatus.sheet<void>(context, kind: BkStatusKind.error, title: 'Gagal memproses', message: '$e', primaryLabel: 'Tutup');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_sent) {
      return BkAuthScaffold(
        title: 'Cek email kamu',
        subtitle: 'Kalau ${_email.text.trim()} terdaftar sebagai owner, kami kirim link untuk atur password baru. Link berlaku 30 menit.',
        pose: MascotPose.success,
        showBack: true,
        fields: [
          BkAuthButton(label: 'Kembali ke masuk', onPressed: () => Navigator.of(context).pop()),
          const SizedBox(height: 10),
          TextButton(
            onPressed: () {
              setState(() => _sent = false);
              BkToast.info(context, 'Masukkan email lagi untuk kirim ulang');
            },
            child: const Text('Belum menerima? Coba lagi', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
          ),
        ],
      );
    }
    return Form(
      key: _formKey,
      child: BkAuthScaffold(
        title: 'Lupa password',
        subtitle: 'Masukkan email owner-mu. Kami kirim link untuk atur password baru.',
        pose: MascotPose.thinking,
        showBack: true,
        fields: [
          BkAuthField(
            controller: _email,
            label: 'Email owner',
            icon: Icons.mail_outline,
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.email, AutofillHints.username],
            onSubmitted: _busy ? null : _submit,
            validator: bkValidateEmail,
          ),
          const SizedBox(height: 20),
          BkAuthButton(label: 'Kirim link reset', loading: _busy, onPressed: _submit),
        ],
      ),
    );
  }
}
