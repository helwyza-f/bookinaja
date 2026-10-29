"use client";

// Kirim nota via WhatsApp TANPA nomor tujuan (pilih kontak sendiri). Dua tipe:
// teks (buka wa.me) & gambar (nota dirender PNG → Web Share API, fallback unduh
// di desktop). Mirror fitur mobile (ui/receipt_share.dart).
import { useState } from "react";
import { MessageCircle, ImageIcon } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import {
  renderReceiptText,
  type ReceiptBooking,
  type ReceiptSettings,
} from "@/lib/receipt";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Setelan nota di-cache per sesi (sekali fetch) — sama seperti mobile.
let _settingsCache: ReceiptSettings | null = null;
async function loadReceiptSettings(): Promise<ReceiptSettings> {
  if (_settingsCache) return _settingsCache;
  try {
    const { data } = await api.get("/admin/receipt-settings");
    _settingsCache = (data || {}) as ReceiptSettings;
  } catch {
    _settingsCache = {};
  }
  return _settingsCache;
}

/** Render teks nota monospace jadi PNG (kartu putih). */
async function receiptTextToPngBlob(text: string): Promise<Blob> {
  const lines = text.split("\n");
  const fontSize = 26;
  const lineH = fontSize * 1.4;
  const pad = 40;
  const scale = 2;
  const font = `${fontSize}px ui-monospace, Menlo, Consolas, "Courier New", monospace`;

  const measurer = document.createElement("canvas").getContext("2d")!;
  measurer.font = font;
  const maxW = Math.max(60, ...lines.map((l) => measurer.measureText(l).width));
  const w = Math.ceil(maxW + pad * 2);
  const h = Math.ceil(lines.length * lineH + pad * 2);

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#111111";
  ctx.font = font;
  ctx.textBaseline = "top";
  lines.forEach((l, i) => ctx.fillText(l, pad, pad + i * lineH));

  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("render gagal"))),
      "image/png",
    ),
  );
}

type NavShare = Navigator & {
  share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
  canShare?: (data: { files?: File[] }) => boolean;
};

export function ReceiptShareButton({
  booking,
  subject = "Nota",
  filenameBase = "nota",
  label = "Kirim via WA",
  className,
  variant = "outline",
  iconOnly = false,
}: {
  booking: ReceiptBooking;
  subject?: string;
  filenameBase?: string;
  label?: string;
  className?: string;
  variant?: "outline" | "filled";
  iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function buildText() {
    const settings = await loadReceiptSettings();
    return renderReceiptText(settings, booking);
  }

  async function shareText() {
    try {
      const text = await buildText();
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
      setOpen(false);
    } catch {
      toast.error("Gagal menyiapkan nota");
    }
  }

  async function shareImage() {
    setBusy(true);
    try {
      const text = await buildText();
      const blob = await receiptTextToPngBlob(text);
      const file = new File([blob], `${filenameBase}.png`, { type: "image/png" });
      const nav = navigator as NavShare;
      if (nav.canShare?.({ files: [file] }) && nav.share) {
        await nav.share({ files: [file], title: subject });
      } else {
        // Desktop: Web Share file tak didukung → unduh + buka WhatsApp, lampirkan manual.
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        a.click();
        URL.revokeObjectURL(url);
        window.open("https://wa.me/", "_blank", "noopener,noreferrer");
        toast.message("Gambar nota diunduh", {
          description: "Buka WhatsApp lalu lampirkan gambarnya.",
        });
      }
      setOpen(false);
    } catch (e) {
      // Batal share (AbortError) bukan error nyata.
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        toast.error("Gagal membagikan nota");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          variant === "filled"
            ? "bg-emerald-600 text-white hover:bg-emerald-700"
            : "border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50 dark:border-emerald-500/30 dark:bg-transparent dark:text-emerald-300",
          className,
        )}
        variant={variant === "filled" ? "default" : "outline"}
      >
        <MessageCircle className="h-4 w-4" />
        {iconOnly ? null : label}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-xs overflow-hidden">
          <DialogTitle className="text-lg font-semibold tracking-tight text-slate-950 dark:text-white">
            Kirim nota via WhatsApp
          </DialogTitle>
          <DialogDescription className="-mt-2 text-sm text-slate-400">
            Pilih tipe, lalu pilih kontak di WhatsApp.
          </DialogDescription>
          <button
            type="button"
            onClick={shareText}
            className="flex w-full items-center gap-3 rounded-xl border border-slate-200 p-3 text-left transition hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
              <MessageCircle className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-900 dark:text-white">Teks</span>
              <span className="block text-xs text-slate-400">Isi nota sebagai pesan teks</span>
            </span>
          </button>
          <button
            type="button"
            onClick={shareImage}
            disabled={busy}
            className="flex w-full items-center gap-3 rounded-xl border border-slate-200 p-3 text-left transition hover:bg-slate-50 disabled:opacity-60 dark:border-white/10 dark:hover:bg-white/5"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
              <ImageIcon className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                {busy ? "Menyiapkan…" : "Gambar"}
              </span>
              <span className="block text-xs text-slate-400">Nota dirender jadi gambar (PNG)</span>
            </span>
          </button>
        </DialogContent>
      </Dialog>
    </>
  );
}
