"use client";

import { Copy, MessageCircle, Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { googleReviewUrl } from "@/lib/utils";

/** Pesan ajakan ulasan Google — dikirim manual dari WhatsApp tenant sendiri. */
export function buildGoogleReviewMessage(placeId: string, customerName?: string, tenantName?: string) {
  const name = (customerName || "").trim().split(/\s+/)[0] || "kak";
  const biz = (tenantName || "").trim() || "kami";
  return (
    `Halo ${name}, terima kasih sudah berkunjung ke ${biz} 🙏\n\n` +
    `Kalau berkenan, bantu kami dengan ulasan singkat di Google ya — cukup 1 menit:\n` +
    `${googleReviewUrl(placeId)}\n\n` +
    `Terima kasih banyak! ⭐`
  );
}

function waNumber(phone?: string) {
  let d = (phone || "").replace(/\D/g, "");
  if (d.startsWith("0")) d = `62${d.slice(1)}`;
  return d.length >= 9 ? d : "";
}

async function copy(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} disalin`);
  } catch {
    toast.error("Gagal menyalin");
  }
}

/**
 * CTA "Minta ulasan Google" di booking selesai. Tak bergantung WA otomatis:
 * buka WhatsApp tenant dgn pesan terisi, atau salin pesan / link.
 */
export function GoogleReviewRequest({
  placeId,
  customerName,
  customerPhone,
  tenantName,
}: {
  placeId?: string;
  customerName?: string;
  customerPhone?: string;
  tenantName?: string;
}) {
  if (!placeId) return null;
  const message = buildGoogleReviewMessage(placeId, customerName, tenantName);
  const wa = waNumber(customerPhone);
  return (
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950 dark:border-amber-500/20 dark:bg-amber-950/20 dark:text-amber-50">
      <p className="flex items-center gap-1.5 text-sm font-semibold">
        <Star className="h-4 w-4 fill-amber-400 text-amber-400" /> Minta ulasan Google
      </p>
      <p className="mt-0.5 text-xs opacity-80">
        Kirim link ulasan ke {customerName?.trim() || "pelanggan"} dari WhatsApp kamu sendiri.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {wa ? (
          <Button size="sm" asChild className="bg-emerald-600 text-white hover:bg-emerald-700">
            <a href={`https://wa.me/${wa}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
              <MessageCircle className="mr-1 h-3.5 w-3.5" /> Kirim via WhatsApp
            </a>
          </Button>
        ) : null}
        <Button size="sm" variant="outline" onClick={() => void copy(message, "Pesan")}>
          <Copy className="mr-1 h-3.5 w-3.5" /> Salin pesan
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void copy(googleReviewUrl(placeId), "Link ulasan")}>
          Salin link saja
        </Button>
      </div>
    </div>
  );
}
