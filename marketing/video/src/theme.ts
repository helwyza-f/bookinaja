// Palet brand Bookinaja — diambil dari frontend/src/app/globals.css
export const C = {
  bg0: "#070c18", // navy paling gelap (background)
  bg1: "#0a1628",
  bg2: "#0f1f4a",
  blue300: "#93c5fd",
  blue400: "#60a5fa",
  blue500: "#3b82f6", // primary
  blue600: "#1d4ed8",
  blue700: "#153eaf",
  white: "#f5f8ff",
  mutedWhite: "rgba(245,248,255,0.62)",
  green: "#22c55e",
} as const;

export const FONT =
  '"Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// gradient utama yang dipakai berulang
export const BLUE_GRAD = `linear-gradient(135deg, ${C.blue400} 0%, ${C.blue600} 100%)`;
export const BG_GRAD = `radial-gradient(130% 100% at 50% 0%, ${C.bg2} 0%, ${C.bg1} 45%, ${C.bg0} 100%)`;
