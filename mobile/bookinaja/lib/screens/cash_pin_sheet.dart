import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../state/cash_controller.dart';
import '../theme.dart';
import '../ui/responsive.dart';

/// Modal PIN laci kas dengan keypad angka sendiri (bukan keyboard device).
/// Tanpa tombol OK: begitu digit penuh (4 atau 6) langsung diproses - kasir
/// cepat, orang lain sulit mengintip. Batal = ikon kecil di kiri tombol 0.
///  - [promptCashPin] : verifikasi PIN tersimpan → true bila benar, null bila batal.
///  - [inputCashPin]  : pilih panjang (4/6) + ketik + konfirmasi → PIN, null batal.
///
/// Tampilan: HP potrait = full-screen; tablet = dialog center.

Future<T?> _showPin<T>(BuildContext context, Widget child) {
  final tablet = context.isTabletDevice;
  return showDialog<T>(
    context: context,
    barrierDismissible: false,
    barrierColor: BK.scrimStrong,
    builder: (_) => Dialog(
      backgroundColor: BK.card,
      insetPadding: tablet ? const EdgeInsets.all(40) : EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(tablet ? BK.rLg : 0)),
      child: tablet
          ? ConstrainedBox(constraints: const BoxConstraints(maxWidth: 400), child: child)
          : SizedBox.expand(child: child),
    ),
  );
}

/// Minta PIN yang COCOK dgn setelan tersimpan (verifikasi di server).
Future<bool?> promptCashPin(
  BuildContext context, {
  String title = 'Masukkan PIN',
  String subtitle = 'Masukkan PIN laci kas untuk melanjutkan.',
}) {
  final ctrl = context.read<CashController>();
  // Sambungkan printer selagi kasir mengetik PIN (paralel, bukan sesudahnya).
  ctrl.warmUpDrawer();
  return _showPin<bool>(
    context,
    _PinView(
      title: title,
      subtitle: subtitle,
      length: ctrl.settings.pinLength,
      verify: ctrl.verifyPin,
    ),
  );
}

/// Teks keypad per aksi PIN Manajer.
String managerPinActionPrompt(String action) => switch (action) {
      'order_delete' => 'Hapus transaksi butuh PIN Manajer. Minta owner/manajer memasukkan PIN.',
      'order_cancel' => 'Batalkan pesanan butuh PIN Manajer. Minta owner/manajer memasukkan PIN.',
      'cash_out' => 'Kas keluar butuh PIN Manajer. Minta owner/manajer memasukkan PIN.',
      'payment_verify' => 'Verifikasi pembayaran butuh PIN Manajer. Minta owner/manajer memasukkan PIN.',
      'shift_adjust' => 'Koreksi hitung kas butuh PIN Manajer. Minta owner/manajer memasukkan PIN.',
      'bpay_payout' => 'Refund / tarik saldo butuh PIN Manajer. Minta owner/manajer memasukkan PIN.',
      'member_manage' => 'Ubah member / stempel butuh PIN Manajer. Minta owner/manajer memasukkan PIN.',
      'order_refund' => 'Refund pesanan butuh PIN Manajer. Minta owner/manajer memasukkan PIN.',
      _ => 'Aksi ini butuh PIN Manajer. Minta owner/manajer memasukkan PIN.',
    };

/// Keypad PIN Manajer (aksi krusial: hapus/batal transaksi). Return PIN yang
/// sudah lolos [verify] (null = benar), atau null bila batal.
Future<String?> promptManagerPin(
  BuildContext context, {
  required int length,
  required Future<String?> Function(String pin) verify,
  String subtitle = 'Aksi ini butuh PIN Manajer.',
}) {
  return _showPin<String>(
    context,
    _PinView(
      title: 'PIN Manajer',
      subtitle: subtitle,
      length: length,
      verify: verify,
      returnPin: true,
    ),
  );
}

/// Pilih panjang PIN (4/6), ketik + konfirmasi. Return PIN bila cocok; null batal.
Future<String?> inputCashPin(
  BuildContext context, {
  String title = 'Buat PIN',
  String subtitle = 'PIN ini mengunci buka laci & setelan.',
}) {
  return _showPin<String>(
    context,
    _PinView(title: title, subtitle: subtitle, setMode: true),
  );
}

enum _Phase { choose, enter, confirm }

class _PinView extends StatefulWidget {
  const _PinView({
    required this.title,
    required this.subtitle,
    this.length = 6,
    this.verify,
    this.setMode = false,
    this.returnPin = false,
  });

  final String title;
  final String subtitle;
  final int length; // mode verifikasi: panjang PIN tersimpan
  /// Mode verifikasi: null = benar, selain itu pesan error untuk ditampilkan.
  final Future<String?> Function(String pin)? verify;
  final bool setMode; // mode buat PIN (pilih panjang + ketik + konfirmasi)
  final bool returnPin; // mode verifikasi: pop PIN (String) alih-alih true

  @override
  State<_PinView> createState() => _PinViewState();
}

class _PinViewState extends State<_PinView> with SingleTickerProviderStateMixin {
  late _Phase _phase = widget.setMode ? _Phase.choose : _Phase.enter;
  int _length = 6; // dipilih di mode set; di-set dari widget.length untuk verifikasi
  String _pin = '';
  String _firstEntry = '';
  bool _error = false;
  bool _busy = false; // jeda singkat agar titik terakhir terlihat terisi
  late final AnimationController _shake =
      AnimationController(vsync: this, duration: const Duration(milliseconds: 360));

  @override
  void initState() {
    super.initState();
    if (!widget.setMode) _length = widget.length;
  }

  @override
  void dispose() {
    _shake.dispose();
    super.dispose();
  }

