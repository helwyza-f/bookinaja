import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../theme.dart';
import '../../ui/error_text.dart';
import '../../ui/toast.dart';
import 'package:image_picker/image_picker.dart';
import '../../state/auth_controller.dart';
import '../../ui/google_auth_service.dart';

/// Kelola akun customer: edit profil (nama/email), ganti password, ganti nomor
/// WhatsApp (OTP). Semua aksi lewat [AuthController] yang membungkus repo auth.
class CustomerAccountScreen extends StatefulWidget {
  const CustomerAccountScreen({super.key});
  @override
  State<CustomerAccountScreen> createState() => _CustomerAccountScreenState();
}

class _CustomerAccountScreenState extends State<CustomerAccountScreen> {
  bool _emailVerified = false;
  bool _hasGoogle = false;
  bool _hasPassword = true;
  bool _uploading = false;

  @override
  void initState() {
    super.initState();
    _loadSettings();
  }

  Future<void> _loadSettings() async {
    try {
      final d = await context.read<AuthController>().customerSettings();
      final cust = d['customer'] is Map ? d['customer'] as Map : const {};
      final methods = (d['identity_methods'] as List?)?.map((e) => '$e').toList() ?? const <String>[];
      if (!mounted) return;
      setState(() {
        _emailVerified = '${cust['email_verified_at'] ?? ''}'.isNotEmpty;
        _hasGoogle = methods.contains('google');
        _hasPassword = d['has_password'] != false;
      });
    } catch (_) {}
  }

