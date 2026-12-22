import 'package:flutter/material.dart';
import '../theme.dart';

/// Slot mulai (label + menit-mentah + status). [startMin] = menit dari 00:00
/// hari pemesanan; slot lewat tengah malam (overnight) memakai nilai ≥ 24*60
/// (mis. 01:00 dini hari = 1500) agar bisa dibedakan dari 01:00 hari yg sama.
typedef PickSlot = ({String label, int startMin, bool available, bool past});

/// Pemilih jam-mulai seragam untuk SEMUA surface booking (create booking admin,
/// booking flow & detail resource customer, sheet reschedule).
///
/// Pola: segmented tab **periode waktu** (Dini hari/Pagi/Siang/Sore/Malam) yang
/// pill-nya menggeser mengikuti swipe grid (PageView) - konteks tak putus, chip
/// per layar sedikit bukan puluhan. Slot lewat diringkas jadi pil, tab kosong
/// menawarkan lompat ke periode tersedia terdekat.
///
/// State-agnostic: cukup beri daftar slot, slot terpilih, dan rentang (menit)
/// booking untuk highlight span di chip. Logika slot tetap di pemanggil.
class BkSlotPicker extends StatefulWidget {
  final List<PickSlot> slots;
  final String? selected;

  /// Total menit yang ditempati booking (durasi × unit). 0 = belum ada durasi.
  /// Dipakai untuk highlight span di chip & panjang blok di timeline.
  final int spanMinutes;

  /// null = mode baca-saja (peek ketersediaan): chip tampil tapi tak bisa dipilih.
  final ValueChanged<String>? onSelect;

  /// Menit-mentah start (bisa ≥24j overnight) saat start TIDAK sejajar grid -
  /// mis. walk-in jam custom (10:32). Picker memakai ini untuk highlight span
  /// slot yang akan terpakai walau tak ada chip yang jadi "selected". null =
  /// start diturunkan dari [selected] seperti biasa.
  final int? startMinOverride;

  /// Tombol ke hari berikutnya saat tak ada slot tersisa. null = tak tampil.
  final VoidCallback? onNextDay;

  const BkSlotPicker({
    super.key,
    required this.slots,
    required this.selected,
    required this.spanMinutes,
    required this.onSelect,
    this.startMinOverride,
    this.onNextDay,
  });

  @override
  State<BkSlotPicker> createState() => _BkSlotPickerState();
}

// Klasifikasi periode dari menit-mentah jam-mulai - 3 bucket saja (Pagi/Siang/
// Malam) biar tab tak sampai 5 & lebih simpel dipindai:
//   Pagi 00:00–12:59 · Siang 13:00–17:59 (gabung siang+sore) · Malam 18:00–23:59.
// Slot LEWAT TENGAH MALAM (startMin ≥ 24 jam, mis. 00:00–01:00 dini hari pada
// venue overnight) adalah LANJUTAN sesi malam ini - masukkan ke "Malam" agar
// urut tepat setelah 23:xx, BUKAN ke "Pagi" (dulu di-%24j → menyaru jadi 00:00
// pagi tadi & membingungkan: slot pagi muncul padahal hari sudah siang).
String _periodOf(int startMin) {
  if (startMin >= 24 * 60) return 'Malam';
  if (startMin < 13 * 60) return 'Pagi';
  if (startMin < 18 * 60) return 'Siang';
  return 'Malam';
}

class _BkSlotPickerState extends State<BkSlotPicker> {
  late int _active = _initialPage();
  late final _page = PageController(initialPage: _active, keepPage: false);

  @override
  void initState() {
    super.initState();
    _page.addListener(_onScroll);
  }

