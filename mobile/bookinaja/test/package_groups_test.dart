import 'package:bookinaja/models/admin_resource.dart';
import 'package:bookinaja/models/booking_flow.dart';
import 'package:bookinaja/models/catalog.dart';
import 'package:bookinaja/models/package_groups.dart';
import 'package:bookinaja/models/package_offers.dart';
import 'package:bookinaja/models/package_twins.dart';
import 'package:bookinaja/widgets/package_category_list.dart';
import 'package:bookinaja/widgets/package_first_picker.dart';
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

  test('nama & keterangan paket dibuat enak dibaca', () {
    expect(readableName('PET & OWNER'), 'Pet & Owner');
    expect(readableName('Studio Kecil'), 'Studio Kecil');
    expect(splitPackageDetail('SIGNATURE (20 MENIT)'), (name: 'Signature', detail: '20 menit'));
  });

  test('isi paket: satu per baris, tersimpan bolak-balik', () {
    final points = parsePackagePoints('- 1 background\n\n• 5 foto diedit \n3 cetak');
    expect(points, ['1 background', '5 foto diedit', '3 cetak']);
    final item = const ResourceItem(id: '1').copyWith(points: points);
    expect(ResourceItem.fromJson({'id': '1', 'metadata': item.toInput()['metadata']}).points, points);
    expect(packagePointsFromMetadata({'points': 'rusak'}), isEmpty);
  });

  test('paket disusun per kategori lintas ruang, termurah dulu, bisa dicari', () {
    final offers = packageOffersOf(_rooms);
    expect(offers.map((o) => o.key), ['KIDS', 'COUPLE', 'STUDIO PRIORITY']);
    expect(offers.first.rooms.map((r) => r.resource.resourceId), ['b', 'a']);
    final hit = searchPackageOffers(offers, 'kids premium');
    expect(hit.single.rooms.single.packages.single.itemId, 'b1');
    expect(searchPackageOffers(offers, 'tidak ada'), isEmpty);
  });

  test('paket kembar: hanya bagian yang dipilih yang disamakan', () {
    const mine = ResourceItem(id: 'a1', name: 'KIDS - A', group: 'KIDS', price: 100, points: ['x']);
    const rooms = [
      AdminResource(id: 'b', name: 'STUDIO PREMIUM', items: [
        ResourceItem(
          id: 'b1', name: 'Kids -  A ', group: 'KIDS', price: 300, points: ['x'], isDefault: true,
          dayLock: ItemDayLock(enabled: true, days: [6]),
        ),
        ResourceItem(id: 'b2', name: 'KIDS - A', group: 'COUPLE', price: 1),
        ResourceItem(id: 'b3', name: 'KIDS - A', group: 'KIDS', itemType: kItemAddon),
      ]),
    ];
    final twin = packageTwinsOf(rooms, mine).single;
    expect((twin.roomName, twin.item.id), ('Studio Premium', 'b1'));
    expect(samePoints(twin.item, mine), isTrue);

    final saved = mine.copyWith(name: 'KIDS - B', price: 150, unitDuration: 20, points: ['x', 'y']);
    final content = twin.matched(saved, content: true, price: false);
    expect((content.id, content.name, content.price, content.points.length), ('b1', 'KIDS - B', 300, 2));
    expect((content.isDefault, content.dayLock.enabled), (true, true));
    final price = twin.matched(saved, content: false, price: true);
    expect((price.name, price.price, price.unitDuration, price.points.length), ('Kids -  A ', 150, 20, 1));

    expect(roomsWithGroup(rooms, 'KIDS').length, 1);
    expect(joinNames(['A', 'B', 'C']), 'A, B, dan C');
  });

  test('alur booking: gaya lama kembali persis, bagian lain utuh', () {
    final page = {
      'version': 1,
      'sections': [
        {'id': 'hero', 'variant': 'banner'},
        {'id': 'catalog', 'variant': 'list', 'props': {'title': 'Studio'}},
      ],
    };
    final on = withPackageFirst(page, true);
    expect(isPackageFirstPage(page), isFalse);
    expect(isPackageFirstPage(on), isTrue);
    expect((on['sections'] as List).first, {'id': 'hero', 'variant': 'banner'});
    final back = (withPackageFirst(on, false)['sections'] as List).last as Map;
    expect(back['variant'], 'list');
    expect(back['props']['title'], 'Studio');
    expect(hasCatalogSection({'sections': []}), isFalse);
  });

  testWidgets('Paket dulu: memilih paket ikut menentukan ruangnya', (t) async {
    String? group;
    (String, String)? picked;
    await t.pumpWidget(MaterialApp(
      home: Scaffold(
        body: StatefulBuilder(
          builder: (_, set) => PackageFirstPicker(
            resources: _rooms,
            group: group,
            onGroup: (g) => set(() => group = g),
            onPick: (r, p) => picked = (r.resourceId, p.itemId),
          ),
        ),
      ),
    ));
    await t.tap(find.text('COUPLE'));
    await t.pumpAndSettle();
    await t.tap(find.text('Essential'));
    expect(picked, ('a', 'a2'));
    await t.enterText(find.byType(TextField), 'priority');
    await t.pumpAndSettle();
    await t.tap(find.text('Vvip'));
    expect(picked, ('c', 'c1'));
  });

  testWidgets('kelola paket: per kategori, kategori lain bisa dibuka', (t) async {
    String? added;
    await t.pumpWidget(MaterialApp(
      home: Scaffold(
        body: SingleChildScrollView(
          child: PackageCategoryList(
            items: const [
              ResourceItem(id: '1', name: 'KIDS - A', group: 'KIDS', price: 200),
              ResourceItem(id: '2', name: 'COUPLE - B', group: 'COUPLE', price: 100),
              ResourceItem(id: '3', name: 'LEPAS', price: 50),
            ],
            images: const {},
            rowBuilder: (i) => Text(i.name),
            onAdd: (g) => added = g,
            onPickPhoto: (_) {},
            onRemovePhoto: (_) {},
          ),
        ),
      ),
    ));
    expect(find.text('KIDS - A'), findsOneWidget);
    expect(find.text('COUPLE - B'), findsNothing);
    expect(find.text('Tanpa kategori'), findsOneWidget);
    await t.tap(find.text('Couple'));
    await t.pumpAndSettle();
    expect(find.text('COUPLE - B'), findsOneWidget);
    await t.tap(find.text('Tambah paket').last);
    expect(added, 'COUPLE');
  });
}

ResourcePackage _pkg(String room, String id, String name, int price, [String group = '']) => ResourcePackage(
  resourceId: room, resourceName: room, itemId: id, name: name, price: price,
  unitDuration: 20, priceUnit: 'session', group: group,
);

final _rooms = [
  ResourceEntry(resourceId: 'a', resourceName: 'STUDIO EXCLUSIVE', category: '', status: 'available', packages: [
    _pkg('a', 'a1', 'KIDS - ESSENTIAL (1 POSE)', 300, 'KIDS'),
    _pkg('a', 'a2', 'COUPLE - ESSENTIAL (1 POSE)', 150, 'COUPLE'),
  ]),
  ResourceEntry(resourceId: 'b', resourceName: 'STUDIO PREMIUM', category: '', status: 'available', packages: [
    _pkg('b', 'b1', 'KIDS - ESSENTIAL (1 POSE)', 200, 'KIDS'),
  ]),
  ResourceEntry(resourceId: 'c', resourceName: 'STUDIO PRIORITY', category: '', status: 'available', packages: [
    _pkg('c', 'c1', 'Vvip', 900),
  ]),
];
