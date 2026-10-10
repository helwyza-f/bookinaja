import 'package:flutter/material.dart';
import '../theme.dart';

/// Komponen bersama untuk layar detail (Booking & Transaksi kasir) supaya satu
/// bahasa visual: hero biru bold, chip berkode-warna, section header, ringkasan
/// stat-tile, timeline per-event, dan action bar sticky.
///
/// Sebelumnya kedua layar punya hero/chip/section/timeline yang berbeda-beda;
/// kit ini menyatukannya. Screen menyediakan data, kit menyediakan tampilan.

// ── Hero ─────────────────────────────────────────────────────────────────────

/// Chip di atas hero (gradient biru): teks putih + titik status berwarna,
/// jadi status (mis. sesi vs pembayaran) tetap terbedakan tanpa mengorbankan
/// keterbacaan di latar gelap.
class DetailHeroChip {
  final String label;
  final Color dot;
  final IconData? icon;
  const DetailHeroChip(this.label, {this.dot = Colors.white, this.icon});
}

/// Tile kaca di hero untuk pasangan label→nilai (mis. Tanggal / Jam).
class DetailHeroTile {
  final IconData icon;
  final String label;
  final String value;
  const DetailHeroTile(this.icon, this.label, this.value);
}

/// Hero seragam: gradient biru brand, chip status, judul besar, subjudul,
/// tile opsional, dan [footer] opsional (mis. timer sesi / banner).
class DetailHero extends StatelessWidget {
  final List<DetailHeroChip> chips;
  final String title;
  final String? subtitle;
  final List<DetailHeroTile> tiles;
  final Widget? footer;
  const DetailHero({
    super.key,
    required this.chips,
    required this.title,
    this.subtitle,
    this.tiles = const [],
    this.footer,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: BK.heroGradient,
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(BK.rLg),
        boxShadow: const [BoxShadow(color: BK.shadowHero, blurRadius: 24, offset: Offset(0, 10))],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        if (chips.isNotEmpty)
          Wrap(spacing: 8, runSpacing: 8, children: [for (final c in chips) _chip(c)]),
        if (chips.isNotEmpty) const SizedBox(height: 12),
        Text(title,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(color: Colors.white, fontSize: 23, fontWeight: FontWeight.w900, height: 1.1, letterSpacing: -.3)),
        if (subtitle != null && subtitle!.isNotEmpty) ...[
          const SizedBox(height: 3),
          Text(subtitle!, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w500, color: Colors.white70)),
        ],
        if (tiles.isNotEmpty) ...[
          const SizedBox(height: 14),
          Row(children: [
            for (int i = 0; i < tiles.length; i++) ...[
              if (i > 0) const SizedBox(width: 8),
              Expanded(child: _tile(tiles[i])),
            ],
          ]),
        ],
        if (footer != null) ...[const SizedBox(height: 10), footer!],
      ]),
    );
  }

  Widget _chip(DetailHeroChip c) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: Colors.white.withValues(alpha: .16),
          borderRadius: BorderRadius.circular(BK.rPill),
          border: Border.all(color: Colors.white.withValues(alpha: .22)),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (c.icon != null)
            Icon(c.icon, size: 13, color: Colors.white)
          else
            Container(
              width: 7,
              height: 7,
              decoration: BoxDecoration(
                color: c.dot,
                shape: BoxShape.circle,
                boxShadow: [BoxShadow(color: c.dot.withValues(alpha: .5), blurRadius: 4, spreadRadius: 1)],
              ),
            ),
          const SizedBox(width: 6),
          Text(c.label, style: BKText.hint.copyWith(fontWeight: FontWeight.w800, color: Colors.white)),
        ]),
      );

  Widget _tile(DetailHeroTile t) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
        decoration: BoxDecoration(color: Colors.white.withValues(alpha: .15), borderRadius: BorderRadius.circular(BK.rSm)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Icon(t.icon, size: 12, color: Colors.white70),
            const SizedBox(width: 5),
            Text(t.label.toUpperCase(),
                style: const TextStyle(color: Colors.white70, fontSize: 9.5, fontWeight: FontWeight.w700, letterSpacing: 0.6)),
          ]),
          const SizedBox(height: 3),
          Text(t.value, maxLines: 1, overflow: TextOverflow.ellipsis,
              style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: Colors.white)),
        ]),
      );
}

