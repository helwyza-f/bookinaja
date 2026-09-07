import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Owner bisa paste URL Google Maps polos ATAU seluruh snippet embed
 * (`<iframe src="https://www.google.com/maps/embed?...">...</iframe>`).
 * Kembalikan URL `src` yang bisa dipakai langsung sebagai `src` iframe,
 * atau string kosong kalau tidak ada yang valid.
 */
/**
 * Embed peta dari koordinat. Pakai Google Maps Embed (konsisten dgn app) bila
 * `NEXT_PUBLIC_GOOGLE_MAPS_KEY` di-set — key HARUS di-restrict ke HTTP referrer
 * `bookinaja.com/*` + Maps Embed API aktif. Bila key kosong, jatuh ke embed
 * OpenStreetMap (tanpa key) supaya peta tetap tampil.
 */
export function mapEmbedFromCoords(lat?: number | null, lng?: number | null): string {
  if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) return ""
  const key = (process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ?? "").trim()
  if (key) {
    // Mode "place" dgn q=lat,lng → menampilkan penanda di titik tsb.
    return `https://www.google.com/maps/embed/v1/place?key=${key}&q=${lat},${lng}&zoom=16`
  }
  const d = 0.004 // radius bbox kecil supaya titik terlihat dekat
  const bbox = `${lng - d},${lat - d},${lng + d},${lat + d}`
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lng}`
}

/** Tautan buka Google Maps langsung ke titik koordinat. */
export function mapExternalFromCoords(lat?: number | null, lng?: number | null): string {
  if (lat == null || lng == null || Number.isNaN(lat) || Number.isNaN(lng)) return ""
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
}

export function resolveMapEmbedSrc(value?: string | null): string {
  const raw = (value ?? "").trim()
  if (!raw) return ""

  // Bentuk snippet <iframe src="...">: ambil isi atribut src.
  if (raw.toLowerCase().includes("<iframe")) {
    const match = raw.match(/src\s*=\s*["']([^"']+)["']/i)
    return match ? match[1].trim() : ""
  }

  // Sudah berupa URL polos.
  if (/^https?:\/\//i.test(raw)) return raw

  return ""
}
