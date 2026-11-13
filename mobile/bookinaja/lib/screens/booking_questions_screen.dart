import 'dart:math';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/booking_question.dart';
import '../models/catalog.dart';
import '../repositories/catalog_repository.dart';
import '../repositories/booking_repository.dart';
import '../theme.dart';
import '../state/auth_controller.dart';
import '../ui/toast.dart';
import '../utils/booking_question_templates.dart';
import '../widgets/booking_questions_fields.dart';

/// Pengaturan "Pertanyaan booking": owner menyusun pertanyaan yang dijawab
/// customer sebelum booking (mis. Jenis Pemotretan). Paritas web, gaya BK.
class BookingQuestionsScreen extends StatefulWidget {
  const BookingQuestionsScreen({super.key});
  @override
  State<BookingQuestionsScreen> createState() => _BookingQuestionsScreenState();
}

class _BookingQuestionsScreenState extends State<BookingQuestionsScreen> {
  static const _max = 5;

  List<BookingQuestion>? _items;
  bool _dirty = false;
  bool _saving = false;
  Map<String, AnswerDraft> _preview = {};
  List<ResourceEntry> _resources = const [];

  // Gagal muat ≠ kosong: jangan tampilkan empty state (owner bisa menimpa
  // pertanyaan tersimpan dengan daftar baru). Tampilkan coba lagi.
  bool _loadFailed = false;

