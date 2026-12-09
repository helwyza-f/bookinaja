import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../ui/error_text.dart';
import '../../ui/toast.dart';
import '../../state/auth_controller.dart';

/// Kelola akun customer: edit profil (nama/email), ganti password, ganti nomor
/// WhatsApp (OTP). Semua aksi lewat [AuthController] yang membungkus repo auth.
class CustomerAccountScreen extends StatelessWidget {
  const CustomerAccountScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final c = context.watch<AuthController>().customer;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.card,
        elevation: 0,
        title: const Text('Kelola akun', style: TextStyle(fontWeight: FontWeight.w800, color: BK.ink)),
        iconTheme: const IconThemeData(color: BK.ink),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _group('Akun', [
            _row('Nama', c?.name ?? '-', () => _editProfileSheet(context)),
            _row('Email', (c?.email.isNotEmpty ?? false) ? c!.email : 'Tambah email', () => _editProfileSheet(context)),
            _row('WhatsApp', (c?.phone.isNotEmpty ?? false) ? c!.phone : 'Tambah nomor', () => _changePhoneSheet(context)),
          ]),
          const SizedBox(height: 22),
          _group('Keamanan', [
            _row('Password', 'Ganti', () => _changePasswordSheet(context)),
          ]),
          const SizedBox(height: 26),
          Padding(
            padding: EdgeInsets.only(left: 4, bottom: 8),
            child: Text('ZONA BAHAYA',
                style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 0.6)),
          ),
          Material(
            color: BK.critSoft,
            borderRadius: BorderRadius.circular(BK.radius),
            child: InkWell(
              borderRadius: BorderRadius.circular(BK.radius),
              onTap: () => _confirmDelete(context),
              child: Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(BK.radius),
                  border: Border.all(color: BK.crit.withValues(alpha: 0.4)),
                ),
                child: Row(children: [
                  Container(
                    width: 38,
                    height: 38,
                    decoration: BoxDecoration(color: BK.crit.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(BK.rSm)),
                    child: const Icon(Icons.delete_forever_outlined, size: 19, color: BK.crit),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Hapus akun', style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800, color: BK.crit)),
                        SizedBox(height: 1),
                        Text('Permanen. Nomor & email bebas dipakai daftar akun baru.',
                            style: BKText.captionN),
                      ],
                    ),
                  ),
                ]),
              ),
            ),
          ),
        ],
      ),
    );
  }

  // --- Hapus akun (ireversibel - konfirmasi ketik-ulang) ---
  void _confirmDelete(BuildContext context) {
    final auth = context.read<AuthController>();
    final confirmCtrl = TextEditingController();
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: BK.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (ctx) {
        bool busy = false;
        String? err;
        return StatefulBuilder(
          builder: (ctx, setLocal) => Padding(
            padding: EdgeInsets.only(
              left: 20, right: 20, top: 18, bottom: MediaQuery.of(ctx).viewInsets.bottom + 20,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Hapus akun?', style: BKText.t17.copyWith(color: BK.crit)),
                const SizedBox(height: 8),
                Text(
                  'Tindakan ini permanen dan tidak bisa dibatalkan. Profilmu dihapus dan '
                  'kamu keluar dari aplikasi. Nomor & email jadi bebas untuk mendaftar akun baru. '
                  'Riwayat transaksi tetap tercatat di tenant terkait.',
                  style: BKText.bodyMdN.copyWith(height: 1.5),
                ),
                const SizedBox(height: 14),
                Text('Ketik HAPUS untuk konfirmasi:',
                    style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink)),
                const SizedBox(height: 8),
                TextField(
                  controller: confirmCtrl,
                  textCapitalization: TextCapitalization.characters,
                  onChanged: (_) => setLocal(() => err = null),
                  style: BKText.bodyLgN.copyWith(color: BK.ink),
                  decoration: InputDecoration(
                    hintText: 'HAPUS',
                    isDense: true,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm)),
                  ),
                ),
                if (err != null) ...[
                  const SizedBox(height: 10),
                  Text(err!, style: BKText.bodySmN.copyWith(color: BK.crit)),
                ],
                const SizedBox(height: 16),
                FilledButton(
                  style: FilledButton.styleFrom(
                      backgroundColor: BK.crit, padding: const EdgeInsets.symmetric(vertical: 14), disabledBackgroundColor: BK.line),
                  onPressed: busy
                      ? null
                      : () async {
                          if (confirmCtrl.text.trim().toUpperCase() != 'HAPUS') {
                            setLocal(() => err = 'Ketik HAPUS persis untuk melanjutkan.');
                            return;
                          }
                          setLocal(() {
                            busy = true;
                            err = null;
                          });
                          try {
                            await auth.deleteCustomerAccount();
                            // Sukses → logout mengubah AuthGate; tutup sheet & layar.
                            if (ctx.mounted) Navigator.pop(ctx);
                          } catch (e) {
                            setLocal(() {
                              busy = false;
                              err = friendlyError(e);
                            });
                          }
                        },
                  child: Text(busy ? 'Menghapus…' : 'Hapus akun permanen',
                      style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _group(String title, List<Widget> rows) {
    final children = <Widget>[];
    for (var n = 0; n < rows.length; n++) {
      if (n > 0) children.add(const Divider(height: 1, indent: 16, color: BK.line));
      children.add(rows[n]);
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Padding(
        padding: const EdgeInsets.only(left: 4, bottom: 8),
        child: Text(title, style: BKText.bodySm.copyWith(color: BK.ink3, fontWeight: FontWeight.w700)),
      ),
      Material(
        color: BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        clipBehavior: Clip.antiAlias,
        child: Column(children: children),
      ),
    ]);
  }

  Widget _row(String label, String value, VoidCallback onTap) => InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
          child: Row(children: [
            Text(label, style: BKText.body.copyWith(color: BK.ink, fontWeight: FontWeight.w600)),
            const SizedBox(width: 12),
            Expanded(
              child: Text(value,
                  textAlign: TextAlign.right,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: BKText.body.copyWith(color: BK.ink3)),
            ),
            const SizedBox(width: 6),
            const Icon(Icons.chevron_right_rounded, size: 20, color: BK.ink3),
          ]),
        ),
      );

  void _editProfileSheet(BuildContext context) {
    final auth = context.read<AuthController>();
    final c = auth.customer;
    final nameCtrl = TextEditingController(text: c?.name ?? '');
    final emailCtrl = TextEditingController(text: c?.email ?? '');
    _sheet(
      context,
      title: 'Edit profil',
      fields: [
        _field(nameCtrl, 'Nama'),
        _field(emailCtrl, 'Email', keyboard: TextInputType.emailAddress),
      ],
      onSubmit: () => auth.updateCustomerProfile(name: nameCtrl.text, email: emailCtrl.text),
      success: 'Profil diperbarui',
    );
  }

  // --- Ganti password ---
  void _changePasswordSheet(BuildContext context) {
    final auth = context.read<AuthController>();
    final curCtrl = TextEditingController();
    final newCtrl = TextEditingController();
    _sheet(
      context,
      title: 'Ganti password',
      fields: [
        _field(curCtrl, 'Password saat ini', obscure: true),
        _field(newCtrl, 'Password baru', obscure: true),
      ],
      validate: () {
        if (curCtrl.text.isEmpty || newCtrl.text.isEmpty) return 'Kedua kolom wajib diisi.';
        if (newCtrl.text.length < 6) return 'Password baru minimal 6 karakter.';
        return null;
      },
      onSubmit: () => auth.updateCustomerPassword(current: curCtrl.text, next: newCtrl.text),
      success: 'Password diperbarui',
    );
  }

  // --- Ganti nomor WhatsApp (2 langkah: minta OTP → verifikasi) ---
  void _changePhoneSheet(BuildContext context) {
    final auth = context.read<AuthController>();
    final phoneCtrl = TextEditingController();
    final codeCtrl = TextEditingController();
    bool otpSent = false;

    showModalBottomSheet<void>(
      context: context,
      backgroundColor: BK.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (ctx) {
        bool busy = false;
        String? err;
        return StatefulBuilder(
          builder: (ctx, setLocal) => Padding(
            padding: EdgeInsets.only(
              left: 20,
              right: 20,
              top: 18,
              bottom: MediaQuery.of(ctx).viewInsets.bottom + 20,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Ganti nomor WhatsApp',
                    style: BKText.t17),
                const SizedBox(height: 4),
                Text(
                  otpSent
                      ? 'Masukkan kode OTP yang dikirim ke nomor baru.'
                      : 'Kami akan mengirim OTP ke nomor WhatsApp baru untuk verifikasi.',
                  style: BKText.bodySmN,
                ),
                const SizedBox(height: 14),
                _field(phoneCtrl, 'Nomor WhatsApp baru', keyboard: TextInputType.phone, enabled: !otpSent),
                if (otpSent) ...[
                  const SizedBox(height: 10),
                  _field(codeCtrl, 'Kode OTP', keyboard: TextInputType.number),
                ],
                if (err != null) ...[
                  const SizedBox(height: 10),
                  Text(err!, style: BKText.bodySmN.copyWith(color: BK.crit)),
                ],
                const SizedBox(height: 16),
                FilledButton(
                  style: FilledButton.styleFrom(
                      backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 14)),
                  onPressed: busy
                      ? null
                      : () async {
                          if (phoneCtrl.text.trim().isEmpty) {
                            setLocal(() => err = 'Nomor WhatsApp wajib diisi.');
                            return;
                          }
                          if (otpSent && codeCtrl.text.trim().isEmpty) {
                            setLocal(() => err = 'Kode OTP wajib diisi.');
                            return;
                          }
                          setLocal(() {
                            busy = true;
                            err = null;
                          });
                          try {
                            if (!otpSent) {
                              await auth.requestCustomerPhoneChange(phoneCtrl.text);
                              setLocal(() {
                                otpSent = true;
                                busy = false;
                              });
                            } else {
                              await auth.verifyCustomerPhoneChange(
                                  newPhone: phoneCtrl.text, code: codeCtrl.text);
                              if (ctx.mounted) Navigator.pop(ctx);
                              if (context.mounted) {
                                BkToast.success(context, 'Nomor WhatsApp diperbarui');
                              }
                            }
                          } catch (e) {
                            setLocal(() {
                              busy = false;
                              err = friendlyError(e);
                            });
                          }
                        },
                  child: Text(busy
                      ? 'Memproses…'
                      : otpSent
                          ? 'Verifikasi & simpan'
                          : 'Kirim OTP'),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  // --- Sheet form generik (edit profil / password) ---
  void _sheet(
    BuildContext context, {
    required String title,
    required List<Widget> fields,
    required Future<void> Function() onSubmit,
    required String success,
    String? Function()? validate,
  }) {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: BK.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20))),
      builder: (ctx) {
        bool busy = false;
        String? err;
        return StatefulBuilder(
          builder: (ctx, setLocal) => Padding(
            padding: EdgeInsets.only(
              left: 20,
              right: 20,
              top: 18,
              bottom: MediaQuery.of(ctx).viewInsets.bottom + 20,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(title, style: BKText.t17),
                const SizedBox(height: 14),
                for (final f in fields) ...[f, const SizedBox(height: 10)],
                if (err != null) ...[
                  Text(err!, style: BKText.bodySmN.copyWith(color: BK.crit)),
                  const SizedBox(height: 10),
                ],
                const SizedBox(height: 4),
                FilledButton(
                  style: FilledButton.styleFrom(
                      backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 14)),
                  onPressed: busy
                      ? null
                      : () async {
                          final v = validate?.call();
                          if (v != null) {
                            setLocal(() => err = v);
                            return;
                          }
                          setLocal(() {
                            busy = true;
                            err = null;
                          });
                          try {
                            await onSubmit();
                            if (ctx.mounted) Navigator.pop(ctx);
                            if (context.mounted) {
                              BkToast.success(context, success);
                            }
                          } catch (e) {
                            setLocal(() {
                              busy = false;
                              err = friendlyError(e);
                            });
                          }
                        },
                  child: Text(busy ? 'Menyimpan…' : 'Simpan'),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _field(
    TextEditingController ctrl,
    String label, {
    bool obscure = false,
    bool enabled = true,
    TextInputType? keyboard,
  }) =>
      TextField(
        controller: ctrl,
        obscureText: obscure,
        enabled: enabled,
        keyboardType: keyboard,
        style: BKText.bodyLgN.copyWith(color: BK.ink),
        decoration: InputDecoration(
          labelText: label,
          isDense: true,
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm)),
        ),
      );
}
