import '../widgets/floating_nav_host.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:table_calendar/table_calendar.dart';
import '../theme.dart';
import '../models/booking.dart';
import '../models/admin_resource.dart';
import '../repositories/resource_admin_repository.dart';
import '../state/bookings_controller.dart';
import '../widgets/adaptive_page.dart';
import '../widgets/responsive_cards.dart';
import '../ui/mascot.dart';
import '../ui/toast.dart';
import '../widgets/master_detail.dart';
import 'booking_detail.dart';
import 'create_booking.dart';

class BookingsScreen extends StatefulWidget {
  const BookingsScreen({super.key});
  @override
  State<BookingsScreen> createState() => _BookingsScreenState();
}

class _BookingsScreenState extends State<BookingsScreen> with SingleTickerProviderStateMixin {
  // Tab List | Kalender: slider manual (Transform) yang MENJAGA kedua panel
  // tetap hidup & hanya menggesernya. Pendekatan PageView/AnimatedSwitcher
  // ngeblink di sini karena panel berat (TableCalendar/list) di-build ulang saat
  // transisi. Slider manual = geser mulus tanpa rebuild, tanpa gesture yang
  // bentrok dgn geser-bulan kalender.
  late final AnimationController _slide =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 300), upperBound: 2);
  int _index = 0;
  // Okupansi: grid digeser otomatis ke jam sekarang sekali per buka view.
  final _okScroll = ScrollController();
  bool _okAutoScrolled = false;
  // Daftar room di-fetch SEKALI & di-cache. Tanpa ini, future dibuat ulang tiap
  // rebuild (mis. saat FAB overlay muncul) → FutureBuilder balik ke spinner →
  // grid berkedip. Daftar room = konfigurasi (jarang berubah); status terisi
  // tetap reaktif dari ctrl.state.data.
  Future<List<ResourceListItem>>? _roomsFuture;
  // Okupansi: 0 = Grid (peta room×jam), 1 = Per jam (anchor satu jam, baca tiap
  // room terisi/kosong). _okHour = jam terpilih di mode Per jam (null = ikut now).
  int _okMode = 0;
  int? _okHour;
  // Grid: jam yang di-expand (zoom sub-slot 15 menit). Di-seed sekali ke jam now.
  final Set<int> _expandedHours = {};
  bool _okInit = false;
  DateTime _focused = DateTime.now();
  DateTime _selected = DateUtils.dateOnly(DateTime.now());
  // Default 1 minggu — booking sehari-hari jarang butuh sekop sebulan; owner bisa
  // ganti ke 2 Minggu / Bulan lewat header kalender.
  CalendarFormat _format = CalendarFormat.week;

  void _goTab(int i) {
    _index = i;
    // Pill & panel keduanya digerakkan oleh _slide — cukup animasikan, tak perlu
    // setState (AnimatedBuilder yang mendengarkan _slide ikut ter-rebuild).
    _slide.animateTo(_index.toDouble(), curve: Curves.easeOutCubic);
  }

  @override
  void dispose() {
    _slide.dispose();
    _okScroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ctrl = context.watch<BookingsController>();
    return SafeArea(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Tanpa judul appbar — toggle List/Kalender langsung di paling atas,
          // tombol Baru menempel di row yang sama.
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Row(children: [
              Expanded(child: _viewToggle()),
              const SizedBox(width: 10),
              FilledButton.icon(
                style: FilledButton.styleFrom(backgroundColor: BK.accent, padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10)),
                onPressed: () => Navigator.of(context).push(adaptiveRoute(const CreateBookingScreen())),
                icon: const Icon(Icons.add, size: 18),
                label: const Text('Baru'),
              ),
            ]),
          ),
          const SizedBox(height: 8),
          Expanded(
            child: ClipRect(
              child: LayoutBuilder(
                builder: (context, c) {
                  final w = c.maxWidth;
                  final list = _listView(ctrl);
                  final cal = _calendarView(ctrl);
                  final okupansi = _okupansiView(ctrl);
                  return AnimatedBuilder(
                    animation: _slide,
                    builder: (context, _) {
                      final t = _slide.value; // 0 = Kalender, 1 = List, 2 = Okupansi
                      return Stack(children: [
                        Positioned(top: 0, bottom: 0, left: (0 - t) * w, width: w, child: cal),
                        Positioned(top: 0, bottom: 0, left: (1 - t) * w, width: w, child: list),
                        Positioned(top: 0, bottom: 0, left: (2 - t) * w, width: w, child: okupansi),
                      ]);
                    },
                  );
                },
              ),
            ),
          ),
        ],
      ),
    );
  }

  // ── Toggle List | Kalender ──────────────────────────────────────────────────
  // Satu pill yang MELUNCUR antar segmen (seperti indikator TabBar di POS),
  // digerakkan oleh `_slide` yang sama dengan panel — pill & konten bergerak
  // seirama, bukan crossfade instan.
  static const _segs = [
    (label: 'Kalender', icon: Icons.calendar_month_rounded),
    (label: 'List', icon: Icons.view_list_rounded),
    (label: 'Okupansi', icon: Icons.grid_view_rounded),
  ];

  Widget _viewToggle() {
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
      child: LayoutBuilder(
        builder: (context, c) {
          final segW = c.maxWidth / _segs.length;
          return SizedBox(
            height: 34,
            child: AnimatedBuilder(
              animation: _slide,
              builder: (context, _) {
                final t = _slide.value; // 0 = Kalender, 1 = List
                return Stack(children: [
                  // Indikator meluncur.
                  Positioned(
                    left: t * segW,
                    top: 0,
                    bottom: 0,
                    width: segW,
                    child: Container(
                      decoration: BoxDecoration(
                        color: BK.card,
                        borderRadius: BorderRadius.circular(BK.r8),
                        boxShadow: [BoxShadow(color: BK.ink.withValues(alpha: .06), blurRadius: 6, offset: const Offset(0, 2))],
                      ),
                    ),
                  ),
                  // Baris tap mengisi penuh tinggi Stack (stretch) supaya area
                  // ketuk = seluruh segmen & label ter-center vertikal.
                  Positioned.fill(
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        for (var i = 0; i < _segs.length; i++)
                          Expanded(
                            child: GestureDetector(
                              behavior: HitTestBehavior.opaque,
                              onTap: () => _goTab(i),
                              child: Center(
                                child: _segLabel(_segs[i].label, _segs[i].icon, (1 - (t - i).abs()).clamp(0.0, 1.0)),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ]);
              },
            ),
          );
        },
      ),
    );
  }

  /// [on] = 0..1 kedekatan segmen ke indikator; warna ikon/teks di-lerp mulus
  /// mengikuti geseran (bukan flip biner).
  Widget _segLabel(String label, IconData icon, double on) {
    return Row(mainAxisAlignment: MainAxisAlignment.center, children: [
      Icon(icon, size: 15, color: Color.lerp(BK.ink3, BK.accent, on)),
      const SizedBox(width: 6),
      Text(label, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: Color.lerp(BK.ink3, BK.ink, on))),
    ]);
  }

  // ── Mode Okupansi — anchor JAM, fokus HARI INI: room × jam, kosong vs penuh ──
  // Jawab cepat "jam sekarang room mana yang bebas". Dihitung dari booking hari
  // ini + daftar room (termasuk yang kosong). Tap sel kosong → buat booking di
  // room itu; sel terisi → buka detail booking.
  Widget _okupansiView(BookingsController ctrl) {
    final freeColor = BK.liveSoft; // kosong = hijau lembut (positif: bisa dipesan)
    const pastColor = BK.card2; // jam lewat = abu netral (tak bisa dipesan)
    // Nada per-status untuk blok booking. Hijau DIPESAN untuk "kosong", jadi
    // lunas memakai biru (bukan hijau) agar tak bentrok dengan sel kosong.
    (Color, Color) tone(BookingStatus s) => switch (s) {
      BookingStatus.dp => (BK.pendSoft, BK.pend),
      BookingStatus.review => (BK.critSoft, BK.crit),
      _ => (BK.accentSoft, BK.accent), // live / paid / pending (biru, bukan abu)
    };
    _roomsFuture ??= context.read<ResourceAdminRepository>().list();
    return FutureBuilder<List<ResourceListItem>>(
      future: _roomsFuture,
      builder: (context, snap) {
        if (snap.connectionState == ConnectionState.waiting) {
          return const Center(child: CircularProgressIndicator(strokeWidth: 2));
        }
        final rooms = snap.data ?? const <ResourceListItem>[];
        if (rooms.isEmpty) {
          return Center(child: Text('Belum ada room.', style: BKText.bodyN.copyWith(color: BK.ink3)));
        }
        final now = DateTime.now();
        final today = DateUtils.dateOnly(now);
        // Booking hari ini yang memakai slot (batal & tidak hadir tak menghalangi).
        final todays = (ctrl.state.data ?? const <Booking>[]).where((b) {
          final s = b.startAt;
          if (s == null || DateUtils.dateOnly(s) != today) return false;
          return b.status != BookingStatus.cancelled && b.status != BookingStatus.noShow;
        }).toList();

        int endHour(Booking b) {
          final sh = b.startAt!.hour;
          final eh = (b.endAt ?? b.startAt!.add(const Duration(hours: 1))).hour;
          return eh <= sh ? sh + 1 : eh;
        }

        // Rentang jam: default 10–23, diperluas oleh booking & jam sekarang.
        int minH = 10, maxH = 23;
        for (final b in todays) {
          if (b.startAt!.hour < minH) minH = b.startAt!.hour;
          if (endHour(b) > maxH) maxH = endHour(b);
        }
        if (now.hour < minH) minH = now.hour;
        if (now.hour + 1 > maxH) maxH = now.hour + 1;
        minH = minH.clamp(0, 23);
        maxH = maxH.clamp(minH + 1, 24);
        final hours = [for (var h = minH; h < maxH; h++) h];
        final nowH = now.hour;

        bool busyAt(String room, int hour) {
          for (final b in todays) {
            if (b.resource.trim() != room.trim()) continue;
            if (hour >= b.startAt!.hour && hour < endHour(b)) return true;
          }
          return false;
        }

        final total = rooms.length;
        final inRange = nowH >= minH && nowH < maxH;
        int free = 0, occ = 0;
        if (inRange) {
          for (final r in rooms) {
            busyAt(r.name, nowH) ? occ++ : free++;
          }
        }
        final rate = (inRange && total > 0) ? (occ * 100 / total).round() : 0;
        String two(int n) => n.toString().padLeft(2, '0');

        // Kelompokkan room per kategori (urutan pertama-muncul). Header hanya
        // ditampilkan bila ada >1 kategori — tak ada gunanya 1 header tunggal.
        final cats = <String>[];
        final byCat = <String, List<ResourceListItem>>{};
        for (final r in rooms) {
          final c = r.category.trim().isEmpty ? 'Lainnya' : r.category.trim();
          byCat.putIfAbsent(c, () {
            cats.add(c);
            return <ResourceListItem>[];
          }).add(r);
        }
        final grouped = cats.length > 1;

        const cw = 46.0, cellH = 30.0, rowGap = 8.0, headH = 36.0, groupH = 24.0, lw = 92.0;
        const subMin = 15; // granularitas sub-slot saat jam di-expand
        final hourExpandedW = cw * 3.6; // lebar jam yang dibuka (~4 sub-slot)

        // Jam ber-booking (untuk titik penanda) + jam "padat sub-jam" yang layak
        // auto-expand: ada sesi <1 jam, batas start/end bukan di menit 00, atau
        // >1 sesi di satu room pada jam itu. Booking ≥1 jam cukup terbaca collapsed.
        final bookedHours = <int>{};
        final crowdedHours = <int>{};
        final roomHourCount = <String, int>{};
        for (final b in todays) {
          final s = b.startAt!;
          final e = b.endAt ?? s.add(const Duration(hours: 1));
          final sm = s.hour * 60 + s.minute;
          var em = e.hour * 60 + e.minute;
          if (em <= sm) em = sm + 60;
          final dur = em - sm;
          for (final h in hours) {
            if (sm < (h + 1) * 60 && em > h * 60) {
              bookedHours.add(h);
              final key = '${b.resource.trim()}|$h';
              roomHourCount[key] = (roomHourCount[key] ?? 0) + 1;
              if (roomHourCount[key]! >= 2 ||
                  dur < 60 ||
                  (s.hour == h && s.minute != 0) ||
                  (e.hour == h && e.minute != 0)) {
                crowdedHours.add(h);
              }
            }
          }
        }

        // Seed sekali: jam sekarang + jam padat sub-jam langsung ter-expand.
        if (!_okInit) {
          _okInit = true;
          if (inRange) _expandedHours.add(nowH);
          _expandedHours.addAll(crowdedHours);
        }

        double hw(int h) => _expandedHours.contains(h) ? hourExpandedW : cw;
        // Offset-x awal tiap jam (prefix-sum; jam yang di-expand lebih lebar).
        final hourX = <int, double>{};
        var accX = 0.0;
        for (final h in hours) {
          hourX[h] = accX;
          accX += hw(h);
        }
        final hoursW = accX;
        final nowIdx = hours.indexOf(nowH);
        // Tinggi badan grid (tanpa header jam) untuk garis "sekarang" & pembatas.
        var bodyH = 0.0;
        for (final c in cats) {
          if (grouped) bodyH += groupH;
          bodyH += byCat[c]!.length * (cellH + rowGap);
        }
        // x pada waktu tertentu (presisi menit) di penggaris jam, hormati expand.
        double xAt(DateTime t) {
          final m = t.hour * 60 + t.minute;
          if (m <= minH * 60) return 0;
          if (m >= maxH * 60) return hoursW;
          return (hourX[t.hour] ?? 0) + (t.minute / 60.0) * hw(t.hour);
        }
        if (nowIdx >= 0 && !_okAutoScrolled) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (_okAutoScrolled || !_okScroll.hasClients) return;
            _okAutoScrolled = true;
            final target = (hourX[nowH] ?? 0) - cw * 2;
            _okScroll.jumpTo(target.clamp(0.0, _okScroll.position.maxScrollExtent));
          });
        }

        List<Booking> bookingsFor(ResourceListItem r) => todays
            .where((b) => b.resource.trim() == r.name.trim() && b.startAt != null)
            .toList();

        Booking? bookingAtHour(ResourceListItem r, int h) {
          for (final b in bookingsFor(r)) {
            if (h >= b.startAt!.hour && h < endHour(b)) return b;
          }
          return null;
        }

        // Jam terpilih untuk mode "Per jam" (default = sekarang / jam pertama).
        final selH = (_okHour != null && hours.contains(_okHour)) ? _okHour! : (inRange ? nowH : hours.first);

        // Satu baris grid (sisi kanan, bisa di-scroll): latar sel per-jam +
        // blok booking yang membentang startAt→endAt, diwarnai per status.
        Widget gridRow(ResourceListItem r) {
          final cells = <Widget>[
            for (final h in hours)
              Positioned(
                left: hourX[h]! + 3,
                top: 0,
                width: hw(h) - 6,
                height: cellH,
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () => _okTap(r, h, false, todays),
                  child: Container(
                    decoration: BoxDecoration(
                      color: h < nowH ? pastColor : freeColor,
                      borderRadius: BorderRadius.circular(BK.r6),
                    ),
                  ),
                ),
              ),
          ];
          final blocks = <Widget>[];
          for (final b in bookingsFor(r)) {
            // Posisi & lebar per MENIT (bukan per jam) → sesi sub-jam akurat,
            // beberapa sesi dalam satu jam tersusun berdampingan, tak menumpuk.
            final left = xAt(b.startAt!);
            final right = xAt(b.endAt ?? b.startAt!.add(const Duration(hours: 1)));
            final span = right - left;
            if (span < 3) continue;
            final (cbg, cfg) = tone(b.status);
            final w = (span - 4).clamp(16.0, double.infinity);
            blocks.add(Positioned(
              left: left + 2,
              top: 0,
              width: w,
              height: cellH,
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => DetailScope.open(context, BookingDetailScreen(booking: b)),
                child: Container(
                  alignment: Alignment.centerLeft,
                  padding: const EdgeInsets.symmetric(horizontal: 5),
                  decoration: BoxDecoration(
                    color: cbg,
                    borderRadius: BorderRadius.circular(BK.r6),
                    border: Border(left: BorderSide(color: cfg, width: 2.5)),
                  ),
                  child: w > 42
                      ? Text(b.customer,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: BKText.micro.copyWith(color: cfg, fontWeight: FontWeight.w800))
                      : null,
                ),
              ),
            ));
          }
          return SizedBox(
            width: hoursW,
            height: cellH + rowGap,
            child: Stack(children: [...cells, ...blocks]),
          );
        }

        // Header jam yang bisa di-tap untuk expand/collapse (zoom sub-slot).
        Widget hourHead(int h) {
          final exp = _expandedHours.contains(h);
          final isNow = h == nowH;
          return GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => setState(() => exp ? _expandedHours.remove(h) : _expandedHours.add(h)),
            child: SizedBox(
              width: hw(h),
              height: headH,
              child: exp
                  ? Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                      // Badge jam jadi penanda kuat kolom yang sedang dibuka.
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                        decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.r8)),
                        child: Text('${two(h)}:00', style: BKText.micro.copyWith(color: BK.accent, fontWeight: FontWeight.w800)),
                      ),
                      const SizedBox(height: 3),
                      // Tiap label menit di tengah sub-slot-nya → lurus dgn pembatas.
                      SizedBox(
                        height: 12,
                        child: Row(children: [
                          for (var k = 0; k < 60 ~/ subMin; k++)
                            Expanded(
                              child: Center(
                                child: Text(two(k * subMin),
                                    style: BKText.micro.copyWith(color: BK.ink3, fontWeight: FontWeight.w600)),
                              ),
                            ),
                        ]),
                      ),
                    ])
                  : Center(
                      child: Column(mainAxisSize: MainAxisSize.min, children: [
                        Text(two(h),
                            style: BKText.smallN.copyWith(
                                color: isNow ? BK.accent : BK.ink3,
                                fontWeight: isNow ? FontWeight.w800 : FontWeight.w400)),
                        const SizedBox(height: 3),
                        // Titik: jam ini punya booking (petunjuk untuk di-expand).
                        Container(
                          width: 4,
                          height: 4,
                          decoration: BoxDecoration(
                            color: bookedHours.contains(h) ? BK.accent : Colors.transparent,
                            shape: BoxShape.circle,
                          ),
                        ),
                      ]),
                    ),
            ),
          );
        }

        // Kolom kiri (dibekukan) & badan grid (scroll) iterasi grup+room dalam
        // urutan & tinggi yang sama supaya baris sejajar.
        final labelChildren = <Widget>[SizedBox(height: headH)];
        final gridChildren = <Widget>[
          SizedBox(
            height: headH,
            child: Row(children: [for (final h in hours) hourHead(h)]),
          ),
        ];
        for (final c in cats) {
          if (grouped) {
            labelChildren.add(SizedBox(
              height: groupH,
              child: Align(
                alignment: Alignment.bottomLeft,
                child: Text(c.toUpperCase(),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: BKText.micro.copyWith(color: BK.ink3, letterSpacing: 0.4)),
              ),
            ));
            gridChildren.add(const SizedBox(height: groupH));
          }
          for (final r in byCat[c]!) {
            labelChildren.add(SizedBox(
              height: cellH + rowGap,
              child: Align(
                alignment: Alignment.centerLeft,
                child: Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: Text(r.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: BKText.hint.copyWith(color: BK.ink2)),
                ),
              ),
            ));
            gridChildren.add(gridRow(r));
          }
        }

        // Ringkasan ikut jam terpilih di mode Per jam, ikut jam sekarang di Grid.
        int freeS = 0, occS = 0;
        for (final r in rooms) {
          bookingAtHour(r, selH) != null ? occS++ : freeS++;
        }
        final rateS = total > 0 ? (occS * 100 / total).round() : 0;
        final tbl = _okMode == 1;
        final tFree = tbl ? freeS : free;
        final tOcc = tbl ? occS : occ;
        final tRate = tbl ? rateS : rate;
        final valid = tbl || inRange;
        final tSuffix = tbl ? ' ${two(selH)}:00' : (inRange ? ' sekarang' : '');

        Widget modeBtn(int i, IconData ic, String label) {
          final on = _okMode == i;
          return Expanded(
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () => setState(() => _okMode = i),
              child: Container(
                padding: const EdgeInsets.symmetric(vertical: 8),
                decoration: BoxDecoration(
                  color: on ? Colors.white : Colors.transparent,
                  borderRadius: BorderRadius.circular(BK.rSm),
                ),
                child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                  Icon(ic, size: 15, color: on ? BK.accent : BK.ink3),
                  const SizedBox(width: 6),
                  Text(label, style: BKText.caption.copyWith(color: on ? BK.ink : BK.ink3, fontWeight: FontWeight.w700)),
                ]),
              ),
            ),
          );
        }

        Widget hourChip(int h) {
          final on = h == selH;
          return GestureDetector(
            onTap: () => setState(() => _okHour = h),
            child: Container(
              margin: const EdgeInsets.only(right: 8),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
              decoration: BoxDecoration(
                color: on ? BK.accent : BK.card2,
                borderRadius: BorderRadius.circular(BK.rSm),
                border: (h == nowH && !on) ? Border.all(color: BK.accent) : null,
              ),
              child: Text('${two(h)}:00', style: BKText.small.copyWith(color: on ? Colors.white : BK.ink2)),
            ),
          );
        }

        // Satu baris room (mode Per jam): titik status + nama + (jam·pelanggan) + pill.
        Widget roomRow(ResourceListItem r) {
          final b = bookingAtHour(r, selH);
          final isFree = b == null;
          final (_, cfg) = isFree ? (BK.liveSoft, BK.live) : tone(b.status);
          return GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => isFree
                ? _okTap(r, selH, false, todays)
                : DetailScope.open(context, BookingDetailScreen(booking: b)),
            child: Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
              child: Row(children: [
                Container(width: 10, height: 10, decoration: BoxDecoration(color: cfg, shape: BoxShape.circle)),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(r.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.small.copyWith(color: BK.ink)),
                    if (!isFree) ...[
                      const SizedBox(height: 2),
                      Text('${b.clockRange} · ${b.customer}',
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: BKText.captionN.copyWith(color: BK.ink3)),
                    ],
                  ]),
                ),
                const SizedBox(width: 10),
                isFree
                    ? Text('Kosong', style: BKText.caption.copyWith(color: BK.live, fontWeight: FontWeight.w700))
                    : statusPill(b.status),
              ]),
            ),
          );
        }

        final gridCard = BKCard(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Wrap(spacing: 14, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
              _legend(freeColor, 'Kosong'),
              _legend(BK.accentSoft, 'Lunas'),
              _legend(BK.pendSoft, 'DP'),
              _legend(BK.critSoft, 'Verifikasi'),
              if (inRange)
                Row(mainAxisSize: MainAxisSize.min, children: [
                  Container(width: 3, height: 12, decoration: BoxDecoration(color: BK.accent, borderRadius: BorderRadius.circular(2))),
                  const SizedBox(width: 5),
                  Text('Sekarang', style: BKText.captionN.copyWith(color: BK.accent, fontWeight: FontWeight.w700)),
                ]),
            ]),
            const SizedBox(height: 12),
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(
                width: lw,
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: labelChildren),
              ),
              Expanded(
                child: SingleChildScrollView(
                  controller: _okScroll,
                  scrollDirection: Axis.horizontal,
                  child: SizedBox(
                    width: hoursW,
                    child: Stack(children: [
                      // Band latar untuk jam yang di-expand → terbaca sebagai satu grup.
                      for (final h in hours)
                        if (_expandedHours.contains(h))
                          Positioned(
                            left: hourX[h]!,
                            top: 0,
                            width: hw(h),
                            height: headH + bodyH,
                            child: Container(
                              decoration: BoxDecoration(
                                color: BK.accent.withValues(alpha: 0.045),
                                borderRadius: BorderRadius.circular(BK.r10),
                                border: Border.all(color: BK.accent.withValues(alpha: 0.12)),
                              ),
                            ),
                          ),
                      Column(crossAxisAlignment: CrossAxisAlignment.start, children: gridChildren),
                      // Pembatas sub-slot (per 15 mnt) untuk tiap jam yang di-expand.
                      for (final h in hours)
                        if (_expandedHours.contains(h))
                          for (var k = 1; k < 60 ~/ subMin; k++)
                            Positioned(
                              left: hourX[h]! + (k * subMin / 60.0) * hw(h),
                              top: headH,
                              height: bodyH,
                              child: Container(width: 1, color: BK.line),
                            ),
                      if (inRange)
                        Positioned(
                          left: xAt(now) - 1,
                          top: headH - 2,
                          height: bodyH + 2,
                          child: Container(width: 2, color: BK.accent.withValues(alpha: 0.65)),
                        ),
                    ]),
                  ),
                ),
              ),
            ]),
          ]),
        );

        final tableCard = BKCard(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            // Anchor jam: pilih jam, baris di bawah ikut berubah.
            SizedBox(
              height: 34,
              child: ListView(scrollDirection: Axis.horizontal, children: [for (final h in hours) hourChip(h)]),
            ),
            const SizedBox(height: 14),
            for (final c in cats) ...[
              if (grouped)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6, top: 2),
                  child: Text(c.toUpperCase(), style: BKText.micro.copyWith(color: BK.ink3, letterSpacing: 0.4)),
                ),
              for (final r in byCat[c]!) roomRow(r),
            ],
          ]),
        );

        return ListView(
          // Ruang bawah ekstra agar baris terakhir tak ketutup floating nav.
          padding: const EdgeInsets.fromLTRB(16, 6, 16, 104),
          children: [
            Container(
              padding: const EdgeInsets.all(4),
              decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rSm)),
              child: Row(children: [
                modeBtn(1, Icons.schedule_rounded, 'Per jam'),
                modeBtn(0, Icons.grid_view_rounded, 'Grid'),
              ]),
            ),
            const SizedBox(height: 12),
            Row(children: [
              Expanded(child: _okCard('Kosong$tSuffix', valid ? '$tFree' : '–', BK.liveSoft, BK.live)),
              const SizedBox(width: 12),
              Expanded(child: _okCard('Terisi', valid ? '$tOcc' : '–', BK.card2, BK.ink)),
              const SizedBox(width: 12),
              Expanded(child: _okCard('Okupansi', valid ? '$tRate%' : '–', BK.accentSoft, BK.accent)),
            ]),
            const SizedBox(height: 14),
            tbl ? tableCard : gridCard,
          ],
        );
      },
    );
  }

  void _okTap(ResourceListItem room, int hour, bool busy, List<Booking> todays) {
    if (busy) {
      for (final b in todays) {
        if (b.resource.trim() != room.name.trim() || b.startAt == null) continue;
        final sh = b.startAt!.hour;
        final eh = (b.endAt ?? b.startAt!.add(const Duration(hours: 1))).hour;
        final end = eh <= sh ? sh + 1 : eh;
        if (hour >= sh && hour < end) {
          DetailScope.open(context, BookingDetailScreen(booking: b));
          return;
        }
      }
    } else {
      if (hour < DateTime.now().hour) {
        BkToast.info(context, 'Jam ${hour.toString().padLeft(2, '0')}:00 sudah lewat');
        return;
      }
      Navigator.of(context).push(adaptiveRoute(CreateBookingScreen(
        initialResourceId: room.id,
        initialStartMin: hour * 60,
      )));
    }
  }

  Widget _okCard(String label, String value, Color bg, Color fg) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 12),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(14)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: BKText.captionN.copyWith(color: fg == BK.ink ? BK.ink3 : fg, fontWeight: FontWeight.w600)),
          const SizedBox(height: 3),
          Text(value, style: BKText.title.copyWith(color: fg, fontSize: 22)),
        ]),
      );

  Widget _legend(Color c, String label) => Row(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 11, height: 11, decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(3))),
        const SizedBox(width: 5),
        Text(label, style: BKText.smallN.copyWith(color: BK.ink3)),
      ]);

  // ── Mode List — berorientasi RESOURCE (waktu + resource; status = pill info) ──
  Widget _listView(BookingsController ctrl) {
    final resources = ctrl.resources;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: _SearchField(ctrl)),
        const SizedBox(height: 11),
        // Sumbu waktu.
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Row(children: [
            _timeChip(ctrl, BookingListTime.today, Icons.today_rounded, 'Hari ini'),
            const SizedBox(width: 7),
            _timeChip(ctrl, BookingListTime.upcoming, Icons.upcoming_rounded, 'Mendatang'),
          ]),
        ),
        const SizedBox(height: 9),
        // Sumbu resource — inti tab List. Chip dari resource yang ada di data.
        SizedBox(
          height: 34,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            itemCount: resources.length + 1,
            separatorBuilder: (_, _) => const SizedBox(width: 7),
            itemBuilder: (_, i) {
              if (i == 0) return _resChip(ctrl, '', 'Semua');
              return _resChip(ctrl, resources[i - 1], resources[i - 1]);
            },
          ),
        ),
        const SizedBox(height: 12),
        Expanded(
          child: ctrl.state.when(
            loading: () => const LoadingList(),
            error: (e) => StateView(
              mascot: MascotPose.error,
              icon: Icons.wifi_off_rounded,
              color: BK.crit,
              title: 'Gagal memuat booking',
              hint: '$e',
              action: FilledButton(
                style: FilledButton.styleFrom(backgroundColor: BK.accent),
                onPressed: () => ctrl.load(),
                child: const Text('Coba lagi'),
              ),
            ),
            data: (_) {
              final list = ctrl.filtered;
              if (list.isEmpty) {
                return const StateView(icon: Icons.event_busy, mascot: MascotPose.empty, color: BK.ink3, title: 'Tidak ada booking', hint: 'Belum ada booking di filter ini.');
              }
              return Column(children: [
                _listHeader(ctrl, list.length),
                Expanded(
                  child: RefreshIndicator(
                    onRefresh: ctrl.load,
                    child: responsiveCardColumns(
                      context,
                      [for (final b in list) _BookingRow(b)],
                      padding: EdgeInsets.fromLTRB(16, 0, 16, FloatingNavScope.reserveOf(context)),
                    ),
                  ),
                ),
              ]);
            },
          ),
        ),
      ],
    );
  }

  Widget _timeChip(BookingsController ctrl, BookingListTime mode, IconData icon, String label) {
    final on = ctrl.timeMode == mode;
    return GestureDetector(
      onTap: () => ctrl.setTimeMode(mode),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 7),
        decoration: BoxDecoration(
          color: on ? BK.accent : BK.card,
          borderRadius: BorderRadius.circular(BK.rPill),
          border: Border.all(color: on ? BK.accent : BK.line),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, size: 13, color: on ? Colors.white : BK.ink3),
          const SizedBox(width: 5),
          Text(label, style: BKText.caption.copyWith(fontWeight: FontWeight.w700, color: on ? Colors.white : BK.ink2)),
        ]),
      ),
    );
  }

  Widget _resChip(BookingsController ctrl, String value, String label) {
    final on = ctrl.resourceFilter == value;
    return GestureDetector(
      onTap: () => ctrl.setResource(value),
      child: Container(
        alignment: Alignment.center,
        padding: const EdgeInsets.symmetric(horizontal: 13),
        decoration: BoxDecoration(
          color: on ? BK.accentSoft : BK.card,
          borderRadius: BorderRadius.circular(BK.rPill),
          border: Border.all(color: on ? BK.accent : BK.line),
        ),
        child: Text(label,
            style: BKText.caption.copyWith(fontWeight: FontWeight.w700, color: on ? BK.accent : BK.ink2)),
      ),
    );
  }

  Widget _listHeader(BookingsController ctrl, int count) {
    final res = ctrl.resourceFilter.isEmpty ? 'Semua resource' : ctrl.resourceFilter;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 6, 16, 10),
      child: Row(children: [
        Icon(ctrl.resourceFilter.isEmpty ? Icons.grid_view_rounded : Icons.place_rounded, size: 15, color: BK.accent),
        const SizedBox(width: 6),
        Flexible(
          child: Text(res, maxLines: 1, overflow: TextOverflow.ellipsis,
              style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
        ),
        const SizedBox(width: 8),
        Text('· $count booking', style: BKText.hintN),
      ]),
    );
  }

  // ── Mode Kalender ───────────────────────────────────────────────────────────
  Widget _calendarView(BookingsController ctrl) {
    return ctrl.state.when(
      loading: () => const LoadingList(),
      error: (e) => StateView(
        mascot: MascotPose.error,
        icon: Icons.wifi_off_rounded,
        color: BK.crit,
        title: 'Gagal memuat booking',
        hint: '$e',
        action: FilledButton(
          style: FilledButton.styleFrom(backgroundColor: BK.accent),
          onPressed: () => ctrl.load(),
          child: const Text('Coba lagi'),
        ),
      ),
      data: (_) {
        final all = ctrl.state.data ?? const <Booking>[];
        // Kelompokkan per hari (berdasarkan startAt lokal) untuk marker & agenda.
        final byDay = <DateTime, List<Booking>>{};
        for (final b in all) {
          final d = b.startAt;
          if (d == null) continue;
          final key = DateUtils.dateOnly(d);
          (byDay[key] ??= []).add(b);
        }
        List<Booking> eventsFor(DateTime day) => byDay[DateUtils.dateOnly(day)] ?? const [];

        // Terbaru di atas: urut jam-mulai menurun.
        final agenda = [...eventsFor(_selected)]
          ..sort((a, b) => (b.startAt ?? DateTime(0)).compareTo(a.startAt ?? DateTime(0)));

        return RefreshIndicator(
          onRefresh: ctrl.load,
          child: ListView(
            padding: EdgeInsets.fromLTRB(16, 0, 16, FloatingNavScope.reserveOf(context)),
            children: [
              _calendarCard(eventsFor),
              const SizedBox(height: 14),
              Row(children: [
                Text(_agendaLabel(_selected),
                    style: BKText.bodyMd.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(width: 8),
                if (agenda.isNotEmpty)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 1),
                    decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rPill)),
                    child: Text('${agenda.length}', style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
                  ),
              ]),
              const SizedBox(height: 10),
              if (agenda.isEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: StateView(
                    mascot: MascotPose.empty,
                    icon: Icons.event_available_outlined,
                    color: BK.ink3,
                    title: 'Tidak ada booking',
                    hint: 'Tak ada jadwal di ${_agendaLabel(_selected).toLowerCase()}.',
                  ),
                )
              else
                for (final b in agenda) ...[
                  _AgendaRow(b),
                  const SizedBox(height: 10),
                ],
            ],
          ),
        );
      },
    );
  }

  Widget _calendarCard(List<Booking> Function(DateTime) eventsFor) {
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
      child: TableCalendar<Booking>(
        locale: 'id_ID',
        firstDay: DateTime.utc(2020, 1, 1),
        lastDay: DateTime.utc(2035, 12, 31),
        focusedDay: _focused,
        currentDay: DateUtils.dateOnly(DateTime.now()),
        selectedDayPredicate: (d) => DateUtils.isSameDay(d, _selected),
        calendarFormat: _format,
        availableCalendarFormats: const {
          CalendarFormat.month: 'Bulan',
          CalendarFormat.twoWeeks: '2 Minggu',
          CalendarFormat.week: 'Minggu',
        },
        startingDayOfWeek: StartingDayOfWeek.monday,
        eventLoader: eventsFor,
        onDaySelected: (sel, foc) => setState(() {
          _selected = DateUtils.dateOnly(sel);
          _focused = foc;
        }),
        onFormatChanged: (f) => setState(() => _format = f),
        onPageChanged: (foc) => _focused = foc,
        headerStyle: HeaderStyle(
          titleCentered: true,
          formatButtonShowsNext: false,
          titleTextStyle: BKText.titleSm.copyWith(fontWeight: FontWeight.w800),
          formatButtonTextStyle: BKText.small.copyWith(color: BK.accent),
          formatButtonDecoration: BoxDecoration(
            color: BK.accentSoft,
            borderRadius: BorderRadius.all(Radius.circular(BK.r8)),
          ),
          leftChevronIcon: Icon(Icons.chevron_left, color: BK.ink2),
          rightChevronIcon: Icon(Icons.chevron_right, color: BK.ink2),
        ),
        daysOfWeekStyle: DaysOfWeekStyle(
          weekdayStyle: BKText.small.copyWith(color: BK.ink3),
          weekendStyle: BKText.small.copyWith(color: BK.ink3),
        ),
        calendarStyle: const CalendarStyle(
          outsideDaysVisible: false,
          todayDecoration: BoxDecoration(color: BK.accentSoft, shape: BoxShape.circle),
          todayTextStyle: TextStyle(color: BK.accent, fontWeight: FontWeight.w800),
          selectedDecoration: BoxDecoration(color: BK.accent, shape: BoxShape.circle),
          selectedTextStyle: TextStyle(color: Colors.white, fontWeight: FontWeight.w800),
          defaultTextStyle: TextStyle(color: BK.ink, fontWeight: FontWeight.w600),
          weekendTextStyle: TextStyle(color: BK.ink, fontWeight: FontWeight.w600),
          markersMaxCount: 1,
        ),
        calendarBuilders: CalendarBuilders<Booking>(
          markerBuilder: (context, day, events) {
            if (events.isEmpty) return null;
            final sel = DateUtils.isSameDay(day, _selected);
            return Positioned(
              bottom: 4,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                decoration: BoxDecoration(
                  color: sel ? Colors.white : BK.accent,
                  borderRadius: BorderRadius.circular(BK.rPill),
                ),
                child: Text('${events.length}',
                    style: TextStyle(fontSize: 9, fontWeight: FontWeight.w800, color: sel ? BK.accent : Colors.white)),
              ),
            );
          },
        ),
      ),
    );
  }

  String _agendaLabel(DateTime d) => bookingDateLabel(d);
}

