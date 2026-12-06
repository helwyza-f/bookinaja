"use client";

// Konfirmasi arsip workspace - owner mengetik ulang nama workspace. Data tetap
// tersimpan; workspace hilang dari daftar & halaman publik offline. Paritas
// sheet arsip di picker workspace mobile.

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { archiveWorkspace } from "@/lib/workspace-client";

type Target = { id: string; name?: string; slug?: string };

export function ArchiveWorkspaceDialog({
  target,
  onClose,
  onArchived,
}: {
  target: Target | null;
  onClose: () => void;
  onArchived: (id: string) => void;
}) {
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);
  const expected = (target?.name || "").trim() || target?.slug || "";
  const matches = typed.trim().toLowerCase() === expected.toLowerCase();

  async function submit() {
    if (!target || !matches) return;
    setSaving(true);
    try {
      await archiveWorkspace(target.id, typed.trim());
      toast.success(`${expected} diarsipkan`);
      onArchived(target.id);
      setTyped("");
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal mengarsipkan workspace");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={target !== null}
      onOpenChange={(o) => {
        if (!o && !saving) {
          setTyped("");
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Arsipkan workspace?</DialogTitle>
          <DialogDescription>
            <span className="font-semibold text-foreground">{expected}</span> akan hilang dari daftar workspace dan
            halaman publiknya offline. Data booking & transaksi tetap tersimpan - hubungi admin Bookinaja bila ingin
            memulihkannya.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Ketik <span className="font-semibold text-foreground">{expected}</span> untuk konfirmasi.
          </p>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={expected} autoFocus />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={!matches || saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Arsipkan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
