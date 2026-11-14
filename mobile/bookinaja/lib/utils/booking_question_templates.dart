import 'package:flutter/material.dart';

import '../models/booking_question.dart';

/// Contoh pertanyaan booking per jenis bisnis. Kategori kanonik (create
/// workspace) + fallback kata kunci utk kategori teks bebas (mis. "STUDIO
/// PHOTOGRAPHY", "studio_makeup", "Homestay").
typedef QuestionTemplate = ({String title, IconData icon, BookingQuestion q});

QuestionTemplate _t(String title, IconData icon, String label,
        {String type = 'single', List<String> options = const [], bool other = false, bool required = false}) =>
    (
      title: title,
      icon: icon,
      q: BookingQuestion(id: '', label: label, type: type, options: options, allowOther: other, required: required),
    );

String _kind(String category) {
  final c = category.toLowerCase();
  bool has(List<String> k) => k.any(c.contains);
  if (has(['makeup', 'make up', 'mua', 'salon', 'beauty', 'barber', 'spa', 'nail', 'kecantikan'])) return 'beauty';
  if (has(['photo', 'foto', 'creative', 'studio'])) return 'photo';
  if (has(['sport', 'futsal', 'badminton', 'lapangan', 'padel', 'tenis', 'basket', 'gym', 'olahraga'])) return 'sport';
  if (has(['gaming', 'game', 'ps', 'rental', 'billiard', 'biliar', 'esport'])) return 'gaming';
  if (has(['homestay', 'villa', 'penginapan', 'kost', 'guest', 'hotel'])) return 'stay';
  if (has(['social', 'cowork', 'meeting', 'ruang', 'hall', 'aula', 'event'])) return 'space';
  if (has(['cafe', 'coffee', 'kopi', 'restaurant', 'resto', 'makan', 'food', 'bakery', 'minuman', 'catering', 'warung'])) {
    return 'fnb';
  }
  return 'general';
}

List<QuestionTemplate> questionTemplatesFor(String category) {
  final jumlahOrang = _t('Jumlah orang', Icons.groups_outlined, 'Jumlah orang', options: ['1–2', '3–5', '6–10', '> 10']);
  final keperluan = _t('Keperluan / acara', Icons.edit_note_rounded, 'Keperluan / acara', type: 'text');
  switch (_kind(category)) {
    case 'photo':
      return [
        _t('Jenis pemotretan', Icons.photo_camera_outlined, 'Jenis Pemotretan',
            options: ['Prewedding', 'Keluarga', 'Wisuda', 'Portrait', 'Baby', 'Maternity', 'Fashion', 'Produk'],
            other: true,
            required: true),
        jumlahOrang,
        _t('Konsep / tema', Icons.palette_outlined, 'Konsep / tema yang diinginkan', type: 'text'),
      ];
    case 'beauty':
      return [
        _t('Untuk acara apa', Icons.auto_awesome_outlined, 'Untuk acara apa?',
            options: ['Wisuda', 'Wedding', 'Lamaran', 'Pesta', 'Photoshoot', 'Harian'], other: true, required: true),
        _t('Jumlah orang', Icons.groups_outlined, 'Jumlah orang', options: ['1', '2', '3–5', '> 5']),
        _t('Referensi gaya', Icons.edit_note_rounded, 'Referensi gaya / catatan', type: 'text'),
      ];
    case 'sport':
      return [
        _t('Jumlah pemain', Icons.sports_soccer_outlined, 'Jumlah pemain', options: ['2–4', '5–10', '11–20', '> 20']),
        _t('Sewa perlengkapan', Icons.sports_tennis_outlined, 'Perlu sewa perlengkapan?', options: ['Ya', 'Tidak']),
        _t('Nama tim', Icons.flag_outlined, 'Nama tim / komunitas', type: 'text'),
      ];
    case 'gaming':
      return [
        _t('Jumlah pemain', Icons.sports_esports_outlined, 'Jumlah pemain', options: ['1', '2', '3–4', '> 4']),
        _t('Game yang dimainkan', Icons.videogame_asset_outlined, 'Game yang ingin dimainkan', type: 'text'),
      ];
    case 'stay':
      return [
        _t('Jumlah tamu', Icons.groups_outlined, 'Jumlah tamu', options: ['1–2', '3–4', '5–8', '> 8'], required: true),
        _t('Perkiraan check-in', Icons.schedule_outlined, 'Perkiraan jam check-in', options: ['Siang', 'Sore', 'Malam']),
        _t('Permintaan khusus', Icons.edit_note_rounded, 'Permintaan khusus', type: 'text'),
      ];
    case 'space':
      return [
        _t('Jenis kegiatan', Icons.event_outlined, 'Jenis kegiatan',
            options: ['Meeting', 'Workshop', 'Arisan', 'Ulang tahun', 'Gathering'], other: true, required: true),
        _t('Jumlah peserta', Icons.groups_outlined, 'Jumlah peserta', options: ['< 10', '10–25', '25–50', '> 50']),
        keperluan,
      ];
    case 'fnb':
      return [
        _t('Jumlah tamu', Icons.groups_outlined, 'Jumlah tamu', options: ['1–2', '3–4', '5–8', '> 8'], required: true),
        _t('Acara khusus', Icons.cake_outlined, 'Ada acara khusus?',
            options: ['Ulang tahun', 'Meeting', 'Arisan', 'Tidak ada'], other: true),
      ];
    default:
      return [keperluan, jumlahOrang];
  }
}

/// Contoh teks pertanyaan utk placeholder isian (sesuai jenis bisnis).
String questionPlaceholderFor(String category) {
  final first = questionTemplatesFor(category).first.q.label;
  return 'Tulis pertanyaan, mis. $first';
}
