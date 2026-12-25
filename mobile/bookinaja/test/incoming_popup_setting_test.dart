import 'package:bookinaja/data/feedback_settings.dart';
import 'package:bookinaja/ui/push_service.dart';
import 'package:bookinaja/ui/sound.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('pop-up pesanan masuk ikut tombolnya, dan pilihannya tersimpan', (t) async {
    SharedPreferences.setMockInitialValues({});
    final fx = BkFeedbackSettings.instance;
    await fx.load();
    await fx.setAlerts(false); // tanpa audio di tes
    await t.pumpWidget(MaterialApp(
      navigatorKey: PushService.instance.navigatorKey,
      home: const Scaffold(body: Text('Beranda')),
    ));

    await fx.setPopup(false);
    BkSoundGate.playForEvent('booking.created', entityId: 'a');
    await t.pump(const Duration(milliseconds: 400));
    expect(find.text('BOOKING MASUK'), findsNothing);

    await fx.load();
    expect(fx.popup.value, isFalse);

    await fx.setPopup(true);
    BkSoundGate.playForEvent('booking.created', entityId: 'b');
    await t.pump(const Duration(milliseconds: 400));
    expect(find.text('BOOKING MASUK'), findsOneWidget);
    await t.tap(find.text('Nanti'));
    await t.pump(const Duration(milliseconds: 400));
    await t.pump(const Duration(milliseconds: 400));
    expect(find.text('BOOKING MASUK'), findsNothing);
  });
}
