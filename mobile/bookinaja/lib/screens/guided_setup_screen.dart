import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../models/admin_resource.dart';
import '../repositories/resource_admin_repository.dart';
import '../repositories/settings_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';
import '../widgets/adaptive_page.dart';
import 'onboarding_progress_screen.dart'
    show OnboardingProgress, OnboardingTask, OnboardingProgressController;
import 'business_info_screen.dart';
import 'business_basic_screen.dart';
import 'business_branding_screen.dart';
import 'resources_screen.dart';
import 'fnb_menu_screen.dart';
import 'payment_setup_wizard_screen.dart' show PaymentSetupWizardScreen;

/// Guided Setup Flow (Lapis A) — walkthrough terpandu pasca create workspace.
/// Satu langkah per waktu: mini-form inline untuk langkah berbasis teks
/// (Informasi Usaha, Identitas) via saveProfile; langkah berat (visual,
/// resource, pembayaran, verifikasi) membuka layar terkait lalu auto-cek &
/// maju. Progres hidup + Terbitkan + tandai selesai (server-side). Paritas
/// dengan web /admin/onboarding — kontrak onboarding-summary yang sama.
class GuidedSetupScreen extends StatelessWidget {
  const GuidedSetupScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (ctx) => OnboardingProgressController(ctx.read<SettingsRepository>()),
      child: const _GuidedView(),
    );
  }
}

class _GuidedView extends StatefulWidget {
  const _GuidedView();
  @override
  State<_GuidedView> createState() => _GuidedViewState();
}

class _GuidedViewState extends State<_GuidedView> {
  String? _activeId;
  bool _publishing = false;
  Map<String, dynamic> _profile = const {};
  bool _profileLoaded = false;

  SettingsRepository get _repo => context.read<SettingsRepository>();
  OnboardingProgressController get _ctrl =>
      context.read<OnboardingProgressController>();

  @override
  void initState() {
    super.initState();
    _loadProfile();
  }

  Future<void> _loadProfile() async {
    try {
      final p = await _repo.getProfile();
      if (!mounted) return;
      setState(() {
        _profile = p;
        _profileLoaded = true;
      });
    } catch (_) {
      if (mounted) setState(() => _profileLoaded = true);
    }
  }

  void _ensureActive(OnboardingProgress p) {
    if (_activeId != null && p.tasks.any((t) => t.id == _activeId)) return;
    final firstIncomplete = p.tasks.firstWhere(
      (t) => t.required && !t.completed,
      orElse: () => p.tasks.isNotEmpty ? p.tasks.first : _empty,
    );
    _activeId = firstIncomplete.id.isEmpty ? null : firstIncomplete.id;
  }

  static const _empty = OnboardingTask(id: '', name: '', description: '');

  Future<void> _reloadAndAdvance(String currentId) async {
    await _ctrl.load();
    await _loadProfile();
    final data = _ctrl.state.data;
    if (data == null || !mounted) return;
    final order = data.tasks.map((t) => t.id).toList();
    final idx = order.indexOf(currentId);
    OnboardingTask? next;
    for (var i = idx + 1; i < data.tasks.length; i++) {
      if (data.tasks[i].required && !data.tasks[i].completed) {
        next = data.tasks[i];
        break;
      }
    }
    next ??= data.tasks.cast<OnboardingTask?>().firstWhere(
          (t) => t!.required && !t.completed,
          orElse: () => null,
        );
    if (next != null) setState(() => _activeId = next!.id);
  }

  Future<void> _openThenAdvance(Widget? screen, String id) async {
    if (screen != null) {
      await Navigator.of(context).push(adaptiveRoute(screen));
    }
    await _reloadAndAdvance(id);
  }

