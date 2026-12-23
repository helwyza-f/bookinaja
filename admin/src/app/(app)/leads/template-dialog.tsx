"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Settings2 } from "lucide-react";
import { type Lead } from "@/lib/wa-crm";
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
import { DEFAULT_OUTREACH_TEMPLATE, fillTemplate } from "./outreach";

export function OutreachTemplateDialog({
  value,
  onSave,
}: {
  value: string;
  onSave: (value: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => setDraft(value), [value, open]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Settings2 className="h-4 w-4" /> Template WA
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Template outreach WhatsApp</DialogTitle>
          <DialogDescription>
            Dipakai bersama oleh kamu dan tim outreach. Placeholder: {"{nama}"}, {"{usaha}"},{" "}
            {"{kategori}"}, {"{kota}"}, dan {"{area}"}.
          </DialogDescription>
        </DialogHeader>
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={7}
          className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
        <div className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
          Contoh hasil:{" "}
          {fillTemplate(draft, {
            name: "Klinik Sehat",
            business_category: "klinik",
            city: "Jakarta",
          } as Lead)}
        </div>
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => setDraft(DEFAULT_OUTREACH_TEMPLATE)}
          >
            Pakai default
          </Button>
          <Button
            disabled={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(draft);
                setOpen(false);
                toast.success("Template WhatsApp disimpan");
              } catch {
                toast.error("Gagal menyimpan template");
              } finally {
                setSaving(false);
              }
            }}
          >
            Simpan template
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