/// Baris agenda kalender — menonjolkan jam, lalu customer & resource.
class _AgendaRow extends StatelessWidget {
  final Booking b;
  const _AgendaRow(this.b);

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () async {
        await DetailScope.open(context, BookingDetailScreen(booking: b));
        if (context.mounted) context.read<BookingsController>().load();
      },
      child: BKCard(
        child: Row(children: [
          // Aksen warna status untuk pindai cepat (live/lunas/review/dp/…).
          Container(
            width: 4, height: 40,
            margin: const EdgeInsets.only(right: 12),
            decoration: BoxDecoration(
              color: statusColor(b.status),
              borderRadius: BorderRadius.circular(BK.rPill),
            ),
          ),
          SizedBox(
            width: 48,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(b.startAt != null
                      ? '${b.startAt!.hour.toString().padLeft(2, '0')}:${b.startAt!.minute.toString().padLeft(2, '0')}'
                      : '--:--',
                  style: BKText.titleSm.copyWith(fontWeight: FontWeight.w800)),
              if (b.endAt != null)
                Text('${b.endAt!.hour.toString().padLeft(2, '0')}:${b.endAt!.minute.toString().padLeft(2, '0')}',
                    style: BKText.smallN),
            ]),
          ),
          Container(width: 1, height: 38, color: BK.line, margin: const EdgeInsets.symmetric(horizontal: 12)),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(b.customer, maxLines: 1, overflow: TextOverflow.ellipsis,
                  style: BKText.bodyStrong),
              const SizedBox(height: 2),
              Text(b.resource, maxLines: 1, overflow: TextOverflow.ellipsis,
                  style: BKText.hintN),
            ]),
          ),
          const SizedBox(width: 8),
          b.payInfo != null
              ? Column(crossAxisAlignment: CrossAxisAlignment.end, mainAxisSize: MainAxisSize.min, children: [
                  statusPill(b.status),
                  const SizedBox(height: 4),
                  bookingPayBadge(b.payInfo!),
                ])
              : statusPill(b.status),
        ]),
      ),
    );
  }
}

