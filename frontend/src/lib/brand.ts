// Monogram B baru (transparan). Tampil optimal di frame terang (nav root,
// fallback logo tenant); di box gelap marketing tetap terbaca (B biru).
export const BOOKINAJA_LOGO_NORMAL_SRC = "/branding/logo_b.png";

export const BOOKINAJA_LOGO_FRAMELESS_SRC =
  "/logo/logo_bookinaja_frameless.webp";

// Badan hukum (dipakai di footer + JSON-LD; juga syarat verifikasi Meta).
export const BOOKINAJA_LEGAL_NAME = "HELWIZA TEKNOLOGI NUSANTARA";

// Kontak WhatsApp untuk CTA "Jadwalkan demo" & footer.
export const BOOKINAJA_WA_NUMBER = "6282164630383";
export const BOOKINAJA_WA_DISPLAY = "+62 821-6463-0383";

// Link wa.me dengan pesan siap-kirim. Pesan bisa di-override per konteks.
// `ref` = penanda halaman asal (mis. "pricing") → ditempel "[ref:pricing]" di
// akhir pesan; backend WA membacanya sebagai sumber chat & memilih sapaan bot.
export function bookinajaWaLink(
  message = "Halo Bookinaja, saya mau jadwalkan demo untuk bisnis saya.",
  ref?: string,
): string {
  const tag = waRef(ref);
  const text = tag ? `${message} [ref:${tag}]` : message;
  return `https://wa.me/${BOOKINAJA_WA_NUMBER}?text=${encodeURIComponent(text)}`;
}

// Normalisasi ref: huruf kecil, a-z0-9 - _ /, maks 60 karakter.
export function waRef(ref?: string): string {
  return (ref ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_\-/]+/g, "-")
    .replace(/^[-/]+|[-/]+$/g, "")
    .slice(0, 60);
}

// Aplikasi Android di Google Play (package id = id.bookinaja.app).
export const BOOKINAJA_ANDROID_PACKAGE = "id.bookinaja.app";
export const BOOKINAJA_PLAY_URL = `https://play.google.com/store/apps/details?id=${BOOKINAJA_ANDROID_PACKAGE}`;
