"use client";

import { MessageCircle, MoreVertical, Star } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { googleReviewUrl } from "@/lib/utils";

/** Pesan ajakan ulasan Google - dikirim manual dari WhatsApp tenant sendiri. */
export function buildGoogleReviewMessage(placeId: string, customerName?: string, tenantName?: string) {
  const name = (customerName || "").trim().split(/\s+/)[0] || "kak";
  const biz = (tenantName || "").trim() || "kami";
  return (
    `Halo ${name}, terima kasih sudah berkunjung ke ${biz} 🙏\n\n` +
    `Kalau berkenan, bantu kami dengan ulasan singkat di Google ya - cukup 1 menit:\n` +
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
  // Satu baris ringkas (paritas mobile): ikon · judul · [Kirim WA] · ⋮.
  return (
    <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-white py-2 pl-3 pr-1 dark:border-white/10 dark:bg-white/[0.03]">
      <Star className="h-4 w-4 shrink-0 fill-amber-400 text-amber-400" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">Minta ulasan Google</p>
        <p className="truncate text-xs text-slate-500">
          {wa ? "Kirim link lewat WhatsApp" : "Salin link untuk dikirim"}
        </p>
      </div>
      {wa ? (
        <Button size="sm" variant="ghost" asChild className="h-8 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800 dark:text-emerald-300">
          <a href={`https://wa.me/${wa}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
            <MessageCircle className="mr-1 h-3.5 w-3.5" /> Kirim
          </a>
        </Button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-400" aria-label="Opsi lain">
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => void copy(message, "Pesan")}>Salin pesan</DropdownMenuItem>
          <DropdownMenuItem onClick={() => void copy(googleReviewUrl(placeId), "Link ulasan")}>Salin link saja</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
