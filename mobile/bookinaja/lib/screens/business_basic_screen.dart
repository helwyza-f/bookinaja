import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/mascot.dart';
import '../ui/toast.dart';
import '../widgets/adaptive_page.dart';
import 'landing_preview_screen.dart';

/// Layar fokus "Identitas dasar" - teks identitas publik + kontak + konten hero.
/// Slogan, tagline, tentang, WhatsApp (wajib untuk tayang), telepon & email
/// (opsional), PLUS konten hero halaman: deskripsi hero, fitur (chips), dan
/// Keunggulan Utama - dipindah ke sini dari "Konten halaman" agar identitas &
/// hero (yang tampil paling atas di landing) dikelola di satu tempat.
///
/// Simpan mengirim profil PENUH (UpdateProfile menimpa) agar field lain tak
/// terhapus, plus PATCH page-builder terpisah untuk deskripsi hero & keunggulan
/// (hanya bila berubah).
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

  // Konten hero (page-builder). Hanya tampil bila section-nya ada di landing.
  Map<String, dynamic>? _pb;
  String _previewUrl = '';
  final Set<String> _secTypes = {};
  final _heroDesc = TextEditingController();
  final _highTitle = TextEditingController();
  final _highDesc = TextEditingController();
  final Map<String, String> _secInit = {};

  // Fitur (chips) - bagian dari profil tenant, disimpan bersama saveProfile.
  final List<String> _features = [];
  final _featureInput = TextEditingController();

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
    for (final c in [
      _slogan, _tagline, _about, _whatsapp, _phone, _email,
      _heroDesc, _highTitle, _highDesc, _featureInput,
    ]) {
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
      final repo = context.read<SettingsRepository>();
      final p = await repo.getProfile();
      String s(String k) => '${p[k] ?? ''}';
      _profile = p;
      _slogan.text = s('slogan');
      _tagline.text = s('tagline');
      _about.text = s('about_us');
      _whatsapp.text = s('whatsapp_number');
      _phone.text = s('phone');
      _email.text = s('business_email');
      _features
        ..clear()
        ..addAll((p['features'] is List ? p['features'] as List : const [])
            .map((e) => '$e'.trim())
            .where((e) => e.isNotEmpty));
      // Konten hero opsional - ambil page-builder, jangan gagalkan seluruh layar.
      try {
        final pb = await repo.getPageBuilder();
        _pb = pb;
        _previewUrl = '${pb['preview_url'] ?? ''}';
        _secTypes
          ..clear()
          ..addAll(_pageSectionTypes(pb));
        final hero = _sectionProps(pb, 'hero');
        final high = _sectionProps(pb, 'highlights');
        _heroDesc.text = '${hero['description'] ?? ''}';
        _highTitle.text = '${high['title'] ?? ''}';
        _highDesc.text = '${high['description'] ?? ''}';
        _secInit['hero.description'] = _heroDesc.text;
        _secInit['highlights.title'] = _highTitle.text;
        _secInit['highlights.description'] = _highDesc.text;
      } catch (_) {
        // Page-builder tak terbaca → sembunyikan bagian hero, sisanya tetap jalan.
      }
      if (!mounted) return;
      setState(() => _loading = false);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  // --- Helper page-builder (disalin dari editor Konten halaman) ---

  Set<String> _pageSectionTypes(Map<String, dynamic> pb) {
    final page = pb['page'] is Map ? pb['page'] as Map : const {};
    final sections = page['sections'] is List ? page['sections'] as List : const [];
    return {
      for (final s in sections)
        if (s is Map && s['type'] != null) '${s['type']}',
    };
  }

  Map<String, dynamic> _sectionProps(Map<String, dynamic> pb, String type) {
    final page = pb['page'] is Map ? pb['page'] as Map : const {};
    final sections = page['sections'] is List ? page['sections'] as List : const [];
    for (final s in sections) {
      if (s is Map && '${s['type']}' == type && s['props'] is Map) {
        return Map<String, dynamic>.from(s['props'] as Map);
      }
    }
    return <String, dynamic>{};
  }

  void _setSectionProp(String type, String key, String value) {
    final pb = _pb;
    if (pb == null) return;
    final page = pb['page'] is Map ? pb['page'] as Map : null;
    final sections = page?['sections'] is List ? page!['sections'] as List : null;
    if (sections == null) return;
    for (final s in sections) {
      if (s is Map && '${s['type']}' == type) {
        final props = s['props'] is Map ? s['props'] as Map : (s['props'] = <String, dynamic>{});
        props[key] = value;
        return;
      }
    }
  }

  /// Buka pratinjau penuh yang otomatis scroll + highlight [field] di halaman.
  /// Pratinjau membaca data tersimpan di server, jadi kita simpan dulu isian
  /// terbaru (tanpa gate wajib) supaya perubahan langsung tercermin.
  Future<void> _openPreviewFocus(String field) async {
    if (_previewUrl.isEmpty || _saving) return;
    final ok = await _persist(validate: false);
    if (!ok || !mounted) return;
    final sep = _previewUrl.contains('?') ? '&' : '?';
    Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => LandingPreviewScreen(url: '$_previewUrl${sep}focus=$field'),
      fullscreenDialog: true,
    ));
  }

  void _addFeature() {
    final v = _featureInput.text.trim();
    if (v.isEmpty) return;
    if (_features.length >= 6) {
      BkToast.info(context, 'Maksimal 6 fitur');
      return;
    }
    setState(() {
      _features.add(v);
      _featureInput.clear();
    });
  }

  /// Simpan isian. [validate]=true memberlakukan gate field wajib (dipakai tombol
  /// Simpan). Untuk "Lihat di halaman" kita simpan apa adanya (validate=false)
  /// agar preview mencerminkan isian terbaru walau sebagian masih kosong.
  /// Return true bila tersimpan.
  Future<bool> _persist({required bool validate}) async {
    if (validate) {
      if (_slogan.text.trim().isEmpty || _tagline.text.trim().isEmpty || _about.text.trim().isEmpty) {
        BkToast.error(context, 'Slogan, tagline, dan tentang wajib diisi');
        return false;
      }
      if (_whatsapp.text.trim().isEmpty) {
        BkToast.error(context, 'Nomor WhatsApp wajib diisi');
        return false;
      }
    }
    setState(() => _saving = true);
    try {
      final repo = context.read<SettingsRepository>();
      final body = Map<String, dynamic>.from(_profile);
      body['slogan'] = _slogan.text.trim();
      body['tagline'] = _tagline.text.trim();
      body['about_us'] = _about.text.trim();
      body['whatsapp_number'] = _whatsapp.text.trim();
      body['phone'] = _phone.text.trim();
      body['business_email'] = _email.text.trim();
      body['features'] = List<String>.from(_features);
      await repo.saveProfile(body);
      _profile = body;

      // Konten hero (deskripsi hero + keunggulan) disimpan terpisah ke page-builder,
      // hanya bila berubah; page & theme dikirim utuh agar konfigurasi lain aman.
      final pb = _pb;
      if (pb != null) {
        final changes = <(String, String, String)>[
          if (_secTypes.contains('hero') && _heroDesc.text.trim() != (_secInit['hero.description'] ?? '').trim())
            ('hero', 'description', _heroDesc.text.trim()),
          if (_secTypes.contains('highlights') && _highTitle.text.trim() != (_secInit['highlights.title'] ?? '').trim())
            ('highlights', 'title', _highTitle.text.trim()),
          if (_secTypes.contains('highlights') && _highDesc.text.trim() != (_secInit['highlights.description'] ?? '').trim())
            ('highlights', 'description', _highDesc.text.trim()),
        ];
        if (changes.isNotEmpty) {
          for (final c in changes) {
            _setSectionProp(c.$1, c.$2, c.$3);
            _secInit['${c.$1}.${c.$2}'] = c.$3;
          }
          await repo.savePageBuilder(page: pb['page'] ?? const {}, theme: pb['theme'], bookingForm: pb['booking_form']);
        }
      }
      return true;
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
      return false;
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _save() async {
    final ok = await _persist(validate: true);
    if (!ok || !mounted) return;
    BkToast.success(context, 'Identitas tersimpan');
    Navigator.of(context).pop(true);
  }

  @override
  Widget build(BuildContext context) {
    final hasHero = _pb != null && _secTypes.contains('hero');
    final hasHighlights = _pb != null && _secTypes.contains('highlights');
    return AdaptivePage(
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
                      _field('SLOGAN', _slogan, 'mis. Kopi & suasana', wajib: true, previewField: 'slogan'),
                      _field('TAGLINE', _tagline, 'mis. Kopi diseduh dadakan tiap sore', wajib: true, previewField: 'tagline'),
                      // Deskripsi hero (konten hero) ditukar posisi dengan Tentang:
                      // hero desc di atas (dekat slogan/tagline hero), Tentang di bawah.
                      if (hasHero) ...[
                        _pbDefaultNote(),
                        const SizedBox(height: 12),
                        _field('DESKRIPSI HERO', _heroDesc,
                            'Kelola tampilan halaman publik yang lebih sesuai dengan karakter bisnis kamu.',
                            wajib: true, maxLines: 2, previewField: 'hero_desc'),
                      ],
                      // Fitur (chips) langsung setelah hero - sesuai urutan di
                      // landing (hero → chips keunggulan), baru kontak & tentang.
                      _featuresLabel(),
                      _featuresEditor(),
                      _field('WHATSAPP', _whatsapp, '08xxxxxxxxxx', wajib: true, keyboard: TextInputType.phone, previewField: 'whatsapp'),
                      _field('TELEPON', _phone, 'Nomor telepon (opsional, ≠ WhatsApp)', keyboard: TextInputType.phone),
                      _field('EMAIL BISNIS', _email, 'email kontak publik (opsional)',
                          keyboard: TextInputType.emailAddress),
                      _field('TENTANG', _about, 'Deskripsi singkat bisnismu', wajib: true, maxLines: 4, previewField: 'about_us'),
                      if (hasHighlights) ...[
                        if (!hasHero) ...[
                          _pbDefaultNote(),
                          const SizedBox(height: 12),
                        ],
                        _sectionLabel('KEUNGGULAN UTAMA', previewField: 'highlights'),
                        _field('Judul', _highTitle, 'Kenapa orang pilih tempat ini'),
                        _field('Deskripsi', _highDesc,
                            'Informasi yang penting buat customer dibikin singkat, jadi orang cepat paham apa yang menarik dari tempat ini.',
                            maxLines: 3),
                      ],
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

  /// Catatan "teks abu-abu = default" untuk field page-builder.
  Widget _pbDefaultNote() => Container(
        padding: const EdgeInsets.all(11),
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
        child: Row(children: [
          const Icon(Icons.info_outline_rounded, size: 15, color: BK.ink3),
          const SizedBox(width: 8),
          Expanded(
            child: Text('Teks abu-abu = default yang sedang tampil. Biarkan kosong untuk pakai default, isi untuk mengganti.',
                style: BKText.hintN.copyWith(color: BK.ink2, height: 1.35)),
          ),
        ]),
      );

  /// Label seksi (kapital) + opsional tombol "Lihat di halaman".
  Widget _sectionLabel(String label, {String? previewField}) {
    final canPreview = previewField != null && _previewUrl.isNotEmpty;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8, top: 4),
      child: Row(children: [
        Text(label, style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: 1.1)),
        const Spacer(),
        if (canPreview) _previewLink(previewField),
      ]),
    );
  }

  Widget _previewLink(String field) => InkWell(
        onTap: () => _openPreviewFocus(field),
        borderRadius: BorderRadius.circular(BK.r6),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.visibility_outlined, size: 15, color: BK.accent),
            const SizedBox(width: 4),
            Text('Lihat di halaman', style: BKText.small.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
          ]),
        ),
      );

  Widget _featuresLabel() => _sectionLabel('FITUR (CHIPS DI ATAS)', previewField: 'features');

  /// Editor chips fitur (keunggulan) - tampil sebagai badge di hero.
  Widget _featuresEditor() {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Badge singkat keunggulan bisnismu. Isi minimal 1 (tampil sebagai chip di hero).',
            style: BKText.smallN.copyWith(height: 1.3)),
        const SizedBox(height: 8),
        if (_features.isNotEmpty)
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (var i = 0; i < _features.length; i++)
              Container(
                padding: const EdgeInsets.only(left: 12, right: 6, top: 7, bottom: 7),
                decoration: BoxDecoration(
                  color: BK.accentSoft,
                  borderRadius: BorderRadius.circular(BK.rSm),
                  border: Border.all(color: BK.accent.withValues(alpha: 0.4)),
                ),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Text(_features[i],
                      style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.accent)),
                  const SizedBox(width: 4),
                  InkWell(
                    borderRadius: BorderRadius.circular(BK.r20),
                    onTap: () => setState(() => _features.removeAt(i)),
                    child: const Icon(Icons.close_rounded, size: 15, color: BK.accent),
                  ),
                ]),
              ),
          ]),
        if (_features.isNotEmpty) const SizedBox(height: 10),
        Row(children: [
          Expanded(
            child: TextField(
              controller: _featureInput,
              enabled: !_saving,
              style: BKText.bodyLgN.copyWith(color: BK.ink),
              textInputAction: TextInputAction.done,
              onSubmitted: (_) => _addFeature(),
              decoration: InputDecoration(
                hintText: 'mis. Wi-Fi kencang',
                isDense: true,
                filled: true,
                fillColor: BK.card,
                contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent)),
              ),
            ),
          ),
          const SizedBox(width: 8),
          IconButton(
            onPressed: _addFeature,
            icon: const Icon(Icons.add_rounded, color: Colors.white),
            style: IconButton.styleFrom(
              backgroundColor: BK.accent,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rSm)),
              padding: const EdgeInsets.all(12),
            ),
          ),
        ]),
      ]),
    );
  }

  Widget _field(String label, TextEditingController c, String hint,
      {bool wajib = false, int maxLines = 1, TextInputType? keyboard, String? previewField}) {
    final canPreview = previewField != null && _previewUrl.isNotEmpty;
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
            const Spacer(),
            if (canPreview) _previewLink(previewField),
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
