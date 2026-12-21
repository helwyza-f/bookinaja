import 'dart:async';

import 'package:flutter/widgets.dart';

import 'realtime_bus.dart';

/// Event yang bisa mengubah saldo Bookinaja Pay: pembayaran booking/pesanan
/// lunas (payment./booking./order.), dan push Bookinaja Pay (pencairan
/// terkirim, dll; lihat PushService._bridgeToRealtime).
bool isBpayRelevant(String type) {
  final t = type.toLowerCase();
  return t.startsWith('payment.') || t.startsWith('booking.') || t.startsWith('order.') || t.startsWith('bpay.');
}

/// Muat ulang data Bookinaja Pay otomatis: saat ada event realtime yang relevan
/// (di-debounce agar rentetan event cukup satu request) dan saat app kembali
/// ke foreground. Panggil [startBpayRefresh] di initState, [stopBpayRefresh]
/// di dispose.
mixin BpayAutoRefresh<T extends StatefulWidget> on State<T>, WidgetsBindingObserver {
  StreamSubscription? _bpaySub;
  Timer? _bpayDebounce;

  Future<void> bpayReload();

  void startBpayRefresh() {
    WidgetsBinding.instance.addObserver(this);
    _bpaySub = RealtimeBus.instance.events.listen((e) {
      if (!isBpayRelevant(e.type)) return;
      _bpayDebounce?.cancel();
      // Ledger ditulis di transaksi yang sama dengan status lunas; beri jeda
      // kecil agar event yg datang sebelum commit tidak membaca data lama.
      _bpayDebounce = Timer(const Duration(milliseconds: 1200), () {
        if (mounted) bpayReload();
      });
    });
  }

  void stopBpayRefresh() {
    WidgetsBinding.instance.removeObserver(this);
    _bpaySub?.cancel();
    _bpayDebounce?.cancel();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) bpayReload();
  }
}