/// Kartu list booking — lebih kaya dari agenda kalender karena di sini booking
/// dari BANYAK hari tercampur, jadi tanggal + jadwal wajib terlihat agar mudah
/// discan. (Bandingkan [_AgendaRow] yang tanpa tanggal karena konteksnya sudah
/// dari kalender.)
class _BookingRow extends StatelessWidget {
  final Booking b;
  const _BookingRow(this.b);

  @override
  Widget build(BuildContext context) {
    final dateLabel = bookingDateLabel(b.startAt);
    final schedule = b.startAt != null
        ? [if (dateLabel.isNotEmpty) dateLabel, b.clockRange].where((e) => e.isNotEmpty).join(' · ')
        : b.time;
    final remaining = b.total - b.paid;
    return InkWell(
      borderRadius: BorderRadius.circular(BK.radius),
      onTap: () async {
        await DetailScope.open(context, BookingDetailScreen(booking: b));
        if (context.mounted) context.read<BookingsController>().load();
      },
      child: BKCard(
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _avatar(b.customer),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(
                  child: Text(b.customer, maxLines: 1, overflow: TextOverflow.ellipsis,
                      style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w700)),
                ),
                const SizedBox(width: 8),
                statusPill(b.status),
              ]),
              const SizedBox(height: 5),
              // Jadwal + lokasi digabung satu baris agar kartu ringkas.
              _line(Icons.event_outlined,
                  [schedule, if (b.resource.trim().isNotEmpty) b.resource].join('  ·  ')),
              const SizedBox(height: 8),
              Row(children: [
                if (b.payInfo != null) Flexible(child: bookingPayBadge(b.payInfo!)),
                const SizedBox(width: 8),
                const Spacer(),
                Text('Rp ${rupiah(b.total)}', style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800)),
                // "sisa" hanya bila tak ada badge — badge sudah menandakan belum lunas.
                if (remaining > 0 && b.payInfo == null) ...[
                  const SizedBox(width: 6),
                  Text('sisa Rp ${rupiah(remaining)}',
                      style: BKText.micro.copyWith(fontWeight: FontWeight.w700, color: BK.pend)),
                ],
              ]),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _line(IconData icon, String text) => Row(children: [
        Icon(icon, size: 13, color: BK.ink3),
        const SizedBox(width: 5),
        Expanded(
          child: Text(text, maxLines: 1, overflow: TextOverflow.ellipsis,
              style: BKText.hint.copyWith(fontWeight: FontWeight.w500, color: BK.ink2)),
        ),
      ]);
}

