import 'package:flutter/material.dart';
import '../ui/responsive.dart';

/// Menata daftar kartu: satu kolom (HP) atau dua kolom (tablet/landscape) supaya
/// lebar termanfaatkan. Tetap scrollable (kompatibel RefreshIndicator).
///
/// Kartu dibagikan selang-seling ke kolom (i % cols) - cukup untuk daftar kartu
/// yang tingginya mirip. Untuk < 2 kartu atau di HP, jatuh ke ListView biasa.
Widget responsiveCardColumns(
  BuildContext context,
  List<Widget> cards, {
  required EdgeInsets padding,
  double gap = 10,
  double columnGap = 16,
}) {
  if (!context.isTablet || cards.length < 2) {
    return ListView.separated(
      padding: padding,
      itemCount: cards.length,
      separatorBuilder: (_, _) => SizedBox(height: gap),
      itemBuilder: (_, i) => cards[i],
    );
  }

  const cols = 2;
  final columns = List.generate(cols, (_) => <Widget>[]);
  for (var i = 0; i < cards.length; i++) {
    columns[i % cols].add(cards[i]);
  }

  return SingleChildScrollView(
    padding: padding,
    physics: const AlwaysScrollableScrollPhysics(),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (var c = 0; c < cols; c++) ...[
          if (c > 0) SizedBox(width: columnGap),
          Expanded(
            child: Column(
              children: [
                for (var k = 0; k < columns[c].length; k++) ...[
                  if (k > 0) SizedBox(height: gap),
                  columns[c][k],
                ],
              ],
            ),
          ),
        ],
      ],
    ),
  );
}
