import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../theme.dart';
import '../ui/skeletons.dart';
import '../ui/toast.dart';
import '../repositories/settings_repository.dart';
import 'landing_preview_screen.dart';

/// Halaman landing (page builder) versi mobile. Kanvas drag-drop web
/// diterjemahkan jadi **daftar section yang bisa diurutkan & di-toggle** +
/// **preview WebView** dari landing/booking site tenant yang asli.
///
/// v3: reorder + enable/disable (operasi paling sering & paling bernilai).
/// Edit konten per-section (props/variant) menyusul di iterasi berikutnya.
class BusinessLandingScreen extends StatefulWidget {
  const BusinessLandingScreen({super.key});

  @override
  State<BusinessLandingScreen> createState() => _BusinessLandingScreenState();
}

class _BusinessLandingScreenState extends State<BusinessLandingScreen> {
  List<_Section> _sections = [];
  int _version = 1;
  dynamic _theme; // dipertahankan apa adanya saat simpan
  dynamic _form;
  String _previewUrl = '';
  bool _loading = true;
  bool _saving = false;
  bool _dirty = false;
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
      final s = await context.read<SettingsRepository>().getPageBuilder();
      final page = (s['page'] is Map) ? Map<String, dynamic>.from(s['page'] as Map) : <String, dynamic>{};
      final rawSections = (page['sections'] is List) ? page['sections'] as List : const [];
      final sections = rawSections
          .whereType<Map>()
          .map((e) => _Section.fromJson(Map<String, dynamic>.from(e)))
          .toList();
      final url = '${s['preview_url'] ?? ''}';
      setState(() {
        _sections = sections;
        _version = (page['version'] is num) ? (page['version'] as num).toInt() : 1;
        _theme = s['theme'];
        _form = s['booking_form'];
        _previewUrl = url;
        _dirty = false;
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
    setState(() => _saving = true);
    final page = {
      'version': _version,
      'sections': _sections.map((s) => s.toJson()).toList(),
    };
    try {
      await context.read<SettingsRepository>().savePageBuilder(page: page, theme: _theme, bookingForm: _form);
      if (!mounted) return;
      setState(() {
        _saving = false;
        _dirty = false;
      });
      BkToast.success(context, 'Halaman disimpan');
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    }
  }

  // onReorderItem sudah menyesuaikan newIndex untuk item yang terangkat, jadi
  // tak perlu koreksi manual "-1".
  void _reorder(int oldIndex, int newIndex) {
    setState(() {
      final s = _sections.removeAt(oldIndex);
      _sections.insert(newIndex, s);
      _dirty = true;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        centerTitle: false,
        backgroundColor: BK.bg,
        elevation: 0,
        title: const Text('Halaman landing',
            style: BKText.title),
        actions: [
          if (!_loading && _error == null && _previewUrl.isNotEmpty)
            IconButton(
              onPressed: _openFullPreview,
              icon: const Icon(Icons.visibility_rounded, color: BK.ink2),
              tooltip: 'Buka pratinjau',
            ),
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
              : Column(children: [
                  if (_previewUrl.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                      child: _previewButton(),
                    ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
                    child: Row(children: [
                      Text('SECTION', style: BKText.small.copyWith(color: BK.ink3, letterSpacing: 1)),
                      const SizedBox(width: 8),
                      Text('Tahan & geser untuk urutkan', style: BKText.smallN.copyWith(color: BK.ink3.withValues(alpha: 0.8))),
                    ]),
                  ),
                  Expanded(
                    child: _sections.isEmpty
                        ? const Center(child: Text('Belum ada section.', style: TextStyle(color: BK.ink3)))
                        : ReorderableListView.builder(
                            padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
                            itemCount: _sections.length,
                            onReorderItem: _reorder,
                            itemBuilder: (_, i) => _sectionCard(_sections[i], i),
                          ),
                  ),
                ]),
      bottomNavigationBar: _loading || _error != null
          ? null
          : SafeArea(
              minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: FilledButton(
                style: FilledButton.styleFrom(
                    backgroundColor: _dirty ? BK.accent : BK.line,
                    padding: const EdgeInsets.symmetric(vertical: 14)),
                onPressed: (_saving || !_dirty) ? null : _save,
                child: Text(_saving ? 'Menyimpan…' : (_dirty ? 'Simpan perubahan' : 'Tersimpan'),
                    style: const TextStyle(fontWeight: FontWeight.w800)),
              ),
            ),
    );
  }

  void _openFullPreview() {
    if (_previewUrl.isEmpty) return;
    Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => LandingPreviewScreen(url: _previewUrl),
      fullscreenDialog: true,
    ));
  }

  /// Tombol pratinjau ringan - buka pratinjau penuh (fullscreen) on-demand,
  /// bukan WebView inline (yang berat saat layar dibuka).
  Widget _previewButton() => InkWell(
        borderRadius: BorderRadius.circular(BK.rSm),
        onTap: _openFullPreview,
        child: Container(
          padding: const EdgeInsets.all(13),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: BK.line),
          ),
          child: Row(children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
              child: const Icon(Icons.visibility_rounded, color: BK.accent, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Lihat pratinjau', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                SizedBox(height: 1),
                Text('Cek tampilan halaman setelah menyusun section.',
                    style: BKText.hintN.copyWith(height: 1.3)),
              ]),
            ),
            const Icon(Icons.fullscreen_rounded, size: 22, color: BK.ink3),
          ]),
        ),
      );

  Widget _sectionCard(_Section s, int i) {
    return Padding(
      key: ValueKey(s.id.isEmpty ? '$i-${s.type}' : s.id),
      padding: const EdgeInsets.only(bottom: 10),
      child: Container(
        padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.r14),
          border: Border.all(color: BK.line),
        ),
        child: Row(children: [
          ReorderableDragStartListener(
            index: i,
            child: const Padding(
              padding: EdgeInsets.only(right: 10),
              child: Icon(Icons.drag_indicator_rounded, color: BK.ink3, size: 22),
            ),
          ),
          Container(
            width: 34,
            height: 34,
            decoration: BoxDecoration(
                color: s.enabled ? BK.accentSoft : BK.card2, borderRadius: BorderRadius.circular(BK.r8)),
            child: Icon(_iconFor(s.type), size: 17, color: s.enabled ? BK.accent : BK.ink3),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: InkWell(
              onTap: _fieldsFor(s.type).isEmpty ? null : () => _editSection(s),
              borderRadius: BorderRadius.circular(BK.r8),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(s.displayLabel,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.bodyStrong.copyWith(color: s.enabled ? BK.ink : BK.ink3)),
                  const SizedBox(height: 1),
                  Text(
                      _roleHint(s.type) ??
                          (_fieldsFor(s.type).isEmpty
                              ? (s.variant.isNotEmpty ? 'Gaya: ${s.variant}' : 'Section')
                              : 'Ketuk untuk edit teks'),
                      style: BKText.smallN.copyWith(color: BK.accent)),
                ]),
              ),
            ),
          ),
          if (_fieldsFor(s.type).isNotEmpty)
            IconButton(
              icon: const Icon(Icons.edit_outlined, size: 18, color: BK.ink3),
              tooltip: 'Edit teks',
              onPressed: () => _editSection(s),
            ),
          Switch.adaptive(
            value: s.enabled,
            activeThumbColor: BK.accent,
            onChanged: (v) => setState(() {
              s.enabled = v;
              _dirty = true;
            }),
          ),
        ]),
      ),
    );
  }

  /// Pembeda peran untuk section katalog vs menu - untuk bisnis non-F&B
  /// keduanya berlabel "Katalog" sehingga tak bisa dibedakan. Hint ini
  /// menjelaskan mana booking (room/unit) dan mana jualan kasir (snack/menu).
  String? _roleHint(String type) {
    switch (type.toLowerCase()) {
      case 'catalog':
      case 'resources':
      case 'services':
        return 'Yang bisa dibooking (room/unit)';
      case 'menu':
        return 'Produk jual di kasir (snack/menu)';
    }
    return null;
  }

  /// Skema field konten per tipe section (mirror editor web). Key = prop yang
  /// dibaca renderer landing. Kosong = section tanpa teks editable (mis. contact).
  List<_PropField> _fieldsFor(String type) {
    switch (type.toLowerCase()) {
      case 'hero':
        return const [
          _PropField('tagline', 'Tagline utama'),
          _PropField('description', 'Deskripsi hero', multiline: true),
          _PropField('features', 'Keunggulan (satu per baris)', list: true),
        ];
      case 'highlights':
        return const [
          _PropField('title', 'Judul section'),
          _PropField('description', 'Deskripsi', multiline: true),
          _PropField('features', 'Poin keunggulan (satu per baris)', list: true),
        ];
      case 'catalog':
      case 'resources':
      case 'services':
        return const [
          _PropField('title', 'Judul section'),
          _PropField('description', 'Deskripsi', multiline: true),
        ];
      case 'menu':
        return const [
          _PropField('title', 'Judul section'),
          _PropField('description', 'Deskripsi', multiline: true),
          _PropField('catalog_notice', 'Teks notice katalog (saat belum terima pesanan online)', multiline: true),
        ];
      case 'about':
      case 'about_us':
        return const [
          _PropField('title', 'Judul section'),
          _PropField('description', 'Isi cerita bisnis', multiline: true),
        ];
      case 'gallery':
        return const [
          _PropField('eyebrow', 'Eyebrow'),
          _PropField('title', 'Judul section'),
          _PropField('description', 'Deskripsi', multiline: true),
        ];
      case 'testimonials':
      case 'reviews':
      case 'faq':
        return const [_PropField('title', 'Judul section')];
      default:
        return const [];
    }
  }

  /// Bottom sheet editor konten section - field dibangun dinamis dari [_fieldsFor].
  Future<void> _editSection(_Section s) async {
    final fields = _fieldsFor(s.type);
    if (fields.isEmpty) return;
    final controllers = <String, TextEditingController>{};
    for (final f in fields) {
      final raw = s.props[f.key];
      final text = f.list
          ? (raw is List ? raw.map((e) => '$e').join('\n') : '${raw ?? ''}')
          : '${raw ?? ''}';
      controllers[f.key] = TextEditingController(text: text);
    }
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: BK.card,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(BK.r20)),
      ),
      builder: (ctx) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.of(ctx).viewInsets.bottom),
        child: SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Edit ${s.displayLabel}', style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
              const SizedBox(height: 4),
              Text('Kosongkan untuk pakai teks default otomatis.', style: BKText.smallN),
              const SizedBox(height: 14),
              for (final f in fields) ...[
                Text(f.label, style: BKText.hint.copyWith(fontWeight: FontWeight.w700, color: BK.ink2)),
                const SizedBox(height: 5),
                TextField(
                  controller: controllers[f.key],
                  maxLines: f.list ? 5 : (f.multiline ? 4 : 1),
                  minLines: 1,
                  keyboardType: (f.multiline || f.list) ? TextInputType.multiline : TextInputType.text,
                  style: BKText.bodyN.copyWith(color: BK.ink),
                  decoration: InputDecoration(
                    isDense: true,
                    filled: true,
                    fillColor: BK.card2,
                    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                    border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                    enabledBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.line)),
                    focusedBorder: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(BK.rSm), borderSide: const BorderSide(color: BK.accent)),
                  ),
                ),
                const SizedBox(height: 12),
              ],
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(vertical: 14)),
                  onPressed: () => Navigator.pop(ctx, true),
                  child: const Text('Simpan', style: TextStyle(fontWeight: FontWeight.w800)),
                ),
              ),
            ]),
          ),
        ),
      ),
    );
    if (saved == true) {
      for (final f in fields) {
        final text = controllers[f.key]!.text.trim();
        if (f.list) {
          final items = text.split('\n').map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
          if (items.isEmpty) {
            s.props.remove(f.key);
          } else {
            s.props[f.key] = items;
          }
        } else if (text.isEmpty) {
          s.props.remove(f.key); // kosong → pakai default adaptif
        } else {
          s.props[f.key] = text;
        }
      }
      setState(() => _dirty = true);
    }
    for (final c in controllers.values) {
      c.dispose();
    }
  }

  IconData _iconFor(String type) {
    switch (type.toLowerCase()) {
      case 'hero':
        return Icons.wallpaper_rounded;
      case 'about':
      case 'about_us':
        return Icons.info_outline_rounded;
      case 'gallery':
        return Icons.photo_library_outlined;
      case 'resources':
      case 'services':
      case 'catalog':
        return Icons.grid_view_rounded;
      case 'menu':
        return Icons.restaurant_menu_rounded;
      case 'testimonials':
      case 'reviews':
        return Icons.format_quote_rounded;
      case 'faq':
        return Icons.help_outline_rounded;
      case 'contact':
      case 'location':
      case 'map':
        return Icons.place_outlined;
      case 'cta':
      case 'booking':
        return Icons.touch_app_outlined;
      case 'hours':
        return Icons.schedule_rounded;
      case 'promo':
        return Icons.local_offer_outlined;
      default:
        return Icons.view_agenda_outlined;
    }
  }
}

