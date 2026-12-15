import 'package:flutter/material.dart';

import '../theme.dart';

/// Pilih kategori via chip (gaya kategori menu): opsi yang sudah ada + "+ Baru".
/// Tap chip aktif lagi = lepas (kosong). Nilai selalu UPPERCASE.
class CategoryChipPicker extends StatefulWidget {
  final String label;
  final String value;
  final List<String> options;
  final ValueChanged<String> onChanged;
  final String newHint;
  const CategoryChipPicker({
    super.key,
    this.label = 'Kategori',
    required this.value,
    required this.options,
    required this.onChanged,
    this.newHint = 'mis. RUANGAN / LAPANGAN',
  });

  @override
  State<CategoryChipPicker> createState() => _CategoryChipPickerState();
}

class _CategoryChipPickerState extends State<CategoryChipPicker> {
  final _adhoc = <String>{};

  List<String> get _opts {
    final set = <String>{
      for (final o in widget.options)
        if (o.trim().isNotEmpty) o.trim().toUpperCase(),
      ..._adhoc,
    };
    if (widget.value.trim().isNotEmpty)
      set.add(widget.value.trim().toUpperCase());
    return set.toList()..sort();
  }

  Future<void> _promptNew() async {
    final ctrl = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (dctx) => AlertDialog(
        backgroundColor: BK.card,
        title: const Text('Kategori baru', style: BKText.title),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          textCapitalization: TextCapitalization.characters,
          decoration: InputDecoration(hintText: widget.newHint),
          onSubmitted: (v) => Navigator.pop(dctx, v),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dctx),
            child: const Text('Batal'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: BK.accent),
            onPressed: () => Navigator.pop(dctx, ctrl.text),
            child: const Text('Tambah'),
          ),
        ],
      ),
    );
    final norm = (name ?? '').trim().toUpperCase();
    if (norm.isEmpty || !mounted) return;
    setState(() => _adhoc.add(norm));
    widget.onChanged(norm);
  }

  @override
  Widget build(BuildContext context) {
    final cur = widget.value.trim().toUpperCase();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          widget.label,
          style: BKText.hint.copyWith(
            fontWeight: FontWeight.w700,
            color: BK.ink2,
          ),
        ),
        const SizedBox(height: 7),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final cat in _opts) _chip(cat, cat == cur),
            GestureDetector(
              onTap: _promptNew,
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: BK.accentSoft,
                  borderRadius: BorderRadius.circular(BK.rSm),
                  border: Border.all(color: BK.accent.withValues(alpha: .4)),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.add_rounded, size: 15, color: BK.accent),
                    const SizedBox(width: 4),
                    Text(
                      'Baru',
                      style: BKText.bodySm.copyWith(
                        fontWeight: FontWeight.w700,
                        color: BK.accent,
                        letterSpacing: .3,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
        if (_opts.isEmpty) ...[
          const SizedBox(height: 6),
          Text(
            'Belum ada kategori. Ketuk + Baru untuk membuat yang pertama, atau lewati dulu.',
            style: BKText.smallN.copyWith(height: 1.3),
          ),
        ],
      ],
    );
  }

  Widget _chip(String cat, bool on) {
    return GestureDetector(
      onTap: () => widget.onChanged(on ? '' : cat),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 120),
        padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 10),
        decoration: BoxDecoration(
          color: on ? BK.accent : BK.card,
          borderRadius: BorderRadius.circular(BK.rSm),
          border: Border.all(color: on ? BK.accent : BK.line),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (on) ...[
              const Icon(Icons.check_rounded, size: 15, color: Colors.white),
              const SizedBox(width: 5),
            ],
            Text(
              cat,
              style: BKText.bodySm.copyWith(
                fontWeight: FontWeight.w700,
                color: on ? Colors.white : BK.ink2,
                letterSpacing: .3,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
