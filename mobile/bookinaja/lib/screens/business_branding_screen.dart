import 'dart:io';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../ui/image_source_sheet.dart';
import '../repositories/settings_repository.dart';

/// Branding bisnis (owner): logo & banner. Disimpan lewat PUT /admin/profile;
/// gambar di-upload dulu via /admin/upload-media (reuse
/// [SettingsRepository.uploadImage]) untuk dapat URL.
///
/// Warna landing diatur di layar **Tema** (page-builder theme) — satu sumber,
/// agar tak bentrok dengan warna di sini.
class BusinessBrandingScreen extends StatefulWidget {
  const BusinessBrandingScreen({super.key});

  @override
  State<BusinessBrandingScreen> createState() => _BusinessBrandingScreenState();
}

class _BusinessBrandingScreenState extends State<BusinessBrandingScreen> {
  final _picker = ImagePicker();
  Map<String, dynamic>? _profile;
  String _logoUrl = '';
  String _bannerUrl = '';
  List<String> _gallery = [];
  bool _loading = true;
  bool _saving = false;
  bool _dirty = false;
  bool _uploadingLogo = false;
  bool _uploadingBanner = false;
  bool _uploadingGallery = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final p = await context.read<SettingsRepository>().getProfile();
      setState(() {
        _profile = p;
        _logoUrl = '${p['logo_url'] ?? ''}';
        _bannerUrl = '${p['banner_url'] ?? ''}';
        _gallery = (p['gallery'] is List)
            ? (p['gallery'] as List).map((e) => '$e').where((e) => e.isNotEmpty).toList()
            : <String>[];
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _error = '$e';
        _loading = false;
      });
    }
  }

  Future<void> _pickImage(bool logo) async {
    final repo = context.read<SettingsRepository>();
    final source = await _sourceSheet();
    if (source == null) return;
    try {
      final x = await _picker.pickImage(source: source, imageQuality: 80, maxWidth: logo ? 800 : 1080);
      if (x == null) return;
      if (!_validImage(x.path)) return;
      setState(() => logo ? _uploadingLogo = true : _uploadingBanner = true);
      final url = await repo.uploadImage(x.path);
      if (!mounted) return;
      setState(() {
        if (logo) {
          _logoUrl = url;
          _uploadingLogo = false;
        } else {
          _bannerUrl = url;
          _uploadingBanner = false;
        }
        _dirty = true;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _uploadingLogo = false;
        _uploadingBanner = false;
      });
      BkToast.error(context, 'Gagal mengunggah gambar', subtitle: '$e');
    }
  }

  Future<ImageSource?> _sourceSheet() => pickImageSource(context, title: 'Tambah gambar');

  // Batas & format upload — divalidasi sebelum upload agar jelas & hemat kuota.
  static const _maxImageBytes = 5 * 1024 * 1024; // 5 MB
  static const _allowedExt = {'jpg', 'jpeg', 'png', 'webp'};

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

  Future<void> _save() async {
    final profile = _profile;
    if (profile == null) return;
    setState(() => _saving = true);
    profile['logo_url'] = _logoUrl;
    profile['banner_url'] = _bannerUrl;
    profile['gallery'] = _gallery;
    try {
      await context.read<SettingsRepository>().saveProfile(profile);
      if (!mounted) return;
      _dirty = false;
      BkToast.success(context, 'Branding disimpan');
      Navigator.of(context).pop();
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
        title: const Text('Branding',
            style: BKText.title),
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
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 24),
                  children: [
                    // Urutan mengikuti tampilan landing: banner = hero paling
                    // atas (paling besar), lalu logo (lambang kecil di header).
                    _group('BANNER · GAMBAR HERO PALING ATAS'),
                    _bannerPicker(),
                    const SizedBox(height: 18),
                    _group('LOGO · LAMBANG KECIL DI HEADER'),
                    _logoPicker(),
                    const SizedBox(height: 18),
                    _group('GALERI · FOTO SUASANA (SECTION BAWAH)'),
                    _galleryEditor(),
                  ],
                ),
      bottomNavigationBar: _loading || _error != null
          ? null
          : SafeArea(
              minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: FilledButton(
                style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 14)),
                onPressed: (_saving || _uploadingLogo || _uploadingBanner || _uploadingGallery) ? null : _save,
                child: Text(_saving ? 'Menyimpan…' : 'Simpan', style: const TextStyle(fontWeight: FontWeight.w800)),
              ),
            ),
    );
  }

  Widget _group(String t) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Text(t,
            style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
      );

  Widget _logoPicker() {
    return Row(children: [
      GestureDetector(
        onTap: _uploadingLogo ? null : () => _pickImage(true),
        child: Container(
          width: 84,
          height: 84,
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.r16),
            border: Border.all(color: BK.line),
            image: (!_uploadingLogo && _logoUrl.isNotEmpty)
                ? DecorationImage(image: NetworkImage(_logoUrl), fit: BoxFit.cover)
                : null,
          ),
          child: _uploadingLogo
              ? const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)))
              : _logoUrl.isEmpty
                  ? const Icon(Icons.add_a_photo_outlined, color: BK.ink3, size: 26)
                  : null,
        ),
      ),
      const SizedBox(width: 14),
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('Logo bisnis', style: BKText.bodyStrong),
          const SizedBox(height: 3),
          Text('Rasio persegi, rekomendasi 512×512px. Tampil di header & profil — juga jadi latar hero bila banner kosong.',
              style: BKText.hintN.copyWith(height: 1.35)),
          const SizedBox(height: 5),
          Text('JPG · PNG · WEBP   ·   MAKS 5 MB', style: BKText.micro),
          const SizedBox(height: 6),
          Row(children: [
            TextButton(
              onPressed: _uploadingLogo ? null : () => _pickImage(true),
              style: TextButton.styleFrom(foregroundColor: BK.accent, padding: EdgeInsets.zero, minimumSize: const Size(0, 0)),
              child: Text(_logoUrl.isEmpty ? 'Unggah logo' : 'Ganti logo', style: BKText.bodyMd),
            ),
            if (_logoUrl.isNotEmpty && !_uploadingLogo) ...[
              const SizedBox(width: 16),
              TextButton(
                onPressed: () => _removeImage(true),
                style: TextButton.styleFrom(foregroundColor: BK.crit, padding: EdgeInsets.zero, minimumSize: const Size(0, 0)),
                child: const Text('Hapus', style: BKText.bodyMd),
              ),
            ],
          ]),
        ]),
      ),
    ]);
  }

  Widget _bannerPicker() {
    final name = '${_profile?['name'] ?? ''}'.trim();
    final slogan = '${_profile?['slogan'] ?? ''}'.trim();
    final has = _bannerUrl.isNotEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Preview meniru hero: gambar + gradasi gelap + teks contoh di bawah,
        // agar owner tahu bagian bawah tertutup teks (pilih gambar yang teksnya
        // tetap terbaca).
        GestureDetector(
          onTap: _uploadingBanner ? null : () => _pickImage(false),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(BK.r16),
            child: Container(
              height: 176,
              decoration: BoxDecoration(
                color: BK.ink,
                border: Border.all(color: BK.line),
                image: (!_uploadingBanner && has)
                    ? DecorationImage(image: NetworkImage(_bannerUrl), fit: BoxFit.cover)
                    : null,
              ),
              child: _uploadingBanner
                  ? const Center(child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                  : Stack(
                      fit: StackFit.expand,
                      children: [
                        if (!has)
                          Center(
                            child: Column(mainAxisSize: MainAxisSize.min, children: [
                              Icon(Icons.add_photo_alternate_outlined, color: Colors.white70, size: 30),
                              SizedBox(height: 6),
                              Text('Unggah banner', style: BKText.bodySm.copyWith(color: Colors.white70)),
                            ]),
                          ),
                        // Gradasi + teks contoh (hanya bila ada gambar).
                        if (has) ...[
                          const DecoratedBox(
                            decoration: BoxDecoration(
                              gradient: LinearGradient(
                                begin: Alignment.topCenter,
                                end: Alignment.bottomCenter,
                                colors: [Color(0x11000000), Color(0xCC000000)], // design-ok: scrim/overlay ber-alpha
                              ),
                            ),
                          ),
                          Positioned(
                            left: 14,
                            right: 14,
                            bottom: 12,
                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                              if (slogan.isNotEmpty)
                                Text(slogan.toUpperCase(),
                                    maxLines: 1, overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(color: Colors.white70, fontSize: 9.5, fontWeight: FontWeight.w800, letterSpacing: 1.2)),
                              Text(name.isEmpty ? 'Nama bisnismu' : name,
                                  maxLines: 1, overflow: TextOverflow.ellipsis,
                                  style: BKText.h1.copyWith(fontWeight: FontWeight.w900, color: Colors.white, letterSpacing: -0.5)),
                            ]),
                          ),
                          Positioned(
                            top: 8, right: 8,
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                              decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.5), borderRadius: BorderRadius.circular(BK.r20)),
                              child: Text('Ganti', style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: Colors.white)),
                            ),
                          ),
                        ],
                      ],
                    ),
            ),
          ),
        ),
        const SizedBox(height: 8),
        Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Gambar lebar (rasio ~16:9), rekomendasi 1600×900px. Nama & slogan menimpa bagian bawah — pilih gambar yang tetap jelas.',
                  style: BKText.hintN.copyWith(height: 1.35)),
              const SizedBox(height: 5),
              Text('JPG · PNG · WEBP   ·   MAKS 5 MB', style: BKText.micro),
            ]),
          ),
          if (has && !_uploadingBanner)
            TextButton(
              onPressed: () => _removeImage(false),
              style: TextButton.styleFrom(foregroundColor: BK.crit, padding: EdgeInsets.zero, minimumSize: const Size(0, 0)),
              child: const Text('Hapus', style: BKText.bodyMd),
            ),
        ]),
      ],
    );
  }

  void _removeImage(bool logo) {
    setState(() {
      if (logo) {
        _logoUrl = '';
      } else {
        _bannerUrl = '';
      }
      _dirty = true;
    });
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

  /// Grid galeri: thumbnail (dengan tombol hapus) + kotak "tambah".
  Widget _galleryEditor() {
    const tile = 84.0;
    Widget addTile = GestureDetector(
      onTap: _uploadingGallery ? null : _addGalleryImage,
      child: Container(
        width: tile,
        height: tile,
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(color: BK.line, style: BorderStyle.solid),
        ),
        child: _uploadingGallery
            ? const Center(child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5)))
            : Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                Icon(Icons.add_photo_alternate_outlined, color: BK.ink3, size: 24),
                SizedBox(height: 3),
                Text('Tambah', style: BKText.micro.copyWith(fontWeight: FontWeight.w600)),
              ]),
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(
          spacing: 10,
          runSpacing: 10,
          children: [
            for (var i = 0; i < _gallery.length; i++)
              SizedBox(
                width: tile,
                height: tile,
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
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
                  ],
                ),
              ),
            addTile,
          ],
        ),
        const SizedBox(height: 8),
        Text('Foto suasana tempat/produk, rekomendasi sisi ≥1400px. Tampil di section "Galeri" di landing. Opsional.',
            style: BKText.hintN.copyWith(height: 1.35)),
        const SizedBox(height: 5),
        Text('JPG · PNG · WEBP   ·   MAKS 5 MB', style: BKText.micro),
      ],
    );
  }

  Future<bool> _confirmDiscard() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Buang perubahan?', style: BKText.title),
        content: const Text('Perubahan branding belum disimpan.', style: BKText.bodyN),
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
}
