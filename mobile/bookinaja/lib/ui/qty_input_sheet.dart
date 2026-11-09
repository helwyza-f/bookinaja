import 'package:flutter/material.dart';
import 'responsive.dart';
import 'package:flutter/services.dart';

import '../theme.dart';
import 'adaptive_sheet.dart';

/// Sheet input jumlah — biar user bisa KETIK qty (mis. 50/100) tanpa menekan
/// tombol "+" berkali-kali. Bottom sheet di HP, dialog center di tablet.
/// Mengembalikan jumlah baru (0 = hapus baris) atau null bila dibatalkan.
Future<int?> showQtyInput(
  BuildContext context, {
  required String name,
  required int current,
  int max = 9999,
}) {
  return showAdaptiveSheet<int>(
    context: context,
    maxWidth: kCompactDialogWidth,
    isScrollControlled: true,
    builder: (_) => _QtyInputSheet(name: name, current: current, max: max),
  );
}

class _QtyInputSheet extends StatefulWidget {
  const _QtyInputSheet({
    required this.name,
    required this.current,
    required this.max,
  });

  final String name;
  final int current;
  final int max;

  @override
  State<_QtyInputSheet> createState() => _QtyInputSheetState();
}

class _QtyInputSheetState extends State<_QtyInputSheet> {
  static const _presets = [6, 12, 24, 50, 100];

  late final TextEditingController _c =
      TextEditingController(text: '${widget.current}');
  final FocusNode _focus = FocusNode();

  int get _value {
    final n = int.tryParse(_c.text.trim()) ?? 0;
    if (n < 0) return 0;
    if (n > widget.max) return widget.max;
    return n;
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _selectAll());
  }

  @override
  void dispose() {
    _c.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _selectAll() {
    _focus.requestFocus();
    _c.selection = TextSelection(baseOffset: 0, extentOffset: _c.text.length);
  }

  void _set(int v) {
    final clamped = v < 0 ? 0 : (v > widget.max ? widget.max : v);
    _c.text = '$clamped';
    _selectAll();
    setState(() {});
  }

  void _submit() => Navigator.of(context).pop(_value);

  @override
  Widget build(BuildContext context) {
    final v = _value;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 18),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: 16),
                  decoration: BoxDecoration(
                    color: BK.line,
                    borderRadius: BorderRadius.circular(BK.rPill),
                  ),
                ),
              ),
              Text('Atur jumlah', style: BKText.title),
              const SizedBox(height: 2),
              Text(
                widget.name,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: BKText.bodyMdN.copyWith(color: BK.ink3),
              ),
              const SizedBox(height: 20),
              Row(
                children: [
                  _roundBtn(Icons.remove_rounded, () => _set(v - 1)),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      child: TextField(
                        controller: _c,
                        focusNode: _focus,
                        autofocus: true,
                        textAlign: TextAlign.center,
                        keyboardType: TextInputType.number,
                        inputFormatters: [
                          FilteringTextInputFormatter.digitsOnly,
                          LengthLimitingTextInputFormatter(5),
                        ],
                        style: BKText.title.copyWith(
                          fontSize: 34,
                          fontWeight: FontWeight.w900,
                        ),
                        decoration: InputDecoration(
                          isDense: true,
                          contentPadding:
                              const EdgeInsets.symmetric(vertical: 10),
                          filled: true,
                          fillColor: BK.card2,
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(BK.r16),
                            borderSide: BorderSide.none,
                          ),
                        ),
                        onChanged: (_) => setState(() {}),
                        onSubmitted: (_) => _submit(),
                      ),
                    ),
                  ),
                  _roundBtn(Icons.add_rounded, () => _set(v + 1)),
                ],
              ),
              const SizedBox(height: 18),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: _presets.map(_presetChip).toList(),
              ),
              const SizedBox(height: 22),
              SizedBox(
                height: 52,
                child: FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: v <= 0 ? BK.crit : BK.accent,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(BK.r14),
                    ),
                  ),
                  onPressed: _submit,
                  child: Text(
                    v <= 0 ? 'Hapus item' : 'Simpan · $v',
                    style: BKText.bodyLg.copyWith(
                      color: Colors.white,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _roundBtn(IconData icon, VoidCallback onTap) => Material(
        color: BK.accentSoft,
        borderRadius: BorderRadius.circular(BK.r16),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(BK.r16),
          child: SizedBox(
            width: 54,
            height: 54,
            child: Icon(icon, color: BK.accent, size: 26),
          ),
        ),
      );

  Widget _presetChip(int p) {
    final active = _value == p;
    return Material(
      color: active ? BK.accent : BK.card2,
      borderRadius: BorderRadius.circular(BK.rPill),
      child: InkWell(
        onTap: () => _set(p),
        borderRadius: BorderRadius.circular(BK.rPill),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 9),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(BK.rPill),
            border: Border.all(color: active ? BK.accent : BK.line),
          ),
          child: Text(
            '$p',
            style: BKText.bodyStrong.copyWith(
              color: active ? Colors.white : BK.ink,
            ),
          ),
        ),
      ),
    );
  }
}
