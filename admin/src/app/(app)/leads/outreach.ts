import type { Lead } from "@/lib/wa-crm";

const TEMPLATE_KEY = "leads_outreach_template";

export const DEFAULT_OUTREACH_TEMPLATE =
  "Halo {nama} 👋 Saya dari Bookinaja. Kami bantu bisnis {usaha} kelola booking, kasir & pembayaran dalam satu aplikasi - rapi tanpa ribet. Boleh saya kirim info singkatnya?";

// getOutreachTemplate membaca template pesan dari localStorage (fallback default).
export function getOutreachTemplate(): string {
  if (typeof window === "undefined") return DEFAULT_OUTREACH_TEMPLATE;
  try {
    return localStorage.getItem(TEMPLATE_KEY) || DEFAULT_OUTREACH_TEMPLATE;
  } catch {
    return DEFAULT_OUTREACH_TEMPLATE;
  }
}

export function setOutreachTemplate(v: string) {
  try {
    localStorage.setItem(TEMPLATE_KEY, v.trim() || DEFAULT_OUTREACH_TEMPLATE);
  } catch {
    /* abaikan: mode privat / storage diblokir */
  }
}

// fillTemplate mengisi placeholder dengan data lead (fallback wajar bila kosong).
export function fillTemplate(tpl: string, lead: Lead): string {
  // Kategori disisipkan sbg kata benda di dalam kalimat ("bisnis {usaha}"),
  // jadi di-lowercase agar natural ("bisnis badminton", bukan "bisnis Badminton").
  // Fallback "Anda" → "bisnis Anda" saat kategori tak diketahui.
  const rawCat = lead.business_category?.trim();
  const usaha = rawCat ? rawCat.toLowerCase() : "Anda";
  return tpl
    .replace(/\{nama\}/gi, lead.name?.trim() || "Kak")
    .replace(/\{usaha\}/gi, usaha)
    .replace(/\{kategori\}/gi, usaha)
    .replace(/\{kota\}/gi, lead.city?.trim() || "")
    .replace(/\{area\}/gi, lead.area?.trim() || "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// waPhone mengembalikan nomor untuk wa.me (digit saja, prefiks 62).
export function waPhone(lead: Lead): string {
  const raw = (lead.phone_norm || lead.phone || "").replace(/\D/g, "");
  if (!raw) return "";
  if (raw.startsWith("0")) return "62" + raw.slice(1);
  if (raw.startsWith("620")) return "62" + raw.slice(3);
  return raw;
}

// waMeUrl membangun tautan wa.me dengan pesan terisi. Kosong bila tak ada nomor.
export function waMeUrl(lead: Lead, template: string): string {
  const phone = waPhone(lead);
  if (!phone) return "";
  const text = fillTemplate(template, lead);
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}
