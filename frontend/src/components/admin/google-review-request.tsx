"use client";

import { ChevronRight, Copy, Star } from "lucide-react";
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
    `Kalau berkenan, bantu kami dengan ulasan singkat di Google ya, cukup 1 menit:\n` +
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
  // Satu baris minimalis (paritas mobile): seluruh baris = kirim WA (atau
  // salin pesan bila tak ada nomor), ikon salin utk pesan / link saja.
  const label = wa ? "Minta ulasan via WA" : "Salin pesan ulasan";
  const body = (
    <>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-50 dark:bg-amber-500/10">
        <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 dark:text-white">{label}</span>
    </>
  );
  return (
    <div className="mt-3 flex items-center rounded-xl border border-slate-200 bg-white pr-1 transition hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.03] dark:hover:bg-white/[0.05]">
      {wa ? (
        <a
          href={`https://wa.me/${wa}?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noreferrer"
          className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-3"
        >
          {body}
        </a>
      ) : (
        <button
          type="button"
          onClick={() => void copy(message, "Pesan")}
          className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-3 text-left"
        >
          {body}
        </button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" className="h-8 w-8 text-slate-400" aria-label="Salin">
            <Copy className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => void copy(message, "Pesan")}>Salin pesan</DropdownMenuItem>
          <DropdownMenuItem onClick={() => void copy(googleReviewUrl(placeId), "Link ulasan")}>Salin link saja</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {wa ? <ChevronRight className="mr-1 h-4 w-4 shrink-0 text-slate-300" /> : null}
    </div>
  );
}