  void _loadQuestions() {
    setState(() => _loadFailed = false);
    context.read<BookingRepository>().bookingQuestions().then((qs) {
      if (mounted) setState(() => _items = qs);
    }).catchError((_) {
      if (mounted) setState(() => _loadFailed = true);
    });
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _loadQuestions();
    });
    context.read<CatalogRepository>().pricingCatalog().then((rs) {
      if (mounted) setState(() => _resources = rs);
    }).catchError((_) {});
  }

  String _newId() => List.generate(8, (_) => 'abcdefghijkmnpqrstuvwxyz23456789'[Random().nextInt(32)]).join();

  void _update(List<BookingQuestion> next) => setState(() {
        _items = next;
        _dirty = true;
      });

  void _add([BookingQuestion? t]) {
    final base = t ?? const BookingQuestion(id: '', label: '');
    _update([
      ...?_items,
      BookingQuestion(
        id: _newId(),
        label: base.label,
        type: base.type,
        options: base.options,
        allowOther: base.allowOther,
        required: base.required,
      ),
    ]);
  }

  Future<void> _save() async {
    final items = _items ?? [];
    if (items.any((q) => q.label.trim().isEmpty)) {
      BkToast.error(context, 'Isi teks pertanyaan dulu');
      return;
    }
    setState(() => _saving = true);
    try {
      final saved = await context.read<BookingRepository>().saveBookingQuestions(items);
      if (!mounted) return;
      setState(() {
        _items = saved;
        _dirty = false;
      });
      BkToast.success(context, 'Pertanyaan booking disimpan');
    } catch (e) {
      if (mounted) BkToast.error(context, 'Gagal menyimpan', subtitle: '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final items = _items;
    final previewQs = (items ?? []).where((q) => q.label.trim().isNotEmpty).toList();
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(
        backgroundColor: BK.bg,
        surfaceTintColor: BK.bg,
        elevation: 0,
        centerTitle: false,
        title: const Text('Pertanyaan booking', style: BKText.title),
      ),
      bottomNavigationBar: items == null || (items.isEmpty && !_dirty)
          ? null
          : SafeArea(
              minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: BKButton(
                _dirty ? 'Simpan perubahan' : 'Tersimpan',
                icon: _dirty ? null : Icons.check_rounded,
                expand: true,
                size: BKSize.lg,
                loading: _saving,
                onPressed: _dirty ? _save : null,
              ),
            ),
      body: items == null && _loadFailed
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  const Icon(Icons.cloud_off_rounded, size: 36, color: BK.ink3),
                  const SizedBox(height: 10),
                  const Text('Gagal memuat pertanyaan booking', style: BKText.bodyMd),
                  const SizedBox(height: 12),
                  BKButton('Coba lagi', onPressed: _loadQuestions),
                ]),
              ),
            )
          : items == null
          ? const _LoadingSkeleton()
          : ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
              if (items.isNotEmpty) BKCard.inset(
                padding: const EdgeInsets.all(12),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
                    child: const Icon(Icons.forum_outlined, size: 18, color: BK.accent),
                  ),
                  const SizedBox(width: 10),
                  const Expanded(
                    child: Text(
                      'Ditanyakan ke customer saat booking (mis. jenis acara atau jumlah orang). Jawabannya muncul di detail booking.',
                      style: BKText.bodySmN,
                    ),
                  ),
                ]),
              ),
              if (items.isNotEmpty) const SizedBox(height: 16),
              if (items.isEmpty) ..._empty(),
              for (var i = 0; i < items.length; i++) ...[
                _QuestionCard(
                  key: ValueKey(items[i].id),
                  q: items[i],
                  index: i,
                  count: items.length,
                  onChanged: (q) => _update([...items]..[i] = q),
                  onMove: (d) {
                    final j = i + d;
                    if (j < 0 || j >= items.length) return;
                    final l = [...items];
                    final t = l[i];
                    l[i] = l[j];
                    l[j] = t;
                    _update(l);
                  },
                  onRemove: () => _update([...items]..removeAt(i)),
                  resources: _resources,
                ),
                const SizedBox(height: 12),
              ],
              if (items.isNotEmpty && items.length < _max)
                _AddButton(label: 'Tambah pertanyaan', count: '${items.length}/$_max', onTap: () => _add()),
              if (previewQs.isNotEmpty) ...[
                const SizedBox(height: 22),
                Row(children: const [
                  Icon(Icons.visibility_outlined, size: 16, color: BK.ink3),
                  SizedBox(width: 6),
                  Text('PRATINJAU DI FORM BOOKING',
                      style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, letterSpacing: .6, color: BK.ink3)),
                ]),
                const SizedBox(height: 8),
                BKCard(
                  padding: const EdgeInsets.fromLTRB(14, 14, 14, 0),
                  child: BookingQuestionsFields(
                    questions: previewQs,
                    value: _preview,
                    onChanged: (v) => setState(() => _preview = v),
                  ),
                ),
              ],
            ]),
    );
  }

  List<Widget> _empty() {
    final templates = questionTemplatesFor(context.read<AuthController>().businessCategory);
    final sample = templates.isNotEmpty ? templates.first.q : null;
    return [
      // Hero: apa ini + tegas opsional.
      BKCard(
        padding: const EdgeInsets.fromLTRB(16, 18, 16, 16),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r14)),
              child: const Icon(Icons.checklist_rounded, size: 22, color: BK.accent),
            ),
            const Spacer(),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
              decoration: BoxDecoration(color: BK.bg, borderRadius: BorderRadius.circular(BK.r10)),
              child: Text('OPSIONAL', style: BKText.smallN.copyWith(fontWeight: FontWeight.w800, letterSpacing: .6)),
            ),
          ]),
          const SizedBox(height: 12),
          const Text('Tanya customer sebelum booking', style: BKText.h2),
          const SizedBox(height: 4),
          const Text(
            'Kumpulkan info penting sejak awal — mis. jenis acara atau jumlah orang. Selama belum diisi, form booking tetap seperti biasa.',
            style: BKText.bodySmN,
          ),
          const SizedBox(height: 14),
          _step(1, 'Buat pertanyaan', 'Pilih satu, beberapa, atau isian'),
          _step(2, 'Customer menjawab', 'Saat mengisi form booking'),
          _step(3, 'Jawaban tersimpan', 'Tampil di detail booking', last: true),
        ]),
      ),
      if (sample != null) ...[
        const SizedBox(height: 18),
        _sectionLabel(Icons.visibility_outlined, 'CONTOH DI FORM CUSTOMER'),
        const SizedBox(height: 8),
        BKCard(
          padding: const EdgeInsets.fromLTRB(14, 14, 14, 0),
          child: IgnorePointer(
            child: BookingQuestionsFields(
              questions: [sample],
              value: const {},
              onChanged: (_) {},
            ),
          ),
        ),
      ],
      const SizedBox(height: 18),
      _sectionLabel(Icons.auto_awesome_outlined, 'MULAI DARI CONTOH'),
      const SizedBox(height: 8),
      for (final t in templates) ...[
        _TemplateRow(icon: t.icon, title: t.title, subtitle: _templateHint(t.q), onTap: () => _add(t.q)),
        const SizedBox(height: 8),
      ],
      _AddButton(label: 'Buat dari kosong', onTap: () => _add()),
      const SizedBox(height: 10),
      const Center(child: Text('Bisa diubah atau dihapus kapan saja.', style: BKText.captionN)),
    ];
  }

  Widget _sectionLabel(IconData icon, String text) => Row(children: [
        Icon(icon, size: 16, color: BK.ink3),
        const SizedBox(width: 6),
        Text(text, style: BKText.smallN.copyWith(fontWeight: FontWeight.w800, letterSpacing: .6, color: BK.ink3)),
      ]);

  Widget _step(int n, String title, String sub, {bool last = false}) => Padding(
        padding: EdgeInsets.only(bottom: last ? 0 : 10),
        child: Row(children: [
          Container(
            width: 24,
            height: 24,
            alignment: Alignment.center,
            decoration: const BoxDecoration(color: BK.accent, shape: BoxShape.circle),
            child: Text('$n', style: BKText.smallN.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text.rich(TextSpan(children: [
              TextSpan(text: title, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink)),
              TextSpan(text: '  ·  $sub', style: BKText.captionN),
            ])),
          ),
        ]),
      );

  String _templateHint(BookingQuestion q) => q.isText
      ? 'Isian singkat'
      : '${q.options.take(3).join(', ')}${q.options.length > 3 ? ', …' : ''}';
}