/// Definisi satu field editable dalam editor konten section (schema-driven).
class _PropField {
  final String key;
  final String label;
  final bool multiline;
  final bool list; // nilai = List<String> (satu item per baris)
  const _PropField(this.key, this.label, {this.multiline = false, this.list = false});
}

/// Section landing ringan (mirror LandingBuilderSection backend). `props`/`variant`
/// dipertahankan utuh agar tak hilang saat disimpan balik.
class _Section {
  final String id;
  final String type;
  final String label;
  final String variant;
  bool enabled;
  final Map<String, dynamic> props;

  _Section({
    required this.id,
    required this.type,
    required this.label,
    required this.variant,
    required this.enabled,
    required this.props,
  });

  factory _Section.fromJson(Map<String, dynamic> j) => _Section(
        id: '${j['id'] ?? ''}',
        type: '${j['type'] ?? ''}',
        label: '${j['label'] ?? ''}',
        variant: '${j['variant'] ?? ''}',
        enabled: j['enabled'] != false,
        props: (j['props'] is Map) ? Map<String, dynamic>.from(j['props'] as Map) : <String, dynamic>{},
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'type': type,
        'label': label,
        'variant': variant,
        'enabled': enabled,
        if (props.isNotEmpty) 'props': props,
      };

  /// Label tampil: pakai label eksplisit, jika kosong humanisasi dari type.
  String get displayLabel {
    if (label.trim().isNotEmpty) return label;
    final t = type.replaceAll('_', ' ').trim();
    if (t.isEmpty) return 'Section';
    return t[0].toUpperCase() + t.substring(1);
  }
}
