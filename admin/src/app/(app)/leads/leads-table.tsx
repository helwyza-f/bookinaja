"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR, { useSWRConfig } from "swr";
import { toast } from "sonner";
import {
  Download,
  Loader2,
  MessageCircle,
  MoreHorizontal,
  Phone,
  Search,
  X,
} from "lucide-react";
import {
  getLeadTable,
  patchLead,
  LEAD_FITS,
  LEAD_STAGES,
  type LeadFit,
  type LeadStage,
  type LeadStatus,
  type LeadTableFilter,
  type TableLead,
} from "@/lib/wa-crm";
import { useOptionalWACall } from "@/components/wa-call";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ConvertLeadDialog } from "./convert-dialog";
import { LeadDetailDialog } from "./detail-dialog";
import {
  DEFAULT_OUTREACH_TEMPLATE,
  outcomeLabel,
  waMeUrl,
  waPhone,
  type OutreachChannel,
} from "./outreach";
import { PhoneDialog } from "./phone-dialog";
import { OutreachResultDialog } from "./result-dialog";
import { LEAD_STATUSES, StatusBadge, statusLabel } from "./status";

const PAGE = 50;
const ALL = "__all__";

const isMobileNumber = (lead: TableLead) =>
  /^628\d{7,12}$/.test(lead.phone_norm || "");

// 62812… / +62812… → 0812-3456-7890
function displayPhone(lead: TableLead) {
  const digits = waPhone(lead);
  if (!digits.startsWith("628")) return lead.phone;
  return `0${digits.slice(2)}`.replace(/^(\d{4})(\d{4})(\d+)$/, "$1-$2-$3");
}

function shortDate(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: sameYear ? undefined : "numeric",
  });
}

function relativeDay(iso?: string) {
  if (!iso) return "";
  const start = (d: Date) => new Date(d).setHours(0, 0, 0, 0);
  const days = Math.round(
    (start(new Date()) - start(new Date(iso))) / 86_400_000,
  );
  if (days === 0) return "Hari ini";
  if (days === 1) return "Kemarin";
  if (days > 1 && days < 30) return `${days} hari lalu`;
  return shortDate(iso);
}

// Siapa yang terakhir menghubungi. "admin" = akun owner.
function handlerLabel(key: string, name: string) {
  return key === "admin" ? "Admin" : name || key;
}

// Kontak terakhir: chat masuk atau hasil yang dicatat, mana yang terbaru.
function lastContact(lead: TableLead) {
  const inbound = lead.last_inbound_at || "";
  const out = lead.last_contacted_at || "";
  if (inbound && (!out || new Date(inbound) > new Date(out)))
    return {
      title: "Chat masuk",
      when: relativeDay(inbound),
      note: lead.last_inbound_text,
    };
  if (out)
    return {
      title: lead.last_contact_outcome
        ? outcomeLabel(lead.last_contact_outcome, lead.last_contact_channel)
        : "Dihubungi",
      when: relativeDay(out),
      note: lead.last_remark,
    };
  return null;
}

