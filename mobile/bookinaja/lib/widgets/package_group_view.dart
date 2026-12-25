import 'package:flutter/material.dart';

import '../models/package_groups.dart';
import '../theme.dart';

/// Daftar paket per kategori: baris kategori yang bisa digeser + isi kategori
/// aktif. Tanpa kategori (atau hanya satu), [builder] menerima semua paket
/// dengan nama lengkap. Beri key per resource supaya pilihannya tidak terbawa.
class PackageGroupView<T> extends StatefulWidget {
  final List<T> packages;
  final T? selected;
  final String Function(T) groupOf;
  final String Function(T) nameOf;
  final Widget Function(List<T> visible, String Function(T) label) builder;

  const PackageGroupView({
    super.key,
    required this.packages,
    this.selected,
    required this.groupOf,
    required this.nameOf,
    required this.builder,
  });

  @override
  State<PackageGroupView<T>> createState() => _PackageGroupViewState<T>();
}

class _PackageGroupViewState<T> extends State<PackageGroupView<T>> {
  String? _picked;

  String _label(T p) {
    final g = widget.groupOf(p);
    return g.isEmpty ? kUngroupedLabel : g;
  }

  @override
  Widget build(BuildContext context) {
    final groups = packageGroupNames(widget.packages.map(widget.groupOf));
    if (groups.isEmpty) return widget.builder(widget.packages, widget.nameOf);

    final selected = widget.selected;
    final wanted = _picked ?? (selected == null ? null : _label(selected));
    final active = groups.contains(wanted) ? wanted! : groups.first;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        PackageGroupTabs(
          groups: groups,
          active: active,
          onChanged: (g) => setState(() => _picked = g),
        ),
        const SizedBox(height: 12),
        widget.builder(
          widget.packages.where((p) => _label(p) == active).toList(growable: false),
          (p) => shortPackageName(widget.nameOf(p), widget.groupOf(p)),
        ),
      ],
    );
  }
}

/// Baris kategori paket yang bisa digeser; kategori aktif selalu terlihat.
class PackageGroupTabs extends StatefulWidget {
  final List<String> groups;
  final String active;
  final ValueChanged<String> onChanged;
  const PackageGroupTabs({super.key, required this.groups, required this.active, required this.onChanged});

  @override
  State<PackageGroupTabs> createState() => _PackageGroupTabsState();
}

class _PackageGroupTabsState extends State<PackageGroupTabs> {
  static const _fade = 36.0;
  final _activeKey = GlobalKey();

  @override
  void initState() {
    super.initState();
    _reveal(Duration.zero);
  }

  @override
  void didUpdateWidget(PackageGroupTabs old) {
    super.didUpdateWidget(old);
    if (old.active != widget.active) _reveal(const Duration(milliseconds: 200));
  }

  void _reveal(Duration duration) => WidgetsBinding.instance.addPostFrameCallback((_) {
        final tab = _activeKey.currentContext?.findRenderObject();
        // Hanya menggeser barisnya, bukan halaman di luarnya.
        if (tab != null && _scroll.hasClients) {
          _scroll.position.ensureVisible(tab, alignment: 0.5, duration: duration, curve: Curves.easeOut);
        }
      });

  final _scroll = ScrollController();

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // Tepi kanan memudar: tanda barisnya masih bisa digeser.
    return ShaderMask(
      blendMode: BlendMode.dstIn,
      shaderCallback: (rect) => LinearGradient(
        colors: const [Colors.black, Colors.transparent],
        stops: [1 - (_fade / rect.width).clamp(0.0, 1.0), 1],
      ).createShader(rect),
      child: SingleChildScrollView(
        controller: _scroll,
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.only(right: _fade),
        child: Row(
          children: [
            for (final g in widget.groups) ...[
              if (g != widget.groups.first) const SizedBox(width: 8),
              _tab(g, g == widget.active),
            ],
          ],
        ),
      ),
    );
  }

  Widget _tab(String group, bool on) => Semantics(
    key: on ? _activeKey : null,
    button: true,
    selected: on,
    child: Material(
      color: on ? BK.accent : BK.card,
      borderRadius: BorderRadius.circular(BK.rPill),
      child: InkWell(
        borderRadius: BorderRadius.circular(BK.rPill),
        onTap: () => widget.onChanged(group),
        child: Container(
          height: 44,
          alignment: Alignment.center,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BK.rPill),
            border: Border.all(color: on ? BK.accent : BK.line),
          ),
          child: Text(
            group,
            style: BKText.bodySm.copyWith(
              fontWeight: FontWeight.w700,
              color: on ? Colors.white : BK.ink2,
            ),
          ),
        ),
      ),
    ),
  );
}
