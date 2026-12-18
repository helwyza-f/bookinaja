import 'dart:async';
import 'package:app_links/app_links.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../state/auth_controller.dart';
import '../app_policy.dart';
import '../config.dart';
import '../state/customer_shell_tab.dart';
import '../models/booking.dart';
import '../screens/admin_notifications_screen.dart';
import '../screens/kasir_order_detail.dart';
import '../screens/booking_detail.dart';
import '../screens/customer/customer_booking_detail_screen.dart';
import '../screens/customer/customer_notifications_screen.dart';
import '../screens/customer/customer_order_detail_screen.dart';
import '../screens/customer/tenant_profile_screen.dart';
import '../screens/customer/dinein_menu_screen.dart';
import '../screens/login_screen.dart';
import '../screens/reset_password_screen.dart';
import '../screens/referral_screen.dart';
import '../data/pending_referral.dart';
import 'nav_key.dart';
import 'app_shell.dart';
import 'toast.dart';

/// Router deep-link terpusat - SATU tempat memetakan tautan/notifikasi ke
/// layar. Sumbernya dua: (1) tautan masuk (app_links: custom scheme `bookinaja://`
/// & App/Universal Links `https://bookinaja.com/...`), (2) data payload FCM
/// (dari [PushService]). Keduanya diarahkan ke [handleUri].
///
/// Pola tautan yang dikenali:
///   - `bookinaja://order/<id>`  atau data FCM {order_id}      → detail order kasir
///   - `bookinaja://gcal?gcal=ok|cancelled|error` → kembali dari izin Google Calendar
///   - `.../verify-email?token=` (akun) / `.../admin/verify-email?token=` (owner)
///   - `.../reset-password?token=`                       → set password baru
///   - `bookinaja://r/<KODE>` / `bookinaja.com/r/<KODE>` → kode undangan (referral)
class DeepLinkService {
  DeepLinkService._();
  static final DeepLinkService instance = DeepLinkService._();

  /// Navigator global (dibagi dengan PushService) → dipasang di MaterialApp.
  GlobalKey<NavigatorState> get navigatorKey => appNavigatorKey;

  final _appLinks = AppLinks();
  StreamSubscription<Uri>? _sub;
  AuthController? _auth;
  bool _ready = false;

  void bind(AuthController auth) => _auth = auth;

  /// Mulai dengarkan tautan masuk + tangani tautan yang membuka app dari mati.
  Future<void> init() async {
    if (_ready) return;
    _ready = true;
    try {
      _sub = _appLinks.uriLinkStream.listen(handleUri, onError: (_) {});
      final initial = await _appLinks.getInitialLink();
      if (initial != null) {
        WidgetsBinding.instance.addPostFrameCallback((_) => handleUri(initial));
      }
    } catch (e) {
      debugPrint('DeepLinkService: init gagal: $e');
    }
  }

  /// Konversi data payload FCM → Uri lalu diarahkan lewat jalur yang sama.
  void handleFcmData(Map<String, dynamic> data) {
    final link = '${data['deep_link'] ?? data['link'] ?? ''}'.trim();
    if (link.isNotEmpty) {
      final uri = Uri.tryParse(link);
      if (uri != null) {
        handleUri(uri);
        return;
      }
    }
    final orderId = '${data['order_id'] ?? ''}'.trim();
    if (orderId.isNotEmpty) {
      handleUri(Uri.parse('bookinaja://order/$orderId'));
      return;
    }
    final bookingId = '${data['booking_id'] ?? ''}'.trim();
    if (bookingId.isNotEmpty) {
      handleUri(Uri.parse('bookinaja://booking/$bookingId'));
    }
  }

