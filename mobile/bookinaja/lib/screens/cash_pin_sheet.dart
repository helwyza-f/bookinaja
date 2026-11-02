import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../state/cash_controller.dart';
import '../theme.dart';

/// Modal PIN laci kas dengan keypad angka sendiri (bukan keyboard device).
/// Dua fungsi pakai:
///  - [promptCashPin] : verifikasi PIN tersimpan → true bila benar, null bila batal.
///  - [inputCashPin]  : ketik PIN baru (+ konfirmasi) → string PIN, null bila batal.

const int _minPin = 4;
const int _maxPin = 6;

/// Minta PIN yang COCOK dgn setelan tersimpan (verifikasi di perangkat).
/// Return true bila benar; null bila dibatalkan.
Future<bool?> promptCashPin(
  BuildContext context, {
  String title = 'Masukkan PIN',
  String subtitle = 'Masukkan PIN laci kas untuk melanjutkan.',
}) {
  final ctrl = context.read<CashController>();
  return showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _PinSheet(
      title: title,
      subtitle: subtitle,
      onSubmit: (pin) => ctrl.verifyPin(pin), // true = cocok → tutup dgn true
    ),
  );
}

/// Ketik PIN baru + konfirmasi. Return PIN (string) bila cocok & selesai; null batal.
Future<String?> inputCashPin(
  BuildContext context, {
  String title = 'Buat PIN',
  String subtitle = 'Pakai 4–6 angka. PIN ini mengunci buka laci & setelan.',
}) {
  return showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => _PinSheet(title: title, subtitle: subtitle, setMode: true),
  );
}

class _PinSheet extends StatefulWidget {
  const _PinSheet({
    required this.title,
    required this.subtitle,
    this.onSubmit,
    this.setMode = false,
  });

  final String title;
  final String subtitle;
  final bool Function(String pin)? onSubmit; // mode verifikasi
  final bool setMode; // mode buat PIN (ketik + konfirmasi)

  @override
  State<_PinSheet> createState() => _PinSheetState();
}