  Widget? _screenFor(String id) {
    switch (id) {
      case 'business_info':
      case 'location':
      case 'category':
        return const BusinessInfoScreen();
      case 'identity':
        return const BusinessBasicScreen();
      case 'visual':
        return const BusinessBrandingScreen();
      case 'resources':
        return const ResourcesScreen();
      case 'kasir_products':
        return const FnbMenuScreen();
      case 'payments':
        return const PaymentSetupWizardScreen();
      default:
        return null;
    }
  }

  Future<void> _saveProfile(Map<String, dynamic> patch, String id) async {
    try {
      final next = {..._profile, ...patch};
      await _repo.saveProfile(next);
      if (!mounted) return;
      BkToast.success(context, 'Tersimpan.');
      await _reloadAndAdvance(id);
    } on ApiException catch (e) {
      if (mounted) BkToast.error(context, e.message);
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan');
    }
  }

  Future<void> _publish() async {
    setState(() => _publishing = true);
    try {
      await _repo.publishTenant();
      await _ctrl.load();
      if (mounted) BkToast.success(context, 'Bisnismu terbit! 🎉');
    } on ApiException catch (e) {
      if (mounted) BkToast.error(context, e.message);
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal menerbitkan');
    } finally {
      if (mounted) setState(() => _publishing = false);
    }
  }

