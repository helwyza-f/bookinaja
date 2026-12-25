import 'dart:async';
import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

import '../data/feedback_settings.dart';
import 'incoming_order_popup.dart';

/// Event SFX → file di `assets/sound/`.
enum BkSoundEvent {
  /// Pesanan/booking baru masuk - KERAS, berulang, menghentikan musik.
  orderIncoming('order_incoming.wav', alert: true),

  /// Pembayaran (QRIS/online) diterima - menghentikan musik sebentar.
  paymentReceived('payment_received.mp3', alert: true),

  /// Bukti transfer perlu dicek - menghentikan musik sebentar.
  paymentReview('payment_review.mp3', alert: true),

  /// Ding-dong sederhana: pesanan kasir dibuka / pesanan selesai.
  orderChime('order_chime.mp3'),
  /// Success screen (pop + ding) - ikut setelan pesanan (default ON), jalur chime.
  successScreen('success.mp3'),

  /// Pesanan dibatalkan (mis. oleh pelanggan) - nada turun yg jelas.
  orderCancelled('error.mp3'),

  success('success.mp3'),
  error('error.mp3'),
  orderDone('order_done.mp3'),
  scan('scan.mp3');

  const BkSoundEvent(this.file, {this.alert = false});
  final String file;

  /// Alert = selalu bunyi (tak tergantung tombol "Suara efek") dan merebut
  /// audio focus (musik lain berhenti, lanjut sendiri setelah selesai).
  final bool alert;
}

/// Pemutar suara terpusat.
///
/// - SFX biasa: pendek, bercampur dgn musik, ikut [BkFeedbackSettings.sound].
/// - Alert: player terpisah dgn audio focus eksklusif. Android: musik (Spotify,
///   YouTube, dll) dijeda lalu lanjut sendiri; iOS: sesi audio lain diinterupsi.
/// - Pesanan masuk berulang sampai [stopAlert] dipanggil (kasir menyentuh layar
///   / membuka pesanan) atau batas waktu habis.
class BkSound {
  BkSound._();

  static final AudioPlayer _sfx = AudioPlayer(playerId: 'bk-sfx')
    ..setReleaseMode(ReleaseMode.stop);

  static final AudioPlayer _alert = AudioPlayer(playerId: 'bk-alert');

  /// Ding-dong & batal: jalur volume ALARM yg sama dgn "pembayaran masuk"
  /// (kerasnya setara), tapi tanpa merebut audio focus (musik tak dijeda).
  static final AudioPlayer _chime = AudioPlayer(playerId: 'bk-chime')
    ..setReleaseMode(ReleaseMode.stop);
  static bool _chimeReady = false;
  static DateTime _lastChimeAt = DateTime.fromMillisecondsSinceEpoch(0);
  static final AudioContext _chimeContext = AudioContext(
    android: const AudioContextAndroid(
      isSpeakerphoneOn: false,
      stayAwake: false,
      contentType: AndroidContentType.sonification,
      usageType: AndroidUsageType.alarm,
      audioFocus: AndroidAudioFocus.none,
    ),
    iOS: AudioContextIOS(
      category: AVAudioSessionCategory.playback,
      options: const {AVAudioSessionOptions.mixWithOthers},
    ),
  );
  static bool _alertReady = false;
  static Timer? _alertTimeout;
  static BkSoundEvent? _lastAlert;
  static DateTime _lastAlertAt = DateTime.fromMillisecondsSinceEpoch(0);

  /// Lama maksimum pesanan masuk berdering bila tak disentuh.
  static const alertMaxDuration = Duration(seconds: 20);

  static final AudioContext _alertContext = AudioContext(
    android: const AudioContextAndroid(
      isSpeakerphoneOn: false,
      stayAwake: true,
      contentType: AndroidContentType.sonification,
      usageType: AndroidUsageType.alarm,
      // Rebut focus sementara: app musik menjeda, lalu lanjut setelah dilepas.
      audioFocus: AndroidAudioFocus.gainTransient,
    ),
    iOS: AudioContextIOS(
      // playback tanpa mixWithOthers = musik app lain berhenti; tetap bunyi
      // walau sakelar senyap aktif.
      category: AVAudioSessionCategory.playback,
      options: const {},
    ),
  );

  static Future<void> _ensureAlert() async {
    if (_alertReady) return;
    await _alert.setAudioContext(_alertContext);
    _alertReady = true;
  }

  static bool _looping = false;

  /// Flag sendiri (state player diperbarui async & bisa telat).
  static bool get isAlerting => _looping || _alert.state == PlayerState.playing;

