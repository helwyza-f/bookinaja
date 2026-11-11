"use client";

import { useEffect, useState } from "react";
import { Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export type EditableCustomer = {
  id: string;
  name: string;
  phone: string;
  email?: string;
  notes?: string;
  global_name?: string;
  // "global" = data dibuat bisnis ini & belum punya akun → ubah data asli.
  // "tenant" = punya akun / dipakai bisnis lain → nama jadi nama panggilan.
  name_scope?: "global" | "tenant" | string;
};

const errMsg = (e: unknown, fb: string) =>
  (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fb;

/** Tambah / edit pelanggan (paritas mobile customer_form). */
export function CustomerFormDialog({
  open,
  customer,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  customer: EditableCustomer | null; // null = tambah baru
  onOpenChange: (open: boolean) => void;
  onSaved: (saved: EditableCustomer) => void;
}) {
  const isEdit = !!customer;
  const aliasMode = isEdit && customer?.name_scope === "tenant";
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(customer?.name || "");
    setPhone(customer?.phone || "");
    setEmail(customer?.email || "");
    setNotes(customer?.notes || "");
  }, [open, customer]);

  const save = async () => {
    if (!name.trim()) return toast.error("Nama wajib diisi");
    if (!phone.trim()) return toast.error("No. WhatsApp wajib diisi");
    setSaving(true);
    try {
      const body: Record<string, unknown> = { name: name.trim(), phone: phone.trim(), notes: notes.trim() };
      if (!aliasMode) body.email = email.trim();
      const res = isEdit
        ? await api.put(`/customers/${customer!.id}`, body)
        : await api.post("/customers", body);
      toast.success(isEdit ? "Pelanggan diperbarui" : "Pelanggan ditambahkan");
      onSaved(res.data as EditableCustomer);
      onOpenChange(false);
    } catch (e) {
      toast.error(errMsg(e, "Gagal menyimpan pelanggan"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit pelanggan" : "Tambah pelanggan"}</DialogTitle>
          <DialogDescription>
            {isEdit ? "Perbarui data pelanggan di bisnismu." : "Simpan pelanggan baru dengan nama & No. WhatsApp."}
          </DialogDescription>
        </DialogHeader>

        {aliasMode ? (
          <div className="flex gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900 dark:border-sky-500/20 dark:bg-sky-950/30 dark:text-sky-100">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Pelanggan ini punya akun Bookinaja atau juga pelanggan bisnis lain. Nama & catatan yang kamu ubah{" "}
              <b>hanya berlaku di bisnismu</b>
              {customer?.global_name ? (
                <>
                  {" "}— nama di akunnya tetap <b>{customer.global_name}</b>
                </>
              ) : null}
              . No. WhatsApp tidak bisa diubah.
            </p>
          </div>
        ) : null}

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="cust-name">{aliasMode ? "Nama panggilan di bisnismu" : "Nama"}</Label>
            <Input id="cust-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama pelanggan" autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cust-phone">No. WhatsApp</Label>
            <Input
              id="cust-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="08xxxxxxxxxx"
              inputMode="tel"
              disabled={aliasMode}
            />
          </div>
          {!aliasMode ? (
            <div className="space-y-1.5">
              <Label htmlFor="cust-email">Email (opsional)</Label>
              <Input id="cust-email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nama@email.com" inputMode="email" />
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="cust-notes">{aliasMode ? "Catatan di bisnismu (opsional)" : "Catatan (opsional)"}</Label>
            <Textarea
              id="cust-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Preferensi, alergi, riwayat, dll."
              rows={3}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Batal
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
