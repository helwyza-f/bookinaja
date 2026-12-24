import type { Lead, OutreachOutcome } from "@/lib/wa-crm";

export const DEFAULT_OUTREACH_TEMPLATE =
  "Halo {nama} 👋 Saya dari Bookinaja. Kami bantu bisnis {usaha} kelola booking, kasir & pembayaran dalam satu aplikasi, rapi tanpa ribet. Boleh saya kirim info singkatnya?";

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

// waMeUrl membangun tautan wa.me dengan pesan terisi (template kosong = buka
// chat saja). Hasil kosong bila tak ada nomor.
export function waMeUrl(lead: Lead, template: string): string {
  const phone = waPhone(lead);
  if (!phone) return "";
  if (!template) return `https://wa.me/${phone}`;
  const text = fillTemplate(template, lead);
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

export type OutreachChannel = "call" | "whatsapp";

// Hasil kontak yang masuk akal per saluran: di WhatsApp tak ada "tidak diangkat".
const OUTCOMES: Record<
  OutreachChannel,
  { key: OutreachOutcome; label: string }[]
> = {
  whatsapp: [
    { key: "no_answer", label: "Terkirim, belum dibalas" },
    { key: "connected", label: "Dibalas" },
    { key: "interested", label: "Tertarik" },
    { key: "callback", label: "Minta dihubungi lagi" },
    { key: "not_interested", label: "Tidak tertarik" },
    { key: "wrong_number", label: "Nomor salah / tidak ada WA" },
  ],
  call: [
    { key: "connected", label: "Tersambung" },
    { key: "interested", label: "Tertarik" },
    { key: "callback", label: "Minta dihubungi lagi" },
    { key: "no_answer", label: "Tidak diangkat" },
    { key: "busy", label: "Sibuk" },
    { key: "not_interested", label: "Tidak tertarik" },
    { key: "wrong_number", label: "Nomor salah" },
  ],
};

export function outcomesFor(channel: OutreachChannel) {
  return OUTCOMES[channel];
}

export function outcomeLabel(value: string, channel?: string) {
  const list = channel === "whatsapp" ? OUTCOMES.whatsapp : OUTCOMES.call;
  return list.find((item) => item.key === value)?.label ?? value;
}
