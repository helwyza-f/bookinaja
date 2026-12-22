import 'package:bookinaja/ui/slot_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

PickSlot _s(int hour, {bool available = true, bool past = false}) =>
    (label: '${hour.toString().padLeft(2, '0')}:00', startMin: hour * 60, available: available, past: past);

Widget _host(List<PickSlot> slots, {String? selected, VoidCallback? onNextDay}) => MaterialApp(
  home: Scaffold(
    body: BkSlotPicker(slots: slots, selected: selected, spanMinutes: 60, onSelect: (_) {}, onNextDay: onNextDay),
  ),
);

void main() {
  final evening = [
    _s(9, available: false, past: true),
    _s(14, available: false, past: true),
    _s(19),
  ];

  testWidgets('langsung membuka periode pertama yang ada slotnya', (t) async {
    await t.pumpWidget(_host(evening));
    expect(find.text('SLOT MULAI · MALAM'), findsOneWidget);
    expect(find.text('19:00'), findsOneWidget);
    expect(find.textContaining('Belum ada slot'), findsNothing);
  });

  testWidgets('tab yang dipilih user tidak dipindah saat slot diperbarui', (t) async {
    await t.pumpWidget(_host(evening));
    await t.tap(find.text('Pagi'));
    await t.pumpAndSettle();
    expect(find.text('SLOT MULAI · PAGI'), findsOneWidget);
    await t.pumpWidget(_host([...evening, _s(20)]));
    await t.pumpAndSettle();
    expect(find.text('SLOT MULAI · PAGI'), findsOneWidget);
  });

  testWidgets('slot terpilih menang atas periode tersedia pertama', (t) async {
    await t.pumpWidget(_host([_s(9), _s(19)], selected: '19:00'));
    expect(find.text('SLOT MULAI · MALAM'), findsOneWidget);
  });

  testWidgets('semua lewat: tombol ke besok', (t) async {
    var tapped = false;
    await t.pumpWidget(_host([_s(9, available: false, past: true)], onNextDay: () => tapped = true));
    await t.tap(find.textContaining('lihat besok'));
    expect(tapped, isTrue);
  });
}