  Future<void> _finish() async {
    try {
      await _repo.markGuidedSetupDone();
    } catch (_) {}
    if (mounted) Navigator.of(context).maybePop();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.watch<OnboardingProgressController>();
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        elevation: 0,
        scrolledUnderElevation: 0,
        title: const Text('Ayo siapkan bisnismu', style: BKText.title),
        actions: [
          TextButton(
            onPressed: _finish,
            child: const Text('Lewati', style: TextStyle(color: BK.ink2)),
          ),
        ],
      ),
      body: !_profileLoaded
          ? const Center(child: CircularProgressIndicator(color: BK.accent))
          : c.state.when(
              loading: () =>
                  const Center(child: CircularProgressIndicator(color: BK.accent)),
              error: (e) => Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.wifi_off_rounded, size: 40, color: BK.ink3),
                      const SizedBox(height: 12),
                      Text('$e', textAlign: TextAlign.center, style: BKText.hintN),
                      const SizedBox(height: 16),
                      BKButton('Coba lagi', onPressed: c.load),
                    ],
                  ),
                ),
              ),
              data: (p) => _content(p),
            ),
    );
  }

  Widget _content(OnboardingProgress p) {
    _ensureActive(p);
    final required = p.tasks.where((t) => t.required).toList();
    final doneReq = required.where((t) => t.completed).length;
    final progress =
        required.isEmpty ? 0 : ((doneReq / required.length) * 100).round();
    final allDone = required.isNotEmpty && doneReq == required.length;
    final active = p.tasks.firstWhere(
      (t) => t.id == _activeId,
      orElse: () => p.tasks.isNotEmpty ? p.tasks.first : _empty,
    );

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
      children: [
        // Progres
        Row(
          children: [
            Expanded(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(999),
                child: LinearProgressIndicator(
                  value: progress / 100,
                  minHeight: 8,
                  backgroundColor: BK.line,
                  valueColor: const AlwaysStoppedAnimation(BK.accent),
                ),
              ),
            ),
            const SizedBox(width: 12),
            Text('$doneReq/${required.length} · $progress%', style: BKText.captionN),
          ],
        ),
        const SizedBox(height: 14),

        // Rail langkah
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (var i = 0; i < p.tasks.length; i++)
              _railChip(p.tasks[i], i, p.tasks[i].id == active.id),
          ],
        ),
        const SizedBox(height: 18),

        // Kartu langkah aktif
        if (active.id.isNotEmpty)
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: BK.card,
              borderRadius: BorderRadius.circular(BK.radius),
              border: Border.all(color: BK.line),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flexible(child: Text(active.name, style: BKText.titleSm)),
                    if (active.completed) ...[
                      const SizedBox(width: 8),
                      const Icon(Icons.check_circle, color: BK.live, size: 18),
                    ],
                  ],
                ),
                const SizedBox(height: 4),
                Text(active.description, style: BKText.hintN),
                const SizedBox(height: 16),
                _editorFor(active),
              ],
            ),
          ),
        const SizedBox(height: 18),

        // Terbit / selesai
        if (p.isPublished)
          _publishedCard()
        else
          _publishCard(allDone),
      ],
    );
  }

  Widget _railChip(OnboardingTask t, int i, bool active) {
    final bg = active
        ? BK.accentSoft
        : (t.completed ? BK.liveSoft : BK.card);
    final fg = active ? BK.accent : (t.completed ? BK.live : BK.ink2);
    return GestureDetector(
      onTap: () => setState(() => _activeId = t.id),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(BK.rPill),
          border: Border.all(color: active ? BK.accent : BK.line),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(t.completed ? Icons.check_circle : Icons.circle_outlined,
                size: 14, color: fg),
            const SizedBox(width: 6),
            Text(t.name,
                style: BKText.captionN.copyWith(color: fg, fontWeight: FontWeight.w700)),
          ],
        ),
      ),
    );
  }

  Widget _editorFor(OnboardingTask t) {
    switch (t.id) {
      case 'business_info':
        return _BusinessInfoEditor(
          profile: _profile,
          onSave: (patch) => _saveProfile(patch, t.id),
          onOpenMap: () => _openThenAdvance(const BusinessInfoScreen(), t.id),
        );
      case 'identity':
        return _IdentityEditor(
          profile: _profile,
          onSave: (patch) => _saveProfile(patch, t.id),
        );
      case 'resources':
        return _ResourcesEditor(
          repo: context.read<ResourceAdminRepository>(),
          onSaved: () => _reloadAndAdvance(t.id),
          onOpenFull: () => _openThenAdvance(const ResourcesScreen(), t.id),
        );
      default:
        return _DeepLinkEditor(
          onOpen: () => _openThenAdvance(_screenFor(t.id), t.id),
          onRecheck: () => _reloadAndAdvance(t.id),
        );
    }
  }

  Widget _publishCard(bool allDone) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: allDone ? BK.accentSoft : BK.card,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: allDone ? BK.accent : BK.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            allDone
                ? 'Semua langkah wajib beres — terbitkan sekarang!'
                : 'Selesaikan langkah wajib untuk bisa terbit',
            style: BKText.bodyStrong,
          ),
          const SizedBox(height: 4),
          Text('Bisnis hanya muncul ke pelanggan setelah diterbitkan.',
              style: BKText.captionN),
          const SizedBox(height: 12),
          BKButton(
            'Terbitkan bisnis',
            expand: true,
            size: BKSize.lg,
            loading: _publishing,
            onPressed: (!allDone || _publishing) ? null : _publish,
          ),
        ],
      ),
    );
  }

  Widget _publishedCard() {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: BK.liveSoft,
        borderRadius: BorderRadius.circular(BK.radius),
        border: Border.all(color: BK.live),
      ),
      child: Column(
        children: [
          const Icon(Icons.celebration_rounded, color: BK.live, size: 34),
          const SizedBox(height: 8),
          Text('Bisnismu sudah tayang ke pelanggan!',
              textAlign: TextAlign.center, style: BKText.bodyStrong),
          const SizedBox(height: 12),
          BKButton('Selesai', expand: true, onPressed: _finish),
        ],
      ),
    );
  }
}

// ── Mini-form: Informasi Usaha ──────────────────────────────────────────────
class _BusinessInfoEditor extends StatefulWidget {
  final Map<String, dynamic> profile;
  final ValueChanged<Map<String, dynamic>> onSave;
  final VoidCallback onOpenMap;
  const _BusinessInfoEditor({
    required this.profile,
    required this.onSave,
    required this.onOpenMap,
  });
  @override
  State<_BusinessInfoEditor> createState() => _BusinessInfoEditorState();
}

