import 'package:flutter/material.dart';
import '../theme.dart';
import '../ui/haptics.dart';

/// Satu item nav customer.
typedef CustNavDest = ({
  IconData icon,
  IconData activeIcon,
  String label,
  int badge,
});

/// Bottom nav customer berbentuk kapsul melayang - dengan **tombol aksi tengah
/// (Scan)** yang menonjol sebagai FAB, selaras FloatingPillNav sisi admin.
/// Mendukung badge (mis. Aktivitas) dan dua orientasi: horizontal (dock bawah)
/// & vertical (rail, dock kiri/kanan di tablet). FAB Scan disisipkan di tengah
/// daftar destinasi. Konten halaman menyisakan ruang `kFloatingNavReserve`.
class CustomerFloatingNav extends StatelessWidget {
  const CustomerFloatingNav({
    super.key,
    required this.destinations,
    required this.currentIndex,
    required this.onSelect,
    this.onScan,
    this.axis = Axis.horizontal,
  });

  final List<CustNavDest> destinations;
  final int currentIndex;
  final ValueChanged<int> onSelect;
  // Aksi tombol tengah (Scan meja / self-order). null = FAB tak ditampilkan.
  final VoidCallback? onScan;
  // Orientasi: horizontal (dock bawah) / vertical (dock kiri/kanan).
  final Axis axis;

  // Posisi sisip FAB = tengah daftar (2 item kiri, 2 item kanan saat 4 tab).
  int get _mid => destinations.length ~/ 2;

  @override
  Widget build(BuildContext context) {
    Widget item(int i) => _NavItem(
      dest: destinations[i],
      selected: i == currentIndex,
      onTap: () {
        if (i != currentIndex) BkHaptic.selection();
        onSelect(i);
      },
    );

    final fab = onScan == null ? null : _ScanFab(axis: axis, onTap: onScan!);

    if (axis == Axis.vertical) {
      final children = <Widget>[];
      for (var i = 0; i < destinations.length; i++) {
        if (fab != null && i == _mid) {
          children.add(
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: fab,
            ),
          );
        }
        children.add(SizedBox(height: 66, width: 60, child: item(i)));
      }
      if (fab != null && _mid == destinations.length) children.add(fab);
      return Container(
        width: 64,
        decoration: BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.circular(28),
          border: Border.all(color: BK.line),
          boxShadow: BK.elev3,
        ),
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Column(mainAxisSize: MainAxisSize.min, children: children),
      );
    }

    final row = <Widget>[];
    for (var i = 0; i < destinations.length; i++) {
      if (fab != null && i == _mid) row.add(fab);
      row.add(Expanded(child: item(i)));
    }
    if (fab != null && _mid == destinations.length) row.add(fab);

    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 14),
        child: Container(
          height: 64,
          // clipBehavior none (default) → FAB boleh menyembul ke atas pill.
          decoration: BoxDecoration(
            color: BK.card,
            borderRadius: BorderRadius.circular(BK.rPill),
            border: Border.all(color: BK.line),
            boxShadow: BK.elev3,
          ),
          padding: const EdgeInsets.symmetric(horizontal: 8),
          child: Row(children: row),
        ),
      ),
    );
  }
}

/// Tombol aksi tengah (Scan) - lingkaran accent terangkat dengan border putih
/// agar "memotong" pill; ukuran & angkat menyesuaikan orientasi.
class _ScanFab extends StatelessWidget {
  const _ScanFab({required this.axis, required this.onTap});
  final Axis axis;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    // Horizontal: terangkat ke atas menyembul dari pill. Vertical (rail): rata.
    final lift = axis == Axis.horizontal ? -14.0 : 0.0;
    return SizedBox(
      width: 60,
      child: Center(
        child: Transform.translate(
          offset: Offset(0, lift),
          child: Semantics(
            button: true,
            label: 'Scan meja',
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: () {
                BkHaptic.selection();
                onTap();
              },
              child: Container(
                width: 54,
                height: 54,
                decoration: BoxDecoration(
                  gradient: const LinearGradient(
                    colors: BK.accentGradient,
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  shape: BoxShape.circle,
                  border: Border.all(color: BK.card, width: 3),
                  boxShadow: [
                    BoxShadow(
                      color: BK.accent.withValues(alpha: 0.42),
                      blurRadius: 16,
                      offset: const Offset(0, 8),
                    ),
                  ],
                ),
                child: const Icon(
                  Icons.qr_code_scanner_rounded,
                  color: Colors.white,
                  size: 25,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({
    required this.dest,
    required this.selected,
    required this.onTap,
  });
  final CustNavDest dest;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = selected ? BK.accent : BK.ink3;
    Widget glyph = Icon(
      selected ? dest.activeIcon : dest.icon,
      size: 21,
      color: color,
    );
    if (dest.badge > 0) {
      glyph = Badge(
        label: Text(dest.badge > 9 ? '9+' : '${dest.badge}'),
        child: glyph,
      );
    }
    // Clean (selaras admin): tanpa latar oval - cukup ikon + label berwarna aktif.
    return InkWell(
      borderRadius: BorderRadius.circular(BK.rPill),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          mainAxisSize: MainAxisSize.min,
          children: [
            glyph,
            const SizedBox(height: 3),
            Text(
              dest.label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 10.5,
                fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
                color: color,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