class _PinSheetState extends State<_PinSheet> with SingleTickerProviderStateMixin {
  String _pin = '';
  String _firstEntry = ''; // setMode: PIN langkah pertama
  bool _confirming = false; // setMode: sedang konfirmasi
  bool _error = false;
  late final AnimationController _shake =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 360));

  @override
  void dispose() {
    _shake.dispose();
    super.dispose();
  }

  String get _effSubtitle {
    if (!widget.setMode) return widget.subtitle;
    return _confirming ? 'Ulangi PIN untuk konfirmasi.' : widget.subtitle;
  }

  void _press(String d) {
    if (_pin.length >= _maxPin) return;
    HapticFeedback.selectionClick();
    setState(() {
      _pin += d;
      _error = false;
    });
  }

  void _backspace() {
    if (_pin.isEmpty) return;
    setState(() => _pin = _pin.substring(0, _pin.length - 1));
  }

  void _wrong() {
    HapticFeedback.heavyImpact();
    setState(() {
      _error = true;
      _pin = '';
    });
    _shake.forward(from: 0);
  }

  void _submit() {
    if (_pin.length < _minPin) return;
    if (widget.setMode) {
      if (!_confirming) {
        setState(() {
          _firstEntry = _pin;
          _pin = '';
          _confirming = true;
          _error = false;
        });
        return;
      }
      if (_pin == _firstEntry) {
        Navigator.of(context).pop(_pin);
      } else {
        // konfirmasi tak cocok → ulang dari awal
        setState(() {
          _firstEntry = '';
          _confirming = false;
        });
        _wrong();
      }
      return;
    }
    // Mode verifikasi
    if (widget.onSubmit!(_pin)) {
      Navigator.of(context).pop(true);
    } else {
      _wrong();
    }
  }

  @override
  Widget build(BuildContext context) {
    final canSubmit = _pin.length >= _minPin;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Container(
        decoration: const BoxDecoration(
          color: BK.card,
          borderRadius: BorderRadius.vertical(top: Radius.circular(BK.rLg)),
        ),
        padding: const EdgeInsets.fromLTRB(20, 10, 20, 20),
        child: SafeArea(
          top: false,
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Container(
              width: 40,
              height: 4,
              margin: const EdgeInsets.only(bottom: 16),
              decoration: BoxDecoration(color: BK.line, borderRadius: BorderRadius.circular(BK.rPill)),
            ),
            Icon(Icons.lock_outline_rounded, size: 26, color: BK.accent),
            const SizedBox(height: 10),
            Text(widget.title, style: BKText.title),
            const SizedBox(height: 6),
            Text(_effSubtitle, style: BKText.bodySmN, textAlign: TextAlign.center),
            const SizedBox(height: 18),
            AnimatedBuilder(
              animation: _shake,
              builder: (_, child) {
                final dx = _error ? (1 - _shake.value) * 12 * _sinish(_shake.value) : 0.0;
                return Transform.translate(offset: Offset(dx, 0), child: child);
              },
              child: _dots(),
            ),
            if (_error) ...[
              const SizedBox(height: 10),
              Text(widget.setMode ? 'PIN tidak cocok, ulangi.' : 'PIN salah, coba lagi.',
                  style: BKText.smallN.copyWith(color: BK.crit)),
            ],
            const SizedBox(height: 20),
            _keypad(),
            const SizedBox(height: 14),
            Row(children: [
              Expanded(
                child: TextButton(
                  onPressed: () => Navigator.of(context).pop(),
                  style: TextButton.styleFrom(
                      foregroundColor: BK.ink3, minimumSize: const Size.fromHeight(48)),
                  child: const Text('Batal'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: FilledButton(
                  style: FilledButton.styleFrom(
                      backgroundColor: BK.accent, minimumSize: const Size.fromHeight(48)),
                  onPressed: canSubmit ? _submit : null,
                  child: Text(widget.setMode && !_confirming ? 'Lanjut' : 'OK',
                      style: const TextStyle(fontWeight: FontWeight.w700)),
                ),
              ),
            ]),
          ]),
        ),
      ),
    );
  }

  // Ayun kecil utk efek getar (-1..1 beberapa kali).
  double _sinish(double t) => (t * 20).remainder(2) < 1 ? 1 : -1;

  Widget _dots() {
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: List.generate(_maxPin, (i) {
        final filled = i < _pin.length;
        final active = i < _minPin || filled; // 4 wajib + hingga 6
        return Container(
          width: 13,
          height: 13,
          margin: const EdgeInsets.symmetric(horizontal: 7),
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: filled ? (_error ? BK.crit : BK.accent) : Colors.transparent,
            border: Border.all(
              color: _error ? BK.crit : (active ? BK.accent : BK.line),
              width: 1.6,
            ),
          ),
        );
      }),
    );
  }

  Widget _keypad() {
    final rows = [
      ['1', '2', '3'],
      ['4', '5', '6'],
      ['7', '8', '9'],
      ['', '0', 'back'],
    ];
    return Column(
      children: rows
          .map((r) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 5),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: r.map(_key).toList(),
                ),
              ))
          .toList(),
    );
  }

  Widget _key(String v) {
    if (v.isEmpty) return const SizedBox(width: 74, height: 56);
    final isBack = v == 'back';
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8),
      child: Material(
        color: isBack ? Colors.transparent : BK.card2,
        borderRadius: BorderRadius.circular(BK.rSm),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.rSm),
          onTap: isBack ? _backspace : () => _press(v),
          child: SizedBox(
            width: 74,
            height: 56,
            child: Center(
              child: isBack
                  ? const Icon(Icons.backspace_outlined, size: 22, color: BK.ink2)
                  : Text(v,
                      style: const TextStyle(
                          fontSize: 22, fontWeight: FontWeight.w700, color: BK.ink)),
            ),
          ),
        ),
      ),
    );
  }
}
