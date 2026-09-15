import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../repositories/settings_repository.dart';
import 'landing_preview_screen.dart';
import 'location_picker_screen.dart';

/// Identitas & kontak bisnis (owner). Mengedit subset field profil tenant yang
/// paling sering diubah sambil jalan. Tersimpan lewat PUT /admin/profile (objek
/// Tenant utuh), jadi kita GET dulu, ubah field, lalu kirim map balik.
/// Penanda kebutuhan field pada gerbang publikasi.
enum _Badge { wajib, opsional }

/// Deskriptor field teks section page-builder. `tier` A = penting (atas),
/// B = bisa diisi nanti (bawah). Hanya dirender bila section-nya dipakai.
typedef _LT = ({String tier, String group, String type, String key, String label, String hint, int maxLines});

// hint = teks fallback asli yang dipakai frontend saat prop kosong, jadi
// placeholder input = persis yang sedang tampil di halaman. Kosongkan field
// = tetap pakai default ini.
const List<_LT> _kLandingFields = [
  (tier: 'A', group: 'DESKRIPSI HERO', type: 'hero', key: 'description', label: 'Deskripsi hero', hint: 'Kelola tampilan halaman publik yang lebih sesuai dengan karakter bisnis kamu.', maxLines: 2),
  (tier: 'A', group: 'KEUNGGULAN UTAMA', type: 'highlights', key: 'title', label: 'Judul', hint: 'Kenapa orang pilih tempat ini', maxLines: 1),
  (tier: 'A', group: 'KEUNGGULAN UTAMA', type: 'highlights', key: 'description', label: 'Deskripsi', hint: 'Informasi yang penting buat customer dibikin singkat, jadi orang cepat paham apa yang menarik dari tempat ini.', maxLines: 3),
  (tier: 'B', group: 'KATALOG', type: 'catalog', key: 'title', label: 'Judul', hint: 'Pilih Layanan', maxLines: 1),
  (tier: 'B', group: 'KATALOG', type: 'catalog', key: 'description', label: 'Deskripsi', hint: 'Tampilkan resource, paket, atau unit yang paling relevan untuk customer.', maxLines: 2),
  (tier: 'B', group: 'GALERI', type: 'gallery', key: 'eyebrow', label: 'Label kecil', hint: 'Visual Experience', maxLines: 1),
  (tier: 'B', group: 'GALERI', type: 'gallery', key: 'title', label: 'Judul', hint: 'Inside The Hub.', maxLines: 1),
  (tier: 'B', group: 'GALERI', type: 'gallery', key: 'description', label: 'Deskripsi', hint: 'Paragraf singkat (opsional)', maxLines: 2),
  (tier: 'B', group: "SECTION 'TENTANG KAMI'", type: 'about', key: 'eyebrow', label: 'Label kecil', hint: 'Nama section (mis. Tentang)', maxLines: 1),
  (tier: 'B', group: "SECTION 'TENTANG KAMI'", type: 'about', key: 'title', label: 'Judul', hint: 'Tentang <nama bisnis>', maxLines: 1),
  (tier: 'B', group: "SECTION 'TENTANG KAMI'", type: 'about', key: 'description', label: 'Deskripsi', hint: 'Default ambil dari field Tentang', maxLines: 3),
  (tier: 'B', group: 'TESTIMONI', type: 'testimonials', key: 'eyebrow', label: 'Label kecil', hint: 'Nama section', maxLines: 1),
  (tier: 'B', group: 'TESTIMONI', type: 'testimonials', key: 'title', label: 'Judul', hint: 'Kata pelanggan', maxLines: 1),
  (tier: 'B', group: 'FAQ', type: 'faq', key: 'eyebrow', label: 'Label kecil', hint: 'Nama section', maxLines: 1),
  (tier: 'B', group: 'FAQ', type: 'faq', key: 'title', label: 'Judul', hint: 'Pertanyaan yang sering muncul', maxLines: 1),
];

class BusinessIdentityScreen extends StatefulWidget {
  const BusinessIdentityScreen({super.key});

  @override
  State<BusinessIdentityScreen> createState() => _BusinessIdentityScreenState();
}

class _BusinessIdentityScreenState extends State<BusinessIdentityScreen> {
  // Kategori bisnis kanonik (backend keys). Selaras dengan
  // docs/kategori-bisnis-taxonomy.md & internal/tenant/category.go. Selain daftar
  // ini, tenant boleh mengetik kategori sendiri ("Lainnya"). model = booking|fnb.
  static const _categories = [
    (value: 'gaming_hub', label: 'Gaming & Rental', model: 'booking'),
    (value: 'sport_center', label: 'Olahraga & Lapangan', model: 'booking'),
    (value: 'creative_space', label: 'Studio Kreatif', model: 'booking'),
    (value: 'social_space', label: 'Ruang Sosial', model: 'booking'),
    (value: 'cafe', label: 'Cafe & Coffee Shop', model: 'fnb'),
    (value: 'restaurant', label: 'Restoran', model: 'fnb'),
    (value: 'rumah_makan', label: 'Rumah Makan / Warung', model: 'fnb'),
    (value: 'fast_food', label: 'Cepat Saji', model: 'fnb'),
    (value: 'bakery', label: 'Bakery & Dessert', model: 'fnb'),
    (value: 'kedai_minuman', label: 'Kedai Minuman / Boba', model: 'fnb'),
  ];

