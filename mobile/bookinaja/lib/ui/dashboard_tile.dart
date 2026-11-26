// Aturan tile dashboard (Sesi aktif / Berikutnya) — SUMBER KEBENARAN yang sama
// dengan dashboard-tile.ts web. Ubah di satu sisi = ubah di sisi lain.
// Tile harus bisa "di-scan dari luar": status waktu + status bayar terlihat
// tanpa membuka detail.
import 'package:flutter/material.dart';
import '../theme.dart';

/// Sesi lewat selesai > ambang ini = "belum ditutup" (lupa checkout), bukan
/// sesi berjalan — dikeluarkan dari Sesi aktif & hitungan Berlangsung.
const int kStaleSessionMin = 24 * 60;

/// Jumlah baris per section dashboard (web & mobile sama).
const int kDashRows = 5;

enum PayTone { green, amber, red }

class PayPill {
  final String label;
  final PayTone tone;
  const PayPill(this.label, this.tone);
}

String _rpShort(int v) {
  if (v >= 1000000) {
    final j = v / 1000000;
    final s = j >= 10 ? j.round().toString() : ((j * 10).round() / 10).toString().replaceAll('.0', '');
    return 'Rp${s.replaceAll('.', ',')}jt';
  }
  if (v >= 1000) return 'Rp${(v / 1000).round()}rb';
  return 'Rp$v';
}

/// Status bayar ringkas — prioritas: refund → cek bukti → lunas → DP → belum bayar.
PayPill? payPill({
  required int total,
  required int paid,
  String payStatus = '',
  bool cancelled = false,
  bool needsRefund = false,
}) {
  final p = payStatus.toLowerCase();
  if (needsRefund) return const PayPill('Perlu refund', PayTone.red);
  if (cancelled) return null;
  if (p == 'review' || p == 'pending_verification' || p == 'awaiting_verification') {
    return const PayPill('Cek bukti', PayTone.amber);
  }
  final sisa = (total - paid).clamp(0, total < 0 ? 0 : total);
  if (p == 'settled' || (total > 0 && sisa <= 0)) return const PayPill('Lunas', PayTone.green);
  if (paid > 0) return PayPill('DP · sisa ${_rpShort(sisa)}', PayTone.amber);
  if (total > 0) return const PayPill('Belum bayar', PayTone.red);
  return null;
}

/// "45 mnt" / "2j 15m" / "3 hari".
String humanDuration(int min) {
  final m = min.abs();
  if (m < 60) return '$m mnt';
  if (m < 24 * 60) return '${m ~/ 60}j${m % 60 > 0 ? ' ${m % 60}m' : ''}';
  return '${m ~/ (24 * 60)} hari';
}

enum LiveTone { ok, soon, over }

/// Status waktu sesi berjalan dari sisa menit (null = tanpa batas).
(String, LiveTone) liveTime(int? remainingMin) {
  if (remainingMin == null) return ('Tanpa batas', LiveTone.ok);
  if (remainingMin < 0) return ('Lewat ${humanDuration(remainingMin)}', LiveTone.over);
  if (remainingMin <= 15) return ('Sisa ${humanDuration(remainingMin)}', LiveTone.soon);
  return ('Sisa ${humanDuration(remainingMin)}', LiveTone.ok);
}

String _hm(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';

/// "Hari ini 13:00" / "Besok 08:00" / "Kam, 27 Nov 08:00".
String whenLabel(DateTime d) {
  final now = DateTime.now();
  final diff = DateTime(d.year, d.month, d.day).difference(DateTime(now.year, now.month, now.day)).inDays;
  if (diff == 0) return 'Hari ini ${_hm(d)}';
  if (diff == 1) return 'Besok ${_hm(d)}';
  if (diff == -1) return 'Kemarin ${_hm(d)}';
  const dow = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return '${dow[d.weekday - 1]}, ${d.day} ${mon[d.month - 1]} ${_hm(d)}';
}

/// "dalam 25 mnt" / "dalam 2j 10m" / "3 hari lalu" (masa lalu utk daftar
/// lewat jadwal/refund).
String relLabel(DateTime d) {
  final min = d.difference(DateTime.now()).inMinutes;
  if (min == 0) return 'sekarang';
  return min > 0 ? 'dalam ${humanDuration(min)}' : '${humanDuration(min)} lalu';
}

String hhmm(DateTime? d) => d == null ? '' : _hm(d);

/// Pill status bayar (warna sama dgn PAY_TONE web).
Widget payPillBadge(PayPill? pay) {
  if (pay == null) return const SizedBox.shrink();
  final (fg, bg) = switch (pay.tone) {
    PayTone.green => (BK.live, BK.liveSoft),
    PayTone.amber => (BK.pend, BK.pendSoft),
    PayTone.red => (BK.crit, BK.critSoft),
  };
  return Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
    decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(BK.rPill)),
    child: Text(pay.label, maxLines: 1, style: BKText.micro.copyWith(fontWeight: FontWeight.w800, color: fg)),
  );
}
