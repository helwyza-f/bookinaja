import 'dart:math';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/booking_question.dart';
import '../repositories/booking_repository.dart';
import '../theme.dart';
import '../ui/toast.dart';
import '../widgets/booking_questions_fields.dart';

/// Pengaturan "Pertanyaan booking": owner menyusun pertanyaan yang dijawab
/// customer sebelum booking (mis. Jenis Pemotretan). Paritas web.
class BookingQuestionsScreen extends StatefulWidget {
  const BookingQuestionsScreen({super.key});
  @override
  State<BookingQuestionsScreen> createState() => _BookingQuestionsScreenState();
}

class _BookingQuestionsScreenState extends State<BookingQuestionsScreen> {
  static const _max = 5;
  static const _templates = <(String, BookingQuestion)>[
    (
      'Jenis pemotretan',
      BookingQuestion(
        id: '',
        label: 'Jenis Pemotretan',
        options: ['Prewedding', 'Keluarga', 'Wisuda', 'Portrait', 'Baby', 'Maternity', 'Fashion', 'Produk'],
        allowOther: true,
        required: true,
      )
    ),
    ('Jumlah orang', BookingQuestion(id: '', label: 'Jumlah orang', options: ['1–2', '3–5', '6–10', '> 10'])),
    ('Keperluan / acara', BookingQuestion(id: '', label: 'Keperluan / acara', type: 'text')),
  ];

  List<BookingQuestion>? _items;
  bool _dirty = false;
  bool _saving = false;
  Map<String, AnswerDraft> _preview = {};

  @override
  void initState() {
    super.initState();
    context.read<BookingRepository>().bookingQuestions().then((qs) {
      if (mounted) setState(() => _items = qs);
    }).catchError((_) {
      if (mounted) setState(() => _items = []);
    });
  }

  String _newId() => List.generate(8, (_) => 'abcdefghijkmnpqrstuvwxyz23456789'[Random().nextInt(32)]).join();

  void _update(List<BookingQuestion> next) => setState(() {
        _items = next;
        _dirty = true;
      });

  void _add([BookingQuestion? t]) => _update([
        ...?_items,
        (t ?? const BookingQuestion(id: '', label: '')).copyWithId(_newId()),
      ]);

  Future<void> _save() async {
    setState(() => _saving = true);
    try {
      final saved = await context.read<BookingRepository>().saveBookingQuestions(_items ?? []);
      if (!mounted) return;
      setState(() {
        _items = saved;
        _dirty = false;
      });
      BkToast.success(context, 'Pertanyaan booking disimpan');
    } catch (e) {
      if (mounted) BkToast.error(context, '$e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final items = _items;
    return Scaffold(
      backgroundColor: BK.bg,
      appBar: AppBar(title: const Text('Pertanyaan booking'), backgroundColor: BK.bg, surfaceTintColor: BK.bg),
      bottomNavigationBar: items == null
          ? null
          : SafeArea(
              minimum: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: BK.accent,
                  disabledBackgroundColor: BK.line,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                ),
                onPressed: !_dirty || _saving ? null : _save,
                child: Text(_saving ? 'Menyimpan…' : (_dirty ? 'Simpan perubahan' : 'Tersimpan'),
                    style: const TextStyle(fontWeight: FontWeight.w800)),
              ),
            ),
      body: items == null
          ? const Center(child: CircularProgressIndicator())
          : ListView(padding: const EdgeInsets.fromLTRB(16, 4, 16, 24), children: [
              const Text(
                'Tanyakan hal penting ke customer sebelum booking — mis. jenis acara atau jumlah orang. Jawaban muncul di detail booking.',
                style: BKText.bodySmN,
              ),
              const SizedBox(height: 14),
              if (items.isEmpty) _empty(),
              for (var i = 0; i < items.length; i++) ...[
                _QuestionEditor(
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
                ),
                const SizedBox(height: 12),
              ],
              if (items.isNotEmpty && items.length < _max)
                OutlinedButton.icon(
                  onPressed: () => _add(),
                  icon: const Icon(Icons.add, size: 18),
                  label: Text('Tambah pertanyaan (${items.length}/$_max)'),
                ),
              if (items.any((q) => q.label.trim().isNotEmpty)) ...[
                const SizedBox(height: 18),
                const Text('PRATINJAU DI FORM BOOKING',
                    style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, letterSpacing: .6, color: BK.ink3)),
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.fromLTRB(14, 14, 14, 0),
                  decoration: BoxDecoration(
                      color: BK.card, borderRadius: BorderRadius.circular(BK.radius), border: Border.all(color: BK.line)),
                  child: BookingQuestionsFields(
                    questions: items.where((q) => q.label.trim().isNotEmpty).toList(),
                    value: _preview,
                    onChanged: (v) => setState(() => _preview = v),
                  ),
                ),
              ],
            ]),
    );
  }

  Widget _empty() => Container(
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), border: Border.all(color: BK.line)),
        child: Column(children: [
          const Icon(Icons.checklist_rounded, size: 34, color: BK.accent),
          const SizedBox(height: 8),
          const Text('Belum ada pertanyaan', style: BKText.bodyMd),
          const SizedBox(height: 4),
          const Text('Mulai dari contoh atau buat sendiri.', style: BKText.captionN),
          const SizedBox(height: 12),
          Wrap(spacing: 8, runSpacing: 8, alignment: WrapAlignment.center, children: [
            for (final t in _templates)
              ActionChip(avatar: const Icon(Icons.auto_awesome, size: 16), label: Text(t.$1), onPressed: () => _add(t.$2)),
            ActionChip(avatar: const Icon(Icons.add, size: 16), label: const Text('Kosong'), onPressed: () => _add()),
          ]),
        ]),
      );
}

