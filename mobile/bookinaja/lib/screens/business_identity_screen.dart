import 'dart:io';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../theme.dart';
import '../ui/image_source_sheet.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../repositories/settings_repository.dart';
import 'landing_preview_screen.dart';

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
  // Foto section "Tentang" (props.image_url) — mirror editor foto di web.
  final _picker = ImagePicker();
  String _aboutImage = '';
  String _aboutImageInit = '';
  bool _uploadingAbout = false;
  // Foto galeri (profile.gallery) — dulu di Branding, kini menyatu dgn section Galeri.
  List<String> _gallery = [];
  bool _uploadingGallery = false;
  static const _maxImageBytes = 5 * 1024 * 1024; // 5 MB
  static const _allowedExt = {'jpg', 'jpeg', 'png', 'webp'};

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
        _gallery = (p['gallery'] is List ? p['gallery'] as List : const [])
            .map((e) => '$e'.trim())
            .where((e) => e.isNotEmpty)
            .toList();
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
        // Foto section "Tentang" (opsional) — hanya bila section-nya dipakai.
        if (_secTypes.contains('about')) {
          final ap = propsCache['about'] ??= _sectionProps(s, 'about');
          _aboutImage = '${ap['image_url'] ?? ''}';
          _aboutImageInit = _aboutImage;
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

  Future<ImageSource?> _sourceSheet() => pickImageSource(context, title: 'Foto tentang bisnis');

  /// Unggah foto section "Tentang" → simpan URL ke state (persist saat Simpan).
  Future<void> _pickAboutImage() async {
    final repo = context.read<SettingsRepository>();
    final source = await _sourceSheet();
    if (source == null) return;
    try {
      final x = await _picker.pickImage(source: source, imageQuality: 82, maxWidth: 1200);
      if (x == null) return;
      setState(() => _uploadingAbout = true);
      final url = await repo.uploadImage(x.path);
      if (!mounted) return;
      setState(() {
        _aboutImage = url;
        _uploadingAbout = false;
        _dirty = true;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _uploadingAbout = false);
      BkToast.error(context, 'Gagal mengunggah gambar', subtitle: '$e');
    }
  }

  void _removeAboutImage() => setState(() {
        _aboutImage = '';
        _dirty = true;
      });

  // Validasi format + ukuran sebelum upload (samakan dgn editor Branding lama).
  bool _validImage(String path) {
    final ext = path.contains('.') ? path.split('.').last.toLowerCase() : '';
    if (!_allowedExt.contains(ext)) {
      BkToast.error(context, 'Format tidak didukung', subtitle: 'Pakai JPG, PNG, atau WEBP.');
      return false;
    }
    final bytes = File(path).lengthSync();
    if (bytes > _maxImageBytes) {
      final mb = (bytes / (1024 * 1024)).toStringAsFixed(1);
      BkToast.error(context, 'Ukuran terlalu besar', subtitle: 'Maks 5 MB — file kamu $mb MB.');
      return false;
    }
    return true;
  }

  Future<void> _addGalleryImage() async {
    final repo = context.read<SettingsRepository>();
    final source = await _sourceSheet();
    if (source == null) return;
    try {
      final x = await _picker.pickImage(source: source, imageQuality: 80, maxWidth: 1400);
      if (x == null) return;
      if (!_validImage(x.path)) return;
      setState(() => _uploadingGallery = true);
      final url = await repo.uploadImage(x.path);
      if (!mounted) return;
      setState(() {
        _gallery = [..._gallery, url];
        _uploadingGallery = false;
        _dirty = true;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _uploadingGallery = false);
      BkToast.error(context, 'Gagal mengunggah gambar', subtitle: '$e');
    }
  }

  void _removeGalleryAt(int i) {
    setState(() {
      _gallery = [..._gallery]..removeAt(i);
      _dirty = true;
    });
  }

  /// Grid galeri (thumbnail + hapus + tombol tambah). Menyatu di section Galeri.
  Widget _galleryManager() {
    const tile = 84.0;
    final addTile = GestureDetector(
      onTap: _uploadingGallery ? null : _addGalleryImage,
      child: Container(
        width: tile,
        height: tile,
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(color: BK.line),
        ),
        child: _uploadingGallery
            ? const Center(child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5)))
            : Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                const Icon(Icons.add_photo_alternate_outlined, color: BK.ink3, size: 24),
                const SizedBox(height: 3),
                Text('Tambah', style: BKText.micro.copyWith(fontWeight: FontWeight.w600)),
              ]),
      ),
    );
    return Padding(
      padding: const EdgeInsets.only(top: 4, bottom: 4),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('FOTO GALERI', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
        const SizedBox(height: 8),
        Wrap(spacing: 10, runSpacing: 10, children: [
          for (var i = 0; i < _gallery.length; i++)
            SizedBox(
              width: tile,
              height: tile,
              child: Stack(clipBehavior: Clip.none, children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(BK.r14),
                  child: Image.network(
                    _gallery[i],
                    width: tile,
                    height: tile,
                    fit: BoxFit.cover,
                    errorBuilder: (_, _, _) => Container(
                      width: tile, height: tile, color: BK.card2,
                      child: const Icon(Icons.broken_image_outlined, color: BK.ink3, size: 22),
                    ),
                  ),
                ),
                Positioned(
                  top: -6,
                  right: -6,
                  child: GestureDetector(
                    onTap: () => _removeGalleryAt(i),
                    child: Container(
                      padding: const EdgeInsets.all(4),
                      decoration: BoxDecoration(color: BK.crit, shape: BoxShape.circle, border: Border.all(color: BK.bg, width: 2)),
                      child: const Icon(Icons.close_rounded, color: Colors.white, size: 13),
                    ),
                  ),
                ),
              ]),
            ),
          addTile,
        ]),
        const SizedBox(height: 6),
        Text('Foto suasana tempat/produk, rekomendasi sisi ≥1400px. Opsional.',
            style: BKText.hintN.copyWith(height: 1.35)),
        const SizedBox(height: 5),
        Text('JPG · PNG · WEBP   ·   MAKS 5 MB', style: BKText.micro),
      ]),
    );
  }

  /// Kartu foto "Tentang" — mirror editor foto di web (Ganti/Hapus). Opsional.
  Widget _aboutImagePicker() {
    final has = _aboutImage.isNotEmpty;
    return Padding(
      padding: const EdgeInsets.only(top: 4, bottom: 4),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('FOTO TENTANG BISNIS',
            style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
        const SizedBox(height: 8),
        GestureDetector(
          onTap: _uploadingAbout ? null : _pickAboutImage,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(BK.r14),
            child: Container(
              height: 160,
              decoration: BoxDecoration(
                color: BK.card,
                border: Border.all(color: BK.line),
                image: (!_uploadingAbout && has)
                    ? DecorationImage(image: NetworkImage(_aboutImage), fit: BoxFit.cover)
                    : null,
              ),
              child: _uploadingAbout
                  ? const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)))
                  : has
                      ? null
                      : Center(
                          child: Column(mainAxisSize: MainAxisSize.min, children: [
                            const Icon(Icons.add_photo_alternate_outlined, color: BK.ink3, size: 26),
                            const SizedBox(height: 6),
                            Text('Unggah foto', style: BKText.bodySm.copyWith(color: BK.ink3)),
                          ]),
                        ),
            ),
          ),
        ),
        const SizedBox(height: 6),
        Row(children: [
          TextButton(
            onPressed: _uploadingAbout ? null : _pickAboutImage,
            style: TextButton.styleFrom(foregroundColor: BK.accent, padding: EdgeInsets.zero, minimumSize: const Size(0, 0)),
            child: Text(has ? 'Ganti' : 'Unggah foto', style: BKText.bodyMd),
          ),
          if (has && !_uploadingAbout) ...[
            const SizedBox(width: 16),
            TextButton(
              onPressed: _removeAboutImage,
              style: TextButton.styleFrom(foregroundColor: BK.crit, padding: EdgeInsets.zero, minimumSize: const Size(0, 0)),
              child: const Text('Hapus', style: BKText.bodyMd),
            ),
          ],
        ]),
        Text('Opsional — foto pendukung di section "Tentang".',
            style: BKText.hintN.copyWith(height: 1.35)),
      ]),
    );
  }

  /// Buka pratinjau penuh yang otomatis scroll + highlight [field] di halaman.
  /// preview_url sudah membawa ?preview=1, jadi tinggal tambah &focus=.
  /// Pratinjau membaca data tersimpan di server → simpan dulu (tanpa gate wajib)
  /// agar isian terbaru langsung tercermin, lalu buka.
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

  Future<void> _save() async {
    final ok = await _persist(validate: true);
    if (ok && mounted) BkToast.success(context, 'Profil disimpan');
  }

  /// Simpan isian. [validate]=true memberlakukan gate field wajib (tombol Simpan).
  /// "Lihat di halaman" pakai validate=false agar preview cerminkan isian parsial.
  Future<bool> _persist({required bool validate}) async {
    if (_saving) return false; // Cegah double-submit.
    final profile = _profile;
    if (profile == null) return false;
    // Kategori efektif: custom (dinormalisasi) atau kanonik terpilih.
    final effectiveCategory = _customCategory ? _normalizeCustomCategory(_customCat.text) : _category.trim();
    if (validate) {
      if (_name.text.trim().isEmpty) {
        BkToast.error(context, 'Nama bisnis wajib diisi');
        return false;
      }
      if (effectiveCategory.isEmpty) {
        BkToast.error(context, _customCategory ? 'Ketik nama kategori bisnismu' : 'Pilih kategori bisnis');
        return false;
      }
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
    profile['gallery'] = List<String>.from(_gallery);
    try {
      final repo = context.read<SettingsRepository>();
      await repo.saveProfile(profile);
      // Teks page-builder (CTA + section) disimpan terpisah, hanya bila ada
      // yang berubah; page & theme dikirim utuh agar konfigurasi lain aman.
      final ctaChanged = _cta.text.trim() != _ctaInitial.trim();
      final changedSec = _sec.entries.where((e) => e.value.text.trim() != (_secInit[e.key] ?? '').trim()).toList();
      final aboutImgChanged = _aboutImage.trim() != _aboutImageInit.trim();
      if (_pb != null && (ctaChanged || changedSec.isNotEmpty || aboutImgChanged)) {
        final form = _pb!['booking_form'] is Map
            ? Map<String, dynamic>.from(_pb!['booking_form'] as Map)
            : <String, dynamic>{};
        form['cta_button_label'] = _cta.text.trim();
        for (final e in changedSec) {
          final dot = e.key.indexOf('.');
          _setSectionProp(e.key.substring(0, dot), e.key.substring(dot + 1), e.value.text.trim());
          _secInit[e.key] = e.value.text.trim();
        }
        if (aboutImgChanged) {
          _setSectionProp('about', 'image_url', _aboutImage.trim());
          _aboutImageInit = _aboutImage.trim();
        }
        await repo.savePageBuilder(page: _pb!['page'] ?? const {}, theme: _pb!['theme'], bookingForm: form);
        _ctaInitial = _cta.text.trim();
      }
      if (!mounted) return true;
      // Tetap di form (tidak auto-keluar) — owner bisa lanjut edit bagian lain.
      setState(() {
        _dirty = false;
        _saving = false;
      });
      return true;
    } catch (e) {
      if (!mounted) return false;
      setState(() => _saving = false);
      BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
      return false;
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
        title: const Text('Konten halaman',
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
                    // Nama, slogan, tagline, kategori, tentang, kontak & lokasi
                    // PINDAH ke layar fokus (Identitas dasar / Lokasi / Informasi
                    // Usaha). Layar ini kini mengurus KONTEN HALAMAN: hero (desc),
                    // fitur, CTA, media sosial, dan section bawah.
                    // Deskripsi hero, Fitur (chips) & Keunggulan Utama PINDAH ke
                    // layar "Identitas dasar" (business_basic_screen). Layar ini
                    // kini mengurus: CTA booking, media sosial, & section tambahan.
                    if (_pb != null) ...[
                      _group('TOMBOL BOOKING'),
                      _field('Label tombol', _cta,
                          hint: 'mis. Cek ketersediaan',
                          location: 'Tombol besar di hero (CTA)',
                          badge: _Badge.wajib,
                          field: 'cta'),
                    ],
                    const SizedBox(height: 8),
                    _group('MEDIA SOSIAL'),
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
    // (label, sudah terisi?, anchor id untuk scroll) — hanya field WAJIB yang
    // BENAR-BENAR diedit di layar ini. Slogan, nama, kategori, tagline, deskripsi
    // hero, fitur, tentang, WhatsApp & lokasi kini di layar lain (Informasi Usaha
    // / Identitas dasar) — tak dicantumkan di sini agar tak menyesatkan. Layar
    // "Konten halaman" hanya mewajibkan Label tombol (CTA); sisanya opsional.
    final items = <(String, bool, String)>[
      if (_pb != null) ('Label tombol', _cta.text.trim().isNotEmpty, 'cta'),
    ];
    if (items.isEmpty) return const SizedBox.shrink();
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


  bool _hasTierB() =>
      _kLandingFields.any((f) => f.tier == 'B' && _secTypes.contains(f.type));

  /// Render field teks section per grup (hanya section yang dipakai tenant).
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
      // Foto pendukung "Tentang" tepat di bawah field deskripsi about.
      if (f.type == 'about' && f.key == 'description') {
        widgets.add(_aboutImagePicker());
      }
      // Foto galeri tepat di bawah field deskripsi galeri (menyatu dgn section).
      if (f.type == 'gallery' && f.key == 'description') {
        widgets.add(_galleryManager());
      }
    }
    if (widgets.isNotEmpty) widgets.add(const SizedBox(height: 8));
    return widgets;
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