  @override
  void didUpdateWidget(covariant BkSlotPicker old) {
    super.didUpdateWidget(old);
    // Hanya ikut geser bila slot TERPILIH pindah periode (mis. reset tanggal,
    // atau prefill ?time= dari tap slot di PDP yang di-set setelah slot termuat) -
    // tak ada auto-loncat saat ganti tanggal tanpa pilihan.
    final p = _pageOfSelected();
    if (p != null && p != _active) {
      if (_page.hasClients) {
        _page.animateToPage(p, duration: const Duration(milliseconds: 260), curve: Curves.easeOut);
      } else {
        // Page belum ter-attach (prefill datang lebih awal) → reflect tab aktif
        // sekarang & loncat begitu controller siap.
        setState(() => _active = p);
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted && _page.hasClients) _page.jumpToPage(p);
        });
      }
    }
  }

  @override
  void dispose() {
    _page.removeListener(_onScroll);
    _page.dispose();
    super.dispose();
  }

  void _onScroll() {
    final pg = _page.page ?? _active.toDouble();
    final idx = pg.round();
    if (idx != _active) {
      setState(() => _active = idx);
    } else {
      setState(() {}); // gerakkan indikator mengikuti offset
    }
  }

  // Kelompokkan slot ke periode (by menit-mentah) yang ADA isinya saja, diurut
  // by menit-mulai paling awal tiap grup → Dini hari→Pagi→…→Malam dan tail
  // overnight (≥24j) otomatis paling belakang.
  List<({String name, List<PickSlot> slots})> get _groups {
    final byName = <String, List<PickSlot>>{};
    for (final s in widget.slots) {
      byName.putIfAbsent(_periodOf(s.startMin), () => <PickSlot>[]).add(s);
    }
    final groups = [
      for (final e in byName.entries) (name: e.key, slots: e.value),
    ];
    groups.sort((a, b) {
      int minOf(List<PickSlot> l) => l.map((s) => s.startMin).reduce((x, y) => x < y ? x : y);
      return minOf(a.slots).compareTo(minOf(b.slots));
    });
    return groups;
  }

  int? _pageOfSelected() {
    if (widget.selected == null) return null;
    final g = _groups;
    for (var i = 0; i < g.length; i++) {
      if (g[i].slots.any((s) => s.label == widget.selected)) return i;
    }
    return null;
  }

  // Halaman awal: ikuti slot terpilih, lalu periode pertama yang masih ada
  // slotnya. Hanya dihitung saat picker dibuat (pemanggil membuatnya ulang tiap
  // jadwal dimuat), jadi tab tak bergerak sendiri saat user menjelajah.
  int _initialPage() {
    final selected = _pageOfSelected();
    if (selected != null) return selected;
    final first = _groups.indexWhere((g) => g.slots.any((s) => s.available));
    return first < 0 ? 0 : first;
  }

  int get _step {
    final all = widget.slots.map((s) => s.startMin).toList()..sort();
    var step = 60;
    for (var i = 1; i < all.length; i++) {
      final d = all[i] - all[i - 1];
      if (d > 0 && d < step) step = d;
    }
    return step;
  }

  @override
  Widget build(BuildContext context) {
    final groups = _groups;
    if (groups.isEmpty) return const SizedBox.shrink();

    // Menit-mentah slot terpilih (bisa ≥24j utk overnight) → span & timeline benar.
    // Override dipakai saat start di luar grid (walk-in jam custom).
    int? startMin = widget.startMinOverride;
    if (startMin == null) {
      for (final s in widget.slots) {
        if (s.label == widget.selected) {
          startMin = s.startMin;
          break;
        }
      }
    }
    final spanEnd = startMin != null && widget.spanMinutes > 0 ? startMin + widget.spanMinutes : null;

    // Tinggi ADAPTIF ke tab aktif (bukan periode terpanjang) → tak ada ruang mati
    // saat tab isinya sedikit (mis. "Pagi" 1 baris di sebelah "Malam" 6 baris).
    // Slot LEWAT keluar dari grid (jadi pil ringkas), tetap hitung baris pil.
    int futureOf(List<PickSlot> s) => s.where((x) => !x.past).length;
    const rowH = 42.0, gap = 8.0, pastPillH = 34.0;
    const bottomPad = 12.0; // ruang buat border/shadow chip baris terakhir (anti-clip)
    double heightOf(List<PickSlot> s) {
      final rows = (futureOf(s) / 4).ceil().clamp(1, 999);
      final hasPast = s.any((x) => x.past);
      return rows * rowH + (rows - 1) * gap + (hasPast ? pastPillH + gap : 0) + bottomPad;
    }

    final single = groups.length <= 1;
    final activeH = heightOf(groups[_active.clamp(0, groups.length - 1)].slots);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (!single) _segmented(groups, startMin, spanEnd),
        SizedBox(height: single ? 8 : 14),
        _availLabel(groups),
        const SizedBox(height: 10),
        AnimatedContainer(
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
          height: activeH,
          child: single
              ? _grid(groups.first.slots, startMin, spanEnd)
              : PageView.builder(
                  controller: _page,
                  itemCount: groups.length,
                  itemBuilder: (_, i) => _grid(groups[i].slots, startMin, spanEnd),
                ),
        ),
        if (!single) _jumpBanner(groups),
        if (widget.onNextDay != null && !widget.slots.any((s) => s.available)) _nextDayButton(),
      ],
    );
  }

  Widget _nextDayButton() => Padding(
    padding: const EdgeInsets.only(top: 10),
    child: SizedBox(
      width: double.infinity,
      height: 46,
      child: FilledButton.tonal(
        style: FilledButton.styleFrom(
          backgroundColor: BK.accentSoft,
          foregroundColor: BK.accent,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r14)),
        ),
        onPressed: widget.onNextDay,
        child: Text(
          widget.slots.every((s) => s.past) ? 'Jam hari ini sudah lewat, lihat besok' : 'Slot habis, lihat hari berikutnya',
          style: BKText.bodySm.copyWith(fontWeight: FontWeight.w700, color: BK.accent),
        ),
      ),
    ),
  );

  // D - periode BERIKUTNYA (melingkar) yg masih punya slot tersedia, mulai dari
  // sesudah tab aktif. null bila tak ada sama sekali (hari penuh).
  int? _nextAvailablePage(List<({String name, List<PickSlot> slots})> groups) {
    final n = groups.length;
    for (var k = 1; k <= n; k++) {
      final i = (_active + k) % n;
      if (groups[i].slots.any((s) => s.available)) return i;
    }
    return null;
  }

  // Tombol lompat: muncul hanya saat tab aktif KOSONG tapi ada periode lain yg ada
  // slotnya → user tak perlu menebak tab mana yg tersedia.
  Widget _jumpBanner(List<({String name, List<PickSlot> slots})> groups) {
    final active = groups[_active.clamp(0, groups.length - 1)];
    if (active.slots.any((s) => s.available)) return const SizedBox.shrink();
    final target = _nextAvailablePage(groups);
    if (target == null) return const SizedBox.shrink();
    final name = groups[target].name;
    final cnt = groups[target].slots.where((s) => s.available).length;
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Material(
        color: BK.accentSoft,
        borderRadius: BorderRadius.circular(BK.r14),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.r14),
          onTap: () => _page.animateToPage(target, duration: const Duration(milliseconds: 300), curve: Curves.easeOut),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(children: [
              Container(
                width: 36,
                height: 36,
                decoration: const BoxDecoration(color: BK.card, shape: BoxShape.circle),
                child: const Icon(Icons.event_busy_rounded, size: 18, color: BK.accent),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Belum ada slot di ${active.name}',
                      style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.ink)),
                  const SizedBox(height: 2),
                  Text('$cnt slot tersedia di $name',
                      style: BKText.captionN.copyWith(color: BK.ink2)),
                ]),
              ),
              const SizedBox(width: 10),
              // Tombol aksi jelas (bukan sekadar teks) → "Ke Siang →".
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                decoration: BoxDecoration(color: BK.accent, borderRadius: BorderRadius.circular(BK.rPill)),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Text('Ke $name',
                      style: BKText.captionN.copyWith(fontWeight: FontWeight.w800, color: Colors.white)),
                  const SizedBox(width: 4),
                  const Icon(Icons.arrow_forward_rounded, size: 14, color: Colors.white),
                ]),
              ),
            ]),
          ),
        ),
      ),
    );
  }

  Widget _availLabel(List<({String name, List<PickSlot> slots})> groups) {
    final list = groups.length <= 1 ? widget.slots : groups[_active.clamp(0, groups.length - 1)].slots;
    final avail = list.where((s) => s.available).length;
    final allPast = list.every((s) => s.past);
    return Row(
      children: [
        Text(
          groups.length <= 1 ? 'SLOT MULAI' : 'SLOT MULAI · ${groups[_active.clamp(0, groups.length - 1)].name.toUpperCase()}',
          style: BKText.label,
        ),
        const Spacer(),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          decoration: BoxDecoration(color: avail > 0 ? BK.liveSoft : (allPast ? BK.card2 : BK.critSoft), borderRadius: BorderRadius.circular(BK.r20)),
          child: Text(avail > 0 ? '$avail tersedia' : (allPast ? 'sudah lewat' : 'penuh'),
              style: BKText.small.copyWith(color: avail > 0 ? BK.live : (allPast ? BK.ink3 : BK.crit))),
        ),
      ],
    );
  }

  // Segmented tab dengan indikator yang menggeser mengikuti offset PageView.
  // ClipRRect membungkus agar pill mustahil menonjol keluar bar (overflow-proof);
  // padding [pad] memberi inset, jadi tak ada dobel-offset vertikal.
  Widget _segmented(List<({String name, List<PickSlot> slots})> groups, int? startMin, int? spanEnd) {
    const innerH = 48.0, pad = 5.0;
    final n = groups.length;
    final pg = (_page.hasClients ? (_page.page ?? _active.toDouble()) : _active.toDouble()).clamp(0.0, (n - 1).toDouble());
    return ClipRRect(
      borderRadius: BorderRadius.circular(BK.r14),
      child: Container(
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.r14), border: Border.all(color: BK.line)),
        padding: const EdgeInsets.all(pad),
        child: LayoutBuilder(builder: (_, c) {
          final tabW = c.maxWidth / n; // lebar dalam (setelah padding) / jumlah tab
          return SizedBox(
            height: innerH,
            child: Stack(alignment: Alignment.center, children: [
              // Indikator pill: menutup PENUH satu sel, digeser mengikuti pg.
              Positioned(
                left: pg * tabW,
                top: 0,
                bottom: 0,
                width: tabW,
                child: Container(
                  decoration: BoxDecoration(
                    color: BK.card,
                    borderRadius: BorderRadius.circular(BK.r10),
                    boxShadow: const [BoxShadow(color: Color(0x1A0D1526), blurRadius: 6, offset: Offset(0, 1))], // design-ok: bayangan pill segmented, tinta ~10% (tak ada token shadow selembut ini)
                  ),
                ),
              ),
          Row(children: [
            for (var i = 0; i < n; i++)
              Expanded(
                child: InkWell(
                  borderRadius: BorderRadius.circular(BK.r10),
                  onTap: () => _page.animateToPage(i, duration: const Duration(milliseconds: 260), curve: Curves.easeOut),
                  child: _tabLabel(groups[i], i, startMin, spanEnd),
                ),
              ),
          ]),
            ]),
          );
        }),
      ),
    );
  }

  Widget _tabLabel(({String name, List<PickSlot> slots}) g, int i, int? startMin, int? spanEnd) {
    final avail = g.slots.where((s) => s.available).length;
    final on = i == _active;
    // Titik penanda: periode ini kena span booking tapi bukan yang aktif.
    final gMin = g.slots.map((s) => s.startMin).toList()..sort();
    final touched = startMin != null && spanEnd != null && gMin.isNotEmpty && gMin.last + _step > startMin && gMin.first < spanEnd;
    return Stack(alignment: Alignment.center, children: [
      // FittedBox: konten menyusut bila sempit (mis. "Dini hari" 2 baris di tab
      // kecil / skala font besar) → tak pernah overflow tinggi sel.
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4),
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: Column(mainAxisAlignment: MainAxisAlignment.center, mainAxisSize: MainAxisSize.min, children: [
            Text(g.name, textAlign: TextAlign.center, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, height: 1.0, color: on ? BK.accent : BK.ink3)),
            const SizedBox(height: 4),
            Text('$avail slot', style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700, height: 1.0, color: BK.ink3)),
          ]),
        ),
      ),
      if (touched && !on)
        Positioned(
          top: 8, right: 12,
          child: Container(width: 6, height: 6, decoration: const BoxDecoration(color: BK.accent, shape: BoxShape.circle)),
        ),
    ]);
  }

  Widget _grid(List<PickSlot> slots, int? startMin, int? spanEnd) {
    // A - slot LEWAT tak ikut grid: diringkas jadi satu pil di atas biar grid
    // langsung fokus ke slot yang masih bisa dipilih (dulu tenggelam di wall coret).
    // Pil hanya untuk tab yg PUNYA slot lewat; tinggi tab sudah adaptif per-halaman
    // jadi tak perlu placeholder buat alignment.
    final pastCount = slots.where((s) => s.past).length;
    final future = slots.where((s) => !s.past).toList();
    final pill = pastCount > 0 ? _pastPill(pastCount) : null;

    final grid = GridView.builder(
      padding: EdgeInsets.zero,
      physics: const NeverScrollableScrollPhysics(),
      itemCount: future.length,
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 4,
        mainAxisExtent: 42,
        crossAxisSpacing: 8,
        mainAxisSpacing: 8,
      ),
      itemBuilder: (_, i) {
        final s = future[i];
        final selected = s.label == widget.selected;
        final inSpan = startMin != null && spanEnd != null && s.startMin > startMin && s.startMin < spanEnd && s.available;
        return _SlotChip(label: s.label, available: s.available, past: false, selected: selected, inSpan: inSpan, nextDay: s.startMin >= 24 * 60, onTap: widget.onSelect == null ? null : () => widget.onSelect!(s.label));
      },
    );

    if (pill == null) return grid;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [pill, const SizedBox(height: 8), Expanded(child: grid)],
    );
  }

  // Pil ringkas menggantikan puluhan chip lewat.
  Widget _pastPill(int n) => Container(
        height: 34,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: BK.card2,
          borderRadius: BorderRadius.circular(BK.r8),
          border: Border.all(color: BK.line),
        ),
        child: Text('$n slot sebelumnya sudah lewat',
            style: BKText.small.copyWith(color: BK.ink3, fontWeight: FontWeight.w700)),
      );
}

