import 'package:flutter/widgets.dart';

/// Navigator key global - dipasang ke MaterialApp.navigatorKey supaya navigasi
/// bisa dipicu dari luar tree widget (tap notifikasi FCM, deep-link).
final GlobalKey<NavigatorState> appNavigatorKey = GlobalKey<NavigatorState>();
