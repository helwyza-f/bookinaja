import 'package:bookinaja/widgets/booking_flow_sheet.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  Future<List<bool>> open(WidgetTester tester, {required bool hasGroups, bool packageFirst = false}) async {
    final saved = <bool>[];
    await tester.pumpWidget(MaterialApp(
      home: Builder(
        builder: (context) => TextButton(
          onPressed: () => showBookingFlowSheet(
            context,
            packageFirst: packageFirst,
            hasPackageGroups: hasGroups,
            onSave: (next) async {
              saved.add(next);
              return true;
            },
          ),
          child: const Text('buka'),
        ),
      ),
    ));
    await tester.tap(find.text('buka'));
    await tester.pumpAndSettle();
    return saved;
  }

  testWidgets('tanpa paket berkategori: Paket dulu terkunci dan dijelaskan', (tester) async {
    final saved = await open(tester, hasGroups: false);
    expect(find.textContaining('perlu punya kategori dulu'), findsOneWidget);
    await tester.tap(find.text('Paket dulu'));
    await tester.pumpAndSettle();
    expect(saved, isEmpty);
    expect(find.text('Alur booking'), findsOneWidget);
  });

  testWidgets('ada paket berkategori: Paket dulu bisa dipilih', (tester) async {
    final saved = await open(tester, hasGroups: true);
    expect(find.textContaining('perlu punya kategori dulu'), findsNothing);
    await tester.tap(find.text('Paket dulu'));
    await tester.pumpAndSettle();
    expect(saved, [true]);
  });

  testWidgets('sudah Paket dulu tapi kategori habis: tetap bisa kembali ke Ruang dulu', (tester) async {
    final saved = await open(tester, hasGroups: false, packageFirst: true);
    await tester.tap(find.text('Ruang dulu'));
    await tester.pumpAndSettle();
    expect(saved, [false]);
  });
}