// ---------------------------------------------------------------------------

class _QuestionCard extends StatefulWidget {
  final BookingQuestion q;
  final int index;
  final int count;
  final ValueChanged<BookingQuestion> onChanged;
  final ValueChanged<int> onMove;
  final VoidCallback onRemove;
  final List<ResourceEntry> resources;
  const _QuestionCard({
    super.key,
    required this.q,
    required this.index,
    required this.count,
    required this.onChanged,
    required this.onMove,
    required this.onRemove,
    this.resources = const [],
  });
  @override
  State<_QuestionCard> createState() => _QuestionCardState();
}

class _QuestionCardState extends State<_QuestionCard> {
  late final _label = TextEditingController(text: widget.q.label);
  final _opt = TextEditingController();

  @override
  void dispose() {
    _label.dispose();
    _opt.dispose();
    super.dispose();
  }

  void _addOptions() {
    final q = widget.q;
    final parts = _opt.text
        .split(RegExp(r'[,\n]'))
        .map((s) => s.trim())
        .where((s) => s.isNotEmpty && !q.options.any((o) => o.toLowerCase() == s.toLowerCase()))
        .toList();
    if (parts.isNotEmpty) widget.onChanged(q.copyWith(options: [...q.options, ...parts]));
    _opt.clear();
  }

