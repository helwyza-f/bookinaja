/// Pertanyaan booking kustom tenant (mis. "Jenis Pemotretan") & jawabannya.
/// Generik: pilih satu / pilih beberapa / isian singkat, opsional "Lain-lain".
class BookingQuestion {
  final String id;
  final String label;
  final String type; // single | multi | text
  final List<String> options;
  final bool allowOther;
  final bool required;
  // Kosong = semua resource; terisi = hanya resource ini.
  final List<String> resourceIds;

  const BookingQuestion({
    required this.id,
    required this.label,
    this.type = 'single',
    this.options = const [],
    this.allowOther = false,
    this.required = false,
    this.resourceIds = const [],
  });

  bool appliesTo(String? resourceId) =>
      resourceIds.isEmpty || (resourceId != null && resourceIds.contains(resourceId));

  bool get isText => type == 'text';
  bool get isMulti => type == 'multi';

  factory BookingQuestion.fromJson(Map j) => BookingQuestion(
        id: '${j['id'] ?? ''}',
        label: '${j['label'] ?? ''}',
        type: '${j['type'] ?? 'single'}',
        options: (j['options'] is List) ? (j['options'] as List).map((e) => '$e').toList() : const [],
        allowOther: j['allow_other'] == true,
        required: j['required'] == true,
        resourceIds:
            (j['resource_ids'] is List) ? (j['resource_ids'] as List).map((e) => '$e').toList() : const [],
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'label': label,
        'type': type,
        'options': options,
        'allow_other': allowOther,
        'required': required,
        'resource_ids': resourceIds,
      };

  BookingQuestion copyWith(
          {String? label, String? type, List<String>? options, bool? allowOther, bool? required, List<String>? resourceIds}) =>
      BookingQuestion(
        id: id,
        label: label ?? this.label,
        type: type ?? this.type,
        options: options ?? this.options,
        allowOther: allowOther ?? this.allowOther,
        required: required ?? this.required,
        resourceIds: resourceIds ?? this.resourceIds,
      );
}

/// Jawaban yang sedang diisi untuk satu pertanyaan.
class AnswerDraft {
  final List<String> values;
  final String other;
  final bool otherOn;
  const AnswerDraft({this.values = const [], this.other = '', this.otherOn = false});

  AnswerDraft copyWith({List<String>? values, String? other, bool? otherOn}) =>
      AnswerDraft(values: values ?? this.values, other: other ?? this.other, otherOn: otherOn ?? this.otherOn);

  bool filledFor(BookingQuestion q) =>
      q.isText ? other.trim().isNotEmpty : values.isNotEmpty || (otherOn && other.trim().isNotEmpty);
}

/// Label pertanyaan wajib pertama yang belum diisi, atau null.
String? missingRequiredAnswer(List<BookingQuestion> qs, Map<String, AnswerDraft> a) {
  for (final q in qs) {
    if (q.required && !(a[q.id]?.filledFor(q) ?? false)) return q.label;
  }
  return null;
}

/// Payload `form_answers` (selalu array agar wajib ditegakkan server).
List<Map<String, dynamic>> answersPayload(List<BookingQuestion> qs, Map<String, AnswerDraft> a) => [
      for (final q in qs)
        if (a[q.id] != null)
          {
            'question_id': q.id,
            'values': q.isText ? <String>[] : a[q.id]!.values,
            'other': (q.isText || a[q.id]!.otherOn) ? a[q.id]!.other.trim() : '',
          },
    ];

/// Jawaban tersimpan di booking (snapshot label + teks jawaban).
class FormAnswer {
  final String label;
  final String answer;
  final String questionId;
  final List<String> values;
  final String other;
  const FormAnswer(this.label, this.answer, {this.questionId = '', this.values = const [], this.other = ''});

  static List<FormAnswer> listFrom(dynamic raw) => (raw is List ? raw : const [])
      .whereType<Map>()
      .map((m) => FormAnswer(
            '${m['label'] ?? ''}',
            '${m['answer'] ?? ''}',
            questionId: '${m['question_id'] ?? ''}',
            values: (m['values'] is List) ? (m['values'] as List).map((e) => '$e').toList() : const [],
            other: '${m['other'] ?? ''}',
          ))
      .where((a) => a.answer.trim().isNotEmpty)
      .toList();
}

/// Isi ulang draft form dari jawaban tersimpan (utk "Ubah jawaban").
Map<String, AnswerDraft> answersToDrafts(List<BookingQuestion> qs, List<FormAnswer> answers) {
  final out = <String, AnswerDraft>{};
  for (final a in answers) {
    final q = qs.where((x) => x.id == a.questionId).firstOrNull;
    if (q == null) continue;
    if (q.isText) {
      out[q.id] = AnswerDraft(other: a.other.isNotEmpty ? a.other : a.answer);
    } else {
      out[q.id] = AnswerDraft(
        values: a.values.where(q.options.contains).toList(),
        other: a.other,
        otherOn: a.other.isNotEmpty,
      );
    }
  }
  return out;
}