class _SlotChip extends StatelessWidget {
  final String label;
  final bool available, past, selected, inSpan, nextDay;
  final VoidCallback? onTap;
  const _SlotChip({required this.label, required this.available, required this.past, required this.selected, required this.inSpan, this.nextDay = false, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final Color bg, fg, border;
    if (selected) {
      bg = BK.accent; fg = Colors.white; border = BK.accent;
    } else if (inSpan) {
      bg = BK.accent.withValues(alpha: 0.34); fg = BK.ink; border = BK.accent;
    } else if (past) {
      bg = BK.card2; fg = BK.ink3; border = BK.line;
    } else if (!available) {
      bg = BK.critSoft; fg = BK.crit; border = BK.critSoft;
    } else {
      // B - slot tersedia harus paling menonjol: isi accent lembut + garis accent
      // tegas (bukan bayangan samar) agar terbaca sebagai yg bisa diketuk.
      bg = BK.accentSoft; fg = BK.accent; border = BK.accent.withValues(alpha: .45);
    }
    return Material(
      color: bg,
      borderRadius: BorderRadius.circular(BK.rSm),
      child: InkWell(
        onTap: available ? onTap : null,
        borderRadius: BorderRadius.circular(BK.rSm),
        child: Container(
          alignment: Alignment.center,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BK.rSm),
            border: Border.all(color: border, width: (selected || inSpan) ? 1.5 : 1),
            boxShadow: selected ? [BoxShadow(color: BK.accent.withValues(alpha: .30), blurRadius: 8, offset: const Offset(0, 3))] : null,
          ),
          child: Text.rich(
            TextSpan(children: [
              TextSpan(text: label),
              // Penanda hari berikutnya utk slot lewat tengah malam (venue
              // overnight) - mis. "00:00⁺¹" = dini hari besok, bukan pagi tadi.
              if (nextDay)
                const TextSpan(text: ' ⁺¹', style: TextStyle(fontWeight: FontWeight.w900)),
            ]),
            style: BKText.bodySm.copyWith(
              fontWeight: FontWeight.w800,
              color: fg,
              decoration: past ? TextDecoration.lineThrough : TextDecoration.none,
              decorationColor: fg,
            ),
          ),
        ),
      ),
    );
  }
}
