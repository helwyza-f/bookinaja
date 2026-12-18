"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import { toast } from "sonner";
import {
  Download,
  Pencil,
  Plus,
  Loader2,
  MessageCircle,
  Phone,
  Search,
  Settings2,
  History,
  Flame,
  CalendarClock,
  Inbox,
  Target,
} from "lucide-react";
import { useWACall } from "@/components/wa-call";
import { waSourceLabel } from "@/lib/wa-crm";
import {
  DEFAULT_OUTREACH_TEMPLATE,
  fillTemplate,
  getOutreachTemplate,
  setOutreachTemplate,
  waMeUrl,
} from "./outreach";
import {
  listLeadsPage,
  createLead,
  patchLead,
  getLeadStats,
  listLeadActivities,
  recordLeadOutreach,
  LEAD_STAGES,
  LEAD_FITS,
  type Lead,
  type LeadStage,
  type LeadFit,
  type LeadFilter,
  type LeadActivity,
  type OutreachOutcome,
} from "@/lib/wa-crm";
import { getLeadsToday, type TodayLead } from "@/lib/wa-crm";
import { ImportLeadsDialog } from "./import-dialog";
import { ConvertLeadDialog } from "./convert-dialog";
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
  const [filter, setFilter] = useState<LeadFilter>(() => {
    const followUp = search.get("follow_up");
    return followUp === "due" ? { follow_up: "due" as const } : {};
  });
  // Tab: "today" = daftar kerja harian (bawaan), "all" = tabel semua lead.
  const [tab, setTab] = useState<"today" | "all">(() =>
    search.get("contact") || search.get("follow_up") ? "all" : "today",
  );
  const waCall = useWACall();
  const [q, setQ] = useState("");
  const [convertTarget, setConvertTarget] = useState<Lead | null>(null);
  const [detailTarget, setDetailTarget] = useState<Lead | null>(null);
  const [outreachTarget, setOutreachTarget] = useState<{
    lead: Lead;
    channel: "call" | "whatsapp";
  } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [outreachTpl, setOutreachTpl] = useState(DEFAULT_OUTREACH_TEMPLATE);

  useEffect(() => setOutreachTpl(getOutreachTemplate()), []);

  const effFilter = useMemo<LeadFilter>(
    () => (focusContact ? { contact_id: focusContact } : filter),
    [focusContact, filter],
  );

  const swrKey = useMemo(
    () => ["leads", JSON.stringify(effFilter), q] as const,
    [effFilter, q],
  );
  const PAGE = 100;
  const [page, setPage] = useState(0);
  useEffect(() => {
    setSelected(new Set());
    setPage(0);
  }, [swrKey]);
  const {
    data: leadsPage,
    isLoading,
    mutate,
  } = useSWR(
    [...swrKey, page],
    () =>
      listLeadsPage({
        ...effFilter,
        q: q.trim() || undefined,
        limit: PAGE,
        offset: page * PAGE,
      }),
    { refreshInterval: 20000, keepPreviousData: true },
  );
  const leads = leadsPage?.leads;
  const totalLeads = leadsPage?.total ?? 0;
  const { data: stats, mutate: mutateStats } = useSWR(
    "lead-stats",
    getLeadStats,
    {
      refreshInterval: 30000,
    },
  );
  const provinces = useMemo(
    () => Object.keys(stats?.by_province ?? {}).sort(),
    [stats],
  );
  const batches = stats?.batches ?? [];
  const { data: today, mutate: mutateToday } = useSWR(
    "leads-today",
    getLeadsToday,
    {
      refreshInterval: 30000,
    },
  );

  function refresh() {
    mutate();
    mutateStats();
    mutateToday();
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
      toast.error(
        "Sebagian aksi massal gagal. Muat ulang untuk melihat hasil terbaru.",
      );
      refresh();
    } finally {
      setBulkBusy(false);
    }
  }

  function exportCSV() {
    const rows = leads ?? [];
    if (!rows.length) return;
    const fields: (keyof Lead)[] = [
      "name",
      "phone",
      "business_category",
      "city",
      "province",
      "rating",
      "review_count",
      "fit",
      "stage",
      "source",
      "maps_url",
      "note",
    ];
    const csv = [
      fields.join(","),
      ...rows.map((lead) =>
        fields
          .map(
            (field) => `"${String(lead[field] ?? "").replaceAll('"', '""')}"`,
          )
          .join(","),
      ),
    ].join("\n");
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
    );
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

  const convRate = useMemo(() => {
    const won = stats?.by_stage?.won ?? 0;
    const total = stats?.total ?? 0;
    return total > 0 ? Math.round((won / total) * 100) : 0;
  }, [stats]);

  async function patch(id: string, payload: Parameters<typeof patchLead>[1]) {
    try {
      await patchLead(id, payload);
      refresh();
    } catch {
      toast.error("Gagal memperbarui lead");
    }
  }

  // Lead dari chat WA → buka percakapannya di WA Inbox (tercatat). Prospek
  // tanpa chat → wa.me dgn template outreach (lewat HP), lalu catat hasilnya.
  function openWA(l: Lead) {
    if (l.contact_id) {
      window.location.href = `/wa-inbox?contact=${l.contact_id}`;
      return;
    }
    const url = waMeUrl(l, outreachTpl);
    if (!url) {
      toast.error("Lead ini belum punya nomor telepon");
      return;
    }
    window.open(url, "_blank", "noopener");
    setOutreachTarget({ lead: l, channel: "whatsapp" });
  }

  function startCall(l: Lead) {
    // Lead dari chat WA → telepon WhatsApp dari browser (fitur Calling).
    if (l.contact_id) {
      void waCall.callContact(l.contact_id, l.name || l.phone);
      setOutreachTarget({ lead: l, channel: "call" });
      return;
    }
    const phone = (l.phone_norm || l.phone || "").replace(/[^0-9+]/g, "");
    if (!phone) {
      toast.error("Lead ini belum punya nomor telepon");
      return;
    }
    window.location.href = `tel:${phone}`;
    setOutreachTarget({ lead: l, channel: "call" });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Leads</h1>
          <p className="text-sm text-muted-foreground">
            Siapa yang perlu dibalas & dihubungi hari ini, lalu catat hasil dan
            jadwal follow-up.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <OutreachTemplateDialog
            value={outreachTpl}
            onSave={(v) => {
              setOutreachTemplate(v);
              setOutreachTpl(getOutreachTemplate());
            }}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={exportCSV}
            disabled={!leads?.length}
          >
            <Download className="mr-2 h-4 w-4" /> Ekspor
          </Button>
          <ImportLeadsDialog onDone={refresh} defaultCities={cities} />
          <CreateLeadDialog onCreated={refresh} />
        </div>
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
          <span className="mr-1 text-sm font-medium">
            {selected.size} dipilih
          </span>
          <Select
            onValueChange={(value) => bulkPatch({ stage: value as LeadStage })}
            disabled={bulkBusy}
          >
            <SelectTrigger className="h-8 w-[150px] bg-background text-xs">
              <SelectValue placeholder="Ubah tahap" />
            </SelectTrigger>
            <SelectContent>
              {LEAD_STAGES.map((stage) => (
                <SelectItem key={stage.key} value={stage.key}>
                  {stage.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            onValueChange={(value) => bulkPatch({ fit: value as LeadFit })}
            disabled={bulkBusy}
          >
            <SelectTrigger className="h-8 w-[150px] bg-background text-xs">
              <SelectValue placeholder="Ubah suhu" />
            </SelectTrigger>
            <SelectContent>
              {LEAD_FITS.map((fit) => (
                <SelectItem key={fit.key} value={fit.key}>
                  {fit.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="ghost"
            className="h-8"
            disabled={bulkBusy}
            onClick={() => setSelected(new Set())}
          >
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

      <div className="flex items-center gap-1 rounded-lg border bg-muted/40 p-1 text-sm w-fit">
        <button
          type="button"
          onClick={() => setTab("today")}
          className={`rounded-md px-3 py-1.5 ${tab === "today" ? "bg-background font-medium shadow-sm" : "text-muted-foreground"}`}
        >
          Hari ini
          {today &&
            today.unanswered.length +
              today.follow_ups.length +
              today.hot_idle.length +
              today.prospects.length >
              0 && (
              <Badge className="ml-2 h-5 px-1.5 text-[10px]">
                {today.unanswered.length +
                  today.follow_ups.length +
                  today.hot_idle.length +
                  today.prospects.length}
              </Badge>
            )}
        </button>
        <button
          type="button"
          onClick={() => setTab("all")}
          className={`rounded-md px-3 py-1.5 ${tab === "all" ? "bg-background font-medium shadow-sm" : "text-muted-foreground"}`}
        >
          Semua lead
        </button>
      </div>

      {tab === "today" ? (
        <TodayView
          data={today}
          onChat={openWA}
          onCall={startCall}
          onDetail={setDetailTarget}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-7">
            <StatTile
              label="Semua lead"
              value={stats?.total ?? 0}
              active={!filter.stage && !filter.stale_days && !filter.follow_up}
              onClick={() =>
                setFilter((f) => ({
                  ...f,
                  stage: undefined,
                  stale_days: undefined,
                  follow_up: undefined,
                }))
              }
            />
            {LEAD_STAGES.filter((stage) =>
              ["new", "contacted", "demo"].includes(stage.key),
            ).map((s) => (
              <StatTile
                key={s.key}
                label={s.label}
                value={stats?.by_stage?.[s.key] ?? 0}
                active={filter.stage === s.key}
                onClick={() =>
                  setFilter((f) => ({
                    ...f,
                    stage: f.stage === s.key ? undefined : s.key,
                    stale_days: undefined,
                    follow_up: undefined,
                  }))
                }
              />
            ))}
            <StatTile
              label="Follow-up jatuh tempo"
              value={stats?.follow_up_due ?? 0}
              tone="warn"
              active={filter.follow_up === "due"}
              onClick={() =>
                setFilter((f) => ({
                  ...f,
                  follow_up: f.follow_up ? undefined : "due",
                  stage: undefined,
                  stale_days: undefined,
                }))
              }
            />
            <StatTile
              label="Belum disentuh >7h"
              value={stats?.stale ?? 0}
              tone="warn"
              active={filter.stale_days === 7}
              onClick={() =>
                setFilter((f) => ({
                  ...f,
                  stale_days: f.stale_days ? undefined : 7,
                  follow_up: undefined,
                }))
              }
            />
            <StatTile label="Konversi" value={convRate} suffix="%" />
          </div>

          <div className="flex flex-row flex-wrap items-center gap-2 rounded-xl border bg-card p-3 shadow-sm">
            <form
              className="relative w-full sm:w-auto"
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
                className="h-9 w-full pl-8 sm:h-8 sm:w-56"
              />
            </form>
            {provinces.length > 0 && (
              <FilterSelect
                placeholder="Semua provinsi"
                value={filter.province}
                onChange={(v) => setFilter((f) => ({ ...f, province: v }))}
                options={provinces.map((p) => ({ key: p, label: p }))}
              />
            )}
            <FilterSelect
              placeholder="Semua kota"
              value={filter.city}
              onChange={(v) => setFilter((f) => ({ ...f, city: v }))}
              options={cities.map((c) => ({ key: c, label: c }))}
            />
            <FilterSelect
              placeholder="Semua tahap"
              value={filter.stage}
              onChange={(v) =>
                setFilter((f) => ({ ...f, stage: v as LeadStage }))
              }
              options={LEAD_STAGES}
            />
            <FilterSelect
              placeholder="Semua suhu"
              value={filter.fit}
              onChange={(v) => setFilter((f) => ({ ...f, fit: v as LeadFit }))}
              options={LEAD_FITS}
            />
            {batches.length > 0 && (
              <FilterSelect
                placeholder="Semua impor"
                value={filter.batch_id}
                onChange={(v) => setFilter((f) => ({ ...f, batch_id: v }))}
                options={batches.map((b) => ({
                  key: b.id,
                  label:
                    `${new Date(b.created_at).toLocaleDateString("id-ID", { day: "numeric", month: "short" })} · ${b.total} · ${b.cities || "-"}`.slice(
                      0,
                      48,
                    ),
                }))}
              />
            )}
            {(filter.city ||
              filter.province ||
              filter.batch_id ||
              filter.owner ||
              filter.fit ||
              filter.priority ||
              filter.app_mode ||
              filter.stage ||
              filter.stale_days ||
              filter.follow_up) && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8"
                onClick={() => setFilter({})}
              >
                Reset
              </Button>
            )}
          </div>

          {isLoading ? (
            <div className="text-sm text-muted-foreground">Memuat…</div>
          ) : !leads?.length ? (
            <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
              Belum ada lead cocok filter ini. Impor daftar riset lewat tombol
              Impor.
            </div>
          ) : (
            <>
              {/* HP: kartu per lead, tombol besar */}
              <ul className="space-y-2 md:hidden">
                {leads.map((l) => {
                  const age = daysSince(l.last_contacted_at);
                  return (
                    <li key={l.id} className="rounded-xl border bg-card p-3">
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${l.name || l.phone}`}
                          checked={selected.has(l.id)}
                          onChange={(event) =>
                            setSelected((current) => {
                              const next = new Set(current);
                              if (event.target.checked) next.add(l.id);
                              else next.delete(l.id);
                              return next;
                            })
                          }
                          className="mt-1 h-4 w-4 shrink-0 accent-primary"
                        />
                        <button
                          type="button"
                          onClick={() => setDetailTarget(l)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate font-medium">
                            {l.name || l.phone || "(tanpa nama)"}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {[l.business_category, l.city]
                              .filter(Boolean)
                              .join(" · ") || l.phone}
                            {(l.rating ?? 0) > 0 && (
                              <>
                                {" "}
                                · ★ {l.rating?.toFixed(1)} (
                                {l.review_count ?? 0})
                              </>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-muted-foreground">
                            {age === null
                              ? "Belum dihubungi"
                              : age === 0
                                ? "Dihubungi hari ini"
                                : `Dihubungi ${age} hari lalu`}
                            {l.next_follow_up_at && (
                              <span className="font-medium text-primary">
                                {" "}
                                · Follow-up{" "}
                                {formatActivityTime(l.next_follow_up_at)}
                              </span>
                            )}
                          </div>
                        </button>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <InlineSelect
                          value={l.stage}
                          options={LEAD_STAGES}
                          onChange={(v) =>
                            patch(l.id, { stage: v as LeadStage })
                          }
                        />
                        <InlineSelect
                          value={l.fit || ""}
                          placeholder="Suhu"
                          options={LEAD_FITS}
                          onChange={(v) => patch(l.id, { fit: v as LeadFit })}
                        />
                      </div>
                      <div className="mt-2 grid grid-cols-3 gap-2">
                        <Button
                          size="sm"
                          className="h-9 gap-1"
                          onClick={() => startCall(l)}
                        >
                          <Phone className="h-4 w-4" /> Telepon
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-9 gap-1 text-emerald-700"
                          onClick={() => openWA(l)}
                        >
                          <MessageCircle className="h-4 w-4" />{" "}
                          {l.contact_id ? "Chat" : "WA"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-9 gap-1"
                          onClick={() => setDetailTarget(l)}
                        >
                          <Pencil className="h-4 w-4" /> Detail
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="hidden overflow-x-auto rounded-md border md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">
                        <input
                          type="checkbox"
                          aria-label="Pilih semua lead"
                          checked={
                            Boolean(leads?.length) &&
                            (leads ?? []).every((lead) => selected.has(lead.id))
                          }
                          onChange={(event) =>
                            setSelected(
                              event.target.checked
                                ? new Set((leads ?? []).map((lead) => lead.id))
                                : new Set(),
                            )
                          }
                          className="h-4 w-4 accent-primary"
                        />
                      </TableHead>
                      <TableHead>Bisnis</TableHead>
                      <TableHead>Tahap</TableHead>
                      <TableHead>Suhu</TableHead>
                      <TableHead>Terakhir</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {leads.map((l) => {
                      const age = daysSince(l.last_contacted_at);
                      const staleAge = daysSince(
                        l.last_activity_at || l.created_at,
                      );
                      const stale =
                        !TERMINAL.includes(l.stage) &&
                        staleAge !== null &&
                        staleAge >= 7;
                      return (
                        <TableRow key={l.id}>
                          <TableCell>
                            <input
                              type="checkbox"
                              aria-label={`Pilih ${l.name || l.phone}`}
                              checked={selected.has(l.id)}
                              onChange={(event) =>
                                setSelected((current) => {
                                  const next = new Set(current);
                                  if (event.target.checked) next.add(l.id);
                                  else next.delete(l.id);
                                  return next;
                                })
                              }
                              className="h-4 w-4 accent-primary"
                            />
                          </TableCell>
                          <TableCell>
                            <button
                              type="button"
                              onClick={() => setDetailTarget(l)}
                              className="text-left font-medium hover:text-primary hover:underline"
                              title="Lihat detail lead"
                            >
                              {l.name || l.phone || "(tanpa nama)"}
                            </button>
                            <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                              {l.phone && <span>{l.phone}</span>}
                              {l.business_category && (
                                <span>· {l.business_category}</span>
                              )}
                              {l.city && <span>· {l.city}</span>}
                              {(l.rating ?? 0) > 0 && (
                                <span>
                                  · ★ {l.rating?.toFixed(1)}
                                  {(l.review_count ?? 0) > 0 &&
                                    ` (${l.review_count})`}
                                </span>
                              )}
                              {l.maps_url && (
                                <a
                                  href={l.maps_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-primary underline-offset-2 hover:underline"
                                >
                                  · Maps
                                </a>
                              )}
                            </div>
                            {l.contact_id && (
                              <Badge
                                variant="outline"
                                className="mt-1 text-[10px]"
                              >
                                Chat WA
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell>
                            <InlineSelect
                              value={l.stage}
                              options={LEAD_STAGES}
                              onChange={(v) =>
                                patch(l.id, { stage: v as LeadStage })
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <InlineSelect
                              value={l.fit || ""}
                              placeholder="-"
                              options={LEAD_FITS}
                              onChange={(v) =>
                                patch(l.id, { fit: v as LeadFit })
                              }
                            />
                          </TableCell>
                          <TableCell className="text-xs">
                            <div
                              className={
                                stale
                                  ? "mt-1 font-medium text-amber-600"
                                  : "mt-1 text-muted-foreground"
                              }
                            >
                              {age === null
                                ? "Belum dihubungi"
                                : age === 0
                                  ? "hari ini"
                                  : `${age} hari lalu`}
                            </div>
                            {l.last_contact_outcome && (
                              <div className="mt-1 text-[10px] text-muted-foreground">
                                {outcomeLabel(l.last_contact_outcome)}
                              </div>
                            )}
                            {l.next_follow_up_at && (
                              <div className="mt-1 text-[10px] font-medium text-primary">
                                Follow-up{" "}
                                {formatActivityTime(l.next_follow_up_at)}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                size="sm"
                                className="h-8 gap-1 px-2 text-xs"
                                onClick={() => startCall(l)}
                                title={
                                  l.contact_id
                                    ? "Telepon via WhatsApp"
                                    : "Telepon dan catat hasil"
                                }
                              >
                                <Phone className="h-3.5 w-3.5" /> Telepon
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 gap-1 px-2 text-xs text-emerald-700"
                                onClick={() => openWA(l)}
                                title={
                                  l.contact_id
                                    ? "Buka chat di WA Inbox"
                                    : "Chat via WhatsApp (wa.me)"
                                }
                              >
                                <MessageCircle className="h-3.5 w-3.5" />{" "}
                                {l.contact_id ? "Chat" : "WA"}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-8 gap-1"
                                onClick={() => setDetailTarget(l)}
                                title="Lihat detail & catat hasil"
                              >
                                <Pencil className="h-3.5 w-3.5" /> Detail
                              </Button>
                              {l.converted_tenant_id ? (
                                <Link
                                  href={`/tenants/${l.converted_tenant_id}`}
                                  title="Buka halaman tenant"
                                >
                                  <Badge
                                    variant="secondary"
                                    className="text-[10px]"
                                  >
                                    Tenant
                                  </Badge>
                                </Link>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-8 px-2 text-xs"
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
            </>
          )}
          {totalLeads > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                Menampilkan {page * PAGE + 1}–
                {Math.min((page + 1) * PAGE, totalLeads)} dari{" "}
                {totalLeads.toLocaleString("id-ID")} lead
              </span>
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7"
                  disabled={page === 0}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Sebelumnya
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7"
                  disabled={(page + 1) * PAGE >= totalLeads}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Berikutnya
                </Button>
              </div>
            </div>
          )}
        </>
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
        onClose={() => setDetailTarget(null)}
        onSaved={() => {
          setDetailTarget(null);
          refresh();
        }}
      />
      <OutreachResultDialog
        target={outreachTarget}
        onClose={() => setOutreachTarget(null)}
        onSaved={() => {
          setOutreachTarget(null);
          refresh();
        }}
      />
    </div>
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
      <SelectTrigger className="h-8 w-[calc(50%-0.25rem)] text-xs sm:w-[150px]">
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
      <SelectTrigger
        className={`h-8 w-full text-xs md:h-7 md:w-[110px] ${toneClass ?? ""}`}
      >
        <SelectValue placeholder={placeholder ?? "-"} />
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
            Berlaku untuk browser ini. Placeholder: {"{nama}"}, {"{usaha}"},{" "}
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
            onClick={() => {
              onSave(draft);
              setOpen(false);
              toast.success("Template WhatsApp disimpan");
            }}
          >
            Simpan template
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const OUTREACH_OUTCOMES: { key: OutreachOutcome; label: string }[] = [
  { key: "connected", label: "Tersambung" },
  { key: "interested", label: "Tertarik" },
  { key: "callback", label: "Minta dihubungi lagi" },
  { key: "no_answer", label: "Tidak diangkat" },
  { key: "busy", label: "Sibuk" },
  { key: "not_interested", label: "Tidak tertarik" },
  { key: "wrong_number", label: "Nomor salah" },
];

function outcomeLabel(value: string) {
  return OUTREACH_OUTCOMES.find((item) => item.key === value)?.label ?? value;
}

function OutreachResultDialog({
  target,
  onClose,
  onSaved,
}: {
  target: { lead: Lead; channel: "call" | "whatsapp" } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [outcome, setOutcome] = useState<OutreachOutcome>("connected");
  const [remark, setRemark] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    setOutcome("connected");
    setRemark("");
    setFollowUp("");
  }, [target]);

  async function save() {
    if (!target) return;
    setSaving(true);
    try {
      await recordLeadOutreach(target.lead.id, {
        channel: target.channel,
        outcome,
        remark: remark.trim(),
        next_follow_up_at: followUp
          ? new Date(followUp).toISOString()
          : undefined,
      });
      toast.success("Hasil kontak tersimpan");
      onSaved();
    } catch {
      toast.error("Gagal menyimpan hasil kontak");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            Catat hasil {target?.channel === "call" ? "telepon" : "WhatsApp"}
          </DialogTitle>
          <DialogDescription>
            {target?.lead.name || target?.lead.phone} · simpan hasil agar
            riwayat dan follow-up tetap akurat.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <FormSelect
            label="Hasil kontak"
            value={outcome}
            options={OUTREACH_OUTCOMES}
            onChange={(value) => setOutcome(value as OutreachOutcome)}
          />
          <div className="grid gap-1">
            <Label className="text-xs">Remarks singkat</Label>
            <textarea
              value={remark}
              onChange={(event) => setRemark(event.target.value)}
              rows={3}
              autoFocus
              placeholder="Contoh: owner tertarik, minta demo fitur kasir…"
              className="w-full resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Jadwal follow-up (opsional)</Label>
            <Input
              type="datetime-local"
              value={followUp}
              onChange={(event) => setFollowUp(event.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Lewati
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Simpan
            hasil
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LeadDetailDialog({
  lead,
  onClose,
  onSaved,
}: {
  lead: Lead | null;
  onClose: () => void;
  onSaved: () => void;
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
                  {outcomeLabel(lead.last_contact_outcome || "-")}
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
            Batal
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Simpan
          </Button>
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
      const [outcome, remark, followUpRaw] = activity.to_value.split("|");
      const channel = activity.from_value === "call" ? "Telepon" : "WhatsApp";
      const followUp = followUpRaw?.startsWith("followup:")
        ? ` · Follow-up ${formatActivityTime(followUpRaw.slice(9))}`
        : "";
      return `${channel} · ${outcomeLabel(outcome)}${remark ? ` · ${remark}` : ""}${followUp}`;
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
      setForm({
        name: "",
        phone: "",
        business_category: "",
        city: "",
        note: "",
      });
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

function TodayView({
  data,
  onChat,
  onCall,
  onDetail,
}: {
  data?: {
    unanswered: TodayLead[];
    follow_ups: TodayLead[];
    hot_idle: TodayLead[];
    prospects: TodayLead[];
    prospect_quota: number;
    prospects_done: number;
  };
  onChat: (l: Lead) => void;
  onCall: (l: Lead) => void;
  onDetail: (l: Lead) => void;
}) {
  if (!data)
    return <div className="text-sm text-muted-foreground">Memuat…</div>;
  const empty =
    !data.unanswered.length &&
    !data.follow_ups.length &&
    !data.hot_idle.length &&
    !data.prospects.length;
  if (empty) {
    return (
      <div className="rounded-xl border border-dashed p-10 text-center">
        <div className="text-2xl">🎉</div>
        <div className="mt-2 font-medium">Semua beres untuk hari ini</div>
        <p className="mt-1 text-sm text-muted-foreground">
          Tidak ada chat yang menunggu, follow-up jatuh tempo, atau lead panas
          yang terlupa.
        </p>
      </div>
    );
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <TodaySection
        icon={<Inbox className="h-4 w-4 text-emerald-600" />}
        title="Chat belum dibalas"
        hint="Lead yang chat dan belum dibalas tim (balasan bot tak dihitung)."
        items={data.unanswered}
        render={(l) => (
          <>
            {l.last_inbound_text && (
              <div className="line-clamp-2 text-xs">
                “{l.last_inbound_text}”
              </div>
            )}
            <div className="text-[11px] text-muted-foreground">
              {l.last_inbound_at && <>Masuk {relTime(l.last_inbound_at)}</>}
              {l.wa_source && (
                <>
                  {" "}
                  ·{" "}
                  {waSourceLabel({
                    source: l.wa_source,
                    source_detail: l.wa_source_detail,
                  })}
                </>
              )}
            </div>
          </>
        )}
        onChat={onChat}
        onCall={onCall}
        onDetail={onDetail}
      />
      <TodaySection
        icon={<CalendarClock className="h-4 w-4 text-amber-600" />}
        title="Follow-up hari ini"
        hint="Jadwal follow-up hari ini atau yang sudah lewat."
        items={data.follow_ups}
        render={(l) => (
          <div className="text-[11px] text-muted-foreground">
            {l.next_follow_up_at && (
              <span
                className={
                  new Date(l.next_follow_up_at) < new Date()
                    ? "font-medium text-amber-600"
                    : ""
                }
              >
                Jadwal {formatActivityTime(l.next_follow_up_at)}
              </span>
            )}
            {l.last_contact_outcome && (
              <> · terakhir: {outcomeLabel(l.last_contact_outcome)}</>
            )}
          </div>
        )}
        onChat={onChat}
        onCall={onCall}
        onDetail={onDetail}
      />
      <TodaySection
        icon={<Flame className="h-4 w-4 text-rose-500" />}
        title="Lead panas terlupa"
        hint="Suhu 🔥 Panas tapi belum disentuh 3 hari atau lebih."
        items={data.hot_idle}
        render={(l) => (
          <div className="text-[11px] text-muted-foreground">
            Terakhir disentuh {relTime(l.last_activity_at || l.created_at)}
            {l.business_category && <> · {l.business_category}</>}
          </div>
        )}
        onChat={onChat}
        onCall={onCall}
        onDetail={onDetail}
      />
      <TodaySection
        icon={<Target className="h-4 w-4 text-sky-600" />}
        title={`Prospek baru hari ini · ${data.prospects_done}/${data.prospect_quota}`}
        hint="Hasil impor yang belum pernah dihubungi, terpanas & ulasan terbanyak dulu. Dibatasi per hari agar nomor tetap aman."
        items={data.prospects}
        render={(l) => (
          <div className="text-[11px] text-muted-foreground">
            {[l.business_category, l.city].filter(Boolean).join(" · ")}
            {(l.rating ?? 0) > 0 && (
              <>
                {" "}
                · ★ {l.rating?.toFixed(1)} ({l.review_count ?? 0})
              </>
            )}
            {l.maps_url && (
              <>
                {" · "}
                <a
                  href={l.maps_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  Maps
                </a>
              </>
            )}
          </div>
        )}
        onChat={onChat}
        onCall={onCall}
        onDetail={onDetail}
      />
    </div>
  );
}

function TodaySection({
  icon,
  title,
  hint,
  items,
  render,
  onChat,
  onCall,
  onDetail,
}: {
  icon: React.ReactNode;
  title: string;
  hint: string;
  items: TodayLead[];
  render: (l: TodayLead) => React.ReactNode;
  onChat: (l: Lead) => void;
  onCall: (l: Lead) => void;
  onDetail: (l: Lead) => void;
}) {
  return (
    <section className="flex flex-col rounded-xl border bg-card">
      <div className="border-b px-4 py-3">
        <div className="flex items-center gap-2 font-medium">
          {icon}
          {title}
          <Badge variant="secondary" className="ml-auto">
            {items.length}
          </Badge>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      </div>
      {items.length === 0 ? (
        <div className="px-4 py-6 text-center text-xs text-muted-foreground">
          Kosong 👍
        </div>
      ) : (
        <ul className="divide-y">
          {items.map((l) => (
            <li key={l.id} className="space-y-1.5 px-4 py-3">
              <button
                type="button"
                className="text-left"
                onClick={() => onDetail(l)}
              >
                <div className="font-medium leading-tight">
                  {l.name || l.phone || "(tanpa nama)"}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {l.phone}
                  {l.fit === "high" && " · 🔥"}
                  {" · "}
                  {LEAD_STAGES.find((x) => x.key === l.stage)?.label ?? l.stage}
                </div>
              </button>
              {render(l)}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 px-2 text-xs text-emerald-700"
                  onClick={() => onChat(l)}
                >
                  <MessageCircle className="h-3.5 w-3.5" />{" "}
                  {l.contact_id ? "Buka chat" : "WA"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 px-2 text-xs"
                  onClick={() => onCall(l)}
                >
                  <Phone className="h-3.5 w-3.5" /> Telepon
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 px-2 text-xs"
                  onClick={() => onDetail(l)}
                >
                  <Pencil className="h-3.5 w-3.5" /> Detail
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function relTime(iso?: string) {
  if (!iso) return "-";
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "baru saja";
  if (m < 60) return `${m} mnt lalu`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} jam lalu`;
  return `${Math.floor(h / 24)} hari lalu`;
}
