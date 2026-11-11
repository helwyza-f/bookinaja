import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../repositories/customers_repository.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../ui/auth_kit.dart';
import '../ui/toast.dart';

/// Lengkapi No. WhatsApp akun bisnis. Muncul setelah login/daftar bila akun
/// belum punya nomor (jalur Google tak menanyakannya). Nomor dicek aktif di
/// WhatsApp (pola sama dengan layar daftar) sebelum disimpan.
class AccountPhoneScreen extends StatefulWidget {
  const AccountPhoneScreen({super.key});

  @override
  State<AccountPhoneScreen> createState() => _AccountPhoneScreenState();
}

class _AccountPhoneScreenState extends State<AccountPhoneScreen> {
  final _formKey = GlobalKey<FormState>();
  final _phone = TextEditingController();
  String _status = 'idle'; // idle | validating | valid | invalid
  Timer? _timer;
  bool _saving = false;

  @override
  void dispose() {
    _phone.dispose();
    _timer?.cancel();
    super.dispose();
  }

  void _onChanged(String v) {
    _timer?.cancel();
    final digits = v.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.length < 9) {
      setState(() => _status = 'idle');
      return;
    }
    setState(() => _status = 'validating');
    _timer = Timer(const Duration(milliseconds: 700), () async {
      try {
        final ok = await context.read<CustomersRepository>().validatePhone(v.trim());
        if (mounted) setState(() => _status = ok ? 'valid' : 'invalid');
      } catch (_) {
        if (mounted) setState(() => _status = 'invalid');
      }
    });
  }

  Widget? _suffix() {
    switch (_status) {
      case 'validating':
        return const Padding(
          padding: EdgeInsets.all(14),
          child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)),
        );
      case 'valid':
        return const Icon(Icons.check_circle_rounded, color: BK.live, size: 20);
      case 'invalid':
        return const Icon(Icons.cancel_rounded, color: BK.crit, size: 20);
      default:
        return null;
    }
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate() || _saving) return;
    setState(() => _saving = true);
    try {
      await context.read<AuthController>().saveAccountPhone(_phone.text.trim());
      if (mounted) BkToast.success(context, 'Nomor WhatsApp disimpan');
    } catch (e) {
      if (mounted) BkToast.error(context, '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Form(
      key: _formKey,
      child: BkAuthScaffold(
        title: 'Lengkapi No. WhatsApp',
        subtitle: 'Dipakai untuk menghubungimu soal akun, langganan, dan bantuan. Cukup sekali.',
        compactHeader: true,
        fields: [
          BkAuthField(
            controller: _phone,
            label: 'No. WhatsApp',
            icon: Icons.chat_outlined,
            keyboardType: TextInputType.phone,
            textInputAction: TextInputAction.done,
            autofillHints: const [AutofillHints.telephoneNumber],
            onChanged: _onChanged,
            onSubmitted: _save,
            suffix: _suffix(),
            helperText: _status == 'invalid'
                ? 'Nomor ini tidak aktif di WhatsApp.'
                : (_status == 'valid' ? 'Nomor WhatsApp aktif.' : null),
            validator: (v) {
              if (v == null || v.trim().isEmpty) return 'No. WhatsApp wajib diisi';
              if (_status != 'valid') return 'Pastikan nomor WhatsApp aktif dulu.';
              return null;
            },
          ),
          const SizedBox(height: 20),
          BkAuthButton(
            label: 'Simpan & lanjut',
            loading: _saving,
            onPressed: _status == 'valid' ? _save : null,
          ),
          const SizedBox(height: 8),
          TextButton(
            onPressed: () => context.read<AuthController>().logout(),
            child: const Text('Keluar', style: TextStyle(color: BK.ink3)),
          ),
        ],
      ),
    );
  }
}
