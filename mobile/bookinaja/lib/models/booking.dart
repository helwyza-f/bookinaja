import '../utils/biz_time.dart';

/// Status booking dinormalisasi untuk UI.
// done = sesi selesai tapi tagihan BELUM lunas (beda dari paid).
enum BookingStatus { pending, dp, live, review, paid, done, cancelled, noShow }

/// Nada visual badge pembayaran di kartu luar.
enum BookingPayTone { review, partial, unpaid }

/// Info badge pembayaran untuk kartu (label siap-tampil + nada warna).
class BookingPayInfo {
  final String label;
  final BookingPayTone tone;
  const BookingPayInfo(this.label, this.tone);
}

BookingStatus bookingStatusFrom(String raw, {String? paymentStatus}) {
  final s = raw.toLowerCase();
  final p = (paymentStatus ?? '').toLowerCase();
  if (s == 'cancelled' || s == 'canceled') return BookingStatus.cancelled;
  if (s == 'no_show') return BookingStatus.noShow;
  if (s == 'ongoing' || s == 'active' || s == 'live') return BookingStatus.live;
  if (p == 'review' || p == 'pending_verification') return BookingStatus.review;
  if (p == 'partial' || p == 'dp' || p == 'deposit') return BookingStatus.dp;
  if (p == 'paid' || p == 'settled') return BookingStatus.paid;
  // Selesai ≠ lunas: completed dgn pembayaran pending/expired tetap ditagih.
  if (s == 'completed') return BookingStatus.done;
  return BookingStatus.pending;
}

class Booking {
  final String id; // uuid asli (untuk GET /bookings/:id & aksi)
  final String code;
  final String customer;
  final String resource;
  final String time;
  final BookingStatus status;
  final int total;
  final int paid;
  final DateTime? startAt; // waktu mulai (untuk urutan "akan datang" & kalender)
  final DateTime? endAt; // waktu selesai (untuk agenda kalender)
  /// status mentah dari server (pending/confirmed/active/completed/…).
  final String rawStatus;
  final String payStatus; // payment_status mentah (biar label bayar presisi)
  final bool needsRefund; // customer sudah bayar tapi booking gugur → refund manual
  final DateTime? createdAt; // kapan booking dibuat (urut "Terbaru dibuat")
  final String createdBy; // pembuat: nama admin / "Pelanggan" ('' = tak diketahui)
  final bool hasNote; // customer menulis pesan untuk bisnis

  const Booking({
    required this.id,
    required this.code,
    required this.customer,
    required this.resource,
    required this.time,
    required this.status,
    required this.total,
    required this.paid,
    this.startAt,
    this.endAt,
    this.payStatus = '',
    this.rawStatus = '',
    this.needsRefund = false,
    this.createdAt,
    this.createdBy = '',
    this.hasNote = false,
  });

  int get remaining => (total - paid).clamp(0, total);

  Booking copyWith({
    String? id,
    String? code,
    String? customer,
    String? resource,
    String? time,
    BookingStatus? status,
    int? total,
    int? paid,
    DateTime? startAt,
    DateTime? endAt,
    String? payStatus,
  }) {
    return Booking(
      id: id ?? this.id,
      code: code ?? this.code,
      customer: customer ?? this.customer,
      resource: resource ?? this.resource,
      time: time ?? this.time,
      status: status ?? this.status,
      total: total ?? this.total,
      paid: paid ?? this.paid,
      startAt: startAt ?? this.startAt,
      endAt: endAt ?? this.endAt,
      payStatus: payStatus ?? this.payStatus,
      needsRefund: needsRefund,
      createdAt: createdAt,
      createdBy: createdBy,
      hasNote: hasNote,
    );
  }

  /// Badge status pembayaran untuk kartu luar (list/dashboard) - label eksplisit
  /// ("Verifikasi bukti", "Menunggu DP", dst). null = tak perlu ditampilkan
  /// (mis. sudah lunas / booking batal - sudah jelas dari pill status).
  BookingPayInfo? get payInfo {
    if (status == BookingStatus.cancelled || status == BookingStatus.noShow) return null;
    final p = payStatus.toLowerCase();
    if (p == 'review' || p == 'pending_verification' || p == 'awaiting_verification') {
      return const BookingPayInfo('Verifikasi bukti', BookingPayTone.review);
    }
    if (status == BookingStatus.paid || p == 'paid' || p == 'settled') return null; // sudah lunas
    if (status == BookingStatus.dp || p == 'partial' || p == 'partial_paid' || p == 'dp' || p == 'deposit') {
      return const BookingPayInfo('Menunggu pelunasan', BookingPayTone.partial);
    }
    // Belum bayar sama sekali (pending / unpaid) tapi masih ada tagihan.
    if (remaining > 0) return const BookingPayInfo('Belum bayar', BookingPayTone.unpaid);
    return null;
  }

