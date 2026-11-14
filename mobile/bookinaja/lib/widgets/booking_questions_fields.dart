import 'package:flutter/material.dart';

import '../models/booking_question.dart';
import '../theme.dart';

/// Isian pertanyaan booking kustom (chip pilih satu/beberapa + "Lain-lain",
/// atau isian singkat). Stateless: nilai disimpan pemanggil di [value].
class BookingQuestionsFields extends StatelessWidget {
  final List<BookingQuestion> questions;
  final Map<String, AnswerDraft> value;
  final ValueChanged<Map<String, AnswerDraft>> onChanged;
  final bool showErrors;
  const BookingQuestionsFields({
    super.key,
    required this.questions,
    required this.value,
    required this.onChanged,
    this.showErrors = false,
  });

  void _set(String id, AnswerDraft d) => onChanged({...value, id: d});

  @override
  Widget build(BuildContext context) {
    if (questions.isEmpty) return const SizedBox.shrink();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      for (final q in questions) ...[
        _question(q),
        const SizedBox(height: 16),
      ],
    ]);
  }

  Widget _question(BookingQuestion q) {
    final a = value[q.id] ?? const AnswerDraft();
    final err = showErrors && q.required && !a.filledFor(q);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text.rich(TextSpan(children: [
        TextSpan(text: q.label, style: BKText.bodyMd),
        if (q.required)
          const TextSpan(text: ' *', style: TextStyle(color: BK.crit, fontWeight: FontWeight.w800))
        else
          TextSpan(text: '  (opsional)', style: BKText.hint.copyWith(color: BK.ink3)),
      ])),
      const SizedBox(height: 8),
      if (q.isText)
        _TextAnswer(
          key: ValueKey('t-${q.id}'),
          initial: a.other,
          hint: 'Tulis jawaban…',
          error: err,
          onChanged: (v) => _set(q.id, a.copyWith(other: v)),
        )
      else ...[
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final opt in q.options)
            _chip(
              label: opt,
              on: a.values.contains(opt),
              error: err,
              onTap: () {
                final on = a.values.contains(opt);
                if (q.isMulti) {
                  _set(q.id, a.copyWith(values: on ? (a.values.where((v) => v != opt).toList()) : [...a.values, opt]));
                } else {
                  _set(q.id, a.copyWith(values: on ? const [] : [opt], otherOn: false));
                }
              },
            ),
          if (q.allowOther)
            _chip(
              label: 'Lain-lain',
              on: a.otherOn,
              dashed: true,
              error: err,
              onTap: () => _set(q.id, q.isMulti ? a.copyWith(otherOn: !a.otherOn) : a.copyWith(otherOn: !a.otherOn, values: const [])),
            ),
        ]),
        if (q.allowOther && a.otherOn) ...[
          const SizedBox(height: 8),
          _TextAnswer(
            key: ValueKey('o-${q.id}'),
            initial: a.other,
            hint: 'Sebutkan…',
            autofocus: true,
            onChanged: (v) => _set(q.id, a.copyWith(other: v)),
          ),
        ],
      ],
      if (err)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Text('Wajib diisi', style: BKText.captionN.copyWith(color: BK.crit, fontWeight: FontWeight.w700)),
        ),
    ]);
  }

  Widget _chip({required String label, required bool on, required VoidCallback onTap, bool dashed = false, bool error = false}) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: on ? (dashed ? BK.accentSoft : BK.accent) : BK.card,
          borderRadius: BorderRadius.circular(BK.rPill),
          border: Border.all(color: on ? BK.accent : (error ? BK.crit : BK.line)),
        ),
        child: Text(label,
            style: BKText.bodySm.copyWith(
              fontWeight: FontWeight.w700,
              color: on ? (dashed ? BK.accent : BK.card) : BK.ink2,
            )),
      ),
    );
  }
}

class _TextAnswer extends StatefulWidget {
  final String initial;
  final String hint;
  final bool autofocus;
  final bool error;
  final ValueChanged<String> onChanged;
  const _TextAnswer({super.key, required this.initial, required this.hint, required this.onChanged, this.autofocus = false, this.error = false});
  @override
  State<_TextAnswer> createState() => _TextAnswerState();
}

class _TextAnswerState extends State<_TextAnswer> {
  late final _c = TextEditingController(text: widget.initial);
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(
        controller: _c,
        autofocus: widget.autofocus,
        maxLength: 200,
        onChanged: widget.onChanged,
        decoration: InputDecoration(
          hintText: widget.hint,
          counterText: '',
          isDense: true,
          filled: true,
          fillColor: BK.card,
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(BK.rSm),
            borderSide: BorderSide(color: widget.error ? BK.crit : BK.line),
          ),
          focusedBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(BK.rSm),
            borderSide: const BorderSide(color: BK.accent, width: 1.5),
          ),
        ),
      );
}

/// Daftar jawaban tersimpan (detail booking).
class BookingAnswersCard extends StatelessWidget {
  final List<FormAnswer> answers;
  const BookingAnswersCard({super.key, required this.answers});
  @override
  Widget build(BuildContext context) {
    if (answers.isEmpty) return const SizedBox.shrink();
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: BK.card, borderRadius: BorderRadius.circular(BK.radius), border: Border.all(color: BK.line)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Detail dari customer', style: BKText.bodyMd),
        const SizedBox(height: 10),
        for (final a in answers)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(a.label.toUpperCase(),
                  style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800, letterSpacing: .5, color: BK.ink3)),
              const SizedBox(height: 2),
              Text(a.answer, style: BKText.bodyMd.copyWith(fontSize: 14)),
            ]),
          ),
      ]),
    );
  }
}
