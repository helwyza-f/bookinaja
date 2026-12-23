import 'package:bookinaja/models/admin_resource.dart';
import 'package:bookinaja/models/package_groups.dart';
import 'package:bookinaja/widgets/package_group_view.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

typedef _P = ({String name, String group});

Widget _host(List<_P> packages, {_P? selected}) => MaterialApp(
  home: Scaffold(
    body: PackageGroupView<_P>(
      packages: packages,
      selected: selected,
      groupOf: (p) => p.group,
      nameOf: (p) => p.name,
      builder: (visible, label) => Column(children: [for (final p in visible) Text(label(p))]),
    ),
  ),
);

void main() {
  test('kurang dari dua kategori = tanpa pengelompokan', () {
    expect(packageGroupNames(['', '']), isEmpty);
    expect(packageGroupNames(['COUPLE', '', 'COUPLE']), isEmpty);
  });

  test('urutan paket dipertahankan, tanpa kategori di akhir', () {
    expect(packageGroupNames(['', 'KIDS', 'COUPLE', 'KIDS']), ['KIDS', 'COUPLE', kUngroupedLabel]);
  });

  test('awalan kategori disembunyikan hanya bila ada pemisah', () {
    expect(shortPackageName('COUPLE - ESSENTIAL (1 POSE)', 'COUPLE'), 'ESSENTIAL (1 POSE)');
    expect(shortPackageName('COUPLES NIGHT', 'COUPLE'), 'COUPLES NIGHT');
    expect(shortPackageName('PER JAM', ''), 'PER JAM');
  });

  test('metadata rusak/kosong aman', () {
    expect(packageGroupFromMetadata(null), '');
    expect(packageGroupFromMetadata({'group': 3}), '');
    expect(packageGroupFromMetadata({'group': ' couple '}), 'COUPLE');
  });

  test('form admin membaca & mengirim kategori, termasuk saat dikosongkan', () {
    final item = ResourceItem.fromJson({'id': '1', 'name': 'A', 'metadata': {'group': 'KIDS'}});
    expect(item.group, 'KIDS');
    expect((item.toInput()['metadata'] as Map)['group'], 'KIDS');
    expect((item.copyWith(group: '').toInput()['metadata'] as Map)['group'], '');
  });

  testWidgets('pindah kategori mengganti isi', (t) async {
    await t.pumpWidget(_host([
      (name: 'COUPLE - A', group: 'COUPLE'),
      (name: 'KIDS - B', group: 'KIDS'),
    ]));
    expect(find.text('A'), findsOneWidget);
    expect(find.text('B'), findsNothing);
    await t.tap(find.text('KIDS'));
    await t.pump();
    expect(find.text('A'), findsNothing);
    expect(find.text('B'), findsOneWidget);
  });

  testWidgets('tanpa kategori: semua paket, nama lengkap', (t) async {
    await t.pumpWidget(_host([(name: 'PER JAM', group: ''), (name: 'PAKET 3 JAM', group: '')]));
    expect(find.text('PER JAM'), findsOneWidget);
    expect(find.text('PAKET 3 JAM'), findsOneWidget);
    expect(find.text(kUngroupedLabel), findsNothing);
  });
}