  /// Map dari BookingDetail backend (GET /bookings).
  factory Booking.fromJson(Map<String, dynamic> j) {
    int money(dynamic v) => v is num ? v.round() : int.tryParse('$v') ?? 0;
    final total = money(j['grand_total'] ?? j['total'] ?? j['total_price']);
    final paid = money(j['paid_amount'] ?? j['paid'] ?? j['deposit_amount']);
    // id HARUS UUID asli (dipakai GET /bookings/:id & aksi) - jangan fallback ke
    // kode BKN, itu bikin 404. code hanya untuk tampilan.
    final id = '${j['id'] ?? ''}';
    final rawCode = '${j['booking_code'] ?? j['code'] ?? ''}';
    final code = rawCode.isNotEmpty ? rawCode : (id.length > 8 ? id.substring(0, 8).toUpperCase() : id);
    return Booking(
      id: id,
      code: code,
      customer: '${j['customer_name'] ?? j['customer'] ?? j['name'] ?? 'Tanpa nama'}',
      resource: '${j['resource_name'] ?? j['resource'] ?? '-'}',
      time: _timeLabel('${j['start_time'] ?? ''}', '${j['end_time'] ?? ''}',
          fallback: '${j['time_label'] ?? j['schedule'] ?? '-'}'),
      status: bookingStatusFrom('${j['status'] ?? ''}', paymentStatus: '${j['payment_status'] ?? ''}'),
      total: total,
      paid: paid,
      startAt: DateTime.tryParse('${j['start_time'] ?? ''}')?.biz,
      endAt: DateTime.tryParse('${j['end_time'] ?? ''}')?.biz,
      payStatus: '${j['payment_status'] ?? ''}',
      rawStatus: '${j['status'] ?? ''}'.toLowerCase(),
      needsRefund: j['needs_refund'] == true,
      hasNote: '${j['customer_note'] ?? ''}'.trim().isNotEmpty,
      createdAt: DateTime.tryParse('${j['created_at'] ?? ''}')?.biz,
      createdBy: '${j['created_by_name'] ?? ''}',
    );
  }

  /// Label jam "16:00–18:00" dari startAt/endAt (untuk agenda kalender).
  String get clockRange {
    String hm(DateTime d) => '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
    if (startAt == null) return time;
    final s = hm(startAt!);
    if (endAt == null) return s;
    final e = endAt!;
    final sameDay = startAt!.year == e.year && startAt!.month == e.month && startAt!.day == e.day;
    // Sewa lintas hari: sertakan tanggal selesai (bukan "14:00–14:00").
    return sameDay ? '$s–${hm(e)}' : '$s–${hm(e)}, ${e.day}/${e.month}';
  }
}

/// Bentuk "16:00 · 2 jam" dari start/end ISO. Jam mengikuti zona waktu
/// bisnis, durasi dari selisih.
String _timeLabel(String startIso, String endIso, {String fallback = '-'}) {
  if (startIso.isEmpty || startIso.length < 16) return fallback;
  final start = DateTime.tryParse(startIso)?.biz;
  if (start == null) return fallback;
  final hhmm = '${start.hour.toString().padLeft(2, '0')}:${start.minute.toString().padLeft(2, '0')}';
  final end = DateTime.tryParse(endIso);
  if (end == null) return hhmm;
  final mins = end.difference(start).inMinutes;
  if (mins <= 0) return hhmm;
  // Sewa lintas hari: "14:00 · 1 bulan" / "3 hari", bukan "720 jam".
  const day = 1440;
  if (mins >= day && mins % day == 0) {
    final days = mins ~/ day;
    if (days % 365 == 0) return '$hhmm · ${days ~/ 365} tahun';
    if (days % 30 == 0) return '$hhmm · ${days ~/ 30} bulan';
    if (days % 7 == 0) return '$hhmm · ${days ~/ 7} minggu';
    return '$hhmm · $days hari';
  }
  final h = mins ~/ 60;
  final m = mins % 60;
  final dur = m == 0 ? '$h jam' : (h == 0 ? '$m mnt' : '${h}j ${m}m');
  return '$hhmm · $dur';
}