  /// [force] (success screen): selalu bunyi tepat saat dipanggil - kring dari
  /// realtime yg baru saja jalan dihentikan & diganti (sinkron dgn animasi).
  static Future<void> play(BkSoundEvent event, {bool force = false}) async {
    if (event.alert) return alert(event);
    // Ding-dong pesanan ikut setelan "Bunyi pesanan masuk" (default ON);
    // SFX lain ikut "Suara efek".
    final order = event == BkSoundEvent.orderChime ||
        event == BkSoundEvent.orderCancelled ||
        event == BkSoundEvent.successScreen;
    final on = order
        ? BkFeedbackSettings.instance.alerts.value
        : BkFeedbackSettings.instance.sound.value;
    if (!on) return;
    try {
      if (order) {
        // Satu transaksi bisa memicu kring dari beberapa sumber (success
        // screen + realtime order.menu.created/completed) → bunyi sekali.
        final now = DateTime.now();
        if (!force && event != BkSoundEvent.successScreen && now.difference(_lastChimeAt) < const Duration(seconds: 3)) return;
        _lastChimeAt = now;
        if (!_chimeReady) {
          await _chime.setAudioContext(_chimeContext);
          _chimeReady = true;
        }
        await _chime.stop();
        await _chime.play(AssetSource('sound/${event.file}'), volume: 0.85);
        return;
      }
      await _sfx.stop();
      await _sfx.play(AssetSource('sound/${event.file}'), volume: 0.7);
    } catch (_) {
      // File tak ada / platform tak dukung → diam.
    }
  }

  /// Putar alert. [repeat] default true untuk pesanan masuk.
  static Future<void> alert(BkSoundEvent event, {bool? repeat}) async {
    if (!BkFeedbackSettings.instance.alerts.value) return;
    final loop = repeat ?? event == BkSoundEvent.orderIncoming;
    // Realtime & push bisa datang bersamaan untuk event yg sama → sekali saja.
    final now = DateTime.now();
    if (_lastAlert == event &&
        now.difference(_lastAlertAt) < const Duration(seconds: 4))
      return;
    // Jangan timpa dering pesanan masuk dgn suara yg lebih lemah.
    if (isAlerting &&
        _lastAlert == BkSoundEvent.orderIncoming &&
        event != BkSoundEvent.orderIncoming)
      return;
    _lastAlert = event;
    _lastAlertAt = now;
    try {
      await _ensureAlert();
      _alertTimeout?.cancel();
      await _alert.stop();
      await _alert.setReleaseMode(loop ? ReleaseMode.loop : ReleaseMode.stop);
      await _alert.play(AssetSource('sound/${event.file}'), volume: 0.85);
      _looping = loop;
      if (loop) _alertTimeout = Timer(alertMaxDuration, stopAlert);
    } catch (e) {
      debugPrint('BkSound.alert gagal: $e');
    }
  }

  /// Hentikan alert berulang → audio focus dilepas, musik lanjut.
  static Future<void> stopAlert() async {
    _alertTimeout?.cancel();
    _alertTimeout = null;
    _looping = false;
    try {
      await _alert.setReleaseMode(ReleaseMode.stop);
      await _alert.stop();
    } catch (_) {}
  }


  /// iOS: suara notifikasi push khusus harus ada di Library/Sounds. Salin dari
  /// aset sekali saat start (server mengirim `sound: <name>.caf`).
  static Future<void> installNotificationSounds() async {
    if (!Platform.isIOS) return;
    try {
      final lib = await getLibraryDirectory();
      final dir = Directory('${lib.path}/Sounds');
      if (!dir.existsSync()) dir.createSync(recursive: true);
      for (final n in const [
        'order_incoming',
        'payment_received',
        'payment_review',
      ]) {
        final f = File('${dir.path}/$n.caf');
        final data = await rootBundle.load('assets/sound/ios/$n.caf');
        if (f.existsSync() && f.lengthSync() == data.lengthInBytes) continue;
        await f.writeAsBytes(data.buffer.asUint8List(), flush: true);
      }
    } catch (e) {
      debugPrint('BkSound: pasang suara notifikasi gagal: $e');
    }
  }
}

/// Tipe event (realtime/push) → suara alert; null = tak perlu bunyi keras.
BkSoundEvent? alertSoundForType(String? type) {
  final t = (type ?? '').toLowerCase().trim();
  if (t.isEmpty) return null;
  // Pesanan dari pelanggan (self-order) & booking baru → dering keras.
  // Pesanan kasir (order.menu.created) cukup ding-dong (lihat orderSoundForType).
  if (t == 'order.created' || t == 'booking.created') return BkSoundEvent.orderIncoming;
  if (t.contains('awaiting_verification')) return BkSoundEvent.paymentReview;
  if (t.contains('.paid') ||
      t.contains('settlement') ||
      t.endsWith('.received') ||
      t.endsWith('.succeeded')) {
    return BkSoundEvent.paymentReceived;
  }
  return null;
}