/// Label tanggal ringkas berbahasa Indonesia (Hari ini / Besok / Kemarin /
/// "Sen, 25 Agu"). Dipakai kartu list booking.
String bookingDateLabel(DateTime? d) {
  if (d == null) return '';
  final today = DateUtils.dateOnly(DateTime.now());
  if (DateUtils.isSameDay(d, today)) return 'Hari ini';
  if (DateUtils.isSameDay(d, today.add(const Duration(days: 1)))) return 'Besok';
  if (DateUtils.isSameDay(d, today.subtract(const Duration(days: 1)))) return 'Kemarin';
  const dow = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return '${dow[d.weekday - 1]}, ${d.day} ${mon[d.month - 1]}';
}

/// Avatar inisial customer (menggantikan kotak gradient generik).
Widget _avatar(String name) {
  final initial = name.trim().isNotEmpty ? name.trim()[0].toUpperCase() : '?';
  return Container(
    width: 44, height: 44, alignment: Alignment.center,
    decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rSm)),
    child: Text(initial, style: BKText.h2.copyWith(color: BK.accent)),
  );
}

/// Kolom pencarian booking (nama / kode) — filter lokal, langsung.
class _SearchField extends StatefulWidget {
  final BookingsController ctrl;
  const _SearchField(this.ctrl);
  @override
  State<_SearchField> createState() => _SearchFieldState();
}