  // Aktif saat tenant memilih "Lainnya" (kategori custom di luar kanonik).
  bool _customCategory = false;
  final _customCat = TextEditingController();

  /// Normalisasi kategori custom → key stabil (samakan dgn backend
  /// NormalizeCustomCategory): lowercase, non-alnum → "_", rapikan, potong 50.
  static String _normalizeCustomCategory(String raw) {
    var s = raw.trim().toLowerCase();
    if (s.isEmpty) return '';
    s = s.replaceAll(RegExp(r'[^a-z0-9]+'), '_');
    s = s.replaceAll(RegExp(r'^_+|_+$'), '');
    if (s.length > 50) s = s.substring(0, 50).replaceAll(RegExp(r'_+$'), '');
    return s;
  }

  Map<String, dynamic>? _profile;
  bool _loading = true;
  bool _saving = false;
  bool _dirty = false;
  String? _error;

  // Controller per-field teks.
  final _name = TextEditingController();
  final _slogan = TextEditingController();
  final _tagline = TextEditingController();
  final _about = TextEditingController();
  final _whatsapp = TextEditingController();
  final _phone = TextEditingController();
  final _email = TextEditingController();
  final _address = TextEditingController();
  final _locNote = TextEditingController();
  final _instagram = TextEditingController();
  final _tiktok = TextEditingController();
  // Media sosial lain (fleksibel) — di luar IG/TikTok yg punya field khusus.
  final List<_Social> _socials = [];

  static const _socialPlatforms = [
    (value: 'facebook', label: 'Facebook'),
    (value: 'x', label: 'X (Twitter)'),
    (value: 'youtube', label: 'YouTube'),
    (value: 'threads', label: 'Threads'),
    (value: 'website', label: 'Website'),
    (value: 'lainnya', label: 'Lainnya'),
  ];
  String _category = '';
  // Koordinat lokasi (map picker). Null = belum ditandai di peta.
  double? _lat;
  double? _lng;

  // Anchor per field id → auto-scroll dari checklist ringkas ke input terkait.
  final Map<String, GlobalKey> _anchors = {};
  GlobalKey _anchorKey(String id) => _anchors.putIfAbsent(id, () => GlobalKey());

  Future<void> _scrollToField(String id) async {
    final ctx = _anchors[id]?.currentContext;
    if (ctx == null) return;
    await Scrollable.ensureVisible(
      ctx,
      duration: const Duration(milliseconds: 320),
      curve: Curves.easeOutCubic,
      alignment: 0.08, // sedikit di bawah header, tak mepet atas
    );
  }
  // URL pratinjau publik (sudah mengandung ?preview=1) untuk tombol
  // "Lihat di halaman" per field. Kosong = tombol disembunyikan.
  String _previewUrl = '';

