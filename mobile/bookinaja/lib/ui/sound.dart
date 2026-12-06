import 'package:audioplayers/audioplayers.dart';
import '../data/feedback_settings.dart';

/// Event SFX - nama = file di `assets/sound/<event>.mp3`.
enum BkSoundEvent {
  success('success'),
  error('error'),
  notify('notify');

  const BkSoundEvent(this.file);
  final String file;
}

/// Pemutar SFX pendek terpusat. Gated oleh [BkFeedbackSettings.sound] (default
/// OFF) dan best-effort: bila file belum ada / gagal, diam saja (tak error).
class BkSound {
  BkSound._();

  static final AudioPlayer _player = AudioPlayer(playerId: 'bk-sfx')
    ..setReleaseMode(ReleaseMode.stop);

  static Future<void> play(BkSoundEvent event) async {
    if (!BkFeedbackSettings.instance.sound.value) return;
    try {
      await _player.stop();
      await _player.play(AssetSource('sound/${event.file}.mp3'), volume: 0.6);
    } catch (_) {
      // File belum ada / platform tak dukung → diam.
    }
  }
}
