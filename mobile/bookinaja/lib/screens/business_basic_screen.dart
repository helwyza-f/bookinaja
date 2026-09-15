import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/toast.dart';
import '../widgets/adaptive_page.dart';

/// Layar fokus "Identitas dasar" — teks identitas publik + kontak: slogan,
/// tagline, tentang, WhatsApp (wajib untuk tayang), telepon & email (opsional).
/// Satu-satunya editor untuk field ini (dikeluarkan dari editor landing agar
/// tiap langkah Setup fokus). Simpan mengirim profil PENUH (UpdateProfile
/// menimpa) agar field lain (nama, kategori, landing, lokasi) tak terhapus.
class BusinessBasicScreen extends StatefulWidget {
  const BusinessBasicScreen({super.key});
  @override
  State<BusinessBasicScreen> createState() => _BusinessBasicScreenState();
}

class _BusinessBasicScreenState extends State<BusinessBasicScreen> {
  final _slogan = TextEditingController();
  final _tagline = TextEditingController();
  final _about = TextEditingController();
  final _whatsapp = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  Map<String, dynamic> _profile = {};

  bool _loading = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in [_slogan, _tagline, _about, _whatsapp, _phone, _email]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final p = await context.read<SettingsRepository>().getProfile();
      String s(String k) => '${p[k] ?? ''}';
      setState(() {
        _profile = p;
        _slogan.text = s('slogan');
        _tagline.text = s('tagline');
        _about.text = s('about_us');
        _whatsapp.text = s('whatsapp_number');
        _phone.text = s('phone');
        _email.text = s('business_email');
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _save() async {
    if (_slogan.text.trim().isEmpty || _tagline.text.trim().isEmpty || _about.text.trim().isEmpty) {
      BkToast.error(context, 'Slogan, tagline, dan tentang wajib diisi');
      return;
    }
    if (_whatsapp.text.trim().isEmpty) {
      BkToast.error(context, 'Nomor WhatsApp wajib diisi');
      return;
    }
    setState(() => _saving = true);
    try {
      final body = Map<String, dynamic>.from(_profile);
      body['slogan'] = _slogan.text.trim();
      body['tagline'] = _tagline.text.trim();
      body['about_us'] = _about.text.trim();
      body['whatsapp_number'] = _whatsapp.text.trim();
      body['phone'] = _phone.text.trim();
      body['business_email'] = _email.text.trim();
      await context.read<SettingsRepository>().saveProfile(body);
      if (!mounted) return;
      BkToast.success(context, 'Identitas tersimpan');
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AdaptivePage(
      maxWidth: 560,
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          elevation: 0,
          scrolledUnderElevation: 0,
          title: const Text('Identitas dasar', style: BKText.title),
        ),
        body: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? StateView(
                    mascot: MascotPose.error,
                    icon: Icons.wifi_off_rounded,
                    color: BK.crit,
                    title: 'Gagal memuat',
                    hint: _error,
                    action: FilledButton(
                      style: FilledButton.styleFrom(backgroundColor: BK.accent),
                      onPressed: _load,
                      child: const Text('Coba lagi'),
                    ),
                  )
                : ListView(
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
                    children: [
                      Text('Teks ini tampil di halaman publik & jadi cara pelanggan menghubungimu.',
                          style: BKText.bodyN.copyWith(color: BK.ink2)),
                      const SizedBox(height: 16),
                      _field('SLOGAN', _slogan, 'mis. Kopi & suasana', wajib: true),
                      _field('TAGLINE', _tagline, 'mis. Kopi diseduh dadakan tiap sore', wajib: true),
                      _field('TENTANG', _about, 'Deskripsi singkat bisnismu', wajib: true, maxLines: 4),
                      _field('WHATSAPP', _whatsapp, '08xxxxxxxxxx', wajib: true, keyboard: TextInputType.phone),
                      _field('TELEPON', _phone, 'Nomor telepon (opsional, ≠ WhatsApp)', keyboard: TextInputType.phone),
                      _field('EMAIL BISNIS', _email, 'email kontak publik (opsional)',
                          keyboard: TextInputType.emailAddress),
                    ],
                  ),
        bottomNavigationBar: (_loading || _error != null)
            ? null
            : SafeArea(
                minimum: const EdgeInsets.fromLTRB(20, 8, 20, 16),
                child: FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: BK.accent,
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
                  ),
                  onPressed: _saving ? null : _save,
                  child: _saving
                      ? const SizedBox(
                          height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2.2, color: Colors.white))
                      : Text('Simpan', style: BKText.h3.copyWith(color: Colors.white)),
                ),
              ),
      ),
    );
  }

  Widget _field(String label, TextEditingController c, String hint,
      {bool wajib = false, int maxLines = 1, TextInputType? keyboard}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Text(label, style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 1.1)),
            if (wajib) ...[
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r6)),
                child: Text('Wajib',
                    style: BKText.micro.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
              ),
            ],
          ]),
          const SizedBox(height: 8),
          TextField(
            controller: c,
            enabled: !_saving,
            maxLines: maxLines,
            keyboardType: keyboard,
            style: BKText.bodyN,
            decoration: InputDecoration(
              hintText: hint,
              hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
              filled: true,
              fillColor: BK.card,
              contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
              enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(BK.r14), borderSide: const BorderSide(color: BK.line)),
              focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(BK.r14), borderSide: const BorderSide(color: BK.accent, width: 1.6)),
            ),
          ),
        ],
      ),
    );
  }
}