export function LeadsTable({
  limited,
  initialFilter,
}: {
  // Tim outreach: tanpa ekspor, WA Inbox, dan urusan tenant.
  limited: boolean;
  initialFilter?: LeadTableFilter;
}) {
  const router = useRouter();
  const waCall = useOptionalWACall();
  const { mutate: mutateAll } = useSWRConfig();
  const [filter, setFilter] = useState<LeadTableFilter>(initialFilter ?? {});
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<{
    lead: TableLead;
    channel: OutreachChannel;
  } | null>(null);
  const [phoneTarget, setPhoneTarget] = useState<TableLead | null>(null);
  const [detail, setDetail] = useState<TableLead | null>(null);
  const [convert, setConvert] = useState<TableLead | null>(null);

  function apply(patch: LeadTableFilter) {
    setFilter((old) => ({ ...old, ...patch }));
    setPage(0);
    setSelected(new Set());
  }

  useEffect(() => {
    const t = setTimeout(() => {
      setFilter((old) =>
        (old.q ?? "") === search.trim() ? old : { ...old, q: search.trim() },
      );
      setPage(0);
      setSelected(new Set());
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const { data, error, isValidating, mutate } = useSWR(
    ["lead-table", filter, page],
    () => getLeadTable({ ...filter, limit: PAGE, offset: page * PAGE }),
    { refreshInterval: 30000, keepPreviousData: true },
  );

  // Baris terakhir di halaman ini pindah status → mundur ke halaman berisi.
  useEffect(() => {
    if (data && page > 0 && page * PAGE >= data.total)
      setPage(Math.max(0, Math.ceil(data.total / PAGE) - 1));
  }, [data, page]);

  function refresh() {
    void mutate();
    void mutateAll(
      (key) =>
        key === "lead-stats" ||
        (Array.isArray(key) && ["lead-table", "outreach-summary"].includes(key[0])),
    );
  }

  function chat(lead: TableLead) {
    if (lead.contact_id && !limited) {
      router.push(`/wa-inbox?contact=${lead.contact_id}`);
      return;
    }
    // Pesan perkenalan hanya untuk kontak pertama.
    const tpl = lead.last_contacted_at
      ? ""
      : data?.template || DEFAULT_OUTREACH_TEMPLATE;
    window.open(waMeUrl(lead, tpl), "_blank", "noopener");
    setTarget({ lead, channel: "whatsapp" });
  }

  function call(lead: TableLead) {
    if (lead.contact_id && waCall)
      void waCall.callContact(lead.contact_id, lead.name || lead.phone);
    else window.location.href = `tel:+${waPhone(lead)}`;
    setTarget({ lead, channel: "call" });
  }

  async function bulkPatch(payload: Parameters<typeof patchLead>[1]) {
    setBusy(true);
    const results = await Promise.allSettled(
      Array.from(selected, (id) => patchLead(id, payload)),
    );
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed) toast.error(`${failed} dari ${results.length} lead gagal diubah`);
    else toast.success(`${results.length} lead diperbarui`);
    setSelected(new Set());
    setBusy(false);
    refresh();
  }

  async function exportCSV() {
    setBusy(true);
    try {
      const all = await getLeadTable({ ...filter, limit: 5000 });
      const head = [
        "Nama", "Nomor", "Jenis usaha", "Kelompok", "Kota", "Area", "Status", "Ditangani",
        "Kontak terakhir", "Hasil terakhir", "Catatan kontak", "Follow-up", "Catatan",
      ];
      const rows = all.leads.map((l) => [
        l.name, l.phone, l.business_category, l.category_group, l.city, l.area,
        statusLabel(l.status),
        handlerLabel(l.handler, l.handler_name),
        l.last_contacted_at?.slice(0, 10),
        l.last_contact_outcome &&
          outcomeLabel(l.last_contact_outcome, l.last_contact_channel),
        l.last_remark,
        l.next_follow_up_at?.slice(0, 10),
        l.note,
      ]);
      const csv = [head, ...rows]
        .map((row) =>
          row
            .map((v) => {
              const text = String(v ?? "");
              // Cegah isi yang dibaca Excel sebagai rumus (nomor +62 aman).
              const safe = /^[=@-]|^\+(?!\d)/.test(text) ? `'${text}` : text;
              return `"${safe.replaceAll('"', '""')}"`;
            })
            .join(","),
        )
        .join("\n");
      const url = URL.createObjectURL(
        new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Gagal mengekspor");
    } finally {
      setBusy(false);
    }
  }

  function toggle(id: string, on: boolean) {
    setSelected((old) => {
      const next = new Set(old);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  if (error && !data)
    return (
      <div className="rounded-xl border border-dashed p-8 text-center text-sm">
        <p>Daftar gagal dimuat.</p>
        <Button className="mt-3" variant="outline" onClick={() => mutate()}>
          Coba lagi
        </Button>
      </div>
    );
  if (!data)
    return <div className="text-sm text-muted-foreground">Memuat…</div>;

  const leads = data.leads;
  const allCount = Object.values(data.counts).reduce((a, b) => a + (b ?? 0), 0);
  const statusOptions = LEAD_STATUSES.filter(
    (s) => (data.counts[s.key] ?? 0) > 0 || filter.status === s.key,
  );
  const filtered = Boolean(
    filter.status || filter.city || filter.group || filter.handler || filter.fit ||
      filter.q || filter.batch_id || filter.contact_id,
  );
  const quotaDone = data.done_today >= data.quota;

  function reset() {
    setSearch("");
    setFilter({});
    setPage(0);
    setSelected(new Set());
  }

  const contactButtons = (lead: TableLead) => {
    const noPhone = lead.status === "no_phone";
    const canCall =
      Boolean(waPhone(lead)) && lead.last_contact_outcome !== "wrong_number";
    return (
      <>
        {noPhone ? (
          <Button size="sm" onClick={() => setPhoneTarget(lead)}>
            Isi nomor
          </Button>
        ) : (
          (isMobileNumber(lead) || (lead.contact_id && !limited)) && (
            <Button
              size="sm"
              disabled={limited && quotaDone && lead.status === "new"}
              variant={
                ["reply", "follow_up", "interested", "new"].includes(lead.status)
                  ? "default"
                  : "outline"
              }
              onClick={() => chat(lead)}
            >
              <MessageCircle /> <span className="md:hidden">WhatsApp</span>
              <span className="hidden md:inline">WA</span>
            </Button>
          )
        )}
        {canCall && (
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={`Telepon ${lead.name || lead.phone}`}
            title="Telepon"
            onClick={() => call(lead)}
          >
            <Phone />
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Menu ${lead.name || lead.phone}`}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setDetail(lead)}>
              Detail & riwayat
            </DropdownMenuItem>
            {!noPhone && !lead.contact_id && (
              <DropdownMenuItem onSelect={() => setPhoneTarget(lead)}>
                Ganti nomor
              </DropdownMenuItem>
            )}
            {!limited &&
              (lead.converted_tenant_id ? (
                <DropdownMenuItem asChild>
                  <Link href={`/tenants/${lead.converted_tenant_id}`}>
                    Buka tenant
                  </Link>
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => setConvert(lead)}>
                  Hubungkan ke tenant
                </DropdownMenuItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    );
  };

  const contactInfo = (lead: TableLead): ReactNode => {
    const last = lastContact(lead);
    if (!last) return <span className="text-muted-foreground">-</span>;
    return (
      <>
        <div>
          {last.title}
          <span className="text-muted-foreground"> · {last.when}</span>
        </div>
        {last.note && (
          <div
            className="line-clamp-1 text-xs text-muted-foreground"
            title={last.note}
          >
            “{last.note}”
          </div>
        )}
      </>
    );
  };

  const followUp = (lead: TableLead) => {
    if (!lead.next_follow_up_at || lead.status === "lost") return null;
    const late =
      new Date(lead.next_follow_up_at) < new Date(new Date().setHours(0, 0, 0, 0));
    return (
      <span
        className={
          lead.status === "follow_up"
            ? "font-medium text-amber-700 dark:text-amber-300"
            : ""
        }
      >
        {shortDate(lead.next_follow_up_at)}
        {late && " (lewat)"}
      </span>
    );
  };

  const nameButton = (lead: TableLead) => (
    <button
      type="button"
      onClick={() => setDetail(lead)}
      className="text-left font-medium hover:text-primary hover:underline"
    >
      {lead.name || lead.phone || "(tanpa nama)"}
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
        <span>
          <span className="text-muted-foreground">Prospek baru hari ini: </span>
          <span className="font-medium tabular-nums">
            {data.done_today} dari {data.quota}
          </span>
        </span>
        <span>
          <span className="text-muted-foreground">Sisa belum dihubungi: </span>
          <span className="font-medium tabular-nums">{data.ready_left}</span>
        </span>
        {quotaDone && (
          <span className="text-amber-700 dark:text-amber-300">
            Batas hari ini tercapai. Prospek baru lanjut besok supaya nomor
            WhatsApp tidak diblokir; follow-up tetap bisa.
          </span>
        )}
      </div>

      {/* Status: tombol di layar lebar, pilihan di HP */}
      <div className="hidden flex-wrap gap-1.5 md:flex">
        <StatusChip
          label="Semua"
          count={allCount}
          active={!filter.status}
          onClick={() => apply({ status: undefined })}
        />
        {statusOptions.map((s) => (
          <StatusChip
            key={s.key}
            label={s.label}
            dot={s.dot}
            count={data.counts[s.key] ?? 0}
            active={filter.status === s.key}
            onClick={() => apply({ status: s.key })}
          />
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
        <div className="relative col-span-2 md:w-64">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau nomor"
            aria-label="Cari lead"
            className="pl-8"
          />
        </div>
        <FilterSelect
          className="col-span-2 md:hidden"
          all={`Semua status (${allCount})`}
          label="Status"
          value={filter.status}
          options={statusOptions.map((s) => ({
            key: s.key,
            label: `${s.label} (${data.counts[s.key] ?? 0})`,
          }))}
          onChange={(v) => apply({ status: v as LeadStatus | undefined })}
        />
        <FilterSelect
          all="Semua kota"
          label="Kota"
          value={filter.city}
          options={data.cities.map((c) => ({ key: c, label: c }))}
          onChange={(city) => apply({ city })}
        />
        <FilterSelect
          all="Semua jenis usaha"
          label="Jenis usaha"
          value={filter.group}
          options={[
            ...data.groups.map((g) => g.name),
            "Lainnya",
            "Belum diisi",
          ].map((g) => ({ key: g, label: g }))}
          onChange={(group) => apply({ group })}
        />
        <FilterSelect
          all="Semua suhu"
          label="Suhu"
          value={filter.fit}
          options={LEAD_FITS}
          onChange={(v) => apply({ fit: v as LeadFit | undefined })}
        />
        <FilterSelect
          all="Ditangani siapa saja"
          label="Ditangani"
          value={filter.handler}
          options={data.handlers.map((h) => ({
            key: h.key,
            label: handlerLabel(h.key, h.name),
          }))}
          onChange={(handler) => apply({ handler })}
        />
        {filtered && (
          <Button variant="ghost" onClick={reset}>
            <X /> Hapus filter
          </Button>
        )}
        {!limited && (
          <Button
            variant="outline"
            className="md:ml-auto"
            disabled={busy || !leads.length}
            onClick={exportCSV}
          >
            <Download /> Ekspor
          </Button>
        )}
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
          <span className="text-sm font-medium">{selected.size} dipilih</span>
          <BulkSelect
            label="Ubah status"
            options={LEAD_STAGES}
            disabled={busy}
            onPick={(v) => bulkPatch({ stage: v as LeadStage })}
          />
          <BulkSelect
            label="Ubah suhu"
            options={LEAD_FITS}
            disabled={busy}
            onPick={(v) => bulkPatch({ fit: v as LeadFit })}
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => setSelected(new Set())}
          >
            Batal pilih
          </Button>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        </div>
      )}

      {leads.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          {filtered
            ? "Tidak ada lead yang cocok dengan filter ini."
            : "Belum ada lead."}
        </div>
      ) : (
        <>
          <ul className="divide-y rounded-xl border bg-card md:hidden">
            {leads.map((lead) => (
              <li key={lead.id} className="space-y-2 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {nameButton(lead)}
                    <div className="text-xs text-muted-foreground">
                      {[lead.business_category, lead.city]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    <div className="text-xs tabular-nums text-muted-foreground">
                      {displayPhone(lead) || "Tanpa nomor"}
                    </div>
                  </div>
                  <StatusBadge status={lead.status} />
                </div>
                {lastContact(lead) && (
                  <div className="text-sm">{contactInfo(lead)}</div>
                )}
                {lead.handler && (
                  <div className="text-sm">
                    <span className="text-muted-foreground">Ditangani: </span>
                    {handlerLabel(lead.handler, lead.handler_name)}
                  </div>
                )}
                {followUp(lead) && (
                  <div className="text-sm">
                    <span className="text-muted-foreground">Follow-up: </span>
                    {followUp(lead)}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  {contactButtons(lead)}
                </div>
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 pl-4">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua lead di halaman ini"
                      checked={leads.every((l) => selected.has(l.id))}
                      onChange={(e) =>
                        setSelected(
                          new Set(
                            e.target.checked ? leads.map((l) => l.id) : [],
                          ),
                        )
                      }
                      className="h-4 w-4 accent-primary"
                    />
                  </TableHead>
                  <TableHead>Bisnis</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Jenis & kota</TableHead>
                  <TableHead>Kontak terakhir</TableHead>
                  <TableHead>Ditangani</TableHead>
                  <TableHead className="pr-4 text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leads.map((lead) => (
                  <TableRow key={lead.id}>
                    <TableCell className="pl-4">
                      <input
                        type="checkbox"
                        aria-label={`Pilih ${lead.name || lead.phone}`}
                        checked={selected.has(lead.id)}
                        onChange={(e) => toggle(lead.id, e.target.checked)}
                        className="h-4 w-4 accent-primary"
                      />
                    </TableCell>
                    <TableCell
                      className="min-w-48 max-w-64 whitespace-normal"
                    >
                      {nameButton(lead)}
                      {lead.fit === "high" && (
                        <span title="Panas"> 🔥</span>
                      )}
                      <div className="text-xs tabular-nums text-muted-foreground">
                        {displayPhone(lead) || "Tanpa nomor"}
                      </div>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={lead.status} />
                      {followUp(lead) && (
                        <div className="mt-1 text-xs">
                          <span className="text-muted-foreground">
                            Follow-up{" "}
                          </span>
                          {followUp(lead)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="min-w-36 max-w-52 whitespace-normal">
                      <div>{lead.business_category || "-"}</div>
                      <div className="text-xs text-muted-foreground">
                        {lead.city}
                      </div>
                    </TableCell>
                    <TableCell className="min-w-40 max-w-64 whitespace-normal">
                      {contactInfo(lead)}
                    </TableCell>
                    <TableCell className="max-w-28 truncate">
                      {handlerLabel(lead.handler, lead.handler_name) || (
                        <span className="text-muted-foreground">-</span>
                      )}
                    </TableCell>
                    <TableCell className="pr-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {contactButtons(lead)}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
            <span className="tabular-nums">
              {page * PAGE + 1}–{page * PAGE + leads.length} dari {data.total}{" "}
              lead
              {isValidating && (
                <Loader2 className="ml-2 inline h-3.5 w-3.5 animate-spin" />
              )}
            </span>
            {data.total > PAGE && (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page === 0}
                  onClick={() => {
                    setPage((p) => p - 1);
                    setSelected(new Set());
                  }}
                >
                  Sebelumnya
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={(page + 1) * PAGE >= data.total}
                  onClick={() => {
                    setPage((p) => p + 1);
                    setSelected(new Set());
                  }}
                >
                  Berikutnya
                </Button>
              </div>
            )}
          </div>
        </>
      )}

      <OutreachResultDialog
        target={target}
        onClose={() => setTarget(null)}
        onSaved={() => {
          setTarget(null);
          refresh();
        }}
      />
      <PhoneDialog
        lead={phoneTarget}
        onClose={() => setPhoneTarget(null)}
        onSaved={() => {
          setPhoneTarget(null);
          refresh();
        }}
      />
      <LeadDetailDialog
        lead={detail}
        limited={limited}
        onClose={() => setDetail(null)}
        onSaved={() => {
          setDetail(null);
          refresh();
        }}
      />
      {!limited && (
        <ConvertLeadDialog
          lead={convert}
          onClose={() => setConvert(null)}
          onConverted={() => {
            setConvert(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function StatusChip({
  label,
  count,
  dot,
  active,
  onClick,
}: {
  label: string;
  count: number;
  dot?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm ${
        active
          ? "border-primary bg-primary/10 font-medium"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
      }`}
    >
      {dot && <span className={`h-2 w-2 rounded-full ${dot}`} />}
      {label}
      <span className="tabular-nums">{count}</span>
    </button>
  );
}

function FilterSelect({
  all,
  label,
  value,
  options,
  onChange,
  className = "",
}: {
  all: string;
  label: string;
  value?: string;
  options: { key: string; label: string }[];
  onChange: (value?: string) => void;
  className?: string;
}) {
  return (
    <Select
      value={value || ALL}
      onValueChange={(v) => onChange(v === ALL ? undefined : v)}
    >
      <SelectTrigger
        aria-label={label}
        className={`w-full md:w-auto md:min-w-36 ${className}`}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{all}</SelectItem>
        {options.map((o) => (
          <SelectItem key={o.key} value={o.key}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function BulkSelect({
  label,
  options,
  disabled,
  onPick,
}: {
  label: string;
  options: { key: string; label: string }[];
  disabled: boolean;
  onPick: (value: string) => void;
}) {
  return (
    <Select value="" onValueChange={onPick} disabled={disabled}>
      <SelectTrigger size="sm" className="bg-background" aria-label={label}>
        <SelectValue placeholder={label} />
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