extension on BookingQuestion {
  BookingQuestion copyWithId(String id) =>
      BookingQuestion(id: id, label: label, type: type, options: options, allowOther: allowOther, required: this.required);
}

class _QuestionEditor extends StatefulWidget {
  final BookingQuestion q;
  final int index;
  final int count;
  final ValueChanged<BookingQuestion> onChanged;
  final ValueChanged<int> onMove;
  final VoidCallback onRemove;
  const _QuestionEditor({
    super.key,
    required this.q,
    required this.index,
    required this.count,
    required this.onChanged,
    required this.onMove,
    required this.onRemove,
  });
  @override
  State<_QuestionEditor> createState() => _QuestionEditorState();
}

class _QuestionEditorState extends State<_QuestionEditor> {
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

  @override
  Widget build(BuildContext context) {
    final q = widget.q;
    const types = [('single', 'Pilih satu'), ('multi', 'Pilih beberapa'), ('text', 'Isian singkat')];
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), border: Border.all(color: BK.line)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          CircleAvatar(
            radius: 12,
            backgroundColor: BK.ink,
            child: Text('${widget.index + 1}', style: const TextStyle(color: BK.card, fontSize: 12, fontWeight: FontWeight.w800)),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: TextField(
              controller: _label,
              maxLength: 80,
              onChanged: (v) => widget.onChanged(q.copyWith(label: v)),
              style: BKText.bodyMd.copyWith(fontSize: 15),
              decoration: const InputDecoration(hintText: 'Tulis pertanyaan…', counterText: '', isDense: true),
            ),
          ),
          IconButton(
              onPressed: widget.index == 0 ? null : () => widget.onMove(-1),
              icon: const Icon(Icons.arrow_upward, size: 18)),
          IconButton(
              onPressed: widget.index == widget.count - 1 ? null : () => widget.onMove(1),
              icon: const Icon(Icons.arrow_downward, size: 18)),
          IconButton(onPressed: widget.onRemove, icon: const Icon(Icons.delete_outline, size: 20, color: BK.crit)),
        ]),
        const SizedBox(height: 10),
        Wrap(spacing: 8, children: [
          for (final t in types)
            ChoiceChip(
              label: Text(t.$2),
              selected: q.type == t.$1,
              onSelected: (_) => widget.onChanged(q.copyWith(type: t.$1)),
            ),
        ]),
        if (!q.isText) ...[
          const SizedBox(height: 12),
          const Text('Pilihan jawaban', style: BKText.captionN),
          const SizedBox(height: 6),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final o in q.options)
              InputChip(
                label: Text(o),
                onDeleted: () => widget.onChanged(q.copyWith(options: q.options.where((x) => x != o).toList())),
              ),
          ]),
          const SizedBox(height: 6),
          Row(children: [
            Expanded(
              child: TextField(
                controller: _opt,
                onSubmitted: (_) => _addOptions(),
                decoration: const InputDecoration(hintText: 'Tambah pilihan (pisahkan koma)', isDense: true),
              ),
            ),
            TextButton(onPressed: _addOptions, child: const Text('Tambah')),
          ]),
        ],
        const Divider(height: 24),
        if (!q.isText)
          SwitchListTile.adaptive(
            contentPadding: EdgeInsets.zero,
            dense: true,
            title: const Text('Ada opsi "Lain-lain" (isi sendiri)'),
            value: q.allowOther,
            onChanged: (v) => widget.onChanged(q.copyWith(allowOther: v)),
          ),
        SwitchListTile.adaptive(
          contentPadding: EdgeInsets.zero,
          dense: true,
          title: const Text('Wajib diisi'),
          value: q.required,
          onChanged: (v) => widget.onChanged(q.copyWith(required: v)),
        ),
      ]),
    );
  }
}
