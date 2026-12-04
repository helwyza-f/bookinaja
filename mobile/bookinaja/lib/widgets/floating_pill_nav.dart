import 'package:flutter/material.dart';
import '../theme.dart';
import '../ui/haptics.dart';

/// Satu destinasi navigasi.
typedef PillDest = ({IconData icon, IconData activeIcon, String label});

/// Bottom nav modern berbentuk kapsul melayang dengan tombol aksi utama di
/// tengah. Destinasi dibagi rata kiri/kanan tombol tengah. Tombol tengah
/// mode-aware (Booking baru / Order kasir) di-supply oleh shell.
class FloatingPillNav extends StatelessWidget {
  const FloatingPillNav({
    super.key,
    required this.destinations,
    required this.currentIndex,
    required this.onSelect,
    required this.centerIcon,
    required this.onCenter,
    this.centerTooltip,
    this.centerExpanded = false,
    this.axis = Axis.horizontal,
  });

  final List<PillDest> destinations;
  final int currentIndex;
  final ValueChanged<int> onSelect;
  final IconData centerIcon;
  final VoidCallback onCenter;
  final String? centerTooltip;
  // true saat menu speed-dial terbuka → tombol tengah berputar 45° (+ jadi ×).
  final bool centerExpanded;
  // Orientasi: horizontal (dock bawah) atau vertical (dock kiri/kanan) — rail
  // ramping ikon saja saat vertical.
  final Axis axis;

  @override
  Widget build(BuildContext context) {
    // Bagi destinasi rata di kiri & kanan tombol tengah.
    final half = (destinations.length / 2).ceil();
    final left = <Widget>[];
    final right = <Widget>[];
    for (var i = 0; i < destinations.length; i++) {
      final w = _NavItem(
        dest: destinations[i],
        selected: i == currentIndex,
        onTap: () {
          if (i != currentIndex) BkHaptic.selection();
          onSelect(i);
        },
      );
      (i < half ? left : right).add(w);
    }

    final center = _CenterButton(
      icon: centerIcon,
      expanded: centerExpanded,
      onTap: () {
        BkHaptic.light();
        onCenter();
      },
      tooltip: centerTooltip,
      axis: axis,
    );

    // VERTIKAL (dock kiri/kanan) — rail ramping ikon; item tinggi tetap, center
    // di tengah. Host yang memosisikan, jadi tanpa SafeArea/padding tepi.
    if (axis == Axis.vertical) {
      Widget vItem(Widget w) => SizedBox(height: 66, width: 60, child: w);
      return Container(
        width: 64,
        decoration: BoxDecoration(
          color: BK.card,
          // Rounded-rect (bukan kapsul penuh) — container tinggi dgn rPill=999
          // jadi lonjong/oval. 28 = sudut lembut tapi sisi tetap lurus.
          borderRadius: BorderRadius.circular(28),
          border: Border.all(color: BK.line),
          boxShadow: BK.elev3,
        ),
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Stack(
          children: [
            if (currentIndex >= 0 && currentIndex < destinations.length)
              AnimatedPositioned(
                duration: _slide,
                curve: Curves.easeOutCubic,
                left: 2 + (60 - _pillW) / 2,
                width: _pillW,
                top: currentIndex * 66.0 + (currentIndex >= half ? 58 : 0) + (66 - _contentH) / 2 + _iconTop,
                height: _pillH,
                child: const _ActivePill(),
              ),
            Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                ...left.map(vItem),
                Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: center),
                ...right.map(vItem),
              ],
            ),
          ],
        ),
      );
    }

    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 14),
        child: Container(
          height: 64,
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.rPill),
            border: Border.all(color: BK.line),
            boxShadow: BK.elev3,
          ),
          padding: const EdgeInsets.symmetric(horizontal: 8),
          child: LayoutBuilder(builder: (context, box) {
            // Semua item Expanded rata → lebar item = (lebar − tombol tengah 70) / n.
            const centerW = 70.0;
            final n = destinations.length;
            final itemW = n > 0 ? (box.maxWidth - centerW) / n : 0.0;
            final hasActive = currentIndex >= 0 && currentIndex < n;
            final x = hasActive ? currentIndex * itemW + (currentIndex >= half ? centerW : 0) : 0.0;
            return Stack(
              children: [
                if (hasActive)
                  AnimatedPositioned(
                    duration: _slide,
                    curve: Curves.easeOutCubic,
                    left: x + (itemW - _pillW) / 2,
                    width: _pillW,
                    top: (64 - 2 - _contentH) / 2 + _iconTop,
                    height: _pillH,
                    child: const _ActivePill(),
                  ),
                Row(
                  children: [
                    ...left.map((w) => Expanded(child: w)),
                    center,
                    ...right.map((w) => Expanded(child: w)),
                  ],
                ),
              ],
            );
          }),
        ),
      ),
    );
  }
}