/// Suara untuk event realtime pesanan: alert keras utk pesanan pelanggan,
/// ding-dong utk pesanan kasir dibuka & pesanan selesai.
BkSoundEvent? orderSoundForType(String? type) {
  final t = (type ?? '').toLowerCase().trim();
  if (t == 'order.menu.created' || t == 'order.completed') return BkSoundEvent.orderChime;
  if (t == 'order.cancelled') return BkSoundEvent.orderCancelled;
  return alertSoundForType(t);
}

/// Gerbang anti-dobel untuk bunyi yang dipicu event (realtime & push).
///
/// Sumber bunyi dobel yang ditangani di sini:
/// 1. Satu event dikirim ke 2 channel (tenant:orders + tenant:dashboard).
/// 2. Event yang sama datang lewat realtime DAN push (app terbuka).
/// 3. Event dari aksi HP ini sendiri (kasir buat/bayar/tutup/batal) - bunyinya
///    sudah ditangani layar lokal (success screen), jadi event-nya diam.
class BkSoundGate {
  BkSoundGate._();

  static final Map<String, DateTime> _local = {};
  static final Map<String, DateTime> _played = {};
  static final Map<String, DateTime> _incoming = {};
  static DateTime _staffMuteUntil = DateTime.fromMillisecondsSinceEpoch(0);

  /// Tandai pesanan sedang diubah dari HP ini → event-nya tak berbunyi.
  static void markLocal(String? orderId, [Duration ttl = const Duration(seconds: 30)]) {
    final id = (orderId ?? '').trim();
    if (id.isEmpty) return;
    _local[id] = DateTime.now().add(ttl);
  }

  /// Saat id pesanan belum diketahui (sedang membuat pesanan): redam bunyi
  /// staf (kring/batal) sebentar. Dering pesanan PELANGGAN tak ikut diredam.
  static void muteStaffSounds([Duration window = const Duration(seconds: 5)]) {
    _staffMuteUntil = DateTime.now().add(window);
  }

  static bool _isLocal(String id) {
    final until = _local[id];
    if (until == null) return false;
    if (DateTime.now().isAfter(until)) {
      _local.remove(id);
      return false;
    }
    return true;
  }

  /// Satu-satunya pintu bunyi dari event. [entityId] = id pesanan/booking.
  static void playForEvent(String type, {String? entityId, String? title, String? body}) {
    final sound = orderSoundForType(type);
    if (sound == null) return;
    final id = (entityId ?? '').trim();
    final now = DateTime.now();
    if (id.isNotEmpty && _isLocal(id)) return;
    // Pesanan pelanggan yg sudah berdering + dipopup: bunyi "pembayaran
    // diterima" utk pesanan yg sama tak perlu berdering lagi.
    if (sound == BkSoundEvent.paymentReceived && id.isNotEmpty) {
      final rang = _incoming[id];
      if (rang != null && now.difference(rang) < const Duration(minutes: 10)) return;
    }
    if (sound == BkSoundEvent.orderIncoming) {
      // Realtime & push utk pesanan yg sama: popup cukup sekali. Yang kedua
      // hanya melengkapi teks bila popup masih terbuka; bila sudah ditutup
      // kasir, jangan muncul lagi.
      final prior = id.isEmpty ? null : _incoming[id];
      if (id.isNotEmpty) _incoming[id] = prior ?? now;
      _incoming.removeWhere((_, t) => now.difference(t) > const Duration(minutes: 10));
      if (BkFeedbackSettings.instance.popup.value &&
          (prior == null || IncomingOrderPopup.isOpen)) {
        IncomingOrderPopup.show(type: type, entityId: id, title: title, body: body);
      }
    }
    final staffSound = sound == BkSoundEvent.orderChime || sound == BkSoundEvent.orderCancelled;
    if (staffSound && now.isBefore(_staffMuteUntil)) return;
    final key = '${id.isEmpty ? type : id}|${sound.name}';
    final last = _played[key];
    if (last != null && now.difference(last) < const Duration(seconds: 8)) return;
    _played[key] = now;
    _played.removeWhere((_, t) => now.difference(t) > const Duration(minutes: 2));
    BkSound.play(sound);
  }
}
