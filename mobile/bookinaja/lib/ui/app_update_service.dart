import 'dart:async';
import 'dart:convert';
import 'dart:io' show Platform;
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import '../config.dart';
import '../theme.dart';
import 'nav_key.dart';

/// Kontrol update aplikasi (soft / force). App membandingkan build number-nya
/// dengan registry di backend (diatur platform admin), saat dinyalakan dan saat
/// balasan API menandai versi ini wajib update ([onRequiredSignal]) - jadi app
/// yang tak pernah ditutup pun ikut terjaring:
///   - build < min_build      → UPDATE WAJIB (dialog blokir, tak bisa ditutup)
///   - build < latest_build   → UPDATE TERSEDIA (dialog bisa ditutup, 1x per build)
///   - selain itu             → tidak ada dialog
class AppUpdateService {
  AppUpdateService._();
  static final AppUpdateService instance = AppUpdateService._();

  /// True saat ada transaksi yang tak boleh dipotong (dipasang di main.dart).
  bool Function()? isBusy;

  /// Batas menunggu transaksi/halaman terbuka sebelum dialog wajib tampil.
  static const _maxDefer = Duration(minutes: 30);
  static const _signalCooldown = Duration(minutes: 10);
  static const _retryDelays = [Duration(seconds: 30), Duration(minutes: 2), Duration(minutes: 10)];

  bool _checking = false;
  bool _forcedOpen = false;
  DateTime? _lastSignalCheck;
  Timer? _forcedTimer;

  /// Cek saat app dinyalakan. Gagal (mis. sinyal jelek) → diulang beberapa kali.
  Future<void> check() async {
    for (var i = 0; !await _run(allowSoft: i == 0) && i < _retryDelays.length; i++) {
      await Future<void>.delayed(_retryDelays[i]);
    }
  }

  /// Server menandai versi ini wajib update. Dipanggil di tiap balasan, jadi
  /// dibatasi. Config dibaca ulang agar tautan toko & pesan ikut terbaru.
  void onRequiredSignal() {
    if (_forcedOpen || _forcedTimer != null || _checking) return;
    final last = _lastSignalCheck;
    if (last != null && DateTime.now().difference(last) < _signalCooldown) return;
    _lastSignalCheck = DateTime.now();
    unawaited(_run(allowSoft: false).then((ok) {
      if (!ok) _lastSignalCheck = null; // gagal → boleh dicoba di balasan berikutnya
    }));
  }

  /// Jadwalkan dialog wajib: tampil saat di halaman utama & tak ada transaksi,
  /// atau setelah [_maxDefer]. Cek lokal saja, tanpa request.
  @visibleForTesting
  void scheduleForced({required String storeUrl, required String message}) {
    if (_forcedOpen || _forcedTimer != null) return;
    final since = DateTime.now();
    bool tryShow() {
      final nav = appNavigatorKey.currentState;
      if (nav == null) return false;
      var busy = nav.canPop();
      try {
        busy = busy || (isBusy?.call() ?? false);
      } catch (_) {}
      if (busy && DateTime.now().difference(since) < _maxDefer) return false;
      return _showDialog(forced: true, storeUrl: storeUrl, message: message);
    }

    if (tryShow()) return;
    _forcedTimer = Timer.periodic(const Duration(seconds: 3), (t) {
      if (!tryShow()) return;
      t.cancel();
      _forcedTimer = null;
    });
  }

  /// false = gagal membaca config (layak diulang).
  Future<bool> _run({required bool allowSoft}) async {
    if (_checking) return true;
    _checking = true;
    try {
      final info = await PackageInfo.fromPlatform();
      final curVersion = info.version.trim(); // mis. "1.0.1"
      final curBuild = int.tryParse(info.buildNumber.trim()) ?? 0;
      if (curVersion.isEmpty && curBuild <= 0) return true;

      final platform = Platform.isIOS ? 'ios' : 'android';
      final uri = Uri.parse('${AppConfig.apiBaseUrl}/public/app-version?platform=$platform');
      final res = await http.get(uri).timeout(const Duration(seconds: 8));
      if (res.statusCode != 200) return false;

      final j = jsonDecode(res.body) as Map<String, dynamic>;
      final latestV = '${j['latest_version'] ?? ''}'.trim();
      final minV = '${j['min_version'] ?? ''}'.trim();
      final latestB = (j['latest_build'] as num?)?.toInt() ?? 0;
      final minB = (j['min_build'] as num?)?.toInt() ?? 0;
      final storeUrl = '${j['store_url'] ?? ''}'.trim();
      final message = '${j['message'] ?? ''}'.trim();

      // Older = version lebih rendah; bila version sama (atau version tak
      // dikonfigurasi), build lebih rendah. Field kosong/0 = diabaikan.
      bool older(String cfgV, int cfgB) {
        if (cfgV.isNotEmpty && curVersion.isNotEmpty) {
          final vc = _cmp(curVersion, cfgV);
          if (vc != 0) return vc < 0;
        }
        if (cfgB > 0) return curBuild < cfgB;
        return false;
      }

      if ((minV.isNotEmpty || minB > 0) && older(minV, minB)) {
        scheduleForced(storeUrl: storeUrl, message: message);
        return true;
      }
      if (allowSoft && (latestV.isNotEmpty || latestB > 0) && older(latestV, latestB)) {
        final key = '$latestV/$latestB';
        final prefs = await SharedPreferences.getInstance();
        if (prefs.getString('update_soft_dismissed') == key) return true;
        _showDialog(
          forced: false,
          storeUrl: storeUrl,
          message: message,
          softKey: key,
        );
      }
      return true;
    } catch (_) {
      return false; // best-effort: jangan ganggu boot bila cek gagal
    } finally {
      _checking = false;
    }
  }