  String get _effSubtitle {
    if (_phase == _Phase.confirm) return 'Ulangi PIN untuk konfirmasi.';
    if (_phase == _Phase.choose) return 'Pilih panjang PIN yang dipakai kasir.';
    return widget.subtitle;
  }

  void _press(String d) {
    if (_busy || _pin.length >= _length) return;
    HapticFeedback.selectionClick();
    setState(() {
      _pin += d;
      _error = false;
    });
    if (_pin.length == _length) _submit();
  }

  void _backspace() {
    if (_busy || _pin.isEmpty) return;
    setState(() => _pin = _pin.substring(0, _pin.length - 1));
  }

  void _wrong(String? msg) {
    HapticFeedback.heavyImpact();
    setState(() {
      _error = true;
      _pin = '';
      _busy = false;
    });
    _shake.forward(from: 0);
  }

  Future<void> _submit() async {
    // Jeda singkat: titik ke-terakhir sempat terlihat terisi sebelum transisi.
    setState(() => _busy = true);
    await Future.delayed(const Duration(milliseconds: 60));
    if (!mounted) return;

    if (!widget.setMode) {
      final err = await widget.verify!(_pin);
      if (!mounted) return;
      if (err == null) {
        Navigator.of(context).pop(widget.returnPin ? _pin : true);
      } else {
        _wrong(err);
      }
      return;
    }
    // Mode set
    if (_phase == _Phase.enter) {
      setState(() {
        _firstEntry = _pin;
        _pin = '';
        _phase = _Phase.confirm;
        _busy = false;
        _error = false;
      });
      return;
    }
    if (_pin == _firstEntry) {
      Navigator.of(context).pop(_pin);
    } else {
      setState(() {
        _firstEntry = '';
        _phase = _Phase.enter;
      });
      _wrong('tak cocok');
    }
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 16, 24, 20),
        child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
          const Spacer(flex: 2),
          Icon(Icons.lock_outline_rounded, size: 30, color: BK.accent),
          const SizedBox(height: 12),
          Text(_phase == _Phase.choose ? 'Panjang PIN' : widget.title,
              style: BKText.title, textAlign: TextAlign.center),
          const SizedBox(height: 6),
          Text(_effSubtitle, style: BKText.bodySmN, textAlign: TextAlign.center),
          const SizedBox(height: 22),
          if (_phase == _Phase.choose)
            _chooser()
          else ...[
            _dots(),
            SizedBox(
              height: 22,
              child: _error
                  ? Center(
                      child: Text(
                        widget.setMode ? 'PIN tidak cocok, ulangi.' : 'PIN salah, coba lagi.',
                        style: BKText.smallN.copyWith(color: BK.crit),
                      ),
                    )
                  : null,
            ),
            const SizedBox(height: 6),
            _keypad(),
          ],
          const Spacer(flex: 3),
        ]),
      ),
    );
  }

  Widget _chooser() {
    Widget opt(int n) => Expanded(
          child: OutlinedButton(
            style: OutlinedButton.styleFrom(
              foregroundColor: BK.accent,
              side: const BorderSide(color: BK.line),
              padding: const EdgeInsets.symmetric(vertical: 18),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.rSm)),
            ),
            onPressed: () => setState(() {
              _length = n;
              _phase = _Phase.enter;
            }),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text('$n', style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w800, color: BK.ink)),
              const SizedBox(height: 2),
              const Text('angka', style: BKText.smallN),
            ]),
          ),
        );
    return Column(children: [
      Row(children: [opt(4), const SizedBox(width: 14), opt(6)]),
      const SizedBox(height: 16),
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        style: TextButton.styleFrom(foregroundColor: BK.ink3),
        child: const Text('Batal'),
      ),
    ]);
  }

  Widget _dots() {
    return AnimatedBuilder(
      animation: _shake,
      builder: (_, child) {
        final dx = _error ? (1 - _shake.value) * 12 * _sinish(_shake.value) : 0.0;
        return Transform.translate(offset: Offset(dx, 0), child: child);
      },
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: List.generate(_length, (i) {
          final filled = i < _pin.length;
          return Container(
            width: 14,
            height: 14,
            margin: const EdgeInsets.symmetric(horizontal: 8),
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: filled ? (_error ? BK.crit : BK.accent) : Colors.transparent,
              border: Border.all(color: _error ? BK.crit : BK.accent, width: 1.6),
            ),
          );
        }),
      ),
    );
  }

  Widget _keypad() {
    final rows = [
      ['1', '2', '3'],
      ['4', '5', '6'],
      ['7', '8', '9'],
      ['cancel', '0', 'back'],
    ];
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: rows
          .map((r) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(mainAxisAlignment: MainAxisAlignment.center, children: r.map(_key).toList()),
              ))
          .toList(),
    );
  }

  Widget _key(String v) {
    final isBack = v == 'back';
    final isCancel = v == 'cancel';
    final isDigit = !isBack && !isCancel;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10),
      child: Material(
        color: isDigit ? BK.card2 : Colors.transparent,
        borderRadius: BorderRadius.circular(BK.rSm),
        child: InkWell(
          borderRadius: BorderRadius.circular(BK.rSm),
          onTap: isBack
              ? _backspace
              : isCancel
                  ? () => Navigator.of(context).pop()
                  : () => _press(v),
          child: SizedBox(
            width: 78,
            height: 60,
            child: Center(
              child: isBack
                  ? const Icon(Icons.backspace_outlined, size: 23, color: BK.ink2)
                  : isCancel
                      ? const Icon(Icons.close_rounded, size: 24, color: BK.ink3)
                      : Text(v, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700, color: BK.ink)),
            ),
          ),
        ),
      ),
    );
  }

  // Ayun kecil utk efek getar (-1..1 beberapa kali).
  double _sinish(double t) => (t * 20).remainder(2) < 1 ? 1 : -1;
}
