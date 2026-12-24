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
// Kalimat pembuka tiap halaman sengaja berbeda: backend WA mengenali sumber
// chat dari kalimat ini (lihat sourcePhrases di backend whatsapp/bot.go) -
// bila mengubah teksnya, sesuaikan juga daftar di sana.
export function bookinajaWaLink(
  message = "Halo Bookinaja, saya mau jadwalkan demo untuk bisnis saya.",
): string {
  return `https://wa.me/${BOOKINAJA_WA_NUMBER}?text=${encodeURIComponent(message)}`;
}

// Aplikasi Android di Google Play (package id = id.bookinaja.app).
export const BOOKINAJA_ANDROID_PACKAGE = "id.bookinaja.app";
export const BOOKINAJA_PLAY_URL = `https://play.google.com/store/apps/details?id=${BOOKINAJA_ANDROID_PACKAGE}`;

// Akun resmi yang tampil di footer dan JSON-LD (sameAs). Isi hanya dengan akun
// yang benar-benar ada; jangan tautan umum seperti "https://linkedin.com".
export const BOOKINAJA_SOCIALS = [
  {
    key: "instagram",
    label: "Instagram",
    href: "https://instagram.com/bookinajacom",
  },
  {
    key: "tiktok",
    label: "TikTok",
    href: "https://www.tiktok.com/@bookinajacom",
  },
  {
    key: "youtube",
    label: "YouTube",
    href: "https://www.youtube.com/@bookinajacom",
  },
  {
    key: "facebook",
    label: "Facebook",
    href: "https://www.facebook.com/profile.php?id=61589890246405",
  },
] as const;