  /// Bandingkan versi "1.0.2" vs "1.0.10" numerik per segmen. -1/0/1.
  int _cmp(String a, String b) {
    final pa = a.split('.').map((s) => int.tryParse(s.trim()) ?? 0).toList();
    final pb = b.split('.').map((s) => int.tryParse(s.trim()) ?? 0).toList();
    final n = pa.length > pb.length ? pa.length : pb.length;
    for (var i = 0; i < n; i++) {
      final d = (i < pa.length ? pa[i] : 0) - (i < pb.length ? pb[i] : 0);
      if (d != 0) return d > 0 ? 1 : -1;
    }
    return 0;
  }

  Future<void> _openStore(String storeUrl) async {
    final u = Uri.tryParse(storeUrl);
    if (u == null) return;
    try {
      await launchUrl(u, mode: LaunchMode.externalApplication);
    } catch (_) {}
  }

  /// false bila UI belum siap.
  bool _showDialog({
    required bool forced,
    required String storeUrl,
    required String message,
    String? softKey,
  }) {
    final nav = appNavigatorKey.currentState;
    final ctx = nav?.overlay?.context;
    if (ctx == null) return false;
    if (forced) _forcedOpen = true;

    final body = message.isNotEmpty
        ? message
        : (forced
            ? 'Versi Anda sudah tidak didukung. Perbarui untuk melanjutkan.'
            : 'Versi baru Bookinaja tersedia.');

    final mascot = forced
        ? 'assets/mascot/force_update.webp'
        : 'assets/mascot/soft_update.webp';

    showDialog(
      context: ctx,
      barrierDismissible: !forced,
      builder: (dctx) => PopScope(
        canPop: !forced,
        child: Dialog(
          backgroundColor: BK.card,
          insetPadding: const EdgeInsets.all(28),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(BK.r20)),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 360),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(22, 22, 22, 18),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  // Maskot - soft (ceria) / force (tegas). Fallback ikon bila aset hilang.
                  Image.asset(
                    mascot,
                    height: 132,
                    fit: BoxFit.contain,
                    errorBuilder: (_, _, _) => Icon(
                      forced ? Icons.system_update : Icons.rocket_launch_outlined,
                      size: 84,
                      color: BK.accent,
                    ),
                  ),
                  const SizedBox(height: 14),
                  Text(
                    forced ? 'Update Diperlukan' : 'Update Tersedia',
                    style: BKText.h2,
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 8),
                  Text(body, style: BKText.body, textAlign: TextAlign.center),
                  const SizedBox(height: 20),
                  Row(
                    children: [
                      if (!forced) ...[
                        // "Nanti" lebar-natural (bukan Expanded) → beri ruang lebih
                        // ke tombol utama "Update Sekarang" yang labelnya panjang.
                        TextButton(
                            style: TextButton.styleFrom(
                              foregroundColor: BK.ink2,
                              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
                            ),
                            onPressed: () async {
                              final navigator = Navigator.of(dctx);
                              if (softKey != null) {
                                final prefs = await SharedPreferences.getInstance();
                                await prefs.setString('update_soft_dismissed', softKey);
                              }
                              navigator.pop();
                            },
                            child: const Text('Nanti', style: TextStyle(fontWeight: FontWeight.w700)),
                          ),
                        const SizedBox(width: 10),
                      ],
                      Expanded(
                        child: FilledButton(
                          style: FilledButton.styleFrom(
                            backgroundColor: BK.accent,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
                          ),
                          onPressed: () {
                            if (storeUrl.isNotEmpty) _openStore(storeUrl);
                            if (!forced) Navigator.of(dctx).pop();
                          },
                          child: const FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text('Update Sekarang', maxLines: 1, softWrap: false, style: TextStyle(fontWeight: FontWeight.w700)),
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    ).whenComplete(() {
      if (!forced) return;
      // Tertutup oleh navigasi lain (mis. logout) → tampilkan lagi.
      _forcedOpen = false;
      scheduleForced(storeUrl: storeUrl, message: message);
    });
    return true;
  }
}
