"use client";

// Dialog hapus permanen: tombol aktif hanya bila teks konfirmasi diketik persis.
import { useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ConfirmDeleteDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmText,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmText: string;
  confirmLabel: string;
  onConfirm: (typed: string) => Promise<void>;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const match = typed.trim().toLowerCase() === confirmText.trim().toLowerCase() && confirmText !== "";

  return (
    <AlertDialog
      open={open}
      onOpenChange={(v) => {
        if (busy) return;
        if (!v) setTyped("");
        onOpenChange(v);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm text-muted-foreground">{description}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-1.5">
          <div className="text-xs text-muted-foreground">
            Ketik <span className="font-mono font-semibold text-foreground">{confirmText}</span> untuk konfirmasi
          </div>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" disabled={busy} />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Batal</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={!match || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(typed.trim());
                setTyped("");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Menghapus…" : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