// ── Chip berkode-warna (latar terang) ────────────────────────────────────────

/// Chip status di latar terang: warna semantik dengan tint + border.
class DetailChip extends StatelessWidget {
  final String label;
  final Color color;
  final IconData icon;
  const DetailChip({super.key, required this.label, required this.color, required this.icon});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(
        color: color.withValues(alpha: .12),
        borderRadius: BorderRadius.circular(BK.rPill),
        border: Border.all(color: color.withValues(alpha: .24)),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 14, color: color),
        const SizedBox(width: 6),
        Text(label, style: TextStyle(fontSize: 11.8, fontWeight: FontWeight.w800, color: color)),
      ]),
    );
  }
}

// ── Section header ────────────────────────────────────────────────────────────

/// Header seksi seragam: judul tebal + subjudul opsional + trailing opsional
/// (mis. badge hitung). Dipakai semua seksi di layar detail.
class DetailSectionHeader extends StatelessWidget {
  final String title;
  final String? subtitle;
  final Widget? trailing;
  const DetailSectionHeader(this.title, {super.key, this.subtitle, this.trailing});

  @override
  Widget build(BuildContext context) {
    return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w900)),
          if (subtitle != null && subtitle!.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(subtitle!, style: BKText.captionN),
          ],
        ]),
      ),
      ?trailing,
    ]);
  }
}

/// Badge hitung mungil untuk trailing [DetailSectionHeader].
class DetailCountBadge extends StatelessWidget {
  final int count;
  const DetailCountBadge(this.count, {super.key});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        decoration: BoxDecoration(color: BK.card2, borderRadius: BorderRadius.circular(BK.rPill)),
        child: Text('$count', style: BKText.small.copyWith(fontWeight: FontWeight.w800, color: BK.ink3)),
      );
}

// ── Ringkasan stat-tile ───────────────────────────────────────────────────────

class SummaryTile {
  final String label;
  final String value;
  final Color color;
  const SummaryTile(this.label, this.value, this.color);
}

/// Baris tile ringkasan ber-tint (mis. Total / Dibayar / Sisa) — glanceable &
/// konsisten di kedua layar detail.
class SummaryTiles extends StatelessWidget {
  final List<SummaryTile> tiles;
  const SummaryTiles(this.tiles, {super.key});

  @override
  Widget build(BuildContext context) {
    return Row(children: [
      for (int i = 0; i < tiles.length; i++) ...[
        if (i > 0) const SizedBox(width: 10),
        Expanded(child: _tile(tiles[i])),
      ],
    ]);
  }

  Widget _tile(SummaryTile t) => Container(
        padding: const EdgeInsets.all(11),
        decoration: BoxDecoration(
          color: t.color.withValues(alpha: .08),
          borderRadius: BorderRadius.circular(BK.r16),
          border: Border.all(color: t.color.withValues(alpha: .22)),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(t.label, maxLines: 1, overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 11.2, fontWeight: FontWeight.w800, color: BK.ink3)),
          const SizedBox(height: 4),
          // Nominal panjang (mis. "Rp150.000") di kartu sempit: mengecil biar UTUH,
          // bukan ke-truncate "Rp50....". scaleDown hanya menyusut saat perlu.
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(t.value, maxLines: 1,
                style: TextStyle(fontSize: 13.2, fontWeight: FontWeight.w900, color: t.color)),
          ),
        ]),
      );
}

// ── Timeline ──────────────────────────────────────────────────────────────────

class DetailTimelineEntry {
  final IconData icon;
  final Color color;
  final String title;
  final String? subtitle;
  final String? time; // teks jam siap-tampil (nullable → tak ditampilkan)
  const DetailTimelineEntry({required this.icon, required this.color, required this.title, this.subtitle, this.time});
}

/// Timeline per-event: badge ikon berwarna + garis penghubung, dengan opsi
/// ciutkan bila panjang. [entries] urut lama→baru (kejadian terbaru di bawah).
class DetailTimeline extends StatefulWidget {
  final List<DetailTimelineEntry> entries;
  final int collapseAfter;
  const DetailTimeline({super.key, required this.entries, this.collapseAfter = 4});

