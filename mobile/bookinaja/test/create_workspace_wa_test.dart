import 'package:bookinaja/models/account.dart';
import 'package:bookinaja/repositories/customers_repository.dart';
import 'package:bookinaja/screens/create_workspace_screen.dart';
import 'package:bookinaja/state/auth_controller.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _FakeAuth extends ChangeNotifier implements AuthController {
  String? sentWa;
  bool created = false;
  int phoneLoads = 0;
  bool needsPhoneOnLoad = false;
  @override
  bool needsPhone = false;
  @override
  Future<void> loadAccountPhone() async {
    phoneLoads++;
    if (needsPhoneOnLoad) {
      needsPhone = true;
      notifyListeners();
    }
  }
  @override
  Account? get account => const Account(id: '1', name: 'Tes', email: 'tes@example.com', phone: '081234567890');
  @override
  Future<void> createWorkspace(String name,
      {String appMode = 'booking_pos', String? slug, String? businessCategory, String? referralCode, String? whatsappNumber}) async {
    created = true;
    sentWa = whatsappNumber;
  }

  @override
  dynamic noSuchMethod(Invocation i) => throw UnimplementedError('${i.memberName}');
}

class _FakeCustomers implements CustomersRepository {
  @override
  Future<bool> validatePhone(String phone) async => throw Exception('layanan cek mati');
  @override
  dynamic noSuchMethod(Invocation i) => throw UnimplementedError('${i.memberName}');
}

void main() {
  Future<_FakeAuth> open(WidgetTester t) async {
    SharedPreferences.setMockInitialValues({});
    t.view.physicalSize = const Size(360, 1100);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.reset);
    final auth = _FakeAuth();
    await t.pumpWidget(MultiProvider(providers: [
      ChangeNotifierProvider<AuthController>.value(value: auth),
      Provider<CustomersRepository>.value(value: _FakeCustomers()),
    ], child: const MaterialApp(home: CreateWorkspaceScreen())));
    await t.enterText(find.byType(TextField).first, 'Toko Uji');
    await t.pump(const Duration(seconds: 1));
    return auth;
  }

  bool nextEnabled(WidgetTester t) => t.widget<FilledButton>(find.byType(FilledButton)).onPressed != null;

  Future<void> finish(WidgetTester t) async {
    await t.tap(find.text('Lanjut'));
    await t.pumpAndSettle();
    await t.tap(find.text('Cafe & Coffee'));
    await t.pumpAndSettle();
    await t.tap(find.text('Buat & lanjut setup'));
    await t.pump();
  }

  testWidgets('wajib memilih; nomor owner disamarkan & tidak dikirim', (t) async {
    final auth = await open(t);
    expect(nextEnabled(t), isFalse);
    expect(find.textContaining('0812••••890'), findsOneWidget);
    await t.tap(find.text('Sama dengan nomor saya'));
    await t.pumpAndSettle();
    await finish(t);
    expect(auth.created, isTrue);
    expect(auth.sentWa, isNull);
  });

  testWidgets('akun tanpa nomor WA: nomor diminta dulu, bisnis tidak dibuat', (t) async {
    final auth = await open(t);
    await t.tap(find.text('Sama dengan nomor saya'));
    await t.pumpAndSettle();
    auth.needsPhoneOnLoad = true;
    await finish(t);
    await t.pumpAndSettle();
    expect(auth.created, isFalse);
    expect(find.text('No. WhatsApp pribadi kamu (owner)'), findsOneWidget);
    // Nomor terisi → kembali ke form, isian sebelumnya tetap ada.
    auth
      ..needsPhoneOnLoad = false
      ..needsPhone = false
      ..notifyListeners();
    await t.pumpAndSettle();
    expect(find.text('Apa nama usahamu?'), findsOneWidget);
    expect(find.text('Toko Uji'), findsOneWidget);
  });

  testWidgets('nomor lain dinormalisasi; cek WA gagal hanya peringatan', (t) async {
    final auth = await open(t);
    await t.tap(find.text('Pakai nomor lain'));
    await t.pumpAndSettle();
    expect(nextEnabled(t), isFalse);
    await t.enterText(find.byType(TextField).at(1), '0899-1234-567');
    await t.pump(const Duration(seconds: 1));
    expect(find.textContaining('belum terdeteksi'), findsOneWidget);
    expect(nextEnabled(t), isTrue);
    await finish(t);
    expect(auth.sentWa, '628991234567');
  });

  testWidgets('pilih nomor lain langsung fokus; Lanjut tetap di atas keyboard', (t) async {
    await open(t);
    t.view.physicalSize = const Size(360, 800);
    t.view.viewInsets = const FakeViewPadding(bottom: 320);
    await t.pumpAndSettle();
    await t.ensureVisible(find.text('Pakai nomor lain'));
    await t.pumpAndSettle();
    await t.tap(find.text('Pakai nomor lain'));
    await t.pumpAndSettle();
    expect(t.widget<TextField>(find.byType(TextField).last).focusNode?.hasFocus, isTrue);
    // Belum bisa ditekan: tetap di bawah, tak menutupi pilihan.
    expect(t.getBottomLeft(find.byType(FilledButton)).dy, greaterThan(800 - 320));
    await t.enterText(find.byType(TextField).last, '081234567891');
    await t.pumpAndSettle(const Duration(seconds: 1));
    expect(t.getBottomLeft(find.byType(FilledButton)).dy, lessThanOrEqualTo(800 - 320));
    // Peringatan utuh di atas tombol.
    expect(t.getBottomLeft(find.textContaining('belum terdeteksi')).dy,
        lessThanOrEqualTo(t.getTopLeft(find.byType(FilledButton)).dy));
  });
}
