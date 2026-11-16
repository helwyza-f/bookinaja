package id.bookinaja.app

import android.os.Bundle
import androidx.core.view.WindowCompat
import io.flutter.embedding.android.FlutterActivity

class MainActivity : FlutterActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        // Edge-to-edge di SEMUA versi Android (Android 15+ memaksanya; versi lama
        // disamakan agar tampilan konsisten). Inset ditangani di Flutter
        // (MaterialApp.builder + SafeArea). Rekomendasi Play Console.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        super.onCreate(savedInstanceState)
    }
}