class _BusinessInfoEditorState extends State<_BusinessInfoEditor> {
  late final TextEditingController _name;
  late final TextEditingController _category;

  @override
  void initState() {
    super.initState();
    _name = TextEditingController(text: '${widget.profile['name'] ?? ''}');
    _category =
        TextEditingController(text: '${widget.profile['business_category'] ?? ''}');
  }

  @override
  void dispose() {
    _name.dispose();
    _category.dispose();
    super.dispose();
  }

  bool get _needsMap =>
      widget.profile['latitude'] == null || widget.profile['longitude'] == null;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _Field(label: 'Nama usaha', controller: _name, hint: 'mis. Kopi Senja'),
        const SizedBox(height: 12),
        _Field(label: 'Bidang usaha', controller: _category, hint: 'mis. Kafe'),
        if (_needsMap) ...[
          const SizedBox(height: 12),
          TextButton.icon(
            onPressed: widget.onOpenMap,
            icon: const Icon(Icons.map_outlined, size: 18),
            label: const Text('Atur titik lokasi di peta'),
          ),
        ],
        const SizedBox(height: 16),
        BKButton(
          'Simpan & lanjut',
          expand: true,
          onPressed: () => widget.onSave({
            'name': _name.text.trim(),
            'business_category': _category.text.trim(),
          }),
        ),
      ],
    );
  }
}

// ── Mini-form: Identitas ────────────────────────────────────────────────────
class _IdentityEditor extends StatefulWidget {
  final Map<String, dynamic> profile;
  final ValueChanged<Map<String, dynamic>> onSave;
  const _IdentityEditor({required this.profile, required this.onSave});
  @override
  State<_IdentityEditor> createState() => _IdentityEditorState();
}

class _IdentityEditorState extends State<_IdentityEditor> {
  late final TextEditingController _tagline;
  late final TextEditingController _slogan;
  late final TextEditingController _about;
  late final TextEditingController _wa;

  @override
  void initState() {
    super.initState();
    _tagline = TextEditingController(text: '${widget.profile['tagline'] ?? ''}');
    _slogan = TextEditingController(text: '${widget.profile['slogan'] ?? ''}');
    _about = TextEditingController(text: '${widget.profile['about_us'] ?? ''}');
    _wa = TextEditingController(text: '${widget.profile['whatsapp_number'] ?? ''}');
  }

  @override
  void dispose() {
    _tagline.dispose();
    _slogan.dispose();
    _about.dispose();
    _wa.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _Field(label: 'Tagline', controller: _tagline, hint: 'Judul besar landing'),
        const SizedBox(height: 12),
        _Field(label: 'Slogan', controller: _slogan, hint: 'Teks kecil di bawah nama'),
        const SizedBox(height: 12),
        _Field(label: 'Tentang bisnis', controller: _about, hint: 'Cerita singkat…', maxLines: 3),
        const SizedBox(height: 12),
        _Field(label: 'WhatsApp bisnis', controller: _wa, hint: 'mis. 08123456789', keyboard: TextInputType.phone),
        const SizedBox(height: 16),
        BKButton(
          'Simpan & lanjut',
          expand: true,
          onPressed: () => widget.onSave({
            'tagline': _tagline.text.trim(),
            'slogan': _slogan.text.trim(),
            'about_us': _about.text.trim(),
            'whatsapp_number': _wa.text.trim(),
          }),
        ),
      ],
    );
  }
}

// ── Mini-form: Resource + harga utama (inline) ──────────────────────────────
class _ResourcesEditor extends StatefulWidget {
  final ResourceAdminRepository repo;
  final Future<void> Function() onSaved;
  final VoidCallback onOpenFull;
  const _ResourcesEditor({
    required this.repo,
    required this.onSaved,
    required this.onOpenFull,
  });
  @override
  State<_ResourcesEditor> createState() => _ResourcesEditorState();
}

class _ResourcesEditorState extends State<_ResourcesEditor> {
  final _name = TextEditingController();
  final _price = TextEditingController();
  String _unit = 'hour';
  bool _saving = false;

