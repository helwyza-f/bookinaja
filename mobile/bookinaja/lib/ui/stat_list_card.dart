import 'package:flutter/material.dart';
import '../theme.dart';

/// Satu baris ringkasan angka: titik warna · label (+sub) · nilai rata kanan.
class StatRow {
  final String label;
  final String value;
  final Color? dot;
  final String? sub;
  final Color? valueColor;
  const StatRow(this.label, this.value, {this.dot, this.sub, this.valueColor});
}

/// Pengganti pola "3 kotak sejajar" yg terpotong di HP: satu kartu bergaris,
/// label kiri & angka kanan dgn ruang selebar kartu.
class StatListCard extends StatelessWidget {
  final List<StatRow> rows;
  const StatListCard(this.rows, {super.key});

  @override
  Widget build(BuildContext context) {
    return BKCard(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
      child: Column(children: [
        for (int i = 0; i < rows.length; i++) ...[
          if (i > 0) const Divider(height: 1, color: BK.line),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 11),
            child: Row(children: [
              if (rows[i].dot != null) ...[
                Container(width: 8, height: 8, decoration: BoxDecoration(color: rows[i].dot, shape: BoxShape.circle)),
                const SizedBox(width: 10),
              ],
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(rows[i].label, style: BKText.bodyMdN.copyWith(color: BK.ink)),
                  if (rows[i].sub != null) Text(rows[i].sub!, style: BKText.hintN.copyWith(color: BK.ink3)),
                ]),
              ),
              const SizedBox(width: 10),
              Text(rows[i].value, style: BKText.bodyMd.copyWith(color: rows[i].valueColor ?? BK.ink)),
            ]),
          ),
        ],
      ]),
    );
  }
}