  // Fitur (chips) — bagian dari profil tenant, disimpan bersama saveProfile.
  final List<String> _features = [];
  final _featureInput = TextEditingController();
  // Label CTA booking + teks section (hero desc, highlights) — hidup di
  // page-builder. State lengkap disimpan agar bisa dikirim balik utuh.
  final _cta = TextEditingController();
  Map<String, dynamic>? _pb;
  String _ctaInitial = '';
  // Editor teks section page-builder (data-driven). Key = "type.key".
  final Map<String, TextEditingController> _sec = {};
  final Map<String, String> _secInit = {};
  final Set<String> _secTypes = {}; // tipe section yang benar-benar dipakai tenant

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in [
      _name, _slogan, _tagline, _about, _whatsapp, _phone, _email, _address, _locNote, _instagram, _tiktok,
      _featureInput, _cta, _customCat,
    ]) {
      c.dispose();
    }
    for (final c in _sec.values) {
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
      _name.text = s('name');
      _slogan.text = s('slogan');
      _tagline.text = s('tagline');
      _about.text = s('about_us');
      _whatsapp.text = s('whatsapp_number');
      _phone.text = s('phone');
      _email.text = s('business_email');
      _address.text = s('address');
      _locNote.text = s('location_note');
      _instagram.text = s('instagram_url');
      _tiktok.text = s('tiktok_url');
      for (final x in _socials) {
        x.handle.dispose();
      }
      _socials.clear();
      final rawSocials = p['socials'];
      if (rawSocials is List) {
        for (final e in rawSocials) {
          if (e is Map) {
            final plat = '${e['platform'] ?? ''}'.trim();
            final handle = '${e['handle'] ?? ''}'.trim();
            if (handle.isNotEmpty) _socials.add(_Social(plat.isEmpty ? 'facebook' : plat, handle));
          }
        }
      }
      setState(() {
        _profile = p;
        _category = s('business_category');
        // Kategori tersimpan di luar kanonik → mode custom, isi field teksnya.
        final known = _categories.map((e) => e.value).toSet();
        if (_category.isNotEmpty && !known.contains(_category)) {
          _customCategory = true;
          _customCat.text = _category;
        }
        _lat = (p['latitude'] as num?)?.toDouble();
        _lng = (p['longitude'] as num?)?.toDouble();
        _features
          ..clear()
          ..addAll((p['features'] is List ? p['features'] as List : const [])
              .map((e) => '$e'.trim())
              .where((e) => e.isNotEmpty));
        _dirty = false;
        _loading = false;
      });
      // Preview opsional — ambil di latar, jangan blokir form.
      _loadPreviewUrl();
      // Tur singkat sekali-jalan menjelaskan ikon 👁 & 📍 (owner baru).
      _maybeShowLegend();
    } catch (e) {
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _loadPreviewUrl() async {
    try {
      final s = await context.read<SettingsRepository>().getPageBuilder();
      if (!mounted) return;
      final url = '${s['preview_url'] ?? ''}';
      final form = s['booking_form'] is Map ? Map<String, dynamic>.from(s['booking_form'] as Map) : <String, dynamic>{};
      setState(() {
        _pb = s;
        _cta.text = '${form['cta_button_label'] ?? ''}';
        _ctaInitial = _cta.text;
        _secTypes
          ..clear()
          ..addAll(_pageSectionTypes(s));
        // Siapkan controller per descriptor untuk section yang ada.
        final propsCache = <String, Map<String, dynamic>>{};
        for (final f in _kLandingFields) {
          if (!_secTypes.contains(f.type)) continue;
          final props = propsCache[f.type] ??= _sectionProps(s, f.type);
          final k = '${f.type}.${f.key}';
          final v = '${props[f.key] ?? ''}';
          (_sec[k] ??= TextEditingController()).text = v;
          _secInit[k] = v;
        }
        if (url.isNotEmpty) _previewUrl = url;
      });
    } catch (_) {
      // Diabaikan — tombol "Lihat di halaman" & editor CTA cukup disembunyikan.
    }
  }

  /// Kumpulan tipe section yang dipakai tenant (enabled/tidak tetap dihitung).
  Set<String> _pageSectionTypes(Map<String, dynamic> pb) {
    final page = pb['page'] is Map ? pb['page'] as Map : const {};
    final sections = page['sections'] is List ? page['sections'] as List : const [];
    return {
      for (final s in sections)
        if (s is Map && s['type'] != null) '${s['type']}',
    };
  }

  /// Props section pertama bertipe [type] dari state page-builder (read-only copy).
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

  /// Tulis balik [key]=[value] ke props section pertama bertipe [type] di _pb.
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
  /// preview_url sudah membawa ?preview=1, jadi tinggal tambah &focus=.
  void _openPreviewFocus(String field) {
    if (_previewUrl.isEmpty) return;
    final sep = _previewUrl.contains('?') ? '&' : '?';
    Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => LandingPreviewScreen(url: '$_previewUrl${sep}focus=$field'),
      fullscreenDialog: true,
    ));
  }

  Future<void> _save() async {
    if (_saving) return; // Cegah double-submit.
    final profile = _profile;
    if (profile == null) return;
    if (_name.text.trim().isEmpty) {
      BkToast.error(context, 'Nama bisnis wajib diisi');
      return;
    }
    // Kategori efektif: custom (dinormalisasi) atau kanonik terpilih.
    final effectiveCategory = _customCategory ? _normalizeCustomCategory(_customCat.text) : _category.trim();
    if (effectiveCategory.isEmpty) {
      BkToast.error(context, _customCategory ? 'Ketik nama kategori bisnismu' : 'Pilih kategori bisnis');
      return;
    }
    setState(() => _saving = true);
    // Merge field yang diedit ke objek profil (field lain dipertahankan).
    profile['name'] = _name.text.trim();
    profile['business_category'] = effectiveCategory;
    profile['slogan'] = _slogan.text.trim();
    profile['tagline'] = _tagline.text.trim();
    profile['about_us'] = _about.text.trim();
    profile['whatsapp_number'] = _whatsapp.text.trim();
    profile['phone'] = _phone.text.trim();
    profile['business_email'] = _email.text.trim();
    profile['address'] = _address.text.trim();
    profile['location_note'] = _locNote.text.trim();
    profile['latitude'] = _lat;
    profile['longitude'] = _lng;
    profile['instagram_url'] = _instagram.text.trim();
    profile['tiktok_url'] = _tiktok.text.trim();
    profile['socials'] = [
      for (final x in _socials)
        if (x.handle.text.trim().isNotEmpty) {'platform': x.platform, 'handle': x.handle.text.trim()},
    ];
    profile['features'] = List<String>.from(_features);
    try {
      final repo = context.read<SettingsRepository>();
      await repo.saveProfile(profile);
      // Teks page-builder (CTA + section) disimpan terpisah, hanya bila ada
      // yang berubah; page & theme dikirim utuh agar konfigurasi lain aman.
      final ctaChanged = _cta.text.trim() != _ctaInitial.trim();
      final changedSec = _sec.entries.where((e) => e.value.text.trim() != (_secInit[e.key] ?? '').trim()).toList();
      if (_pb != null && (ctaChanged || changedSec.isNotEmpty)) {
        final form = _pb!['booking_form'] is Map
            ? Map<String, dynamic>.from(_pb!['booking_form'] as Map)
            : <String, dynamic>{};
        form['cta_button_label'] = _cta.text.trim();
        for (final e in changedSec) {
          final dot = e.key.indexOf('.');
          _setSectionProp(e.key.substring(0, dot), e.key.substring(dot + 1), e.value.text.trim());
          _secInit[e.key] = e.value.text.trim();
        }
        await repo.savePageBuilder(page: _pb!['page'] ?? const {}, theme: _pb!['theme'], bookingForm: form);
        _ctaInitial = _cta.text.trim();
      }
      if (!mounted) return;
      // Tetap di form (tidak auto-keluar) — owner bisa lanjut edit bagian lain.
      setState(() {
        _dirty = false;
        _saving = false;
      });
      BkToast.success(context, 'Profil disimpan');
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_dirty,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final discard = await _confirmDiscard();
        if (!discard) return;
        if (!context.mounted) return;
        Navigator.of(context).pop();
      },
      child: _scaffold(context),
    );
  }

  Widget _scaffold(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Identitas & kontak',
            style: BKText.title),
        actions: (_loading || _error != null)
            ? null
            : [
                IconButton(
                  tooltip: 'Cara pakai',
                  icon: const Icon(Icons.help_outline_rounded, color: BK.ink2),
                  onPressed: _showLegend,
                ),
                IconButton(
                  tooltip: 'Reset semua isian',
                  icon: const Icon(Icons.restart_alt_rounded, color: BK.ink2),
                  onPressed: _resetAll,
                ),
                const SizedBox(width: 4),
              ],
      ),
      body: _loading
          ? const BKSettingsSkeleton()
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: BK.crit)),
                      const SizedBox(height: 12),
                      OutlinedButton(onPressed: _load, child: const Text('Coba lagi')),
                    ]),
                  ),
                )
              : SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 24),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                    _requirementBanner(),
                    const SizedBox(height: 16),
                    // Urutan mengikuti tampilan landing dari atas ke bawah:
                    // hero (slogan → nama → kategori → tagline), lalu Tentang,
                    // lalu kontak & lokasi. Slogan didahulukan karena tampil
                    // sebagai label kecil PALING ATAS (di atas nama) di hero.
                    _group('HERO · TAMPIL PALING ATAS'),
                    _field('Slogan', _slogan,
                        hint: 'mis. Kopi & suasana',
                        location: 'Label kecil paling atas (di atas nama)',
                        badge: _Badge.wajib,
                        field: 'slogan'),
                    _field('Nama bisnis', _name,
                        hint: 'mis. Kopi Senja',
                        location: 'Judul besar, tepat di bawah slogan',
                        badge: _Badge.wajib,
                        field: 'name'),
                    _categorySelector(),
                    _field('Tagline', _tagline,
                        hint: 'mis. Kopi diseduh dadakan tiap sore',
                        location: 'Kalimat di bawah nama',
                        badge: _Badge.wajib,
                        field: 'tagline'),
                    // Field hero landing (tampil di hero, tepat setelah tagline)
                    // — diletakkan di sini agar urutan form = urutan landing.
                    if (_pb != null) ...[
                      const SizedBox(height: 8),
                      _pbDefaultNote(),
                      const SizedBox(height: 12),
                      ..._landingGroups(tier: 'A', onlyTypes: const {'hero'}),
                      _group('FITUR (CHIPS DI ATAS)', field: 'features', badge: _Badge.wajib),
                      _featuresEditor(),
                      const SizedBox(height: 8),
                      _group('TOMBOL BOOKING'),
                      _field('Label tombol', _cta,
                          hint: 'mis. Cek ketersediaan',
                          location: 'Tombol besar di hero (CTA)',
                          badge: _Badge.wajib,
                          field: 'cta'),
                    ],
                    const SizedBox(height: 8),
                    _group('TENTANG · SECTION BAWAH'),
                    _field('Tentang', _about,
                        hint: 'Deskripsi singkat bisnismu',
                        maxLines: 4,
                        location: 'Paragraf di bagian bawah halaman',
                        badge: _Badge.wajib,
                        field: 'about_us'),
                    const SizedBox(height: 8),
                    _group('KONTAK & LOKASI · BAGIAN BAWAH'),
                    _field('WhatsApp', _whatsapp,
                        hint: '08xxxxxxxxxx',
                        keyboard: TextInputType.phone,
                        location: 'Tombol chat di bagian bawah',
                        badge: _Badge.wajib,
                        field: 'whatsapp'),
                    _field('Telepon', _phone,
                        hint: 'Nomor telepon (opsional, ≠ WhatsApp)',
                        keyboard: TextInputType.phone,
                        badge: _Badge.opsional),
                    _field('Email bisnis', _email,
                        hint: 'email kontak publik (opsional)',
                        keyboard: TextInputType.emailAddress,
                        badge: _Badge.opsional),
                    // Peta DULU → alamat terisi otomatis dari titik yang dipilih.
                    _locationCard(),
                    _field('Alamat', _address,
                        hint: 'Terisi otomatis dari peta — bisa diedit',
                        maxLines: 2,
                        location: 'Info lokasi di bagian bawah',
                        badge: _Badge.wajib,
                        field: 'address'),
                    _field('Catatan / patokan', _locNote,
                        hint: 'mis. sebelah masjid, lantai 2 (opsional)',
                        maxLines: 2,
                        badge: _Badge.opsional),
                    _field('Instagram', _instagram,
                        hint: '@username atau URL',
                        location: 'Ikon sosial di bagian bawah',
                        badge: _Badge.opsional,
                        field: 'instagram'),
                    _field('TikTok', _tiktok,
                        hint: '@username atau URL',
                        location: 'Ikon sosial di bagian bawah',
                        badge: _Badge.opsional,
                        field: 'tiktok'),
                    // Media sosial lain (FB/X/YouTube/…) — daftar fleksibel, maks 4.
                    _group('MEDIA SOSIAL LAIN'),
                    for (int i = 0; i < _socials.length; i++) _socialRow(i),
                    if (_socials.length < 4)
                      Align(
                        alignment: Alignment.centerLeft,
                        child: TextButton.icon(
                          onPressed: () => setState(() {
                            _socials.add(_Social('facebook', ''));
                            _dirty = true;
                          }),
                          icon: const Icon(Icons.add_rounded, size: 18),
                          label: const Text('Tambah media sosial'),
                        ),
                      ),
                    // Section bawah landing (Keunggulan + lainnya). Hero desc,
                    // fitur & CTA sudah dipindah ke bagian hero di atas.
                    if (_pb != null) ...[
                      const SizedBox(height: 8),
                      ..._landingGroups(tier: 'A', onlyTypes: const {'highlights'}),
                      // Tier B (bisa nanti): katalog, galeri, tentang, testimoni, faq.
                      if (_hasTierB()) ...[
                        const SizedBox(height: 14),
                        const Divider(color: BK.line, height: 1),
                        Padding(
                          padding: const EdgeInsets.only(top: 14, bottom: 6),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(children: [
                                const Icon(Icons.more_horiz_rounded, size: 18, color: BK.ink2),
                                const SizedBox(width: 7),
                                Text('Bagian tambahan',
                                    style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
                              ]),
                              const SizedBox(height: 4),
                              Text(
                                'Opsional — bisa kamu lengkapi nanti. Tidak memengaruhi syarat wajib di atas untuk menayangkan halaman.',
                                style: BKText.captionN.copyWith(color: BK.ink3, height: 1.4),
                              ),
                            ],
                          ),
                        ),
                        ..._landingGroups(tier: 'B'),
                      ],
                    ],
                  ],
                    ),
                  ),
      bottomNavigationBar: _loading || _error != null
          ? null
          : SafeArea(
              minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  disabledBackgroundColor: BK.accent.withValues(alpha: 0.5),
                  padding: const EdgeInsets.symmetric(vertical: 14),
                ),
                onPressed: _saving ? null : _save,
                child: _saving
                    ? const SizedBox(
                        height: 18, width: 18,
                        child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                    : const Text('Simpan', style: TextStyle(fontWeight: FontWeight.w800)),
              ),
            ),
    );
  }

  Widget _group(String t, {String? field, _Badge? badge}) {
    final canPreview = field != null && _previewUrl.isNotEmpty;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8, top: 4),
      child: Row(children: [
        Text(t,
            style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
        if (badge != null) ...[
          const SizedBox(width: 8),
          _badgeChip(badge),
        ],
        const Spacer(),
        if (canPreview)
          InkWell(
            borderRadius: BorderRadius.circular(BK.r6),
            onTap: () => _openPreviewFocus(field),
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: 4, vertical: 2),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                Icon(Icons.visibility_outlined, size: 13, color: BK.accent),
                SizedBox(width: 3),
                Text('Lihat di halaman', style: BKText.small.copyWith(color: BK.accent)),
              ]),
            ),
          ),
      ]),
    );
  }

  /// Ringkasan syarat wajib di atas form. Setiap baris bisa diketuk untuk
  /// auto-scroll ke input terkait. Update real-time saat user mengisi.
  Widget _requirementBanner() {
    // (label, sudah terisi?, anchor id untuk scroll) — hanya field WAJIB.
    // Urutan checklist mengikuti urutan form & landing (atas → bawah).
    final items = <(String, bool, String)>[
      ('Slogan', _slogan.text.trim().isNotEmpty, 'slogan'),
      ('Nama bisnis', _name.text.trim().isNotEmpty, 'name'),
      ('Kategori', _customCategory ? _customCat.text.trim().isNotEmpty : _category.trim().isNotEmpty, 'category'),
      ('Tagline', _tagline.text.trim().isNotEmpty, 'tagline'),
      // Field hero landing kini wajib (hanya bila editor landing tersedia).
      if (_pb != null) ('Deskripsi hero', (_sec['hero.description']?.text.trim().isNotEmpty ?? false), 'hero_desc'),
      if (_pb != null) ('Fitur (chips)', _features.isNotEmpty, 'features'),
      if (_pb != null) ('Label tombol', _cta.text.trim().isNotEmpty, 'cta'),
      ('Tentang', _about.text.trim().isNotEmpty, 'about_us'),
      ('Nomor WhatsApp', _whatsapp.text.trim().isNotEmpty, 'whatsapp'),
      ('Titik lokasi di peta', _lat != null && _lng != null, 'location'),
      ('Alamat', _address.text.trim().isNotEmpty, 'address'),
    ];
    final remaining = items.where((e) => !e.$2).length;
    final allDone = remaining == 0;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: allDone ? BK.liveSoft : BK.accentSoft,
        borderRadius: BorderRadius.circular(BK.rSm),
        border: Border.all(color: allDone ? BK.live : BK.accent.withValues(alpha: 0.4)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Icon(allDone ? Icons.check_circle : Icons.assignment_outlined,
              size: 18, color: allDone ? BK.live : BK.accent),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
                allDone ? 'Langkah ini sudah lengkap' : 'Biar langkah ini beres, lengkapi $remaining hal:',
                style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800, color: allDone ? BK.live : BK.ink)),
          ),
        ]),
        if (!allDone) ...[
          const SizedBox(height: 4),
          Text('Ketuk item untuk lompat ke isiannya. Selain ini opsional.',
              style: BKText.smallN.copyWith(height: 1.3)),
        ],
        const SizedBox(height: 10),
        for (final it in items) _checkRow(it.$2, it.$1, () => _scrollToField(it.$3)),
      ]),
    );
  }

  Widget _checkRow(bool done, String label, VoidCallback onTap) {
    return InkWell(
      borderRadius: BorderRadius.circular(BK.r8),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(children: [
          Icon(done ? Icons.check_circle : Icons.radio_button_unchecked,
              size: 16, color: done ? BK.live : BK.ink3),
          const SizedBox(width: 8),
          Expanded(
            child: Text(label,
                style: BKText.bodySm.copyWith(color: done ? BK.ink3 : BK.ink2, decoration: done ? TextDecoration.lineThrough : null)),
          ),
          // Petunjuk bisa diketuk — hanya untuk yang belum beres.
          if (!done) const Icon(Icons.keyboard_arrow_down_rounded, size: 16, color: BK.accent),
        ]),
      ),
    );
  }

  Widget _badgeChip(_Badge b) {
    late Color fg;
    late Color bg;
    late String text;
    switch (b) {
      case _Badge.wajib:
        fg = BK.accent;
        bg = BK.accentSoft;
        text = 'Wajib';
      case _Badge.opsional:
        fg = BK.ink3;
        bg = BK.card2;
        text = 'Opsional';
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(BK.r6)),
      child: Text(text, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: fg)),
    );
  }

  /// Buka map picker; hasil (lat/lng + alamat) diisi balik ke state & field
  /// alamat. Titik peta = sumber kebenaran lokasi: alamat hasil konfirmasi di
  /// peta SELALU mengisi field (owner sudah melihatnya di picker), lalu bisa
  /// disunting untuk detail (patokan/blok). Ini menjaga alamat & titik sinkron.
  Future<void> _openLocationPicker() async {
    final res = await Navigator.of(context).push<PickedLocation>(MaterialPageRoute(
      builder: (_) => LocationPickerScreen(
        initialLat: _lat,
        initialLng: _lng,
        initialAddress: _address.text.trim(),
      ),
      fullscreenDialog: true,
    ));
    if (res == null || !mounted) return;
    setState(() {
      _lat = res.latitude;
      _lng = res.longitude;
      if (res.address.isNotEmpty) _address.text = res.address;
      _dirty = true;
    });
  }

  Widget _locationCard() {
    final has = _lat != null && _lng != null;
    return Padding(
      key: _anchorKey('location'),
      padding: const EdgeInsets.only(bottom: 12),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.rSm),
        onTap: _openLocationPicker,
        child: Container(
          padding: const EdgeInsets.all(13),
          decoration: BoxDecoration(
            color: has ? BK.liveSoft : BK.card,
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: has ? BK.live.withValues(alpha: .4) : BK.line),
          ),
          child: Row(children: [
            Icon(has ? Icons.location_on_rounded : Icons.add_location_alt_outlined,
                size: 22, color: has ? BK.live : BK.accent),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Text('Titik lokasi di peta',
                      style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
                  const SizedBox(width: 8),
                  _badgeChip(_Badge.wajib),
                ]),
                const SizedBox(height: 2),
                if (has) ...[
                  // Alamat yang sama dengan field di atas → terbaca satu kesatuan.
                  if (_address.text.trim().isNotEmpty)
                    Text(
                      _address.text.trim(),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.caption.copyWith(color: BK.ink2, height: 1.3),
                    ),
                  const SizedBox(height: 2),
                  Text(
                    '${_lat!.toStringAsFixed(5)}, ${_lng!.toStringAsFixed(5)} · ketuk untuk ubah',
                    style: const TextStyle(fontSize: 10.5, color: BK.ink3, height: 1.2),
                  ),
                ] else
                  Text(
                    'Tandai lokasi bisnismu di peta (ala Gojek)',
                    style: BKText.hintN.copyWith(height: 1.3),
                  ),
              ]),
            ),
            const Icon(Icons.chevron_right_rounded, size: 20, color: BK.ink3),
          ]),
        ),
      ),
    );
  }

  Widget _categoryChip({required String label, required bool selected, required VoidCallback onTap, IconData? leading}) {
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 120),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: selected ? BK.accent : BK.card,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: selected ? BK.accent : BK.line),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (selected) ...[
            const Icon(Icons.check_rounded, size: 14, color: Colors.white),
            const SizedBox(width: 5),
          ] else if (leading != null) ...[
            Icon(leading, size: 14, color: BK.ink3),
            const SizedBox(width: 5),
          ],
          Text(label,
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: selected ? Colors.white : BK.ink2)),
        ]),
      ),
    );
  }

  Widget _categoryGroup(String title, String model) {
    final opts = _categories.where((e) => e.model == model).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Text(title, style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3, letterSpacing: .4)),
      ),
      Wrap(spacing: 8, runSpacing: 8, children: [
        for (final o in opts)
          _categoryChip(
            label: o.label,
            selected: !_customCategory && _category == o.value,
            onTap: () => setState(() {
              _customCategory = false;
              _category = o.value;
              _dirty = true;
            }),
          ),
      ]),
      const SizedBox(height: 12),
    ]);
  }

  Widget _categorySelector() {
    return Padding(
      key: _anchorKey('category'),
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Text('Kategori', style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
          const SizedBox(width: 8),
          _badgeChip(_Badge.wajib),
        ]),
        const SizedBox(height: 10),
        _categoryGroup('BOOKING', 'booking'),
        _categoryGroup('MAKAN / F&B', 'fnb'),
        // Opsi kategori custom.
        _categoryChip(
          label: 'Lainnya…',
          selected: _customCategory,
          leading: Icons.add_rounded,
          onTap: () => setState(() {
            _customCategory = true;
            _dirty = true;
          }),
        ),
        if (_customCategory) ...[
          const SizedBox(height: 8),
          TextField(
            controller: _customCat,
            onChanged: (_) => setState(() => _dirty = true),
            textCapitalization: TextCapitalization.words,
            decoration: InputDecoration(
              hintText: 'mis. Nasi Padang, Seblak, Barbershop…',
              isDense: true,
              filled: true,
              fillColor: BK.card,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
              enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            ),
          ),
          const Padding(
            padding: EdgeInsets.only(top: 5, left: 2),
            child: Text('Dipakai sebagai kategori bisnismu di halaman jelajah.',
                style: BKText.smallN),
          ),
        ],
      ]),
    );
  }

  bool _hasTierB() =>
      _kLandingFields.any((f) => f.tier == 'B' && _secTypes.contains(f.type));

  /// Render field teks section per grup (hanya section yang dipakai tenant).
  /// Catatan "teks abu-abu = default" untuk field page-builder.
  Widget _pbDefaultNote() => Container(
        padding: const EdgeInsets.all(11),
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r10)),
        child: Row(children: [
          Icon(Icons.info_outline_rounded, size: 15, color: BK.ink3),
          SizedBox(width: 8),
          Expanded(
            child: Text('Teks abu-abu = default yang sedang tampil. Biarkan kosong untuk pakai default, isi untuk mengganti.',
                style: BKText.hintN.copyWith(color: BK.ink2, height: 1.35)),
          ),
        ]),
      );

  List<Widget> _landingGroups({required String tier, Set<String>? onlyTypes}) {
    final fields = _kLandingFields
        .where((f) => f.tier == tier && _secTypes.contains(f.type) && (onlyTypes == null || onlyTypes.contains(f.type)))
        .toList();
    final widgets = <Widget>[];
    String? lastGroup;
    for (final f in fields) {
      if (f.group != lastGroup) {
        lastGroup = f.group;
        // hero.description menyorot elemen spesifik; lainnya menyorot section.
        final focus = (f.type == 'hero' && f.key == 'description') ? 'hero_desc' : f.type;
        // hero.description punya link di field-nya sendiri → header jangan dobel.
        final fieldOwnsLink = f.type == 'hero' && f.key == 'description';
        widgets.add(_group(f.group, field: fieldOwnsLink ? null : focus));
      }
      final ctl = _sec['${f.type}.${f.key}'];
      if (ctl == null) continue;
      // Placeholder dinamis: ganti <nama bisnis> dengan nama asli.
      var hint = f.hint;
      if (hint.contains('<nama bisnis>')) {
        final nm = _name.text.trim();
        hint = hint.replaceAll('<nama bisnis>', nm.isEmpty ? 'bisnis ini' : nm);
      }
      // Deskripsi hero kini WAJIB (tampil di hero); prop lain tetap opsional.
      final isHeroDesc = f.type == 'hero' && f.key == 'description';
      widgets.add(_field(f.label, ctl,
          hint: hint.isEmpty ? null : hint,
          maxLines: f.maxLines,
          badge: isHeroDesc ? _Badge.wajib : _Badge.opsional,
          field: isHeroDesc ? 'hero_desc' : null));
    }
    if (widgets.isNotEmpty) widgets.add(const SizedBox(height: 8));
    return widgets;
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
      _dirty = true;
    });
  }

  /// Editor chips fitur (keunggulan) — tampil sebagai badge di hero.
  Widget _featuresEditor() {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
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
                    onTap: () => setState(() {
                      _features.removeAt(i);
                      _dirty = true;
                    }),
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

  // --- Legend / tur singkat (sekali-jalan) ---
  static const _kLegendSeenKey = 'identity_legend_seen_v1';

  Future<void> _maybeShowLegend() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      if (prefs.getBool(_kLegendSeenKey) ?? false) return;
      if (!mounted) return;
      await _showLegend();
      await prefs.setBool(_kLegendSeenKey, true);
    } catch (_) {
      // Prefs gagal → cukup lewati; owner tetap bisa buka via ikon bantuan.
    }
  }

  Future<void> _showLegend() async {
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Cara pakai form ini',
            style: BKText.title),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: const [
          _LegendRow(
            icon: Icons.place_outlined,
            title: 'Teks lokasi 📍',
            body: 'Di bawah nama field ada keterangan singkat "muncul di mana" pada halaman publikmu.',
          ),
          SizedBox(height: 14),
          _LegendRow(
            icon: Icons.visibility_outlined,
            title: '"Lihat di halaman" 👁',
            body: 'Ketuk untuk membuka pratinjau — field itu otomatis di-scroll & disorot biru, jadi kamu tahu persis tempatnya.',
          ),
          SizedBox(height: 14),
          _LegendRow(
            icon: Icons.assignment_outlined,
            title: 'Kotak checklist',
            body: 'Menunjukkan field wajib yang harus diisi sebelum bisnismu bisa diterbitkan.',
          ),
        ]),
        actions: [
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: () => Navigator.pop(dctx),
            child: const Text('Mengerti'),
          ),
        ],
      ),
    );
  }

  // --- Reset semua data (mulai dari awal) ---
  Future<void> _resetAll() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Reset semua isian?', style: BKText.title),
        content: const Text(
          'Semua field identitas, kontak, dan teks section akan dikosongkan '
          'seperti setup awal. Perubahan baru tersimpan setelah kamu menekan '
          '"Simpan".',
          style: BKText.bodyN,
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dctx, false), child: const Text('Batal')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.crit),
            onPressed: () => Navigator.pop(dctx, true),
            child: const Text('Reset'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    setState(() {
      for (final c in [_name, _slogan, _tagline, _about, _whatsapp, _phone, _email, _address, _locNote, _instagram, _tiktok]) {
        c.clear();
      }
      _featureInput.clear();
      _cta.clear();
      _features.clear();
      _category = '';
      _customCategory = false;
      _customCat.clear();
      for (final c in _sec.values) {
        c.clear();
      }
      _dirty = true;
    });
    if (!mounted) return;
    BkToast.info(context, 'Semua isian dikosongkan — tekan Simpan untuk menerapkan');
  }

  Future<bool> _confirmDiscard() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Buang perubahan?', style: BKText.title),
        content: const Text('Perubahan identitas belum disimpan.', style: BKText.bodyN),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dctx, false), child: const Text('Lanjut edit')),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.crit),
            onPressed: () => Navigator.pop(dctx, true),
            child: const Text('Buang'),
          ),
        ],
      ),
    );
    return ok ?? false;
  }

  /// [location] = kalimat "muncul di mana" pada halaman publik (bukan jargon).
  /// [badge] = penanda wajib/opsional. Keduanya nempel di header field supaya
  /// user tahu perlu-tidaknya + tempat tampilnya tanpa menebak.
  /// Baris media sosial fleksibel: dropdown platform + handle + hapus.
  Widget _socialRow(int i) {
    final s = _socials[i];
    final known = _socialPlatforms.any((p) => p.value == s.platform) ? s.platform : 'lainnya';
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
            items: [
              for (final p in _socialPlatforms) DropdownMenuItem(value: p.value, child: Text(p.label)),
            ],
            onChanged: (v) => setState(() {
              s.platform = v ?? 'lainnya';
              _dirty = true;
            }),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: TextField(
            controller: s.handle,
            onChanged: (_) => setState(() => _dirty = true),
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
            _dirty = true;
          }),
          icon: const Icon(Icons.close_rounded, size: 18, color: BK.ink3),
        ),
      ]),
    );
  }

  Widget _field(String label, TextEditingController c,
      {String? hint, int maxLines = 1, TextInputType? keyboard, String? location, _Badge? badge, String? field}) {
    final canPreview = field != null && _previewUrl.isNotEmpty;
    return Padding(
      key: field != null ? _anchorKey(field) : null,
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Text(label, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700)),
          if (badge != null) ...[const SizedBox(width: 8), _badgeChip(badge)],
          const Spacer(),
          // Link per-field diringkas jadi ikon mata (+ tooltip) supaya form
          // panjang tak penuh teks "Lihat di halaman" berulang; pola diajarkan
          // sekali lewat header FITUR yang masih pakai teks penuh.
          if (canPreview)
            Tooltip(
              message: 'Lihat di halaman',
              child: InkWell(
                borderRadius: BorderRadius.circular(BK.r6),
                onTap: () => _openPreviewFocus(field),
                child: const Padding(
                  padding: EdgeInsets.all(4),
                  child: Icon(Icons.visibility_outlined, size: 17, color: BK.accent),
                ),
              ),
            ),
        ]),
        if (location != null) ...[
          const SizedBox(height: 3),
          Row(children: [
            const Icon(Icons.place_outlined, size: 12, color: BK.ink3),
            const SizedBox(width: 4),
            Expanded(
              child: Text(location, style: BKText.smallN.copyWith(height: 1.3)),
            ),
          ]),
        ],
        const SizedBox(height: 6),
        TextField(
          controller: c,
          maxLines: maxLines,
          keyboardType: keyboard,
          onChanged: (_) {
            // Selalu rebuild: banner checklist wajib ikut update real-time.
            setState(() => _dirty = true);
          },
          style: BKText.bodyLgN.copyWith(color: BK.ink),
          decoration: InputDecoration(
            hintText: hint,
            isDense: true,
            filled: true,
            fillColor: BK.card,
            contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
            focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent)),
          ),
        ),
      ]),
    );
  }

}

/// Baris penjelas ikon di dialog legend/tur.
class _LegendRow extends StatelessWidget {
  const _LegendRow({required this.icon, required this.title, required this.body});
  final IconData icon;
  final String title;
  final String body;

  @override
  Widget build(BuildContext context) {
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Container(
        padding: const EdgeInsets.all(7),
        decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r8)),
        child: Icon(icon, size: 18, color: BK.accent),
      ),
      const SizedBox(width: 10),
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 2),
          Text(body, style: BKText.bodySmN.copyWith(color: BK.ink2, height: 1.35)),
        ]),
      ),
    ]);
  }
}

/// Entri media sosial fleksibel (platform + handle) untuk daftar dinamis.
class _Social {
  _Social(this.platform, String handle) : handle = TextEditingController(text: handle);
  String platform;
  final TextEditingController handle;
}