const _slide = Duration(milliseconds: 280);

// Kapsul aktif hanya di belakang IKON (gaya Material 3) — label tetap di
// bawahnya tanpa latar. Kapsul selebar teks+ikon dulu kepotong/mepet karena
// tinggi bar pas-pasan & lebar label beda-beda.
const _pillW = 52.0;
const _pillH = 30.0;
// Tinggi isi item (ikon 22 + jarak 4 + label ~14) & posisi kapsul relatif atasnya.
const _contentH = 40.0;
const _iconTop = (22 - _pillH) / 2; // kapsul berpusat di ikon

/// Kapsul latar item aktif — diposisikan & dianimasikan (meluncur) oleh nav.
class _ActivePill extends StatelessWidget {
  const _ActivePill();
  @override
  Widget build(BuildContext context) => DecoratedBox(
        decoration: BoxDecoration(color: BK.accentSoft, borderRadius: BorderRadius.circular(BK.rPill)),
      );
}

class _NavItem extends StatelessWidget {
  const _NavItem({required this.dest, required this.selected, required this.onTap});
  final PillDest dest;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = selected ? BK.accent : BK.ink3;
    // Latar kapsul aktif digambar oleh FloatingPillNav (meluncur antar tab);
    // item hanya menganimasikan warna/skala ikon.
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 6),
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.rPill),
          onTap: onTap,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 220),
            curve: Curves.easeOutCubic,
            alignment: Alignment.center,
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              mainAxisSize: MainAxisSize.min,
              children: [
                AnimatedScale(
                  scale: selected ? 1.06 : 1,
                  duration: const Duration(milliseconds: 220),
                  curve: Curves.easeOutCubic,
                  child: Icon(selected ? dest.activeIcon : dest.icon, size: 22, color: color),
                ),
                const SizedBox(height: 4),
                Text(
                  dest.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 10.5, fontWeight: selected ? FontWeight.w800 : FontWeight.w600, color: color),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _CenterButton extends StatelessWidget {
  const _CenterButton({required this.icon, required this.onTap, this.tooltip, this.expanded = false, this.axis = Axis.horizontal});
  final IconData icon;
  final VoidCallback onTap;
  final String? tooltip;
  final bool expanded;
  final Axis axis;

  @override
  Widget build(BuildContext context) {
    // Vertikal: TANPA padding horizontal (rail cuma 64px lebar — padding bikin
    // tombol 50px kepepet jadi oval). Horizontal: beri jarak kiri-kanan.
    final btn = Padding(
      padding: axis == Axis.vertical ? EdgeInsets.zero : const EdgeInsets.symmetric(horizontal: 10),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.rPill),
        onTap: onTap,
        child: Container(
          width: 50,
          height: 50,
          decoration: BoxDecoration(
            gradient: const LinearGradient(
              colors: [BK.accent, BK.accentGradTop],
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
            ),
            borderRadius: BorderRadius.circular(BK.rPill),
            boxShadow: BK.elev2,
          ),
          // + berputar 45° jadi × saat menu speed-dial terbuka.
          child: AnimatedRotation(
            turns: expanded ? 0.125 : 0,
            duration: const Duration(milliseconds: 160),
            curve: Curves.easeOut,
            child: Icon(icon, color: Colors.white, size: 26),
          ),
        ),
      ),
    );
    return tooltip == null ? btn : Tooltip(message: tooltip!, child: btn);
  }
}
