"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { History, Loader2 } from "lucide-react";
import {
  LEAD_FITS,
  LEAD_STAGES,
  listLeadActivities,
  patchLead,
  type Lead,
  type LeadActivity,
  type LeadFit,
  type LeadStage,
} from "@/lib/wa-crm";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { outcomeLabel } from "./outreach";

const SOURCE_LABEL: Record<string, string> = {
  whatsapp: "WhatsApp",
  landing: "Landing",
  referral: "Referral",
  manual: "Manual",
  import: "Import",
  other: "Lainnya",
};

export function LeadDetailDialog({
  lead,
  onClose,
  onSaved,
  readOnly = false,
}: {
  lead: Lead | null;
  onClose: () => void;
  onSaved: () => void;
  // Anggota tim outreach: lihat data & riwayat, tanpa mengubah.
  readOnly?: boolean;
}) {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    stage: "new" as LeadStage,
    fit: "" as LeadFit,
    business_category: "",
    city: "",
    note: "",
  });

  useEffect(() => {
    if (!lead) return;
    setForm({
      stage: lead.stage,
      fit: lead.fit || "",
      business_category: lead.business_category || "",
      city: lead.city || "",
      // Kebutuhan lama (use case) digabung ke catatan agar tak hilang dari layar.
      note: [
        lead.note,
        lead.use_case && !lead.note?.includes(lead.use_case)
          ? `Kebutuhan: ${lead.use_case}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    });
  }, [lead]);

  async function save() {
    if (!lead) return;
    setSaving(true);
    try {
      await patchLead(lead.id, form);
      toast.success("Detail lead disimpan");
      onSaved();
    } catch {
      toast.error("Gagal menyimpan detail lead");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={Boolean(lead)}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="max-h-[100dvh] overflow-y-auto max-sm:h-[100dvh] max-sm:max-w-full max-sm:rounded-none sm:max-h-[90vh] sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {lead?.name || lead?.phone || "Detail lead"}
          </DialogTitle>
          <DialogDescription>
            {lead?.phone || "Tanpa nomor"} ·{" "}
            {SOURCE_LABEL[lead?.source || ""] ||
              lead?.source ||
              "Sumber tidak diketahui"}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {lead &&
            (lead.province ||
              (lead.rating ?? 0) > 0 ||
              lead.maps_url ||
              lead.website) && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg border p-3 text-xs text-muted-foreground">
                {lead.province && (
                  <span>
                    📍 {[lead.city, lead.province].filter(Boolean).join(", ")}
                  </span>
                )}
                {(lead.rating ?? 0) > 0 && (
                  <span>
                    ★ {lead.rating?.toFixed(1)} · {lead.review_count ?? 0}{" "}
                    ulasan
                  </span>
                )}
                {lead.maps_url && (
                  <a
                    href={lead.maps_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline"
                  >
                    Buka Google Maps
                  </a>
                )}
                {lead.website && (
                  <a
                    href={lead.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline"
                  >
                    Website
                  </a>
                )}
              </div>
            )}
          {lead?.converted_tenant_id && (
            <Link
              href={`/tenants/${lead.converted_tenant_id}`}
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3 text-sm font-medium text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400"
            >
              🏪 Sudah jadi tenant · buka halaman tenant
            </Link>
          )}
          {lead?.last_contacted_at && (
            <div className="grid gap-2 rounded-lg bg-muted p-3 text-sm sm:grid-cols-3">
              <div>
                <div className="text-xs text-muted-foreground">
                  Terakhir dihubungi
                </div>
                <div className="font-medium">
                  {formatActivityTime(lead.last_contacted_at)}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">
                  Hasil terakhir
                </div>
                <div className="font-medium">
                  {outcomeLabel(
                    lead.last_contact_outcome || "-",
                    lead.last_contact_channel,
                  )}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Follow-up</div>
                <div className="font-medium">
                  {lead.next_follow_up_at
                    ? formatActivityTime(lead.next_follow_up_at)
                    : "Belum dijadwalkan"}
                </div>
              </div>
            </div>
          )}
          {readOnly ? (
            lead?.note && (
              <p className="whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm">
                {lead.note}
              </p>
            )
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormSelect
                  label="Tahap"
                  value={form.stage}
                  options={LEAD_STAGES}
                  onChange={(stage) =>
                    setForm((old) => ({ ...old, stage: stage as LeadStage }))
                  }
                />
                <FormSelect
                  label="Suhu"
                  value={form.fit || "__empty__"}
                  options={[
                    { key: "__empty__", label: "Belum dinilai" },
                    ...LEAD_FITS,
                  ]}
                  onChange={(fit) =>
                    setForm((old) => ({
                      ...old,
                      fit: fit === "__empty__" ? "" : (fit as LeadFit),
                    }))
                  }
                />
                <Field
                  label="Jenis bisnis"
                  value={form.business_category}
                  onChange={(business_category) =>
                    setForm((old) => ({ ...old, business_category }))
                  }
                />
                <Field
                  label="Kota"
                  value={form.city}
                  onChange={(city) => setForm((old) => ({ ...old, city }))}
                />
              </div>
              <div className="grid gap-1">
                <Label className="text-xs">
                  Catatan (kebutuhan, keberatan, konteks)
                </Label>
                <textarea
                  value={form.note}
                  onChange={(event) =>
                    setForm((old) => ({ ...old, note: event.target.value }))
                  }
                  rows={4}
                  placeholder="Hasil kontak, keberatan, waktu follow-up, dan konteks lain…"
                  className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </>
          )}
          {lead && (
            <div className="grid gap-2 border-t pt-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                <History className="h-4 w-4" />
                Riwayat & timeline
              </div>
              <LeadTimeline leadId={lead.id} />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {readOnly ? "Tutup" : "Batal"}
          </Button>
          {!readOnly && (
            <Button onClick={save} disabled={saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Simpan
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="grid gap-1">
      <Label className="text-xs">{label}</Label>
      <Input
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function FormSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { key: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid gap-1">
      <Label className="text-xs">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.key} value={option.key}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

const ACTIVITY_LABEL: Record<LeadActivity["event_type"], string> = {
  assigned: "Assign PIC",
  stage_changed: "Ubah tahap",
  outreach: "Outreach WA",
  note: "Catatan",
  converted: "Konversi ke tenant",
};

function stageLabel(value: string) {
  return LEAD_STAGES.find((option) => option.key === value)?.label ?? value;
}

function formatActivityTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function activityDetail(activity: LeadActivity) {
  switch (activity.event_type) {
    case "stage_changed":
      return `${activity.from_value ? stageLabel(activity.from_value) : "-"} → ${stageLabel(activity.to_value)}`;
    case "assigned":
      return activity.to_value ? `Ke ${activity.to_value}` : "Dilepas ke pool";
    case "converted":
      return activity.to_value || "Lead dikonversi jadi tenant";
    case "outreach": {
      const [outcome, ...rest] = activity.to_value.split("|");
      const followUpRaw = rest.find((part) => part.startsWith("followup:"));
      const remark = rest.find((part) => !part.startsWith("followup:"));
      const channel = activity.from_value === "call" ? "Telepon" : "WhatsApp";
      const followUp = followUpRaw?.startsWith("followup:")
        ? ` · Follow-up ${formatActivityTime(followUpRaw.slice(9))}`
        : "";
      return `${channel} · ${outcomeLabel(outcome, activity.from_value)}${remark ? ` · ${remark}` : ""}${followUp}`;
    }
    default:
      return activity.to_value;
  }
}

function LeadTimeline({ leadId }: { leadId: string }) {
  const { data, isLoading } = useSWR(["lead-activities", leadId], () =>
    listLeadActivities(leadId),
  );
  if (isLoading)
    return <div className="text-sm text-muted-foreground">Memuat riwayat…</div>;
  if (!data?.length)
    return (
      <div className="text-sm text-muted-foreground">
        Belum ada aktivitas tercatat.
      </div>
    );
  return (
    <ol className="relative space-y-4 border-l pl-4">
      {data.map((activity) => {
        const detail = activityDetail(activity);
        return (
          <li key={activity.id} className="relative">
            <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary" />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">
                {ACTIVITY_LABEL[activity.event_type] ?? activity.event_type}
              </span>
              <span className="text-xs text-muted-foreground">
                {formatActivityTime(activity.created_at)}
              </span>
            </div>
            {detail && (
              <div className="mt-0.5 whitespace-pre-wrap text-sm text-muted-foreground">
                {detail}
              </div>
            )}
            {(activity.pic_name || activity.actor_email) && (
              <div className="mt-0.5 text-xs text-muted-foreground">
                oleh {activity.pic_name || activity.actor_email}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
