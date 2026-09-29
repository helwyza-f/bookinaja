"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import { toast } from "sonner";
import { getCookie } from "cookies-next";
import { Plus, Loader2, LayoutGrid, Table as TableIcon, MessageCircle, Search, UserRound } from "lucide-react";
import {
  listLeads,
  createLead,
  patchLead,
  getLeadStats,
  LEAD_STAGES,
  LEAD_FITS,
  LEAD_PRIORITIES,
  LEAD_APP_MODES,
  type Lead,
  type LeadStage,
  type LeadFit,
  type LeadPriority,
  type LeadFilter,
} from "@/lib/wa-crm";
import { PLATFORM_EMAIL_COOKIE } from "@/lib/api";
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
  const [filter, setFilter] = useState<LeadFilter>({});
  const [q, setQ] = useState("");
  const [convertTarget, setConvertTarget] = useState<Lead | null>(null);
  const myEmail = (getCookie(PLATFORM_EMAIL_COOKIE) as string) || "";

  const effFilter = useMemo<LeadFilter>(
    () => (focusContact ? { contact_id: focusContact } : filter),
    [focusContact, filter],
  );

  const swrKey = useMemo(
    () => ["leads", JSON.stringify(effFilter), q] as const,
    [effFilter, q],
  );
  const { data: leads, isLoading, mutate } = useSWR(
    swrKey,
    () => listLeads({ ...effFilter, q: q.trim() || undefined }),
    { refreshInterval: 20000 },
  );
  const { data: stats, mutate: mutateStats } = useSWR("lead-stats", getLeadStats, {
    refreshInterval: 30000,
  });

  function refresh() {
    mutate();
    mutateStats();
  }

  const cities = useMemo(
    () =>
      Object.keys(stats?.by_city ?? {})
        .filter((c) => c && c !== "(tanpa kota)")
        .sort(),
    [stats],
  );

  const owners = useMemo(() => {
    const set = new Set<string>();
    for (const l of leads ?? []) if (l.owner_admin) set.add(l.owner_admin);
    if (myEmail) set.add(myEmail);
    return Array.from(set).sort();
  }, [leads, myEmail]);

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
          <ImportLeadsDialog onDone={refresh} defaultCities={cities} />
          <CreateLeadDialog onCreated={refresh} />
        </div>
      </div>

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
          options={owners.map((o) => ({ key: o, label: o }))}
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
                        value={l.owner_admin}
                        owners={owners}
                        myEmail={myEmail}
                        onChange={(owner) => patch(l.id, { owner_admin: owner })}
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
                        {l.contact_id && (
                          <Button
                            asChild
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            title="Buka chat WA"
                          >
                            <Link href={`/wa-inbox?contact=${l.contact_id}`}>
                              <MessageCircle className="h-4 w-4" />
                            </Link>
                          </Button>
                        )}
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
    </div>
  );
}

function OwnerAssign({
  value,
  owners,
  myEmail,
  onChange,
}: {
  value: string;
  owners: string[];
  myEmail: string;
  onChange: (owner: string) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 max-w-[140px] px-2 text-xs">
          <UserRound className="mr-1 h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{value || "—"}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-64 overflow-auto">
        {myEmail && (
          <DropdownMenuItem onClick={() => onChange(myEmail)}>
            Assign ke saya
          </DropdownMenuItem>
        )}
        {owners
          .filter((o) => o !== myEmail)
          .map((o) => (
            <DropdownMenuItem key={o} onClick={() => onChange(o)}>
              {o}
            </DropdownMenuItem>
          ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => {
            const v = window.prompt("PIC (email/nama):", value || "");
            if (v !== null) onChange(v.trim());
          }}
        >
          Lainnya…
        </DropdownMenuItem>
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
