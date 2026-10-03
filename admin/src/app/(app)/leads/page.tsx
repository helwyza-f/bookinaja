"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import { toast } from "sonner";
import { getCookie } from "cookies-next";
import { Download, Pencil, Plus, Loader2, LayoutGrid, Table as TableIcon, MessageCircle, Search, Settings2, UserRound, History } from "lucide-react";
import {
  DEFAULT_OUTREACH_TEMPLATE,
  fillTemplate,
  getOutreachTemplate,
  setOutreachTemplate,
  waMeUrl,
} from "./outreach";
import {
  listLeads,
  createLead,
  patchLead,
  getLeadStats,
  listLeadActivities,
  LEAD_STAGES,
  LEAD_FITS,
  LEAD_PRIORITIES,
  LEAD_APP_MODES,
  type Lead,
  type LeadStage,
  type LeadFit,
  type LeadPriority,
  type LeadFilter,
  type LeadActivity,
} from "@/lib/wa-crm";
import { PLATFORM_EMAIL_COOKIE } from "@/lib/api";
import { listPICMembers, type PICMember } from "@/lib/crm-team";
import { ImportLeadsDialog } from "./import-dialog";
import { ConvertLeadDialog } from "./convert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card } from "@/components/ui/card";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const SOURCE_LABEL: Record<string, string> = {
  whatsapp: "WhatsApp",
  landing: "Landing",
  referral: "Referral",
  manual: "Manual",
  import: "Import",
  other: "Lainnya",
};

const FIT_TONE: Record<string, string> = {
  high: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  medium: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  low: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
};

const APP_MODE_LABEL: Record<string, string> = {
  booking_pos: "Booking + POS",
  booking: "Booking",
  pos: "POS Only",
};

function daysSince(iso?: string): number | null {
  if (!iso) return null;
  const d = new Date(iso).getTime();
  if (Number.isNaN(d)) return null;
  return Math.floor((Date.now() - d) / 86_400_000);
}

const TERMINAL: LeadStage[] = ["won", "lost"];

export default function LeadsPage() {
  return (
    <Suspense fallback={null}>
      <LeadsInner />
    </Suspense>
  );
}