  @override
  void dispose() {
    _name.dispose();
    _price.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final n = _name.text.trim();
    final p = int.tryParse(_price.text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
    if (n.isEmpty) {
      BkToast.info(context, 'Nama unit/layanan wajib diisi');
      return;
    }
    if (p <= 0) {
      BkToast.info(context, 'Harga harus lebih dari 0');
      return;
    }
    setState(() => _saving = true);
    try {
      final res = await widget.repo.create(name: n);
      await widget.repo.addItem(
        res.id,
        ResourceItem(
          name: 'Harga standar',
          price: p,
          priceUnit: _unit,
          itemType: kItemMain,
          isDefault: true,
        ),
      );
      if (!mounted) return;
      BkToast.success(context, 'Unit & harga dibuat.');
      await widget.onSaved();
    } on ApiException catch (e) {
      if (mounted) BkToast.error(context, e.message);
    } catch (_) {
      if (mounted) BkToast.error(context, 'Gagal membuat unit');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _unitSeg(String value, String label) {
    final on = _unit == value;
    return GestureDetector(
      onTap: () => setState(() => _unit = value),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: on ? BK.accent : BK.bg,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: on ? BK.accent : BK.line),
        ),
        child: Text(label,
            style: BKText.bodySm.copyWith(
                color: on ? Colors.white : BK.ink2,
                fontWeight: FontWeight.w700)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _Field(label: 'Nama unit / layanan', controller: _name, hint: 'mis. Lapangan A / Ruang Meeting'),
        const SizedBox(height: 12),
        _Field(label: 'Harga', controller: _price, hint: 'mis. 50000', keyboard: TextInputType.number),
        const SizedBox(height: 12),
        Text('Satuan', style: BKText.bodyStrong),
        const SizedBox(height: 6),
        Wrap(spacing: 8, runSpacing: 8, children: [
          _unitSeg('hour', 'Per jam'),
          _unitSeg('session', 'Per sesi'),
          _unitSeg('day', 'Per hari'),
        ]),
        const SizedBox(height: 8),
        Text('Cukup satu unit untuk mulai. Tambah unit & harga lain nanti di Resources.',
            style: BKText.captionN),
        const SizedBox(height: 16),
        BKButton('Buat & lanjut', expand: true, loading: _saving, onPressed: _saving ? null : _save),
        const SizedBox(height: 8),
        Center(
          child: TextButton(
            onPressed: widget.onOpenFull,
            child: const Text('Atur lengkap di halaman Resources'),
          ),
        ),
      ],
    );
  }
}

// ── Deep-link langkah berat ─────────────────────────────────────────────────
class _DeepLinkEditor extends StatelessWidget {
  final VoidCallback onOpen;
  final VoidCallback onRecheck;
  const _DeepLinkEditor({required this.onOpen, required this.onRecheck});
  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        BKButton('Buka pengaturan', expand: true, onPressed: onOpen),
        const SizedBox(height: 8),
        Center(
          child: TextButton(
            onPressed: onRecheck,
            child: const Text('Saya sudah selesai — cek ulang'),
          ),
        ),
      ],
    );
  }
}

class _Field extends StatelessWidget {
  final String label;
  final TextEditingController controller;
  final String hint;
  final int maxLines;
  final TextInputType? keyboard;
  const _Field({
    required this.label,
    required this.controller,
    required this.hint,
    this.maxLines = 1,
    this.keyboard,
  });
  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(bottom: 6),
          child: Text(label, style: BKText.bodyStrong),
        ),
        TextField(
          controller: controller,
          maxLines: maxLines,
          keyboardType: keyboard,
          decoration: InputDecoration(
            hintText: hint,
            filled: true,
            fillColor: BK.bg,
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(BK.rSm),
              borderSide: const BorderSide(color: BK.line),
            ),
          ),
        ),
      ],
    );
  }
}