  InputDecoration _filled(String hint) => InputDecoration(
        hintText: hint,
        hintStyle: BKText.bodySmN.copyWith(color: BK.ink3),
        counterText: '',
        isDense: true,
        filled: true,
        fillColor: BK.card2,
        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(BK.rSm), borderSide: BorderSide.none),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(BK.rSm),
          borderSide: const BorderSide(color: BK.accent, width: 1.5),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final q = widget.q;
    return BKCard(
      padding: const EdgeInsets.fromLTRB(14, 12, 6, 14),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        // Header: nomor + teks pertanyaan + menu aksi.
        Row(children: [
          Container(
            width: 26,
            height: 26,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r10)),
            child: Text('${widget.index + 1}',
                style: const TextStyle(color: BK.accent, fontSize: 13, fontWeight: FontWeight.w800)),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: TextField(
              controller: _label,
              maxLength: 80,
              onChanged: (v) => widget.onChanged(q.copyWith(label: v)),
              style: BKText.bodyMd.copyWith(fontSize: 15),
              decoration: _filled(questionPlaceholderFor(context.read<AuthController>().businessCategory)),
            ),
          ),
          PopupMenuButton<String>(
            icon: const Icon(Icons.more_vert_rounded, color: BK.ink2),
            color: BK.card,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
            onSelected: (v) => switch (v) {
              'up' => widget.onMove(-1),
              'down' => widget.onMove(1),
              _ => widget.onRemove(),
            },
            itemBuilder: (_) => [
              if (widget.index > 0) _menu('up', Icons.arrow_upward_rounded, 'Pindah ke atas'),
              if (widget.index < widget.count - 1) _menu('down', Icons.arrow_downward_rounded, 'Pindah ke bawah'),
              _menu('delete', Icons.delete_outline_rounded, 'Hapus', danger: true),
            ],
          ),
        ]),
        Padding(
          padding: const EdgeInsets.only(right: 8),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const SizedBox(height: 14),
            _Segmented(
              value: q.type,
              items: const [
                ('single', Icons.radio_button_checked_rounded, 'Pilih satu'),
                ('multi', Icons.check_box_outlined, 'Beberapa'),
                ('text', Icons.short_text_rounded, 'Isian'),
              ],
              onChanged: (v) => widget.onChanged(q.copyWith(type: v)),
            ),
            if (!q.isText) ...[
              const SizedBox(height: 14),
              const Text('PILIHAN JAWABAN',
                  style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, letterSpacing: .6, color: BK.ink3)),
              const SizedBox(height: 8),
              if (q.options.isNotEmpty) ...[
                Wrap(spacing: 6, runSpacing: 6, children: [
                  for (final o in q.options)
                    _OptionPill(
                      label: o,
                      onRemove: () => widget.onChanged(q.copyWith(options: q.options.where((x) => x != o).toList())),
                    ),
                ]),
                const SizedBox(height: 8),
              ],
              Row(children: [
                Expanded(
                  child: TextField(
                    controller: _opt,
                    onSubmitted: (_) => _addOptions(),
                    textInputAction: TextInputAction.done,
                    style: BKText.bodySm,
                    decoration: _filled('Tambah pilihan (pisahkan koma)'),
                  ),
                ),
                const SizedBox(width: 8),
                Material(
                  color: BK.accent,
                  borderRadius: BorderRadius.circular(BK.rSm),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(BK.rSm),
                    onTap: _addOptions,
                    child: const SizedBox(
                      width: 44,
                      height: 44,
                      child: Icon(Icons.add_rounded, color: BK.card),
                    ),
                  ),
                ),
              ]),
            ],
            const SizedBox(height: 14),
            _ResourceScope(
              value: q.resourceIds,
              resources: widget.resources,
              onChanged: (ids) => widget.onChanged(q.copyWith(resourceIds: ids)),
            ),
            const SizedBox(height: 14),
            Container(height: 1, color: BK.line),
            if (!q.isText)
              _ToggleRow(
                title: 'Opsi "Lain-lain"',
                subtitle: 'Customer bisa isi jawaban sendiri',
                value: q.allowOther,
                onChanged: (v) => widget.onChanged(q.copyWith(allowOther: v)),
              ),
            _ToggleRow(
              title: 'Wajib diisi',
              subtitle: 'Booking tak bisa lanjut sebelum dijawab',
              value: q.required,
              onChanged: (v) => widget.onChanged(q.copyWith(required: v)),
            ),
          ]),
        ),
      ]),
    );
  }

  PopupMenuItem<String> _menu(String v, IconData icon, String label, {bool danger = false}) => PopupMenuItem(
        value: v,
        child: Row(children: [
          Icon(icon, size: 18, color: danger ? BK.crit : BK.ink2),
          const SizedBox(width: 10),
          Text(label, style: BKText.bodySm.copyWith(color: danger ? BK.crit : BK.ink, fontWeight: FontWeight.w600)),
        ]),
      );
}

/// Segmented control bergaya BK (pengganti ChoiceChip Material).
class _Segmented extends StatelessWidget {
  final String value;
  final List<(String, IconData, String)> items;
  final ValueChanged<String> onChanged;
  const _Segmented({required this.value, required this.items, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r14)),
      child: Row(children: [
        for (final it in items)
          Expanded(
            child: GestureDetector(
              onTap: () => onChanged(it.$1),
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 160),
                padding: const EdgeInsets.symmetric(vertical: 9),
                decoration: BoxDecoration(
                  color: value == it.$1 ? BK.card : null,
                  borderRadius: BorderRadius.circular(BK.r10),
                  boxShadow: value == it.$1 ? BK.elev1 : null,
                ),
                child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                  Icon(it.$2, size: 15, color: value == it.$1 ? BK.accent : BK.ink3),
                  const SizedBox(width: 5),
                  Flexible(
                    child: Text(it.$3,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: BKText.bodySm.copyWith(
                          fontWeight: FontWeight.w700,
                          color: value == it.$1 ? BK.accent : BK.ink2,
                        )),
                  ),
                ]),
              ),
            ),
          ),
      ]),
    );
  }
}

