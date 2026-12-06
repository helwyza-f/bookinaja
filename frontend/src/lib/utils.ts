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
 * `NEXT_PUBLIC_GOOGLE_MAPS_KEY` di-set - key HARUS di-restrict ke HTTP referrer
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

/** Embed peta dari profil Google Bisnis tersambung (place_id) → tampil nama & rating. */
export function mapEmbedFromPlace(placeId?: string | null, name?: string | null, address?: string | null): string {
  const id = (placeId ?? "").trim()
  if (!id) return ""
  const key = (process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY ?? "").trim()
  if (key) {
    return `https://www.google.com/maps/embed/v1/place?key=${key}&q=place_id:${encodeURIComponent(id)}&zoom=16`
  }
  const q = [name, address].map((v) => (v ?? "").trim()).filter(Boolean).join(", ")
  return q ? `https://www.google.com/maps?q=${encodeURIComponent(q)}&z=16&output=embed` : ""
}

/** Tautan buka profil Google Bisnis (place_id), bukan sekadar titik pin. */
export function mapExternalFromPlace(placeId?: string | null, name?: string | null): string {
  const id = (placeId ?? "").trim()
  if (!id) return ""
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((name ?? "").trim() || "lokasi")}&query_place_id=${encodeURIComponent(id)}`
}

/** Tautan langsung ke form ulasan Google untuk place_id. */
export function googleReviewUrl(placeId?: string | null): string {
  const id = (placeId ?? "").trim()
  return id ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(id)}` : ""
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

  if (!/^https?:\/\//i.test(raw)) return ""
  // Link embed resmi → pakai apa adanya.
  if (/\/maps\/embed|output=embed/i.test(raw)) return raw

  // Link Google Maps biasa (place/dir/@lat,lng) ditolak di iframe → ubah ke
  // bentuk embed. Prioritas koordinat tujuan (!1d lng !2d lat), lalu @lat,lng,
  // lalu nama tempat.
  if (/google\.[^/]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps/i.test(raw)) {
    let q = ""
    const dest = raw.match(/!1d(-?\d+(?:\.\d+)?)!2d(-?\d+(?:\.\d+)?)/)
    const at = raw.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
    const named = raw.match(/\/maps\/(?:place|dir\/[^/]*)\/([^/@?]+)/)
    if (dest) q = `${dest[2]},${dest[1]}`
    else if (named) q = decodeURIComponent(named[1].replace(/\+/g, " "))
    else if (at) q = `${at[1]},${at[2]}`
    // Short link (maps.app.goo.gl) tak bisa diurai di klien → tanpa peta.
    if (!q) return ""
    return `https://www.google.com/maps?q=${encodeURIComponent(q)}&z=16&output=embed`
  }
  return raw

  return ""
}
