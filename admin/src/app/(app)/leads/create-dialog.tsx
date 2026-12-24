"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { createLead } from "@/lib/wa-crm";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CategoryField, CityField } from "./pick-fields";

export function CreateLeadDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    phone: "",
    business_category: "",
    city: "",
    note: "",
  });

  async function save() {
    if (!form.name.trim() && !form.phone.trim()) {
      toast.error("Nama atau nomor wajib diisi");
      return;
    }
    setSaving(true);
    try {
      await createLead({ ...form, source: "manual" });
      toast.success("Lead ditambahkan");
      setForm({
        name: "",
        phone: "",
        business_category: "",
        city: "",
        note: "",
      });
      setOpen(false);
      onCreated();
    } catch (err) {
      toast.error(
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Gagal menambah lead",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="h-4 w-4" />
          Lead baru
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Tambah lead manual</DialogTitle>
          <DialogDescription>
            Nomor yang sudah ada di daftar tidak bisa ditambahkan dua kali.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label className="text-xs">Nama bisnis</Label>
            <Input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1">
              <Label className="text-xs">Nomor</Label>
              <Input
                value={form.phone}
                onChange={(e) =>
                  setForm((f) => ({ ...f, phone: e.target.value }))
                }
              />
            </div>
            <CityField
              value={form.city}
              onChange={(city) => setForm((f) => ({ ...f, city }))}
            />
          </div>
          <CategoryField
            value={form.business_category}
            onChange={(business_category) =>
              setForm((f) => ({ ...f, business_category }))
            }
          />
          <div className="grid gap-1">
            <Label className="text-xs">Catatan</Label>
            <Input
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
            />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
