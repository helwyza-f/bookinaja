import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../repositories/customers_repository.dart';
import '../state/auth_controller.dart';
import '../theme.dart';
import '../ui/auth_kit.dart';
import '../ui/toast.dart';

/// Lengkapi No. WhatsApp owner. Muncul sebelum form buat bisnis bila akun
/// belum punya nomor (jalur Google/Apple tak menanyakannya). Nomor dicek aktif di
/// WhatsApp (pola sama dengan layar daftar) sebelum disimpan.
class AccountPhoneScreen extends StatefulWidget {
  const AccountPhoneScreen({super.key, required this.onBack});

  final VoidCallback onBack;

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
        final ok = await context.read<CustomersRepository>().validatePhone(_fullPhone);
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
      await context.read<AuthController>().saveAccountPhone(_fullPhone);
      if (mounted) BkToast.success(context, 'Nomor WhatsApp disimpan');
    } catch (e) {
      if (mounted) BkToast.error(context, '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  // Normalisasi input: buang 0 / 62 di depan (prefix +62 sudah tampil).
  String get _fullPhone {
    var d = _phone.text.replaceAll(RegExp(r'[^0-9]'), '');
    if (d.startsWith('62')) d = d.substring(2);
    if (d.startsWith('0')) d = d.substring(1);
    return d.isEmpty ? '' : '62$d';
  }

  @override
  Widget build(BuildContext context) {
    final acc = context.watch<AuthController>().account;
    final first = (acc?.name ?? '').trim().split(' ').first;
    final (Color tone, IconData icon, String msg) = switch (_status) {
      'validating' => (BK.ink3, Icons.hourglass_top_rounded, 'Mengecek nomor di WhatsApp…'),
      'valid' => (BK.live, Icons.check_circle_rounded, 'Nomor aktif di WhatsApp'),
      'invalid' => (BK.crit, Icons.error_rounded, 'Nomor ini tidak terdaftar di WhatsApp'),
      _ => (BK.ink3, Icons.info_outline_rounded, 'Kami cek otomatis, tanpa kode OTP.'),
    };

    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        scrolledUnderElevation: 0,
        foregroundColor: BK.ink,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded),
          tooltip: 'Kembali',
          onPressed: _saving ? null : widget.onBack,
        ),
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(24, 24, 24, 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Form(
                key: _formKey,
                child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  Center(
                    child: Container(
                      width: 64,
                      height: 64,
                      decoration: BoxDecoration(color: BK.liveSoft, borderRadius: BorderRadius.circular(BK.r20)),
                      child: const BkWhatsappIcon(size: 30, color: BK.live),
                    ),
                  ),
                  const SizedBox(height: 18),
                  Text(first.isEmpty ? 'Satu langkah lagi' : 'Hai $first, satu langkah lagi',
                      textAlign: TextAlign.center, style: BKText.h1.copyWith(fontSize: 22)),
                  const SizedBox(height: 8),
                  const Text(
                    'Isi nomor kamu sendiri sebagai owner, bukan nomor admin/toko. Untuk info akun & bantuan, tidak ditampilkan ke pelanggan.',
                    textAlign: TextAlign.center,
                    style: BKText.bodySmN,
                  ),
                  const SizedBox(height: 24),
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: BK.card,
                      borderRadius: BorderRadius.circular(BK.r16),
                      border: Border.all(color: BK.line),
                    ),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      const Text('No. WhatsApp pribadi kamu (owner)', style: BKText.bodyMd),
                      const SizedBox(height: 8),
                      Container(
                        decoration: BoxDecoration(
                          color: BK.bg,
                          borderRadius: BorderRadius.circular(BK.r14),
                          border: Border.all(
                            color: _status == 'invalid' ? BK.crit : (_status == 'valid' ? BK.live : BK.line),
                            width: _status == 'idle' ? 1 : 1.5,
                          ),
                        ),
                        child: Row(children: [
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
                            decoration: const BoxDecoration(border: Border(right: BorderSide(color: BK.line))),
                            child: Text('+62', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w700)),
                          ),
                          Expanded(
                            child: TextFormField(
                              controller: _phone,
                              autofocus: true,
                              keyboardType: TextInputType.phone,
                              textInputAction: TextInputAction.done,
                              autofillHints: const [AutofillHints.telephoneNumber],
                              onChanged: _onChanged,
                              onFieldSubmitted: (_) => _status == 'valid' ? _save() : null,
                              style: BKText.titleSm.copyWith(fontWeight: FontWeight.w700, letterSpacing: .5),
                              decoration: const InputDecoration(
                                hintText: '812 3456 7890',
                                border: InputBorder.none,
                                contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 15),
                              ),
                              validator: (v) {
                                if (v == null || v.trim().isEmpty) return 'No. WhatsApp wajib diisi';
                                if (_status != 'valid') return 'Pastikan nomor WhatsApp aktif dulu.';
                                return null;
                              },
                            ),
                          ),
                          if (_suffix() != null) Padding(padding: const EdgeInsets.only(right: 12), child: _suffix()),
                        ]),
                      ),
                      const SizedBox(height: 10),
                      Row(children: [
                        Icon(icon, size: 16, color: tone),
                        const SizedBox(width: 6),
                        Expanded(child: Text(msg, style: BKText.captionN.copyWith(color: tone, fontWeight: FontWeight.w600))),
                      ]),
                    ]),
                  ),
                  const SizedBox(height: 18),
                  FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: BK.accent,
                      disabledBackgroundColor: BK.line,
                      padding: const EdgeInsets.symmetric(vertical: 15),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                    ),
                    onPressed: _status == 'valid' && !_saving ? _save : null,
                    child: _saving
                        ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                        : const Text('Simpan & lanjut', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                  ),
                  const SizedBox(height: 22),
                  if (acc != null)
                    Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                      Flexible(
                        child: Text('Masuk sebagai ${acc.email}',
                            maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.captionN),
                      ),
                      TextButton(
                        onPressed: () {
                          final auth = context.read<AuthController>();
                          // Layar ini di atas root: tutup dulu agar login terlihat.
                          Navigator.of(context).popUntil((r) => r.isFirst);
                          auth.logout();
                        },
                        child: const Text('Keluar', style: TextStyle(color: BK.crit, fontWeight: FontWeight.w700)),
                      ),
                    ]),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
