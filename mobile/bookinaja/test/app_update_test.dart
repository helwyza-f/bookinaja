import 'package:bookinaja/api/api_client.dart';
import 'package:bookinaja/ui/app_update_service.dart';
import 'package:bookinaja/ui/nav_key.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test('versi dikirim di tiap request; tanda server diteruskan walau request sukses', () async {
    String? sent;
    var signals = 0;
    var mark = true;
    final api = ApiClient(
      baseUrl: 'http://x',
      client: MockClient((req) async {
        sent = req.headers['X-App-Version'];
        return http.Response('{"ok":true}', 200, headers: mark ? {'x-app-update': 'required'} : {});
      }),
    )
      ..appVersion = 'android/1.1.1+66'
      ..onUpdateRequired = () => signals++;
    expect(await api.post('/bayar'), {'ok': true});
    expect(sent, 'android/1.1.1+66');
    expect(signals, 1);
    mark = false;
    await api.get('/menu');
    expect(signals, 1);
  });

  testWidgets('dialog wajib menunggu transaksi & halaman utama, lalu tak bisa ditutup', (t) async {
    final svc = AppUpdateService.instance;
    var busy = false;
    svc.isBusy = () => busy;
    await t.pumpWidget(MaterialApp(navigatorKey: appNavigatorKey, home: const Scaffold(body: Text('utama'))));
    final nav = appNavigatorKey.currentState!;
    nav.push(MaterialPageRoute<void>(builder: (_) => const Scaffold(body: Text('bayar'))));
    await t.pumpAndSettle();

    svc.scheduleForced(storeUrl: 'https://x', message: 'Perbarui ya');
    await t.pump(const Duration(seconds: 10));
    expect(find.text('Update Diperlukan'), findsNothing);

    busy = true; // kembali ke kasir, keranjang masih terisi
    nav.pop();
    await t.pumpAndSettle();
    await t.pump(const Duration(seconds: 10));
    expect(find.text('Update Diperlukan'), findsNothing);

    busy = false;
    await t.pump(const Duration(seconds: 4));
    await t.pumpAndSettle();
    expect(find.text('Update Diperlukan'), findsOneWidget);
    expect(find.text('Nanti'), findsNothing);

    // Tombol kembali tak menutupnya; navigasi paksa memunculkannya lagi.
    await nav.maybePop();
    await t.pumpAndSettle();
    expect(find.text('Update Diperlukan'), findsOneWidget);
    nav.popUntil((r) => r.isFirst);
    await t.pumpAndSettle();
    await t.pump(const Duration(seconds: 4));
    await t.pumpAndSettle();
    expect(find.text('Update Diperlukan'), findsOneWidget);
  });
}
