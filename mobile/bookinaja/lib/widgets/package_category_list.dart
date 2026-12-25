import 'package:flutter/material.dart';

import '../models/admin_resource.dart';
import '../models/package_groups.dart';
import '../theme.dart';
import '../ui/bk_image.dart';

/// Paket di detail resource, dikelompokkan per kategori (foto, jumlah, harga
/// mulai). Paritas web: components/resources/package-list.tsx.
class PackageCategoryList extends StatefulWidget {
  final List<ResourceItem> items;
  final Map<String, String> images;
  final bool busy;
  final Widget Function(ResourceItem item) rowBuilder;
  final ValueChanged<String> onAdd;
  final ValueChanged<String> onPickPhoto;
  final ValueChanged<String> onRemovePhoto;
  const PackageCategoryList({
    super.key,
    required this.items,
    required this.images,
    this.busy = false,
    required this.rowBuilder,
    required this.onAdd,
    required this.onPickPhoto,
    required this.onRemovePhoto,
  });

  @override
  State<PackageCategoryList> createState() => _PackageCategoryListState();
}

class _PackageCategoryListState extends State<PackageCategoryList> {
  final _toggled = <String, bool>{};

  @override
  Widget build(BuildContext context) {
    // Paket tanpa kategori selalu paling akhir.
    final names = {for (final i in widget.items) if (i.group.isNotEmpty) i.group}.toList();
    if (widget.items.any((i) => i.group.isEmpty)) names.add('');
    return BKCard(
      padding: EdgeInsets.zero,
      child: Column(
        children: [
          for (final (index, name) in names.indexed) ...[
            if (index > 0) const Divider(height: 1, color: BK.line),
            _category(name, _toggled[name] ?? index == 0),
          ],
        ],
      ),
    );
  }

  Widget _category(String name, bool open) {
    final items = widget.items.where((i) => i.group == name).toList();
    final label = name.isEmpty ? 'Tanpa kategori' : readableName(name);
    final from = items.map((i) => i.price).reduce((a, b) => a < b ? a : b);
    final photo = widget.images[name] ?? '';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(left: 12),
          child: Row(
            children: [
              if (name.isNotEmpty) ...[_thumb(name, label, photo), const SizedBox(width: 12)],
              Expanded(
                child: Semantics(
                  button: true,
                  expanded: open,
                  child: InkWell(
                    onTap: () => setState(() => _toggled[name] = !open),
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(0, 16, 12, 16),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(label,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: BKText.bodyLg.copyWith(fontWeight: FontWeight.w800)),
                                const SizedBox(height: 2),
                                Text('${items.length} paket · mulai Rp ${rupiah(from)}', style: BKText.hintN),
                              ],
                            ),
                          ),
                          AnimatedRotation(
                            turns: open ? 0.5 : 0,
                            duration: const Duration(milliseconds: 180),
                            child: const Icon(Icons.expand_more_rounded, color: BK.ink3),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        if (open) ...[
          for (final item in items) ...[
            const Divider(height: 1, indent: 12, endIndent: 12, color: BK.line),
            Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: widget.rowBuilder(item)),
          ],
          if (name.isNotEmpty) ...[
            const Divider(height: 1, indent: 12, endIndent: 12, color: BK.line),
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 2, 4, 6),
              child: Wrap(
                children: [
                  _action('Tambah paket', BK.accent, () => widget.onAdd(name)),
                  _action(photo.isEmpty ? 'Tambah foto' : 'Ganti foto', BK.ink2,
                      widget.busy ? null : () => widget.onPickPhoto(name)),
                  if (photo.isNotEmpty)
                    _action('Hapus foto', BK.ink3, widget.busy ? null : () => widget.onRemovePhoto(name)),
                ],
              ),
            ),
          ],
        ],
      ],
    );
  }

  Widget _thumb(String name, String label, String photo) => Semantics(
        button: true,
        label: photo.isEmpty ? 'Tambah foto $label' : 'Ganti foto $label',
        child: GestureDetector(
          onTap: widget.busy ? null : () => widget.onPickPhoto(name),
          child: Container(
            width: 52,
            height: 52,
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              color: BK.card2,
              borderRadius: BorderRadius.circular(BK.rSm),
              border: Border.all(color: BK.line),
            ),
            child: BkImage(
              photo,
              width: 52,
              height: 52,
              cdnWidth: 52,
              error: const Icon(Icons.add_a_photo_outlined, color: BK.ink3, size: 19),
            ),
          ),
        ),
      );

  Widget _action(String label, Color color, VoidCallback? onTap) => TextButton(
        onPressed: onTap,
        style: TextButton.styleFrom(foregroundColor: color, padding: const EdgeInsets.symmetric(horizontal: 8)),
        child: Text(label, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
      );
}
