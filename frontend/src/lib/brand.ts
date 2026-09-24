// Monogram B baru (transparan). Tampil optimal di frame terang (nav root,
// fallback logo tenant); di box gelap marketing tetap terbaca (B biru).
export const BOOKINAJA_LOGO_NORMAL_SRC = "/branding/logo_b.png";

export const BOOKINAJA_LOGO_FRAMELESS_SRC =
  "/logo/logo_bookinaja_frameless.webp";

// Badan hukum (dipakai di footer + JSON-LD; juga syarat verifikasi Meta).
export const BOOKINAJA_LEGAL_NAME = "HELWIZA TEKNOLOGI NUSANTARA";

// Kontak WhatsApp untuk CTA "Jadwalkan demo" & footer.
export const BOOKINAJA_WA_NUMBER = "6282284452366";
export const BOOKINAJA_WA_DISPLAY = "+62 822-8445-2366";

// Link wa.me dengan pesan siap-kirim. Pesan bisa di-override per konteks.
export function bookinajaWaLink(
  message = "Halo Bookinaja, saya mau jadwalkan demo untuk bisnis saya.",
): string {
  return `https://wa.me/${BOOKINAJA_WA_NUMBER}?text=${encodeURIComponent(message)}`;
}
