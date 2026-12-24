"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Search } from "lucide-react";
import { setLeadPhone, type Lead } from "@/lib/wa-crm";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

function errorText(err: unknown, fallback: string) {
  return (
    (err as { response?: { data?: { error?: string } } })?.response?.data
      ?.error || fallback
  );
}

export function PhoneDialog({
  lead,
  onClose,
  onSaved,
}: {
  lead: Lead | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={Boolean(lead)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Isi nomor HP</DialogTitle>
          <DialogDescription>{lead?.name}</DialogDescription>
        </DialogHeader>
        {lead && <PhoneForm key={lead.id} lead={lead} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

function PhoneForm({
  lead,
  onSaved,
}: {
  lead: Lead;
  onSaved: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const query = encodeURIComponent(
    [lead.name, lead.city, "nomor whatsapp"].filter(Boolean).join(" "),
  );

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await setLeadPhone(lead.id, phone);
      toast.success("Nomor tersimpan");
      onSaved();
    } catch (err) {
      toast.error(errorText(err, "Gagal menyimpan nomor"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-2">
      {lead.phone && (
        <div className="text-xs text-muted-foreground">
          Nomor sekarang: {lead.phone}
        </div>
      )}
      <div className="flex gap-2">
        <Input
          type="tel"
          inputMode="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="08…"
          aria-label={`Nomor HP ${lead.name}`}
        />
        <Button type="submit" disabled={saving || phone.trim().length < 9}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Simpan"}
        </Button>
      </div>
      <a
        href={`https://www.google.com/search?q=${query}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center text-sm text-primary hover:underline"
      >
        <Search className="mr-1 h-3.5 w-3.5" /> Cari di Google
      </a>
    </form>
  );
}
