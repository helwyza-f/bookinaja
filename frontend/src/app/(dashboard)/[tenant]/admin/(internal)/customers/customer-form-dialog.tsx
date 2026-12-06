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
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export type EditableCustomer = {
  id: string;
  name: string;
  phone: string;
  email?: string;
  notes?: string;
  global_name?: string;
  city?: string;
  gender?: string;
  birth_date?: string;
  marketing_opt_in?: boolean;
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
  const [city, setCity] = useState("");
  const [gender, setGender] = useState("");
  const [birth, setBirth] = useState("");
  const [marketing, setMarketing] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(customer?.name || "");
    setPhone(customer?.phone || "");
    setEmail(customer?.email || "");
    setNotes(customer?.notes || "");
    setCity(customer?.city || "");
    setGender(customer?.gender || "");
    setBirth((customer?.birth_date || "").slice(0, 10));
    setMarketing(!!customer?.marketing_opt_in);
  }, [open, customer]);

  const save = async () => {
    if (!name.trim()) return toast.error("Nama wajib diisi");
    if (!phone.trim()) return toast.error("No. WhatsApp wajib diisi");
    setSaving(true);
    try {
      const body: Record<string, unknown> = { name: name.trim(), phone: phone.trim(), notes: notes.trim() };
      if (!aliasMode) {
        Object.assign(body, { email: email.trim(), city: city.trim(), gender, marketing_opt_in: marketing });
        if (birth) body.birth_date = birth;
      }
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
      <DialogContent className="flex max-h-[92vh] max-w-md flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-slate-100 px-5 py-4 text-left dark:border-white/5">
          <DialogTitle>{isEdit ? "Edit pelanggan" : "Tambah pelanggan"}</DialogTitle>
          <DialogDescription>
            {isEdit ? "Perbarui data pelanggan di bisnismu." : "Simpan pelanggan baru dengan nama & No. WhatsApp."}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {aliasMode ? (
          <div className="flex gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900 dark:border-sky-500/20 dark:bg-sky-950/30 dark:text-sky-100">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Pelanggan ini punya akun Bookinaja atau juga pelanggan bisnis lain. Nama & catatan yang kamu ubah{" "}
              <b>hanya berlaku di bisnismu</b>
              {customer?.global_name ? (
                <>
                  {" "}- nama di akunnya tetap <b>{customer.global_name}</b>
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
            <>
              <div className="space-y-1.5">
                <Label htmlFor="cust-email">Email (opsional)</Label>
                <Input id="cust-email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nama@email.com" inputMode="email" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cust-city">Kota (opsional)</Label>
                  <Input id="cust-city" value={city} onChange={(e) => setCity(e.target.value)} placeholder="mis. Bandung" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cust-birth">Ulang tahun (opsional)</Label>
                  <Input
                    id="cust-birth"
                    type="date"
                    value={birth}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => setBirth(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Gender (opsional)</Label>
                <div className="flex gap-2">
                  {[
                    ["male", "Laki-laki"],
                    ["female", "Perempuan"],
                  ].map(([v, l]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setGender(gender === v ? "" : v)}
                      className={cn(
                        "h-9 rounded-full border px-4 text-sm font-semibold transition",
                        gender === v
                          ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)] text-white"
                          : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5",
                      )}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-white/10">
                <span className="flex-1 text-sm font-medium">Terima promo (marketing)</span>
                <Switch checked={marketing} onCheckedChange={setMarketing} />
              </label>
            </>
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

        </div>

        <DialogFooter className="mt-0 border-t border-slate-100 bg-transparent px-5 py-3 dark:border-white/5">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Batal
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {isEdit ? "Simpan perubahan" : "Tambah pelanggan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
