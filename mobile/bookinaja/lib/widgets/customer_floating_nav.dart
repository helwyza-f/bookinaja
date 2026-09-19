import 'package:flutter/material.dart';
import '../theme.dart';
import '../ui/haptics.dart';

/// Satu item nav customer.
typedef CustNavDest = ({IconData icon, IconData activeIcon, String label, int badge});

/// Bottom nav customer berbentuk kapsul melayang — visual selaras dengan
/// FloatingPillNav sisi admin, tapi tanpa tombol aksi tengah dan mendukung
/// badge (mis. notifikasi di Profil). Ditaruh di Stack (Align bottomCenter);
/// konten halaman perlu menyisakan ruang `kFloatingNavReserve` di bawah.
class CustomerFloatingNav extends StatelessWidget {
  const CustomerFloatingNav({
    super.key,
    required this.destinations,
    required this.currentIndex,
    required this.onSelect,
    this.onHomeDoubleTap,
    this.axis = Axis.horizontal,
  });

  final List<CustNavDest> destinations;
  final int currentIndex;
  final ValueChanged<int> onSelect;
  // Double-tap Home (index 0) → collapse (disediakan FloatingNavHost).
  final VoidCallback? onHomeDoubleTap;
  // Orientasi: horizontal (dock bawah) / vertical (dock kiri/kanan).
  final Axis axis;

  @override
  Widget build(BuildContext context) {
    Widget item(int i) {
      final w = _NavItem(
        dest: destinations[i],
        selected: i == currentIndex,
        onTap: () {
          if (i != currentIndex) BkHaptic.selection();
          onSelect(i);
        },
      );
      return i == 0 && onHomeDoubleTap != null
          ? GestureDetector(onDoubleTap: onHomeDoubleTap, child: w)
          : w;
    }

    if (axis == Axis.vertical) {
      return Container(
        width: 64,
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(BK.rPill),
          border: Border.all(color: BK.line),
          boxShadow: BK.elev3,
        ),
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (var i = 0; i < destinations.length; i++)
              SizedBox(height: 66, width: 60, child: item(i)),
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
          child: Row(
            children: [
              for (var i = 0; i < destinations.length; i++) Expanded(child: item(i)),
            ],
          ),
        ),
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({required this.dest, required this.selected, required this.onTap});
  final CustNavDest dest;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = selected ? BK.accent : BK.ink3;
    Widget icon = Icon(selected ? dest.activeIcon : dest.icon, size: 22, color: color);
    if (dest.badge > 0) {
      icon = Badge(
        label: Text(dest.badge > 9 ? '9+' : '${dest.badge}'),
        child: icon,
      );
    }
    return InkWell(
      borderRadius: BorderRadius.circular(BK.rPill),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          mainAxisSize: MainAxisSize.min,
          children: [
            icon,
            const SizedBox(height: 2),
            Text(
              dest.label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                  fontSize: 10.5, fontWeight: selected ? FontWeight.w800 : FontWeight.w600, color: color),
            ),
          ],
        ),
      ),
    );
  }
}
