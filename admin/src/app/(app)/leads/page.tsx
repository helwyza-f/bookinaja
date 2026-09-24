"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Plus, Loader2 } from "lucide-react";
import {
  listLeads,
  createLead,
  patchLead,
  convertLead,
  LEAD_STAGES,
  type Lead,
  type LeadStage,
} from "@/lib/wa-crm";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const SOURCE_LABEL: Record<string, string> = {
  whatsapp: "WhatsApp",
  landing: "Landing",
  referral: "Referral",
  manual: "Manual",
  other: "Lainnya",
};

export default function LeadsPage() {
  const { data: leads, isLoading, mutate } = useSWR("leads", () => listLeads(), {
    refreshInterval: 20000,
  });

  const byStage = useMemo(() => {
    const map: Record<string, Lead[]> = {};
    for (const s of LEAD_STAGES) map[s.key] = [];
    for (const l of leads ?? []) (map[l.stage] ??= []).push(l);
    return map;
  }, [leads]);

  async function moveStage(id: string, stage: LeadStage) {
    try {
      await patchLead(id, { stage });
      mutate();
    } catch {
      toast.error("Gagal mengubah tahap");
    }
  }

  async function convert(id: string) {
    const tenantId = window.prompt("Tenant ID hasil konversi:");
    if (!tenantId) return;
    try {
      await convertLead(id, tenantId.trim());
      toast.success("Lead dikonversi jadi tenant");
      mutate();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } };
      toast.error(err?.response?.data?.error || "Gagal konversi");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Leads</h1>
          <p className="text-sm text-muted-foreground">
            Calon merchant. Chat WA masuk otomatis jadi lead tahap &quot;Baru&quot;.
          </p>
        </div>
        <CreateLeadDialog onCreated={mutate} />
      </div>

      {isLoading ? (
        <div className="text-sm text-muted-foreground">Memuat…</div>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
          {LEAD_STAGES.map((s) => (
            <div key={s.key} className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-sm font-medium">{s.label}</span>
                <Badge variant="secondary">{byStage[s.key]?.length ?? 0}</Badge>
              </div>
              <div className="flex flex-col gap-2">
                {(byStage[s.key] ?? []).map((l) => (
                  <Card key={l.id} className="p-3">
                    <div className="text-sm font-medium">
                      {l.name || l.phone || "(tanpa nama)"}
                    </div>
                    {l.phone && (
                      <div className="text-xs text-muted-foreground">
                        {l.phone}
                      </div>
                    )}
                    <div className="mt-1 flex items-center gap-1">
                      <Badge variant="outline" className="text-[10px]">
                        {SOURCE_LABEL[l.source] ?? l.source}
                      </Badge>
                    </div>
                    {l.note && (
                      <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
                        {l.note}
                      </p>
                    )}
                    <div className="mt-2 flex items-center gap-1">
                      <Select
                        value={l.stage}
                        onValueChange={(v) => moveStage(l.id, v as LeadStage)}
                      >
                        <SelectTrigger className="h-7 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {LEAD_STAGES.map((st) => (
                            <SelectItem key={st.key} value={st.key}>
                              {st.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {l.stage !== "won" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() => convert(l.id)}
                        >
                          →Tenant
                        </Button>
                      )}
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CreateLeadDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", note: "" });

  async function save() {
    if (!form.name.trim() && !form.phone.trim()) {
      toast.error("Nama atau nomor wajib diisi");
      return;
    }
    setSaving(true);
    try {
      await createLead({ ...form, source: "manual" });
      toast.success("Lead ditambahkan");
      setForm({ name: "", phone: "", note: "" });
      setOpen(false);
      onCreated();
    } catch {
      toast.error("Gagal menambah lead");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-2 h-4 w-4" />
          Lead baru
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Tambah lead manual</DialogTitle>
          <DialogDescription>
            Untuk calon merchant dari sumber di luar WhatsApp.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1">
            <Label className="text-xs">Nama</Label>
            <Input
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Nomor</Label>
            <Input
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
            />
          </div>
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
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
