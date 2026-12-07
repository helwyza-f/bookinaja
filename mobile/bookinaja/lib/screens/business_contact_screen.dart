import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/toast.dart';
import '../widgets/adaptive_page.dart';

/// Layar fokus "Kontak & sosial" - paritas tab web (contact-location-section).
/// WhatsApp (wajib untuk tayang), telepon & email (opsional), Instagram, TikTok,
/// Google Maps embed. Alamat & titik peta TIDAK di sini (Informasi Usaha).
///
/// Simpan mengirim profil PENUH hasil getProfile() terbaru + field layar ini,
/// agar field lain tak terhapus.
class BusinessContactScreen extends StatefulWidget {
  const BusinessContactScreen({super.key});
  @override
  State<BusinessContactScreen> createState() => _BusinessContactScreenState();
}

class _BusinessContactScreenState extends State<BusinessContactScreen> {
  final _whatsapp = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  final _instagram = TextEditingController();
  final _tiktok = TextEditingController();
  final _mapEmbed = TextEditingController();
  final List<_Social> _socials = [];
  static const _platforms = [
    (value: 'facebook', label: 'Facebook'),
    (value: 'x', label: 'X (Twitter)'),
    (value: 'youtube', label: 'YouTube'),
    (value: 'threads', label: 'Threads'),
    (value: 'website', label: 'Website'),
    (value: 'lainnya', label: 'Lainnya'),
  ];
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
    for (final c in [_whatsapp, _phone, _email, _instagram, _tiktok, _mapEmbed]) {
      c.dispose();
    }
    for (final x in _socials) {
      x.handle.dispose();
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
      _profile = p;
      _whatsapp.text = s('whatsapp_number');
      _phone.text = s('phone');
      _email.text = s('business_email');
      _instagram.text = s('instagram_url');
      _tiktok.text = s('tiktok_url');
      _mapEmbed.text = s('map_iframe_url');
      for (final x in _socials) {
        x.handle.dispose();
      }
      _socials.clear();
      final raw = p['socials'];
      if (raw is List) {
        for (final e in raw) {
          if (e is Map) {
            final plat = '${e['platform'] ?? ''}'.trim();
            final handle = '${e['handle'] ?? ''}'.trim();
            if (handle.isNotEmpty) _socials.add(_Social(plat.isEmpty ? 'facebook' : plat, handle));
          }
        }
      }
      if (mounted) setState(() => _loading = false);
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = '$e';
          _loading = false;
        });
      }
    }
  }

  Future<void> _save() async {
    if (_whatsapp.text.trim().isEmpty) {
      BkToast.error(context, 'Nomor WhatsApp wajib diisi');
      return;
    }
    setState(() => _saving = true);
    try {
      final body = Map<String, dynamic>.from(_profile)
        ..['whatsapp_number'] = _whatsapp.text.trim()
        ..['phone'] = _phone.text.trim()
        ..['business_email'] = _email.text.trim()
        ..['instagram_url'] = _instagram.text.trim()
        ..['tiktok_url'] = _tiktok.text.trim()
        ..['map_iframe_url'] = _mapEmbed.text.trim()
        ..['socials'] = [
          for (final x in _socials)
            if (x.handle.text.trim().isNotEmpty) {'platform': x.platform, 'handle': x.handle.text.trim()},
        ];
      await context.read<SettingsRepository>().saveProfile(body);
      _profile = body;
      if (!mounted) return;
      BkToast.success(context, 'Kontak tersimpan');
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
      child: Scaffold(
        backgroundColor: BK.bg,
        appBar: AppBar(
          backgroundColor: BK.bg,
          elevation: 0,
          scrolledUnderElevation: 0,
          centerTitle: false,
          title: const Text('Kontak & sosial', style: BKText.title),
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
                      Text('Cara pelanggan menghubungi & menemukanmu di media sosial.',
                          style: BKText.bodyN.copyWith(color: BK.ink2)),
                      const SizedBox(height: 16),
                      _field('WHATSAPP', _whatsapp, '08xxxxxxxxxx', wajib: true, keyboard: TextInputType.phone),
                      _field('TELEPON', _phone, 'Nomor telepon (opsional, ≠ WhatsApp)', keyboard: TextInputType.phone),
                      _field('EMAIL BISNIS', _email, 'email kontak publik (opsional)', keyboard: TextInputType.emailAddress),
                      _field('INSTAGRAM', _instagram, '@username atau URL'),
                      _field('TIKTOK', _tiktok, '@username atau URL'),
                      Text('MEDIA SOSIAL LAIN',
                          style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 1.1)),
                      const SizedBox(height: 8),
                      for (int i = 0; i < _socials.length; i++) _socialRow(i),
                      if (_socials.length < 4)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: TextButton.icon(
                            onPressed: _saving ? null : () => setState(() => _socials.add(_Social('facebook', ''))),
                            icon: const Icon(Icons.add_rounded, size: 18),
                            label: const Text('Tambah media sosial'),
                          ),
                        ),
                      const SizedBox(height: 12),
                      _field('GOOGLE MAPS EMBED', _mapEmbed, 'URL embed Google Maps (opsional)', keyboard: TextInputType.url),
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

  Widget _socialRow(int i) {
    final s = _socials[i];
    final known = _platforms.any((p) => p.value == s.platform) ? s.platform : 'lainnya';
    OutlineInputBorder brd(Color c) =>
        OutlineInputBorder(borderRadius: BorderRadius.circular(BK.r10), borderSide: BorderSide(color: c));
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.r10),
            border: Border.all(color: BK.line),
          ),
          child: DropdownButton<String>(
            value: known,
            isDense: true,
            underline: const SizedBox.shrink(),
            style: BKText.bodySm.copyWith(color: BK.ink, fontWeight: FontWeight.w600),
            items: [for (final p in _platforms) DropdownMenuItem(value: p.value, child: Text(p.label))],
            onChanged: (v) => setState(() => s.platform = v ?? 'lainnya'),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: TextField(
            controller: s.handle,
            style: BKText.bodyN,
            decoration: InputDecoration(
              hintText: '@username atau URL',
              hintStyle: BKText.bodyN.copyWith(color: BK.ink3),
              isDense: true,
              filled: true,
              fillColor: BK.card,
              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
              enabledBorder: brd(BK.line),
              focusedBorder: brd(BK.accent),
            ),
          ),
        ),
        IconButton(
          onPressed: () => setState(() {
            _socials[i].handle.dispose();
            _socials.removeAt(i);
          }),
          icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
        ),
      ]),
    );
  }

  Widget _field(String label, TextEditingController c, String hint,
      {bool wajib = false, TextInputType? keyboard}) {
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
                child: Text('Wajib', style: BKText.micro.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
              ),
            ],
          ]),
          const SizedBox(height: 8),
          TextField(
            controller: c,
            enabled: !_saving,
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

class _Social {
  _Social(this.platform, String handle) : handle = TextEditingController(text: handle);
  String platform;
  final TextEditingController handle;
}
