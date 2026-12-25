/** Kontras WCAG minimum untuk teks putih di atas warna tema. */
const MIN_CONTRAST = 4.5;

function contrastWithWhite(rgb: number[]): number {
  const [r, g, b] = rgb.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

function hslToRgb(h: number, s: number, l: number): number[] {
  const a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map((n) => {
    const k = (n + h * 12) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  });
}

/**
 * Warna tema tenant yang aman dipasangi teks putih. Warna yang sudah cukup
 * pekat dikembalikan apa adanya; yang terlalu muda dipekatkan dengan rona yang
 * sama (saturasi sedikit dinaikkan supaya tidak jadi keabu-abuan).
 */
export function readableThemeColor(hex: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return hex;
  const rgb = [0, 2, 4].map((i) => parseInt(match[1].slice(i, i + 2), 16) / 255);
  if (contrastWithWhite(rgb) >= MIN_CONTRAST) return hex;

  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : (max === r ? (g - b) / d + 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6 % 1;
  const boosted = Math.min(1, s * 1.4);

  for (let next = l; next > 0; next -= 0.01) {
    const out = hslToRgb(h, boosted, next).map((v) => Math.round(v * 255));
    if (contrastWithWhite(out.map((v) => v / 255)) >= MIN_CONTRAST)
      return `#${out.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  }
  return "#000000";
}
