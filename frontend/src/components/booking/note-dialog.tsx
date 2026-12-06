"use client";

// Editor catatan internal - PARITAS _NoteDialog booking_detail.dart mobile:
// judul + gembok "Hanya terlihat tim", textarea fokus otomatis, penghitung
// 0/500, Simpan aktif hanya bila berubah, "Hapus catatan" bila sudah ada isi.
// Dipakai detail booking & POS control hub (satu desain, satu perilaku).
import { useRef, useState } from "react";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export const NOTE_MAX = 500;

export function NoteDialog({
  open,
  onOpenChange,
  initial,
  saving,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Catatan tersimpan saat ini. */
  initial: string;
  saving?: boolean;
  /** Dipanggil dgn teks ter-trim ('' = hapus catatan). */
  onSave: (note: string) => void | Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      {/* DialogContent di-unmount saat tertutup → form mulai ulang dari
          `initial` tiap kali dibuka (tanpa effect sinkronisasi). */}
      {open ? (
        <NoteForm initial={initial} saving={saving} onSave={onSave} onCancel={() => onOpenChange(false)} />
      ) : null}
    </Dialog>
  );
}

function NoteForm({
  initial,
  saving,
  onSave,
  onCancel,
}: {
  initial: string;
  saving?: boolean;
  onSave: (note: string) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  const changed = text.trim() !== initial.trim();
  const hasInitial = initial.trim().length > 0;

  return (
      <DialogContent
        className="gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-lg"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          const el = ref.current;
          if (el) {
            el.focus();
            el.setSelectionRange(el.value.length, el.value.length);
          }
        }}
      >
        <DialogHeader className="px-6 pt-6 text-left">
          <DialogTitle>Catatan internal</DialogTitle>
          <DialogDescription className="flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5" />
            Hanya terlihat tim, tidak oleh pelanggan.
          </DialogDescription>
        </DialogHeader>
        <div className="px-6 pb-2 pt-4">
          <textarea
            ref={ref}
            value={text}
            maxLength={NOTE_MAX}
            rows={5}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && changed && !saving) {
                e.preventDefault();
                void onSave(text.trim());
              }
            }}
            className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 dark:border-white/10 dark:bg-white/5 dark:text-white dark:focus:ring-blue-500/20"
            placeholder="Contoh: Customer bawa anak kecil, titip kursi tambahan."
          />
          <div
            className={cn(
              "mt-1 text-right text-[11px]",
              text.length >= NOTE_MAX ? "text-rose-500" : "text-slate-400",
            )}
          >
            {text.length}/{NOTE_MAX}
          </div>
        </div>
        <div className="flex items-center gap-2 px-6 pb-5 pt-2">
          {hasInitial ? (
            <Button
              type="button"
              variant="ghost"
              className="-ml-3 text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400"
              disabled={saving}
              onClick={() => void onSave("")}
            >
              Hapus catatan
            </Button>
          ) : null}
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>
              Batal
            </Button>
            <Button
              type="button"
              className="bg-blue-600 text-white hover:bg-blue-700"
              disabled={!changed || saving}
              onClick={() => void onSave(text.trim())}
            >
              {saving ? "Menyimpan..." : "Simpan"}
            </Button>
          </div>
        </div>
      </DialogContent>
  );
}
