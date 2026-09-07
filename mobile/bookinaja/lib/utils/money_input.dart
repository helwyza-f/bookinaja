import 'package:flutter/services.dart';

import '../theme.dart' show rupiah;

/// Formatter ribuan untuk field uang: mengetik 53000 → tampil 53.000.
/// Dipakai bersama sheet pembayaran & sesi kas (dulu diduplikasi di keduanya).
class ThousandsInputFormatter extends TextInputFormatter {
  const ThousandsInputFormatter();

  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final digits = newValue.text.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.isEmpty) return const TextEditingValue(text: '');
    final formatted = rupiah(int.tryParse(digits) ?? 0);
    return TextEditingValue(
      text: formatted,
      selection: TextSelection.collapsed(offset: formatted.length),
    );
  }
}

/// Ambil nilai integer dari teks berformat ribuan ("53.000" → 53000).
int parseThousands(String text) => int.tryParse(text.replaceAll(RegExp(r'[^0-9]'), '')) ?? 0;