class _OptionPill extends StatelessWidget {
  final String label;
  final VoidCallback onRemove;
  const _OptionPill({required this.label, required this.onRemove});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.only(left: 12, right: 4, top: 4, bottom: 4),
        decoration: BoxDecoration(
          color: BK.accentSoft,
          borderRadius: BorderRadius.circular(BK.rPill),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Text(label, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.accent)),
          const SizedBox(width: 2),
          InkWell(
            onTap: onRemove,
            customBorder: const CircleBorder(),
            child: const Padding(
              padding: EdgeInsets.all(4),
              child: Icon(Icons.close_rounded, size: 15, color: BK.accent),
            ),
          ),
        ]),
      );
}

class _ToggleRow extends StatelessWidget {
  final String title;
  final String subtitle;
  final bool value;
  final ValueChanged<bool> onChanged;
  const _ToggleRow({required this.title, required this.subtitle, required this.value, required this.onChanged});
  @override
  Widget build(BuildContext context) => InkWell(
        onTap: () => onChanged(!value),
        child: Padding(
          padding: const EdgeInsets.only(top: 12),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink)),
                const SizedBox(height: 1),
                Text(subtitle, style: BKText.captionN),
              ]),
            ),
            Switch.adaptive(
              value: value,
              onChanged: onChanged,
              activeTrackColor: BK.accent,
              activeThumbColor: BK.card,
              inactiveTrackColor: BK.line,
              inactiveThumbColor: BK.card,
              trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
            ),
          ]),
        ),
      );
}

class _TemplateRow extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
  const _TemplateRow({required this.icon, required this.title, required this.subtitle, required this.onTap});
  @override
  Widget build(BuildContext context) => Material(
        color: BK.card2,
        borderRadius: BorderRadius.circular(BK.r14),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.r14),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
            child: Row(children: [
              Icon(icon, size: 20, color: BK.accent),
              const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(title, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.ink)),
                  Text(subtitle, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.captionN),
                ]),
              ),
              const Icon(Icons.add_circle_outline_rounded, size: 20, color: BK.accent),
            ]),
          ),
        ),
      );
}

class _AddButton extends StatelessWidget {
  final String label;
  final String? count;
  final VoidCallback onTap;
  const _AddButton({required this.label, this.count, required this.onTap});
  @override
  Widget build(BuildContext context) => InkWell(
        borderRadius: BorderRadius.circular(BK.r14),
        onTap: onTap,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(vertical: 13),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BK.r14),
            border: Border.all(color: BK.accent.withValues(alpha: .45), width: 1.2),
            color: BK.accentSoft.withValues(alpha: .4),
          ),
          child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            const Icon(Icons.add_rounded, size: 18, color: BK.accent),
            const SizedBox(width: 6),
            Text(label, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
            if (count != null) ...[
              const SizedBox(width: 6),
              Text(count!, style: BKText.captionN.copyWith(color: BK.accent)),
            ],
          ]),
        ),
      );
}

/// "Berlaku untuk": semua resource (default) atau pilih beberapa, dgn pintasan
/// per kategori ("+ semua STUDIO").
class _ResourceScope extends StatefulWidget {
  final List<String> value;
  final List<ResourceEntry> resources;
  final ValueChanged<List<String>> onChanged;
  const _ResourceScope({required this.value, required this.resources, required this.onChanged});
  @override
  State<_ResourceScope> createState() => _ResourceScopeState();
}

class _ResourceScopeState extends State<_ResourceScope> {
  late bool _picking = widget.value.isNotEmpty;

  // (kategori, resource) — urut sesuai kemunculan. Kategori kosong → ''.
  List<(String, List<ResourceEntry>)> _groups() {
    final map = <String, List<ResourceEntry>>{};
    for (final r in widget.resources) {
      map.putIfAbsent(r.category.trim(), () => []).add(r);
    }
    // Hanya satu kategori → tak perlu header (daftar polos).
    if (map.length == 1) return [('', widget.resources)];
    return map.entries.map((e) => (e.key, e.value)).toList();
  }