  Future<void> _pickAvatar() async {
    final x = await ImagePicker().pickImage(source: ImageSource.gallery, imageQuality: 80, maxWidth: 800);
    if (x == null || !mounted) return;
    setState(() => _uploading = true);
    try {
      await context.read<AuthController>().uploadCustomerAvatar(x.path);
      if (mounted) BkToast.success(context, 'Foto diperbarui');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal upload foto', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  Future<void> _linkGoogle() async {
    if (_hasGoogle) return;
    try {
      final token = await GoogleAuthService.signInIdToken();
      if (token == null || !mounted) return;
      await context.read<AuthController>().linkCustomerGoogle(token);
      if (!mounted) return;
      setState(() => _hasGoogle = true);
      BkToast.success(context, 'Google terhubung');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menghubungkan Google', subtitle: '$e');
    }
  }

  void _forgotPasswordSheet(BuildContext context) {
    final auth = context.read<AuthController>();
    final phone = auth.customer?.phone ?? '';
    if (phone.isEmpty) {
      BkToast.error(context, 'Tambah nomor WhatsApp dulu');
      return;
    }
    _sheet(
      context,
      title: 'Reset password',
      fields: [Text('Kode OTP akan dikirim ke WhatsApp $phone.', style: BKText.bodySm.copyWith(color: BK.ink3))],
      onSubmit: () async {
        await auth.requestCustomerPasswordReset(phone);
        Future.delayed(const Duration(milliseconds: 350), () {
          if (mounted) _resetVerifySheet(this.context, phone);
        });
      },
      success: 'Kode dikirim ke WhatsApp',
    );
  }

  void _resetVerifySheet(BuildContext context, String phone) {
    final auth = context.read<AuthController>();
    final codeCtrl = TextEditingController();
    final newCtrl = TextEditingController();
    _sheet(
      context,
      title: 'Masukkan kode',
      fields: [
        _field(codeCtrl, 'Kode OTP 6 digit', keyboard: TextInputType.number),
        _field(newCtrl, 'Password baru', obscure: true),
      ],
      validate: () {
        if (codeCtrl.text.trim().length < 4) return 'Kode OTP belum lengkap.';
        if (newCtrl.text.length < 6) return 'Password baru minimal 6 karakter.';
        return null;
      },
      onSubmit: () async {
        await auth.verifyCustomerPasswordReset(phone: phone, code: codeCtrl.text.trim(), newPassword: newCtrl.text);
        if (mounted) setState(() => _hasPassword = true);
      },
      success: 'Password diperbarui',
    );
  }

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
          Row(children: [
            GestureDetector(
              onTap: _uploading ? null : _pickAvatar,
              child: Stack(children: [
                CircleAvatar(
                  radius: 32,
                  backgroundColor: BK.accent,
                  backgroundImage: (c?.avatarUrl.isNotEmpty ?? false) ? NetworkImage(c!.avatarUrl) : null,
                  child: (c?.avatarUrl.isEmpty ?? true)
                      ? Text((c?.name.isNotEmpty ?? false) ? c!.name[0].toUpperCase() : 'C',
                          style: BKText.h2.copyWith(color: BK.card))
                      : null,
                ),
                Positioned(
                  right: 0,
                  bottom: 0,
                  child: Container(
                    width: 24,
                    height: 24,
                    decoration: BoxDecoration(color: BK.card, shape: BoxShape.circle, border: Border.all(color: BK.bg, width: 2)),
                    child: _uploading
                        ? const Padding(padding: EdgeInsets.all(4), child: CircularProgressIndicator(strokeWidth: 2))
                        : const Icon(Icons.photo_camera_outlined, size: 13, color: BK.ink2),
                  ),
                ),
              ]),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(c?.name ?? 'Customer', maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: BKText.h3.copyWith(fontWeight: FontWeight.w800)),
                GestureDetector(
                  onTap: _uploading ? null : _pickAvatar,
                  child: Text('Ganti foto', style: BKText.bodySm.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
                ),
              ]),
            ),
          ]),
          const SizedBox(height: 24),
          _group('Akun', [
            _row('Nama', c?.name ?? '-', () => _editProfileSheet(context)),
            _row('Email', (c?.email.isNotEmpty ?? false) ? c!.email : 'Tambah email', () => _editProfileSheet(context),
                hint: (c?.email.isNotEmpty ?? false) ? (_emailVerified ? 'Terverifikasi' : 'Belum verifikasi') : null,
                ok: _emailVerified),
            _row('WhatsApp', (c?.phone.isNotEmpty ?? false) ? c!.phone : 'Tambah nomor', () => _changePhoneSheet(context)),
            _row('Google', _hasGoogle ? 'Terhubung' : 'Hubungkan', _linkGoogle,
                hint: _hasGoogle ? 'Bisa masuk pakai Google' : null, ok: true),
          ]),
          const SizedBox(height: 22),
          _group('Keamanan', [
            _row('Password', _hasPassword ? 'Ganti' : 'Buat password',
                () => _hasPassword ? _changePasswordSheet(context) : _forgotPasswordSheet(context)),
            _row('Lupa password', 'Reset via WA', () => _forgotPasswordSheet(context)),
          ]),
          const SizedBox(height: 22),
          Material(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.radius),
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: () {
                Navigator.of(context).popUntil((r) => r.isFirst);
                context.read<AuthController>().logout();
              },
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 15),
                child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                  const Icon(Icons.logout_rounded, size: 18, color: BK.crit),
                  const SizedBox(width: 8),
                  Text('Keluar', style: BKText.body.copyWith(color: BK.crit, fontWeight: FontWeight.w700)),
                ]),
              ),
            ),
          ),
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

  Widget _row(String label, String value, VoidCallback onTap, {String? hint, bool ok = true}) => InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
          child: Row(children: [
            Text(label, style: BKText.body.copyWith(color: BK.ink, fontWeight: FontWeight.w600)),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Text(value,
                    textAlign: TextAlign.right,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.body.copyWith(color: BK.ink3)),
                if (hint != null)
                  Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                    Container(width: 6, height: 6, decoration: BoxDecoration(color: ok ? BK.live : BK.pend, shape: BoxShape.circle)),
                    const SizedBox(width: 5),
                    Text(hint, style: BKText.captionN.copyWith(color: BK.ink3)),
                  ]),
              ]),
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