function LeadsInner() {
  const search = useSearchParams();
  const [focusContact, setFocusContact] = useState<string | null>(
    search.get("contact"),
  );
  const [view, setView] = useState<"worklist" | "kanban">("worklist");
  const [filter, setFilter] = useState<LeadFilter>(() => {
    const pic = search.get("pic");
    return pic ? { owner: pic } : {};
  });
  const [q, setQ] = useState("");
  const [convertTarget, setConvertTarget] = useState<Lead | null>(null);
  const [detailTarget, setDetailTarget] = useState<Lead | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [outreachTpl, setOutreachTpl] = useState(DEFAULT_OUTREACH_TEMPLATE);
  const myEmail = (getCookie(PLATFORM_EMAIL_COOKIE) as string) || "";

  useEffect(() => setOutreachTpl(getOutreachTemplate()), []);

  const effFilter = useMemo<LeadFilter>(
    () => (focusContact ? { contact_id: focusContact } : filter),
    [focusContact, filter],
  );

  const swrKey = useMemo(
    () => ["leads", JSON.stringify(effFilter), q] as const,
    [effFilter, q],
  );
  useEffect(() => setSelected(new Set()), [swrKey]);
  const { data: leads, isLoading, mutate } = useSWR(
    swrKey,
    () => listLeads({ ...effFilter, q: q.trim() || undefined }),
    { refreshInterval: 20000 },
  );
  const { data: stats, mutate: mutateStats } = useSWR("lead-stats", getLeadStats, {
    refreshInterval: 30000,
  });
  const { data: picMembers = [] } = useSWR("crm-pic-members", listPICMembers);

  function refresh() {
    mutate();
    mutateStats();
  }

  async function bulkPatch(payload: Parameters<typeof patchLead>[1]) {
    if (!selected.size) return;
    setBulkBusy(true);
    try {
      await Promise.all(Array.from(selected, (id) => patchLead(id, payload)));
      toast.success(`${selected.size} lead diperbarui`);
      setSelected(new Set());
      refresh();
    } catch {
      toast.error("Sebagian aksi massal gagal. Muat ulang untuk melihat hasil terbaru.");
      refresh();
    } finally {
      setBulkBusy(false);
    }
  }

  function exportCSV() {
    const rows = leads ?? [];
    if (!rows.length) return;
    const fields: (keyof Lead)[] = [
      "name", "phone", "business_category", "app_mode", "city", "area",
      "fit", "priority", "stage", "owner_admin", "source", "use_case", "note",
    ];
    const csv = [fields.join(","), ...rows.map((lead) => fields.map((field) =>
      `"${String(lead[field] ?? "").replaceAll('"', '""')}"`,
    ).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const cities = useMemo(
    () =>
      Object.keys(stats?.by_city ?? {})
        .filter((c) => c && c !== "(tanpa kota)")
        .sort(),
    [stats],
  );

  const owners = useMemo(() => {
    return picMembers.filter((member) => member.status !== "inactive");
  }, [picMembers]);
  const myPIC = picMembers.find(
    (member) => member.email.toLowerCase() === myEmail.toLowerCase(),
  );

  const convRate = useMemo(() => {
    const won = stats?.by_stage?.won ?? 0;
    const total = stats?.total ?? 0;
    return total > 0 ? Math.round((won / total) * 100) : 0;
  }, [stats]);

  const mine = filter.owner && filter.owner === myEmail;

  async function patch(id: string, payload: Parameters<typeof patchLead>[1]) {
    try {
      await patchLead(id, payload);
      refresh();
    } catch {
      toast.error("Gagal memperbarui lead");
    }
  }

  // Buka WhatsApp (wa.me) dgn pesan terisi; tandai "Dihubungi" bila masih baru.
  function openWA(l: Lead) {
    const url = waMeUrl(l, outreachTpl);
    if (!url) {
      toast.error("Lead ini belum punya nomor telepon");
      return;
    }
    window.open(url, "_blank", "noopener");
    if (l.stage === "new") patch(l.id, { stage: "contacted" });
  }

  const byStage = useMemo(() => {
    const map: Record<string, Lead[]> = {};
    for (const s of LEAD_STAGES) map[s.key] = [];
    for (const l of leads ?? []) (map[l.stage] ??= []).push(l);
    return map;
  }, [leads]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Leads</h1>
          <p className="text-sm text-muted-foreground">
            Calon merchant. Impor daftar riset, saring by fit/wilayah, garap sampai jadi tenant.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <OutreachTemplateDialog
            value={outreachTpl}
            onSave={(v) => {
              setOutreachTemplate(v);
              setOutreachTpl(getOutreachTemplate());
            }}
          />
          <Button variant="outline" size="sm" onClick={exportCSV} disabled={!leads?.length}>
            <Download className="mr-2 h-4 w-4" /> Ekspor
          </Button>
          <ImportLeadsDialog onDone={refresh} defaultCities={cities} />
          <CreateLeadDialog onCreated={refresh} />
        </div>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
          <span className="mr-1 text-sm font-medium">{selected.size} dipilih</span>
          <Select onValueChange={(value) => bulkPatch({ stage: value as LeadStage })} disabled={bulkBusy}>
            <SelectTrigger className="h-8 w-[150px] bg-background text-xs">
              <SelectValue placeholder="Ubah tahap" />
            </SelectTrigger>
            <SelectContent>
              {LEAD_STAGES.map((stage) => <SelectItem key={stage.key} value={stage.key}>{stage.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select onValueChange={(value) => bulkPatch({ owner_pic_id: value })} disabled={bulkBusy}>
            <SelectTrigger className="h-8 w-[170px] bg-background text-xs">
              <SelectValue placeholder="Assign PIC" />
            </SelectTrigger>
            <SelectContent>
              {owners.filter((owner) => owner.status === "active").map((owner) => (
                <SelectItem key={owner.id} value={owner.id}>{owner.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {myPIC && (
            <Button size="sm" variant="outline" className="h-8 bg-background" disabled={bulkBusy} onClick={() => bulkPatch({ owner_pic_id: myPIC.id })}>
              Assign ke saya
            </Button>
          )}
          <Button size="sm" variant="ghost" className="h-8" disabled={bulkBusy} onClick={() => setSelected(new Set())}>
            Batal pilih
          </Button>
          {bulkBusy && <Loader2 className="h-4 w-4 animate-spin" />}
        </div>
      )}

      {focusContact && (
        <div className="flex items-center justify-between rounded-md border border-primary/40 bg-primary/5 px-3 py-2 text-sm">
          <span>Menampilkan lead yang tertaut ke percakapan WhatsApp.</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7"
            onClick={() => setFocusContact(null)}
          >
            Tampilkan semua
          </Button>
        </div>
      )}

      {/* Funnel header */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-9">
        <StatTile label="Total" value={stats?.total ?? 0} />
        {LEAD_STAGES.map((s) => (
          <StatTile
            key={s.key}
            label={s.label}
            value={stats?.by_stage?.[s.key] ?? 0}
            active={filter.stage === s.key}
            onClick={() =>
              setFilter((f) => ({
                ...f,
                stage: f.stage === s.key ? undefined : s.key,
              }))
            }
          />
        ))}
        <StatTile
          label="Mangkrak >7h"
          value={stats?.stale ?? 0}
          tone="warn"
          active={filter.stale_days === 7}
          onClick={() =>
            setFilter((f) => ({
              ...f,
              stale_days: f.stale_days ? undefined : 7,
            }))
          }
        />
        <StatTile label="Konversi" value={convRate} suffix="%" />
      </div>

      {/* Filters */}
      <div className="flex flex-row flex-wrap items-center gap-2 rounded-xl border bg-card p-3 shadow-sm">
        <form
          className="relative"
          onSubmit={(e) => {
            e.preventDefault();
            mutate();
          }}
        >
          <Search className="absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onBlur={() => mutate()}
            placeholder="Cari nama / nomor / kategori"
            className="h-8 w-56 pl-8"
          />
        </form>
        <FilterSelect
          placeholder="Semua kota"
          value={filter.city}
          onChange={(v) => setFilter((f) => ({ ...f, city: v }))}
          options={cities.map((c) => ({ key: c, label: c }))}
        />
        <FilterSelect
          placeholder="Semua fit"
          value={filter.fit}
          onChange={(v) => setFilter((f) => ({ ...f, fit: v as LeadFit }))}
          options={LEAD_FITS}
        />
        <FilterSelect
          placeholder="Semua prioritas"
          value={filter.priority}
          onChange={(v) =>
            setFilter((f) => ({ ...f, priority: v as LeadPriority }))
          }
          options={LEAD_PRIORITIES}
        />
        <FilterSelect
          placeholder="Semua mode"
          value={filter.app_mode}
          onChange={(v) =>
            setFilter((f) => ({ ...f, app_mode: v as LeadFilter["app_mode"] }))
          }
          options={LEAD_APP_MODES}
        />
        <FilterSelect
          placeholder="Semua PIC"
          value={filter.owner}
          onChange={(v) => setFilter((f) => ({ ...f, owner: v }))}
          options={owners.map((owner) => ({ key: owner.email, label: owner.name }))}
        />
        {myEmail && (
          <Button
            variant={mine ? "secondary" : "outline"}
            size="sm"
            className="h-8"
            onClick={() =>
              setFilter((f) => ({ ...f, owner: mine ? undefined : myEmail }))
            }
          >
            <UserRound className="mr-1 h-4 w-4" /> Lead saya
          </Button>
        )}
        {(filter.city ||
          filter.owner ||
          filter.fit ||
          filter.priority ||
          filter.app_mode ||
          filter.stage ||
          filter.stale_days) && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8"
            onClick={() => setFilter({})}
          >
            Reset
          </Button>
        )}
        <div className="ml-auto flex items-center gap-1 rounded-md border p-0.5">
          <Button
            size="sm"
            variant={view === "worklist" ? "secondary" : "ghost"}
            className="h-7 px-2"
            onClick={() => setView("worklist")}
          >
            <TableIcon className="mr-1 h-4 w-4" /> Worklist
          </Button>
          <Button
            size="sm"
            variant={view === "kanban" ? "secondary" : "ghost"}
            className="h-7 px-2"
            onClick={() => setView("kanban")}
          >
            <LayoutGrid className="mr-1 h-4 w-4" /> Kanban
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="text-sm text-muted-foreground">Memuat…</div>
      ) : !leads?.length ? (
        <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
          Belum ada lead cocok filter ini. Impor daftar riset lewat tombol Impor.
        </div>
      ) : view === "worklist" ? (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <input
                    type="checkbox"
                    aria-label="Pilih semua lead"
                    checked={Boolean(leads?.length) && (leads ?? []).every((lead) => selected.has(lead.id))}
                    onChange={(event) => setSelected(event.target.checked ? new Set((leads ?? []).map((lead) => lead.id)) : new Set())}
                    className="h-4 w-4 accent-primary"
                  />
                </TableHead>
                <TableHead>Bisnis</TableHead>
                <TableHead>Wilayah</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead>Fit</TableHead>
                <TableHead>Prioritas</TableHead>
                <TableHead>Tahap</TableHead>
                <TableHead>PIC</TableHead>
                <TableHead>Aktivitas</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.map((l) => {
                const age = daysSince(l.last_activity_at || l.created_at);
                const stale =
                  !TERMINAL.includes(l.stage) && age !== null && age >= 7;
                return (
                  <TableRow key={l.id}>
                    <TableCell>
                      <input
                        type="checkbox"
                        aria-label={`Pilih ${l.name || l.phone}`}
                        checked={selected.has(l.id)}
                        onChange={(event) => setSelected((current) => {
                          const next = new Set(current);
                          if (event.target.checked) next.add(l.id); else next.delete(l.id);
                          return next;
                        })}
                        className="h-4 w-4 accent-primary"
                      />
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">
                        {l.name || l.phone || "(tanpa nama)"}
                      </div>
                      <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                        {l.phone && <span>{l.phone}</span>}
                        {l.business_category && (
                          <span>· {l.business_category}</span>
                        )}
                      </div>
                      {l.use_case && (
                        <div className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                          {l.use_case}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {l.city && <div>{l.city}</div>}
                      {l.area && (
                        <div className="text-xs text-muted-foreground">
                          {l.area}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-xs">
                      {l.app_mode ? APP_MODE_LABEL[l.app_mode] ?? l.app_mode : "—"}
                    </TableCell>
                    <TableCell>
                      <InlineSelect
                        value={l.fit || ""}
                        placeholder="—"
                        options={LEAD_FITS}
                        onChange={(v) => patch(l.id, { fit: v as LeadFit })}
                        toneClass={l.fit ? FIT_TONE[l.fit] : ""}
                      />
                    </TableCell>
                    <TableCell>
                      <InlineSelect
                        value={l.priority || ""}
                        placeholder="—"
                        options={LEAD_PRIORITIES}
                        onChange={(v) =>
                          patch(l.id, { priority: v as LeadPriority })
                        }
                      />
                    </TableCell>
                    <TableCell>
                      <InlineSelect
                        value={l.stage}
                        options={LEAD_STAGES}
                        onChange={(v) => patch(l.id, { stage: v as LeadStage })}
                      />
                    </TableCell>
                    <TableCell>
                      <OwnerAssign
                        value={l.owner_pic_id}
                        legacyValue={l.owner_admin}
                        owners={owners}
                        myEmail={myEmail}
                        onChange={(ownerPICID) => patch(l.id, { owner_pic_id: ownerPICID })}
                      />
                    </TableCell>
                    <TableCell className="text-xs">
                      <Badge variant="outline" className="text-[10px]">
                        {SOURCE_LABEL[l.source] ?? l.source}
                      </Badge>
                      <div
                        className={
                          stale
                            ? "mt-1 font-medium text-amber-600"
                            : "mt-1 text-muted-foreground"
                        }
                      >
                        {age === null
                          ? "—"
                          : age === 0
                            ? "hari ini"
                            : `${age} hari lalu`}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          size="sm"
                          className="h-7 gap-1 bg-emerald-600 px-2 text-xs text-white hover:bg-emerald-700"
                          onClick={() => openWA(l)}
                          title="Chat via WhatsApp (wa.me)"
                        >
                          <MessageCircle className="h-3.5 w-3.5" /> WA
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          onClick={() => setDetailTarget(l)}
                          title="Lihat dan edit detail"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        {l.converted_tenant_id ? (
                          <Badge variant="secondary" className="text-[10px]">
                            Tenant
                          </Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            onClick={() => setConvertTarget(l)}
                          >
                            →Tenant
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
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
                    {l.business_category && (
                      <div className="text-xs text-muted-foreground">
                        {l.business_category}
                      </div>
                    )}
                    {l.city && (
                      <div className="text-xs text-muted-foreground">
                        {l.city}
                        {l.area ? ` · ${l.area}` : ""}
                      </div>
                    )}
                    <div className="mt-2 flex items-center gap-1">
                      {l.fit && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${FIT_TONE[l.fit]}`}
                        >
                          {l.fit}
                        </span>
                      )}
                      <Select
                        value={l.stage}
                        onValueChange={(v) =>
                          patch(l.id, { stage: v as LeadStage })
                        }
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
                      <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" onClick={() => setDetailTarget(l)} title="Edit detail">
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <ConvertLeadDialog
        lead={convertTarget}
        onClose={() => setConvertTarget(null)}
        onConverted={() => {
          setConvertTarget(null);
          refresh();
        }}
      />
      <LeadDetailDialog
        lead={detailTarget}
        owners={owners}
        onClose={() => setDetailTarget(null)}
        onSaved={() => {
          setDetailTarget(null);
          refresh();
        }}
      />
    </div>
  );
}

function OwnerAssign({
  value,
  legacyValue,
  owners,
  myEmail,
  onChange,
}: {
  value?: string;
  legacyValue: string;
  owners: PICMember[];
  myEmail: string;
  onChange: (ownerPICID: string) => void;
}) {
  const selected = owners.find((owner) => owner.id === value);
  const mine = owners.find(
    (owner) => owner.email.toLowerCase() === myEmail.toLowerCase(),
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 max-w-[140px] px-2 text-xs">
          <UserRound className="mr-1 h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{selected?.name || legacyValue || "—"}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-64 overflow-auto">
        {mine && (
          <DropdownMenuItem onClick={() => onChange(mine.id)}>
            Assign ke saya
          </DropdownMenuItem>
        )}
        {owners
          .filter((owner) => owner.id !== mine?.id && owner.status === "active")
          .map((owner) => (
            <DropdownMenuItem key={owner.id} onClick={() => onChange(owner.id)}>
              {owner.name}
              <span className="ml-1 text-xs text-muted-foreground">{owner.email}</span>
            </DropdownMenuItem>
          ))}
        <DropdownMenuSeparator />
        {value && (
          <DropdownMenuItem onClick={() => onChange("")}>
            Kosongkan
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function StatTile({
  label,
  value,
  active,
  tone,
  suffix,
  onClick,
}: {
  label: string;
  value: number;
  active?: boolean;
  tone?: "warn";
  suffix?: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`rounded-lg border p-2.5 text-left transition ${
        onClick ? "hover:border-primary/50 cursor-pointer" : "cursor-default"
      } ${active ? "border-primary bg-primary/5" : ""}`}
    >
      <div
        className={`text-lg font-semibold ${
          tone === "warn" && value > 0 ? "text-amber-600" : ""
        }`}
      >
        {value}
        {suffix ?? ""}
      </div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
    </button>
  );
}

function FilterSelect({
  placeholder,
  value,
  onChange,
  options,
}: {
  placeholder: string;
  value?: string;
  onChange: (v?: string) => void;
  options: { key: string; label: string }[];
}) {
  const ALL = "__all__";
  return (
    <Select
      value={value || ALL}
      onValueChange={(v) => onChange(v === ALL ? undefined : v)}
    >
      <SelectTrigger className="h-8 w-[150px] text-xs">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{placeholder}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.key} value={o.key}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function InlineSelect({
  value,
  options,
  onChange,
  placeholder,
  toneClass,
}: {
  value: string;
  options: { key: string; label: string }[];
  onChange: (v: string) => void;
  placeholder?: string;
  toneClass?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={`h-7 w-[110px] text-xs ${toneClass ?? ""}`}>
        <SelectValue placeholder={placeholder ?? "—"} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.key} value={o.key}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function OutreachTemplateDialog({
  value,
  onSave,
}: {
  value: string;
  onSave: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => setDraft(value), [value, open]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Settings2 className="mr-2 h-4 w-4" /> Template WA
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Template outreach WhatsApp</DialogTitle>
          <DialogDescription>
            Berlaku untuk browser ini. Placeholder: {"{nama}"}, {"{usaha}"}, {"{kategori}"}, {"{kota}"}, dan {"{area}"}.
          </DialogDescription>
        </DialogHeader>
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={7}
          className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
        <div className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
          Contoh hasil: {fillTemplate(draft, { name: "Klinik Sehat", business_category: "klinik", city: "Jakarta" } as Lead)}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setDraft(DEFAULT_OUTREACH_TEMPLATE)}>Pakai default</Button>
          <Button onClick={() => { onSave(draft); setOpen(false); toast.success("Template WhatsApp disimpan"); }}>
            Simpan template
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LeadDetailDialog({
  lead,
  owners,
  onClose,
  onSaved,
}: {
  lead: Lead | null;
  owners: PICMember[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    stage: "new" as LeadStage,
    owner_pic_id: "",
    fit: "" as LeadFit,
    priority: "" as LeadPriority,
    business_category: "",
    app_mode: "" as Lead["app_mode"],
    city: "",
    area: "",
    use_case: "",
    source_url: "",
    note: "",
  });

  useEffect(() => {
    if (!lead) return;
    setForm({
      stage: lead.stage,
      owner_pic_id: lead.owner_pic_id || "",
      fit: lead.fit || "",
      priority: lead.priority || "",
      business_category: lead.business_category || "",
      app_mode: lead.app_mode || "",
      city: lead.city || "",
      area: lead.area || "",
      use_case: lead.use_case || "",
      source_url: lead.source_url || "",
      note: lead.note || "",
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
    <Dialog open={Boolean(lead)} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{lead?.name || lead?.phone || "Detail lead"}</DialogTitle>
          <DialogDescription>
            {lead?.phone || "Tanpa nomor"} · {SOURCE_LABEL[lead?.source || ""] || lead?.source || "Sumber tidak diketahui"}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormSelect label="Tahap" value={form.stage} options={LEAD_STAGES} onChange={(stage) => setForm((old) => ({ ...old, stage: stage as LeadStage }))} />
            <FormSelect label="Fit" value={form.fit || "__empty__"} options={[{ key: "__empty__", label: "Belum dinilai" }, ...LEAD_FITS]} onChange={(fit) => setForm((old) => ({ ...old, fit: fit === "__empty__" ? "" : fit as LeadFit }))} />
            <FormSelect label="Prioritas" value={form.priority || "__empty__"} options={[{ key: "__empty__", label: "Belum diatur" }, ...LEAD_PRIORITIES]} onChange={(priority) => setForm((old) => ({ ...old, priority: priority === "__empty__" ? "" : priority as LeadPriority }))} />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">PIC / owner</Label>
            <FormSelect
              label=""
              value={form.owner_pic_id || "__empty__"}
              options={[{ key: "__empty__", label: "Tanpa PIC" }, ...owners.map((owner) => ({ key: owner.id, label: `${owner.name} · ${owner.email}` }))]}
              onChange={(owner_pic_id) => setForm((old) => ({ ...old, owner_pic_id: owner_pic_id === "__empty__" ? "" : owner_pic_id }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Kategori bisnis" value={form.business_category} onChange={(business_category) => setForm((old) => ({ ...old, business_category }))} />
            <FormSelect label="Mode aplikasi" value={form.app_mode || "__empty__"} options={[{ key: "__empty__", label: "Belum ditentukan" }, ...LEAD_APP_MODES]} onChange={(app_mode) => setForm((old) => ({ ...old, app_mode: app_mode === "__empty__" ? "" : app_mode as Lead["app_mode"] }))} />
            <Field label="Kota" value={form.city} onChange={(city) => setForm((old) => ({ ...old, city }))} />
            <Field label="Area" value={form.area} onChange={(area) => setForm((old) => ({ ...old, area }))} />
          </div>
          <Field label="Sumber URL" value={form.source_url} onChange={(source_url) => setForm((old) => ({ ...old, source_url }))} placeholder="https://…" />
          <div className="grid gap-1">
            <Label className="text-xs">Use case / kebutuhan</Label>
            <textarea value={form.use_case} onChange={(event) => setForm((old) => ({ ...old, use_case: event.target.value }))} rows={3} className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Catatan operasional</Label>
            <textarea value={form.note} onChange={(event) => setForm((old) => ({ ...old, note: event.target.value }))} rows={4} placeholder="Hasil kontak, keberatan, waktu follow-up, dan konteks lain…" className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" />
          </div>
          {lead && (
            <div className="grid gap-2 border-t pt-4">
              <div className="flex items-center gap-2 text-sm font-medium"><History className="h-4 w-4" />Riwayat & timeline</div>
              <LeadTimeline leadId={lead.id} />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Batal</Button>
          <Button onClick={save} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Simpan</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
  return <div className="grid gap-1"><Label className="text-xs">{label}</Label><Input value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} /></div>;
}

function FormSelect({ label, value, options, onChange }: { label: string; value: string; options: { key: string; label: string }[]; onChange: (value: string) => void }) {
  return <div className="grid gap-1"><Label className="text-xs">{label}</Label><Select value={value} onValueChange={onChange}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{options.map((option) => <SelectItem key={option.key} value={option.key}>{option.label}</SelectItem>)}</SelectContent></Select></div>;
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
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function activityDetail(activity: LeadActivity) {
  switch (activity.event_type) {
    case "stage_changed":
      return `${activity.from_value ? stageLabel(activity.from_value) : "—"} → ${stageLabel(activity.to_value)}`;
    case "assigned":
      return activity.to_value ? `Ke ${activity.to_value}` : "Dilepas ke pool";
    case "converted":
      return activity.to_value || "Lead dikonversi jadi tenant";
    default:
      return activity.to_value;
  }
}

function LeadTimeline({ leadId }: { leadId: string }) {
  const { data, isLoading } = useSWR(["lead-activities", leadId], () => listLeadActivities(leadId));
  if (isLoading) return <div className="text-sm text-muted-foreground">Memuat riwayat…</div>;
  if (!data?.length) return <div className="text-sm text-muted-foreground">Belum ada aktivitas tercatat.</div>;
  return (
    <ol className="relative space-y-4 border-l pl-4">
      {data.map((activity) => {
        const detail = activityDetail(activity);
        return (
          <li key={activity.id} className="relative">
            <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary" />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{ACTIVITY_LABEL[activity.event_type] ?? activity.event_type}</span>
              <span className="text-xs text-muted-foreground">{formatActivityTime(activity.created_at)}</span>
            </div>
            {detail && <div className="mt-0.5 whitespace-pre-wrap text-sm text-muted-foreground">{detail}</div>}
            {(activity.pic_name || activity.actor_email) && (
              <div className="mt-0.5 text-xs text-muted-foreground">oleh {activity.pic_name || activity.actor_email}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function CreateLeadDialog({ onCreated }: { onCreated: () => void }) {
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
      setForm({ name: "", phone: "", business_category: "", city: "", note: "" });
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
            <div className="grid gap-1">
              <Label className="text-xs">Kota</Label>
              <Input
                value={form.city}
                onChange={(e) =>
                  setForm((f) => ({ ...f, city: e.target.value }))
                }
              />
            </div>
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Kategori</Label>
            <Input
              value={form.business_category}
              onChange={(e) =>
                setForm((f) => ({ ...f, business_category: e.target.value }))
              }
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