class _SearchFieldState extends State<_SearchField> {
  final _c = TextEditingController();

  @override
  void initState() {
    super.initState();
    _c.text = widget.ctrl.query;
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
      child: Row(children: [
        const Icon(Icons.search, size: 18, color: BK.ink3),
        const SizedBox(width: 10),
        Expanded(child: TextField(
          controller: _c,
          onChanged: widget.ctrl.setQuery,
          textInputAction: TextInputAction.search,
          style: BKText.bodyN.copyWith(color: BK.ink),
          decoration: const InputDecoration(hintText: 'Cari nama / kode…', border: InputBorder.none, isDense: true, contentPadding: EdgeInsets.symmetric(vertical: 12)),
        )),
        if (_c.text.isNotEmpty)
          GestureDetector(
            onTap: () { _c.clear(); widget.ctrl.setQuery(''); setState(() {}); },
            child: const Icon(Icons.close, size: 17, color: BK.ink3),
          ),
      ]),
    );
  }
}

/// Badge pembayaran mungil untuk kartu luar (list/dashboard) — label eksplisit
/// dengan ikon & nada warna. Dipakai bila [Booking.payInfo] tak null.
Widget bookingPayBadge(BookingPayInfo info, {bool large = false}) {
  final (Color fg, Color bg, IconData icon) = switch (info.tone) {
    BookingPayTone.review => (BK.pend, BK.pendSoft, Icons.fact_check_outlined),
    BookingPayTone.partial => (BK.accent, BK.accentSoft, Icons.timelapse_rounded),
    BookingPayTone.unpaid => (BK.ink3, BK.card2, Icons.schedule_rounded),
  };
  return Container(
    padding: EdgeInsets.symmetric(horizontal: large ? 10 : 8, vertical: large ? 6 : 4),
    decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(BK.rPill)),
    child: Row(mainAxisSize: MainAxisSize.min, children: [
      Icon(icon, size: large ? 14 : 12, color: fg),
      SizedBox(width: large ? 6 : 5),
      Flexible(
        child: Text(info.label, maxLines: 1, overflow: TextOverflow.ellipsis,
            style: TextStyle(fontSize: large ? 12 : 11, fontWeight: FontWeight.w800, color: fg, letterSpacing: .2)),
      ),
    ]),
  );
}

/// Warna nada status booking — dipakai untuk aksen (mis. strip baris agenda).
Color statusColor(BookingStatus s) => switch (s) {
      BookingStatus.live || BookingStatus.paid => BK.live,
      BookingStatus.review => BK.crit,
      BookingStatus.dp => BK.pend,
      BookingStatus.pending => BK.accent,
      BookingStatus.cancelled || BookingStatus.noShow => BK.ink3,
    };

/// Pill status booking konsisten di seluruh app.
Pill statusPill(BookingStatus s) {
  switch (s) {
    case BookingStatus.live:
      return Pill.live('Live');
    case BookingStatus.review:
      return Pill.crit('Review');
    case BookingStatus.dp:
      return Pill.pend('DP');
    case BookingStatus.paid:
      return Pill.live('Lunas');
    case BookingStatus.cancelled:
      return Pill.mut('Batal');
    case BookingStatus.noShow:
      return Pill.mut('No-show');
    case BookingStatus.pending:
      return Pill.acc('Pending');
  }
}
