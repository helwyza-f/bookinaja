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
  buildReceiptDoc,
  receiptLogoSrc,
  type ReceiptBooking,
  type ReceiptSettings,
  type ReceiptDoc,
} from "@/lib/receipt";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Setelan nota di-cache per sesi (sekali fetch) - sama seperti mobile.
let _settingsCache: ReceiptSettings | null = null;
async function loadReceiptSettings(): Promise<ReceiptSettings> {
  if (_settingsCache) return _settingsCache;
  try {
    const { data } = await api.get("/admin/receipt-settings");
    _settingsCache = (data || {}) as ReceiptSettings;
    return _settingsCache;
  } catch {
    // Jangan cache kegagalan - kalau di-cache, nota tanpa header/footer terus
    // sampai halaman di-reload.
    return {};
  }
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

// Render nota WYSIWYG jadi PNG (kartu putih): logo (grayscale) + header
// (judul/subjudul/alamat) mengikuti perataan, body monospace rata kiri, footer
// mengikuti perataan. Ikut setelan nota (ReceiptDoc) - sama dgn preview & cetak.
async function renderReceiptImageBlob(doc: ReceiptDoc): Promise<Blob> {
  const scale = 2;
  const contentW = doc.paper === "80" ? 560 : 400;
  const padX = 28;
  const padY = 30;
  const mono = Math.max(13, Math.floor(contentW / (doc.chars * 0.62)));
  const monoLineH = Math.round(mono * 1.5);
  const titleSize = 27;
  const subSize = 15;
  const footSize = 16;
  const monoFont = `${mono}px ui-monospace, Menlo, Consolas, "Courier New", monospace`;
  const sans = (sz: number, bold = false) => `${bold ? "700 " : ""}${sz}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  const ink = "#1a1a1a";
  const faint = "#9aa0a6";

  // Logo (opsional) - skala ke lebar wajar, grayscale meniru cetak thermal.
  let logo: HTMLImageElement | null = null;
  let logoW = 0;
  let logoH = 0;
  if (doc.logoUrl) {
    logo = await loadImage(receiptLogoSrc(doc.logoUrl));
    if (logo && logo.width && logo.height) {
      logoW = Math.min(contentW, 200, logo.width);
      logoH = Math.round((logoW * logo.height) / logo.width);
    } else {
      logo = null;
    }
  }

  const bodyLines = doc.body.split("\n");
  const hasHeader = Boolean(logo) || doc.header.length > 0;

  // Tinggi: header (logo + baris) + divider + body + divider + footer.
  let h = padY;
  if (logo) h += logoH + 10;
  doc.header.forEach((_, i) => (h += i === 0 ? Math.round(titleSize * 1.25) : Math.round(subSize * 1.5)));
  if (hasHeader) h += 20;
  h += bodyLines.length * monoLineH;
  if (doc.footer.length) {
    h += 20;
    h += doc.footer.length * Math.round(footSize * 1.5);
  }
  if (doc.wordmark) h += 14 + Math.round(footSize * 1.4);
  h += padY;

  const w = contentW + padX * 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.textBaseline = "top";

  // x-anchor + textAlign untuk perataan blok dalam area konten.
  const anchor = (align: "left" | "center" | "right") => {
    if (align === "left") return { x: padX, ta: "left" as CanvasTextAlign };
    if (align === "right") return { x: padX + contentW, ta: "right" as CanvasTextAlign };
    return { x: padX + contentW / 2, ta: "center" as CanvasTextAlign };
  };
  const drawDivider = (y: number) => {
    ctx.fillStyle = faint;
    ctx.font = monoFont;
    ctx.textAlign = "left";
    ctx.fillText("-".repeat(doc.chars), padX, y);
  };

  let y = padY;
  const ha = anchor(doc.headerAlign);
  if (logo) {
    const lx = doc.headerAlign === "left" ? padX : doc.headerAlign === "right" ? padX + contentW - logoW : padX + (contentW - logoW) / 2;
    // Grayscale sederhana: gambar lalu desaturasi via globalCompositeOperation.
    ctx.drawImage(logo, lx, y, logoW, logoH);
    ctx.save();
    ctx.globalCompositeOperation = "saturation";
    ctx.fillStyle = "#808080";
    ctx.fillRect(lx, y, logoW, logoH);
    ctx.restore();
    y += logoH + 10;
  }
  doc.header.forEach((line, i) => {
    ctx.fillStyle = ink;
    ctx.textAlign = ha.ta;
    ctx.font = i === 0 ? sans(titleSize, true) : sans(subSize);
    ctx.fillText(line, ha.x, y);
    y += i === 0 ? Math.round(titleSize * 1.25) : Math.round(subSize * 1.5);
  });
  if (hasHeader) {
    y += 4;
    drawDivider(y);
    y += 16;
  }

  ctx.fillStyle = ink;
  ctx.font = monoFont;
  ctx.textAlign = "left";
  bodyLines.forEach((line) => {
    ctx.fillText(line, padX, y);
    y += monoLineH;
  });

  if (doc.footer.length) {
    y += 4;
    drawDivider(y);
    y += 16;
    const fa = anchor(doc.footerAlign);
    ctx.fillStyle = ink;
    ctx.textAlign = fa.ta;
    ctx.font = sans(footSize, true);
    doc.footer.forEach((line) => {
      ctx.fillText(line, fa.x, y);
      y += Math.round(footSize * 1.5);
    });
  }

  // Wordmark Bookinaja (kecil, abu-abu, tengah) - hilang hanya untuk paket Pro.
  if (doc.wordmark) {
    y += 14;
    ctx.fillStyle = "#9aa0a6";
    ctx.textAlign = "center";
    ctx.font = sans(Math.max(10, footSize - 3), false);
    ctx.fillText(doc.wordmark, padX + contentW / 2, y);
  }

  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("render gagal"))), "image/png"),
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
      const settings = await loadReceiptSettings();
      const blob = await renderReceiptImageBlob(buildReceiptDoc(settings, booking));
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