  @override
  Widget build(BuildContext context) {
    final v = widget.value;
    final some = _picking || v.isNotEmpty;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      const Text('BERLAKU UNTUK',
          style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, letterSpacing: .6, color: BK.ink3)),
      const SizedBox(height: 8),
      _Segmented(
        value: some ? 'some' : 'all',
        items: const [
          ('all', Icons.select_all_rounded, 'Semua resource'),
          ('some', Icons.tune_rounded, 'Pilih resource'),
        ],
        onChanged: (k) {
          setState(() => _picking = k == 'some');
          if (k == 'all') widget.onChanged(const []);
        },
      ),
      if (some) ...[
        const SizedBox(height: 10),
        // Dikelompokkan per kategori milik tenant sendiri; tanpa kategori →
        // satu daftar polos.
        for (final g in _groups()) ...[
          if (g.$1.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4, bottom: 6),
              child: Row(children: [
                Expanded(
                  child: Text('${g.$1.toUpperCase()} · ${g.$2.length}',
                      style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, letterSpacing: .5, color: BK.ink3)),
                ),
                () {
                  final ids = g.$2.map((r) => r.resourceId).toList();
                  final all = ids.every(v.contains);
                  return GestureDetector(
                    onTap: () => widget.onChanged(all ? v.where((x) => !ids.contains(x)).toList() : {...v, ...ids}.toList()),
                    child: Text(all ? 'Hapus semua' : 'Pilih semua',
                        style: BKText.captionN.copyWith(fontWeight: FontWeight.w700, color: BK.accent)),
                  );
                }(),
              ]),
            ),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final r in g.$2)
              GestureDetector(
                onTap: () => widget.onChanged(
                    v.contains(r.resourceId) ? v.where((x) => x != r.resourceId).toList() : [...v, r.resourceId]),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                  decoration: BoxDecoration(
                    color: v.contains(r.resourceId) ? BK.accentSoft : BK.card,
                    borderRadius: BorderRadius.circular(BK.rPill),
                    border: Border.all(color: v.contains(r.resourceId) ? BK.accent : BK.line),
                  ),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    if (v.contains(r.resourceId)) ...[
                      const Icon(Icons.check_rounded, size: 14, color: BK.accent),
                      const SizedBox(width: 4),
                    ],
                    Text(r.resourceName,
                        style: BKText.bodySm.copyWith(
                            fontWeight: FontWeight.w700, color: v.contains(r.resourceId) ? BK.accent : BK.ink2)),
                  ]),
                ),
              ),
          ]),
          const SizedBox(height: 8),
        ],
        if (v.isEmpty && widget.resources.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text('Belum ada yang dipilih — pertanyaan berlaku untuk semua.',
                style: BKText.captionN.copyWith(color: BK.pend)),
          ),
      ],
    ]);
  }
}


/// Skeleton shimmer menyerupai layout: banner info + 2 kartu pertanyaan.
class _LoadingSkeleton extends StatelessWidget {
  const _LoadingSkeleton();
  @override
  Widget build(BuildContext context) {
    Widget card() => Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.radius),
            border: Border.all(color: BK.line),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: const [
            Row(children: [
              BKSkeleton(width: 24, height: 24, radius: 12),
              SizedBox(width: 10),
              Expanded(child: BKSkeleton(width: double.infinity, height: 40, radius: 12)),
            ]),
            SizedBox(height: 14),
            BKSkeleton(width: double.infinity, height: 38, radius: 12), // segmented tipe
            SizedBox(height: 14),
            Row(children: [
              BKSkeleton(width: 84, height: 30, radius: 15),
              SizedBox(width: 8),
              BKSkeleton(width: 70, height: 30, radius: 15),
              SizedBox(width: 8),
              BKSkeleton(width: 92, height: 30, radius: 15),
            ]),
            SizedBox(height: 14),
            BKSkeleton(width: double.infinity, height: 42, radius: 12),
          ]),
        );
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
      physics: const NeverScrollableScrollPhysics(),
      children: [
        const BKSkeleton(width: double.infinity, height: 58, radius: 14), // banner info
        const SizedBox(height: 16),
        card(),
        const SizedBox(height: 12),
        card(),
      ],
    );
  }
}
