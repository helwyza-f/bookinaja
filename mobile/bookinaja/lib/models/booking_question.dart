/// Pertanyaan booking kustom tenant (mis. "Jenis Pemotretan") & jawabannya.
/// Generik: pilih satu / pilih beberapa / isian singkat, opsional "Lain-lain".
class BookingQuestion {
  final String id;
  final String label;
  final String type; // single | multi | text
  final List<String> options;
  final bool allowOther;
  final bool required;

  const BookingQuestion({
    required this.id,
    required this.label,
    this.type = 'single',
    this.options = const [],
    this.allowOther = false,
    this.required = false,
  });

  bool get isText => type == 'text';
  bool get isMulti => type == 'multi';

  factory BookingQuestion.fromJson(Map j) => BookingQuestion(
        id: '${j['id'] ?? ''}',
        label: '${j['label'] ?? ''}',
        type: '${j['type'] ?? 'single'}',
        options: (j['options'] is List) ? (j['options'] as List).map((e) => '$e').toList() : const [],
        allowOther: j['allow_other'] == true,
        required: j['required'] == true,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'label': label,
        'type': type,
        'options': options,
        'allow_other': allowOther,
        'required': required,
      };

  BookingQuestion copyWith({String? label, String? type, List<String>? options, bool? allowOther, bool? required}) =>
      BookingQuestion(
        id: id,
        label: label ?? this.label,
        type: type ?? this.type,
        options: options ?? this.options,
        allowOther: allowOther ?? this.allowOther,
        required: required ?? this.required,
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
  const FormAnswer(this.label, this.answer);

  static List<FormAnswer> listFrom(dynamic raw) => (raw is List ? raw : const [])
      .whereType<Map>()
      .map((m) => FormAnswer('${m['label'] ?? ''}', '${m['answer'] ?? ''}'))
      .where((a) => a.answer.trim().isNotEmpty)
      .toList();
}