  @override
  State<DetailTimeline> createState() => _DetailTimelineState();
}

class _DetailTimelineState extends State<DetailTimeline> {
  bool _expanded = false;

  @override
  Widget build(BuildContext context) {
    final events = widget.entries;
    final collapsed = !_expanded && events.length > widget.collapseAfter;
    final shown = collapsed ? events.sublist(events.length - widget.collapseAfter) : events;
    final hidden = events.length - shown.length;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (collapsed)
        _toggle('Lihat $hidden kejadian sebelumnya', Icons.expand_more_rounded, () => setState(() => _expanded = true)),
      for (int i = 0; i < shown.length; i++) _row(shown[i], last: i == shown.length - 1),
      if (_expanded && events.length > widget.collapseAfter)
        _toggle('Sembunyikan', Icons.expand_less_rounded, () => setState(() => _expanded = false)),
    ]);
  }

  Widget _toggle(String label, IconData icon, VoidCallback onTap) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(BK.r10),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
            child: Row(children: [
              Icon(icon, size: 18, color: BK.accent),
              const SizedBox(width: 6),
              Text(label, style: BKText.bodySm.copyWith(fontWeight: FontWeight.w800, color: BK.accent)),
            ]),
          ),
        ),
      );

  Widget _row(DetailTimelineEntry e, {required bool last}) {
    return IntrinsicHeight(
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Column(children: [
          // Node bulat: isian lembut + ring berwarna agar menonjol & kebaca
          // di atas latar kartu.
          Container(
            width: 36, height: 36,
            decoration: BoxDecoration(
              color: e.color.withValues(alpha: .12),
              shape: BoxShape.circle,
              border: Border.all(color: e.color.withValues(alpha: .35), width: 1.5),
            ),
            child: Icon(e.icon, size: 18, color: e.color),
          ),
          // Garis penghubung dashed antar node.
          if (!last)
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 3),
                child: _DashedLine(color: BK.line),
              ),
            ),
        ]),
        const SizedBox(width: 14),
        Expanded(
          child: Padding(
            padding: EdgeInsets.only(bottom: last ? 0 : 18),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              // Baris judul dibuat setinggi node (36) & di-center vertikal, jadi
              // judul selalu sejajar dgn titik timeline — baik entri 1 baris
              // (tanpa subtitle) maupun yg bersubtitle, tanpa tampak "naik".
              SizedBox(
                height: 36,
                child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
                  Expanded(child: Text(e.title, style: BKText.bodyStrong.copyWith(fontWeight: FontWeight.w800))),
                  if (e.time != null) Text(e.time!, style: BKText.hintN),
                ]),
              ),
              if (e.subtitle != null && e.subtitle!.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Text(e.subtitle!, style: BKText.captionN),
                ),
            ]),
          ),
        ),
      ]),
    );
  }
}

/// Garis vertikal putus-putus (dashed) untuk konektor timeline.
class _DashedLine extends StatelessWidget {
  final Color color;
  const _DashedLine({required this.color});

  @override
  Widget build(BuildContext context) => SizedBox(
        width: 2,
        child: CustomPaint(painter: _DashedLinePainter(color), size: const Size(2, double.infinity)),
      );
}

class _DashedLinePainter extends CustomPainter {
  final Color color;
  const _DashedLinePainter(this.color);

  @override
  void paint(Canvas canvas, Size size) {
    const dash = 4.0, gap = 4.0;
    final paint = Paint()
      ..color = color
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round;
    double y = 0;
    final x = size.width / 2;
    while (y < size.height) {
      canvas.drawLine(Offset(x, y), Offset(x, (y + dash).clamp(0, size.height)), paint);
      y += dash + gap;
    }
  }

  @override
  bool shouldRepaint(_DashedLinePainter old) => old.color != color;
}

// ── Sticky action bar ─────────────────────────────────────────────────────────

/// Bar aksi menetap di bawah (untuk CTA utama yang harus selalu terjangkau).
class StickyActionBar extends StatelessWidget {
  final List<Widget> children;
  const StickyActionBar({super.key, required this.children});

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
        decoration: const BoxDecoration(color: BK.bg, border: Border(top: BorderSide(color: BK.line))),
        child: Row(children: children),
      ),
    );
  }
}