  void handleUri(Uri uri) {
    // App dibuka dari mati via notifikasi/tautan: sesi login belum selesai
    // dimuat → staff terbaca "bukan staff" & mendarat di beranda. Tunda sampai
    // auth siap (+ beri waktu root shell terpasang) baru arahkan.
    final auth = _auth;
    if (auth != null && auth.booting) {
      void wait() {
        if (auth.booting) return;
        auth.removeListener(wait);
        Future<void>.delayed(const Duration(milliseconds: 400), () => handleUri(uri));
      }

      auth.addListener(wait);
      return;
    }
    final nav = navigatorKey.currentState;
    if (nav == null) return;

    // Segmen non-kosong: custom scheme pakai host sbg segmen pertama.
    final segs = <String>[
      if (uri.scheme == 'bookinaja' && uri.host.isNotEmpty) uri.host,
      ...uri.pathSegments,
    ].where((s) => s.isNotEmpty).toList();
    if (segs.isEmpty) return;
    final token = uri.queryParameters['token']?.trim() ?? '';

    // App khusus bisnis: link milik pelanggan tak punya layar di app.
    // QR meja & halaman tenant → buka website; jalur customer lain → beranda.
    if (!AppPolicy.customerApp) {
      final staff = _auth?.workspace != null;
      final first = segs.first;
      if ((first == 'table' || first == 't' || first == 'tenant') && segs.length > 1) {
        final web = first == 'table'
            ? Uri.parse('https://${AppConfig.linkHost}/table/${segs[1]}')
            : Uri.parse('https://${AppConfig.linkHost}/t/${segs[1]}');
        // ignore: discarded_futures
        launchUrl(web, mode: LaunchMode.externalApplication);
        return;
      }
      if (first == 'customer' ||
          (!staff && const {'order', 'booking', 'notifications', 'home'}.contains(first))) {
        _openRoot(nav);
        return;
      }
    }

    // Tujuan generik broadcast. Route ini sengaja role-aware supaya satu
    // kontrak deep-link tidak pernah mendaratkan customer di layar staff atau
    // sebaliknya.
    if (segs.first == 'home') {
      _openRoot(nav);
      if (_auth?.workspace != null) {
        ShellNav.instance.requestTab('Home');
      } else {
        CustomerShellTab.go(CustomerShellTab.discover);
      }
      return;
    }

    // Kembali dari izin Google Calendar (callback backend → bookinaja://gcal).
    // Tutup tab browser in-app; layar Google Calendar memuat ulang status
    // sendiri saat app aktif lagi.
    if (segs.first == 'gcal') {
      // ignore: discarded_futures
      closeInAppWebView().catchError((_) {});
      final ctx = navigatorKey.currentContext;
      if (ctx != null && ctx.mounted) {
        final status = uri.queryParameters['gcal'] ?? '';
        if (status == 'ok') {
          BkToast.success(ctx, 'Google Calendar terhubung');
        } else if (status == 'cancelled') {
          BkToast.warning(ctx, 'Koneksi Google Calendar dibatalkan');
        } else {
          BkToast.error(ctx, 'Gagal menghubungkan Google Calendar',
              subtitle: uri.queryParameters['gcal_msg']);
        }
      }
      return;
    }

    // Kode undangan (referral v2). Owner yang sudah di workspace → layar Ajak
    // teman dengan kode terisi; selain itu kode disimpan & dipakai otomatis di
    // form "buat bisnis" (setelah daftar/login).
    if (segs.first == 'r' && segs.length > 1) {
      final code = PendingReferral.clean(segs[1]);
      if (code.length < 4) return;
      // ignore: discarded_futures
      PendingReferral.save(code);
      if (_auth?.workspace != null && (_auth?.isOwner ?? false)) {
        nav.push(MaterialPageRoute(builder: (_) => ReferralScreen(initialCode: code)));
      } else {
        final ctx = navigatorKey.currentContext;
        if (ctx != null && ctx.mounted) {
          BkToast.success(ctx, 'Kode undangan $code tersimpan',
              subtitle: 'Otomatis dipakai saat kamu membuat bisnis.');
        }
      }
      return;
    }

    if (segs.first == 'notifications') {
      nav.push(
        MaterialPageRoute(
          builder: (_) => _auth?.workspace != null
              ? const AdminNotificationsScreen()
              : const CustomerNotificationsScreen(),
        ),
      );
      return;
    }

    if (segs.first == 'customer' &&
        _auth?.workspace == null &&
        segs.length > 1) {
      final tab = switch (segs[1]) {
        'activity' => CustomerShellTab.bookings,
        'favorites' => CustomerShellTab.favorites,
        'profile' => CustomerShellTab.profile,
        _ => CustomerShellTab.discover,
      };
      _openRoot(nav);
      CustomerShellTab.go(tab);
      return;
    }

    if (segs.first == 'staff' && _auth?.workspace != null && segs.length > 1) {
      final labels = switch (segs[1]) {
        'bookings' => const ['Booking'],
        'operations' => const ['POS', 'Operasi', 'Pesanan'],
        'reports' => const ['Laporan'],
        'more' => const ['Lainnya'],
        _ => const ['Home'],
      };
      _openRoot(nav);
      final destination = labels.firstWhere(
        ShellNav.instance.hasTab,
        orElse: () => 'Home',
      );
      ShellNav.instance.requestTab(destination);
      return;
    }

    // Reset password owner → layar set password baru.
    if (segs.contains('reset-password') && token.isNotEmpty) {
      nav.push(
        MaterialPageRoute(builder: (_) => ResetPasswordScreen(token: token)),
      );
      return;
    }

    // Verifikasi email (akun / owner) → panggil endpoint, lalu arahkan ke login.
    if (segs.contains('verify-email') && token.isNotEmpty) {
      _verifyEmail(nav, token, owner: segs.contains('admin'));
      return;
    }

    // Pesan di Meja: QR meja `bookinaja://table/<qr_token>` → self-order dine-in.
    final ti = segs.indexOf('table');
    if (ti >= 0 && ti + 1 < segs.length) {
      nav.push(
        MaterialPageRoute(
          builder: (_) => DineInMenuScreen(qrToken: segs[ti + 1]),
        ),
      );
      return;
    }

    // Tenant landing (pintu utama B2B2C): `bookinaja://tenant/<slug>` atau
    // `.../t/<slug>`. Guest boleh browse & menyusun booking/order - auth digate
    // saat commit (Book / kirim), bukan di sini.
    final tni = segs.contains('tenant')
        ? segs.indexOf('tenant')
        : segs.indexOf('t');
    if (tni >= 0 && tni + 1 < segs.length) {
      nav.push(
        MaterialPageRoute(
          builder: (_) => TenantProfileScreen(slug: segs[tni + 1]),
        ),
      );
      return;
    }

    // Detail order - sesi staff (punya workspace) → layar kasir; sesi customer
    // → layar detail order customer. Sebelumnya selalu mendarat di layar kasir.
    final oi = segs.indexOf('order');
    if (oi >= 0 && oi + 1 < segs.length) {
      final id = segs[oi + 1];
      if (_auth?.workspace != null) {
        nav.push(
          MaterialPageRoute(
            builder: (_) => KasirOrderDetailScreen(orderId: id),
          ),
        );
      } else {
        nav.push(
          MaterialPageRoute(
            builder: (_) => CustomerOrderDetailScreen(orderId: id),
          ),
        );
      }
      return;
    }

    // Detail booking - sesi admin (punya workspace) → layar admin; selain itu
    // → layar customer. Ini memperbaiki tap notif staff yang dulu selalu
    // mendarat di layar customer.
    final bi = segs.indexOf('booking');
    if (bi >= 0 && bi + 1 < segs.length) {
      final id = segs[bi + 1];
      if (_auth?.workspace != null) {
        nav.push(
          MaterialPageRoute(
            builder: (_) => BookingDetailScreen(
              booking: Booking(
                id: id,
                code: id.length >= 8 ? id.substring(0, 8).toUpperCase() : id,
                customer: '',
                resource: '',
                time: '',
                status: BookingStatus.pending,
                total: 0,
                paid: 0,
              ),
            ),
          ),
        );
      } else {
        nav.push(
          MaterialPageRoute(
            builder: (_) => CustomerBookingDetailScreen(bookingId: id),
          ),
        );
      }
      return;
    }

    // Tidak cocok pola internal apa pun. Bila ini tautan web (http/https),
    // buka di browser eksternal - mendukung notif broadcast yg menautkan web.
    if (uri.scheme == 'http' || uri.scheme == 'https') {
      // ignore: discarded_futures
      launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  void _openRoot(NavigatorState nav) {
    nav.popUntil((route) => route.isFirst);
  }

  Future<void> _verifyEmail(
    NavigatorState nav,
    String token, {
    required bool owner,
  }) async {
    final auth = _auth;
    if (auth == null) return;
    try {
      await auth.verifyEmailToken(token, owner: owner);
      // context di-fetch fresh dari navigator global (bukan captured) → aman.
      final ctx = navigatorKey.currentContext;
      if (ctx != null && ctx.mounted) {
        // ignore: use_build_context_synchronously
        BkToast.success(ctx, 'Email terverifikasi', subtitle: 'Silakan masuk.');
      }
      nav.pushAndRemoveUntil(
        MaterialPageRoute(builder: (_) => const LoginScreen()),
        (r) => r.isFirst,
      );
    } catch (_) {
      final ctx = navigatorKey.currentContext;
      if (ctx != null && ctx.mounted) {
        // ignore: use_build_context_synchronously
        BkToast.error(
          ctx,
          'Verifikasi gagal',
          subtitle: 'Link mungkin kedaluwarsa.',
        );
      }
    }
  }

  void dispose() => _sub?.cancel();
}
