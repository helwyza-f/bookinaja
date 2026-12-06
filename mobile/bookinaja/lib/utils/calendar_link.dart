/// "Simpan ke Google Calendar" untuk pelanggan - tanpa OAuth, lewat link
/// template Google Calendar (mirror web lib/calendar-links.ts).
Uri googleCalendarUri({
  required String title,
  required DateTime start,
  required DateTime end,
  String details = '',
  String location = '',
}) {
  String stamp(DateTime d) {
    final u = d.toUtc();
    String two(int n) => n.toString().padLeft(2, '0');
    return '${u.year}${two(u.month)}${two(u.day)}T${two(u.hour)}${two(u.minute)}${two(u.second)}Z';
  }

  return Uri.https('calendar.google.com', '/calendar/render', {
    'action': 'TEMPLATE',
    'text': title,
    'dates': '${stamp(start)}/${stamp(end)}',
    if (details.isNotEmpty) 'details': details,
    if (location.isNotEmpty) 'location': location,
  });
}
