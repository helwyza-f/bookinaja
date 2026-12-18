"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import { toast } from "sonner";
import {
  Send,
  Loader2,
  Settings2,
  MessageSquare,
  FileText,
  Search,
  StickyNote,
  Paperclip,
  X,
  Plus,
  ArrowLeft,
  Phone,
} from "lucide-react";
import {
  listWAThreads,
  listWAAccounts,
  saveWAAccount,
  getWAThread,
  getContactTenants,
  getLeadByContact,
  LEAD_STAGES,
  replyWA,
  listWATemplates,
  createWATemplate,
  patchWAContact,
  markWAThreadRead,
  setWAOptOut,
  addWANote,
  fetchWAMediaObjectURL,
  CONTACT_STATUSES,
  waSourceLabel,
  type WAThread,
  type WATemplate,
  type WAContactStatus,
  type WAThreadFilter,
  type WANote,
  type WAAccount,
} from "@/lib/wa-crm";
import { useWAInboxRealtime } from "@/lib/wa-realtime";
import { listPICMembers, type PICMember } from "@/lib/crm-team";
import { WABotDialog } from "@/components/wa-bot-dialog";
import { useWACall } from "@/components/wa-call";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

function fmtTime(s?: string) {
  if (!s) return "";
  return new Date(s).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// "Trial · sisa 5 hari" / "Pro · aktif" / "Pro · habis".
function tenantPlanLabel(t: { plan: string; status: string; period_end?: string }) {
  const plan = t.plan ? t.plan[0].toUpperCase() + t.plan.slice(1) : "Tanpa paket";
  if (t.status === "suspended") return `${plan} · suspend`;
  if (t.status === "inactive") return `${plan} · habis`;
  if (t.status === "trial") {
    const left = t.period_end
      ? Math.max(0, Math.ceil((new Date(t.period_end).getTime() - Date.now()) / 86_400_000))
      : 0;
    return `Trial · sisa ${left} hari`;
  }
  return `${plan} · aktif`;
}

export default function WAInboxPage() {
  return (
    <Suspense fallback={null}>
      <WAInboxInner />
    </Suspense>
  );
}

function WAInboxInner() {
  const { data: accounts } = useSWR("wa-accounts", listWAAccounts);
  const search = useSearchParams();
  const deepContact = search.get("contact");
  const [deepDone, setDeepDone] = useState(false);
  const [filter, setFilter] = useState<WAThreadFilter>({});
  const threadsKey = useMemo(
    () => ["wa-threads", filter.status ?? "", filter.unread ? "1" : "", filter.q ?? ""],
    [filter],
  );
  const {
    data: threads,
    isLoading,
    mutate: mutateThreads,
  } = useSWR(threadsKey, () => listWAThreads(filter), { refreshInterval: 15000 });

  const [selected, setSelected] = useState<WAThread | null>(null);
  const hasAccount = (accounts?.length ?? 0) > 0;

  // Realtime: pesan masuk → refresh daftar + toast bila bukan thread yang dibuka.
  // Event panggilan (wa.call.*) ditangani WACallProvider di layout.
  useWAInboxRealtime((e) => {
    if (e.type.startsWith("wa.call.")) {
      if (e.type === "wa.call.ended") mutateThreads();
      return;
    }
    mutateThreads();
    const s = e.summary;
    if (s && s.contact_id !== selected?.contact.id) {
      toast.message(`💬 ${s.profile_name || s.wa_phone || "Pesan baru"}`, {
        description: s.preview || "Pesan WhatsApp baru",
      });
    }
  });

  async function handleSelect(t: WAThread) {
    setSelected(t);
    if (t.unread_in > 0) {
      try {
        await markWAThreadRead(t.contact.id);
        mutateThreads();
      } catch {
        /* diamkan; buka thread juga mark-read di server */
      }
    }
  }

  // Deep-link dari halaman Leads: ?contact=<id> → buka thread terkait sekali.
  useEffect(() => {
    if (deepDone || !deepContact || !threads?.length) return;
    const t = threads.find((th) => th.contact.id === deepContact);
    if (t) {
      handleSelect(t);
      setDeepDone(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepContact, threads, deepDone]);

  return (
    <div className="-m-4 flex h-[calc(100dvh-4rem)] flex-col gap-3 p-2 md:m-0 md:h-[calc(100dvh-7rem)] md:p-0">
      <div className={`flex items-center justify-between gap-2 ${selected ? "hidden md:flex" : "flex"}`}>
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold">WhatsApp Inbox</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <WABotDialog />
          <AccountDialog configured={hasAccount} account={accounts?.[0]} />
        </div>
      </div>

      {!hasAccount ? (
        <Card>
          <CardHeader>
            <CardTitle>Belum ada nomor WhatsApp terhubung</CardTitle>
            <CardDescription>
              Hubungkan WABA Bookinaja dulu (phone_number_id + access token dari
              Meta) lewat tombol &quot;Pengaturan WABA&quot; di kanan atas.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="grid min-h-0 flex-1 gap-3 overflow-hidden md:grid-cols-[300px_1fr] xl:grid-cols-[340px_1fr]">
          {/* Mobile: tampilkan daftar ATAU percakapan (toggle by selected). Desktop: keduanya. */}
          <div className={`min-h-0 ${selected ? "hidden md:flex" : "flex"}`}>
            <ThreadList
              threads={threads ?? []}
              loading={isLoading}
              selectedId={selected?.contact.id}
              onSelect={handleSelect}
              filter={filter}
              onFilterChange={setFilter}
            />
          </div>
          <div className={`min-h-0 ${selected ? "flex" : "hidden md:flex"}`}>
            <Conversation
              thread={selected}
              onBack={() => setSelected(null)}
              onSent={() => {
                mutateThreads();
              }}
              onContactChange={() => mutateThreads()}
            />
          </div>
        </div>
      )}
    </div>
  );
}

const MEDIA_TYPES = ["image", "document", "audio", "video", "sticker"];
const MEDIA_LABEL: Record<string, string> = {
  image: "🖼️ Foto",
  document: "📎 Dokumen",
  audio: "🎵 Audio",
  video: "🎬 Video",
  sticker: "Stiker",
};

const STATUS_META: Record<WAContactStatus, { label: string; dot: string }> = {
  open: { label: "Terbuka", dot: "bg-emerald-500" },
  pending: { label: "Menunggu", dot: "bg-amber-500" },
  resolved: { label: "Selesai", dot: "bg-muted-foreground/40" },
};

function ThreadList({
  threads,
  loading,
  selectedId,
  onSelect,
  filter,
  onFilterChange,
}: {
  threads: WAThread[];
  loading: boolean;
  selectedId?: string;
  onSelect: (t: WAThread) => void;
  filter: WAThreadFilter;
  onFilterChange: (f: WAThreadFilter) => void;
}) {
  const [q, setQ] = useState(filter.q ?? "");
  // Debounce pencarian → filter.q.
  useEffect(() => {
    const id = setTimeout(() => onFilterChange({ ...filter, q: q.trim() || undefined }), 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const statusFilters: { key?: WAContactStatus; label: string }[] = [
    { key: undefined, label: "Semua" },
    ...CONTACT_STATUSES.map((s) => ({ key: s.key, label: s.label })),
  ];

  return (
    <Card className="flex h-full w-full flex-col gap-0 overflow-hidden py-0">
      <div className="space-y-2 border-b p-3">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nama / nomor…"
            className="pl-8"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {statusFilters.map((s) => (
            <button
              key={s.label}
              onClick={() => onFilterChange({ ...filter, status: s.key })}
              className={`rounded-full border px-2.5 py-0.5 text-xs ${
                filter.status === s.key
                  ? "border-primary bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-muted"
              }`}
            >
              {s.label}
            </button>
          ))}
          <button
            onClick={() => onFilterChange({ ...filter, unread: !filter.unread })}
            className={`ml-auto rounded-full border px-2.5 py-0.5 text-xs ${
              filter.unread
                ? "border-primary bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            Belum dibaca
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="p-4 text-sm text-muted-foreground">Memuat…</div>
        ) : threads.length === 0 ? (
          <div className="p-4 text-sm text-muted-foreground">
            Belum ada percakapan.
          </div>
        ) : (
          threads.map((t) => {
            const st = STATUS_META[t.contact.status] ?? STATUS_META.open;
            const unread = t.unread_in > 0;
            return (
              <button
                key={t.contact.id}
                onClick={() => onSelect(t)}
                className={`flex w-full flex-col gap-0.5 border-b px-4 py-3 text-left hover:bg-muted/60 ${
                  selectedId === t.contact.id ? "bg-muted" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} title={st.label} />
                    <span className={`truncate ${unread ? "font-semibold" : "font-medium"}`}>
                      {t.contact.profile_name || t.contact.wa_phone}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {unread && (
                      <span className="min-w-[18px] rounded-full bg-primary px-1.5 text-center text-[10px] font-semibold text-primary-foreground">
                        {t.unread_in}
                      </span>
                    )}
                    <span className="text-xs text-muted-foreground">{fmtTime(t.last_at)}</span>
                  </span>
                </div>
                <span
                  className={`truncate text-sm ${unread ? "text-foreground" : "text-muted-foreground"}`}
                >
                  {t.last_direction === "out" ? "Anda: " : ""}
                  {t.last_message || "-"}
                </span>
                <span className="truncate text-[11px] text-muted-foreground/80">
                  {waSourceLabel(t.contact)}
                </span>
                {(t.contact.assignee || t.contact.tags?.length > 0) && (
                  <span className="mt-0.5 flex flex-wrap items-center gap-1">
                    {t.contact.assignee && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        @{t.contact.assignee}
                      </span>
                    )}
                    {t.contact.tags?.map((tag) => (
                      <span
                        key={tag}
                        className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary"
                      >
                        {tag}
                      </span>
                    ))}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </Card>
  );
}

function Conversation({
  thread,
  onSent,
  onContactChange,
  onBack,
}: {
  thread: WAThread | null;
  onSent: () => void;
  onContactChange: () => void;
  onBack?: () => void;
}) {
  const contactId = thread?.contact.id;
  const { data, isLoading, mutate } = useSWR(
    contactId ? ["wa-thread", contactId] : null,
    () => getWAThread(contactId!),
    { refreshInterval: 10000 },
  );
  const { data: linkedLead } = useSWR(
    contactId ? ["lead-by-contact", contactId] : null,
    () => getLeadByContact(contactId!),
  );
  const { data: linkedTenants = [] } = useSWR(
    contactId ? ["tenants-by-contact", contactId] : null,
    () => getContactTenants(contactId!),
  );
  const { data: picMembers = [] } = useSWR("crm-pic-members", listPICMembers);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [showTools, setShowTools] = useState(false); // panel PIC, tag, tenant lain
  const waCall = useWACall();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [data?.messages?.length]);

  if (!thread) {
    return (
      <Card className="hidden h-full w-full items-center justify-center text-muted-foreground md:flex">
        <div className="flex flex-col items-center gap-2">
          <MessageSquare className="h-8 w-8" />
          <span>Pilih percakapan untuk membalas</span>
        </div>
      </Card>
    );
  }

  const windowOpen = data?.window_open ?? false;
  // Pesan + riwayat panggilan, urut waktu.
  type TimelineItem =
    | { kind: "msg"; at: string; msg: NonNullable<typeof data>["messages"][number] }
    | { kind: "call"; at: string; call: NonNullable<NonNullable<typeof data>["calls"]>[number] };
  const timeline: TimelineItem[] = [
    ...(data?.messages ?? []).map((m) => ({ kind: "msg" as const, at: m.created_at, msg: m })),
    ...(data?.calls ?? []).map((c) => ({ kind: "call" as const, at: c.created_at, call: c })),
  ].sort((x, y) => x.at.localeCompare(y.at));
  const contact = data?.contact ?? thread.contact;

  async function patch(payload: {
    status?: WAContactStatus;
    assignee?: string;
    tags?: string[];
  }) {
    if (!contactId) return;
    try {
      await patchWAContact(contactId, payload);
      await mutate();
      onContactChange();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } };
      toast.error(err?.response?.data?.error || "Gagal memperbarui");
    }
  }

  async function send() {
    if (!body.trim() || !contactId) return;
    setSending(true);
    try {
      await replyWA(contactId, { kind: "text", body: body.trim() });
      setBody("");
      await mutate();
      onSent();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { code?: string; error?: string } } };
      if (err?.response?.data?.code === "window_closed") {
        toast.error(
          "Di luar 24 jam window, pelanggan harus chat dulu, atau kirim template.",
        );
      } else {
        toast.error(err?.response?.data?.error || "Gagal mengirim pesan");
      }
    } finally {
      setSending(false);
    }
  }

  const leadChip = linkedLead && (
    <Link
      href={`/leads?contact=${contactId}`}
      className="flex shrink-0 items-center gap-1 rounded-full border border-primary/40 bg-primary/5 px-2.5 py-0.5 text-xs text-primary hover:bg-primary/10"
      title={`Buka di CRM Leads: ${linkedLead.name || linkedLead.phone || "tanpa nama"}`}
    >
      🎯 <span className="font-medium">Lead</span>
      <span className="text-primary/70">
        ·{" "}
        {LEAD_STAGES.find((s) => s.key === linkedLead.stage)?.label ??
          linkedLead.stage}
      </span>
    </Link>
  );
  const tenantChips = linkedTenants.map((t) => (
    <Link
      key={t.id}
      href={`/tenants/${t.id}`}
      className="flex min-w-0 items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/5 px-2.5 py-0.5 text-xs text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-400"
      title="Buka halaman tenant"
    >
      🏪 <span className="truncate font-medium">{t.name || t.slug}</span>
      <span className="shrink-0 opacity-80">· {tenantPlanLabel(t)}</span>
    </Link>
  ));

  return (
    <Card className="flex h-full w-full flex-col gap-0 overflow-hidden py-0">
      <CardHeader className="flex flex-row items-center justify-between gap-2 border-b px-4 py-2.5 [.border-b]:pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {onBack && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0 md:hidden"
              onClick={onBack}
              title="Kembali ke daftar"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
          )}
          <div className="min-w-0">
          <CardTitle className="truncate text-base">
            {contact.profile_name || contact.wa_phone}
          </CardTitle>
          <CardDescription className="truncate text-xs">
            {contact.wa_phone}
            {waSourceLabel(contact) ? ` · ${waSourceLabel(contact)}` : ""}
          </CardDescription>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Badge
            variant={windowOpen ? "default" : "secondary"}
            title={windowOpen ? "Window 24 jam terbuka" : "Window 24 jam tertutup"}
          >
            <span className="md:hidden">{windowOpen ? "24j ✓" : "24j ✕"}</span>
            <span className="hidden md:inline">{windowOpen ? "Window terbuka" : "Window tertutup"}</span>
          </Badge>
          <Button
            size="icon"
            className="h-8 w-8 bg-emerald-600 text-white hover:bg-emerald-700"
            title="Telepon via WhatsApp"
            disabled={waCall.busy}
            onClick={() => contactId && waCall.callContact(contactId, contact.profile_name || contact.wa_phone)}
          >
            <Phone className="h-4 w-4" />
          </Button>
          <Button
            variant={showTools ? "default" : "outline"}
            size="icon"
            className="h-8 w-8"
            title="Status, PIC, tag & tenant"
            onClick={() => setShowTools((v) => !v)}
          >
            <Settings2 className="h-4 w-4" />
          </Button>
          <Button
            variant={showNotes ? "default" : "outline"}
            size="icon"
            className="h-8 w-8"
            title="Catatan internal"
            onClick={() => setShowNotes((v) => !v)}
          >
            <StickyNote className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>

      {/* Ringkas satu baris; selebihnya di panel (tombol setelan di header). */}
      <div className="hidden items-center gap-1.5 border-b px-4 py-1.5 md:flex">
        {leadChip}
        {tenantChips[0]}
        {linkedTenants.length > 1 && (
          <button
            onClick={() => setShowTools((v) => !v)}
            className="shrink-0 rounded-full border px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted"
            title={linkedTenants.slice(1).map((t) => t.name || t.slug).join(", ")}
          >
            +{linkedTenants.length - 1} tenant
          </button>
        )}
        <select
          value={contact.status}
          onChange={(e) => patch({ status: e.target.value as WAContactStatus })}
          className="ml-auto h-6 shrink-0 rounded-full border bg-background px-2 text-xs"
          aria-label="Status percakapan"
        >
          {CONTACT_STATUSES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {showTools && (
      <div className="flex max-h-64 shrink-0 flex-wrap items-center gap-1.5 overflow-y-auto border-b px-4 py-1.5">
        <div className="contents md:hidden">
          {leadChip}
          {tenantChips[0]}
        </div>
        {tenantChips.slice(1)}
        <div className="flex items-center gap-1 md:hidden">
          {CONTACT_STATUSES.map((s) => (
            <button
              key={s.key}
              onClick={() => patch({ status: s.key })}
              className={`rounded-full border px-2.5 py-0.5 text-xs ${
                contact.status === s.key
                  ? "border-primary bg-primary/10 text-primary"
                  : "text-muted-foreground hover:bg-muted"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <AssigneeEditor value={contact.assignee} members={picMembers} onSave={(v) => patch({ assignee: v })} />
        <TagsEditor
          tags={contact.tags ?? []}
          onChange={(tags) => patch({ tags })}
        />
        <button
          onClick={async () => {
            if (!contactId) return;
            try {
              await setWAOptOut(contactId, !contact.marketing_opt_out);
              await mutate();
              onContactChange();
            } catch {
              toast.error("Gagal ubah preferensi");
            }
          }}
          className={`ml-auto rounded-full border px-2.5 py-0.5 text-xs ${
            contact.marketing_opt_out
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "text-muted-foreground hover:bg-muted"
          }`}
          title="Preferensi broadcast marketing"
        >
          {contact.marketing_opt_out ? "Opt-out marketing" : "Terima marketing"}
        </button>
      </div>
      )}

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-muted/30 p-4">
        {isLoading ? (
          <div className="text-sm text-muted-foreground">Memuat…</div>
        ) : timeline.length === 0 ? (
          <div className="text-center text-sm text-muted-foreground">
            Belum ada pesan. Mulai dengan template lewat ikon dokumen di samping tombol kirim.
          </div>
        ) : (
          timeline.map((it) =>
            it.kind === "call" ? ((c) => (
            <div
              key={c.id}
              className="flex justify-center"
            >
              <div className="flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
                <Phone className="h-3 w-3" />
                {c.direction === "in" ? "Panggilan masuk" : "Panggilan keluar"}
                {" · "}
                {c.status === "completed" && c.duration > 0
                  ? `${Math.floor(c.duration / 60)}:${String(c.duration % 60).padStart(2, "0")}`
                  : ({ missed: "tidak dijawab", rejected: "ditolak", failed: "gagal", ringing: "berdering", accepted: "berlangsung" } as Record<string, string>)[c.status] ?? c.status}
                {" · "}
                {fmtTime(c.created_at)}
              </div>
            </div>
            ))(it.call) : ((m) => (
            <div
              key={m.id}
              className={`flex ${m.direction === "out" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[75%] rounded-lg px-3 py-2 text-sm ${
                  m.direction === "out"
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted"
                }`}
              >
                {m.msg_type === "template" && (
                  <div className="mb-0.5 text-xs opacity-70">
                    📄 Template: {m.template_name}
                  </div>
                )}
                {m.media_id ? (
                  <MediaAttachment
                    mediaId={m.media_id}
                    mime={m.media_mime}
                    filename={m.media_filename}
                  />
                ) : (
                  MEDIA_TYPES.includes(m.msg_type) && (
                    <div className="mb-1 flex items-center gap-1.5 rounded bg-black/5 px-2 py-1 text-xs opacity-70 dark:bg-white/10">
                      <Paperclip className="h-3.5 w-3.5" />
                      {MEDIA_LABEL[m.msg_type] ?? "Lampiran"} (tidak tersimpan)
                    </div>
                  )
                )}
                {m.body ? (
                  <div className="whitespace-pre-wrap">{m.body}</div>
                ) : (
                  m.msg_type !== "template" &&
                  !MEDIA_TYPES.includes(m.msg_type) &&
                  !m.media_id && (
                    <div className="whitespace-pre-wrap text-xs italic opacity-60">
                      Pesan tidak didukung
                    </div>
                  )
                )}
                <div className="mt-1 text-right text-[10px] opacity-60">
                  {fmtTime(m.created_at)}
                  {m.auto_reply ? " · 🤖 bot" : ""}
                  {m.direction === "out" && m.status ? ` · ${m.status}` : ""}
                </div>
              </div>
            </div>
          ))(it.msg),
          )
        )}
      </div>

      {showNotes && contactId && (
        <NotesPanel
          contactId={contactId}
          notes={data?.notes ?? []}
          onAdded={() => mutate()}
        />
      )}

      <div className="shrink-0 border-t p-2.5">
        {!windowOpen && (
          <p className="mb-2 text-xs text-amber-600">
            Di luar 24 jam window, kirim teks bebas akan ditolak. Gunakan
            template untuk memulai/melanjutkan percakapan.
          </p>
        )}
        <div className="flex items-end gap-2">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            rows={1}
            placeholder="Tulis balasan…"
            className="field-sizing-content max-h-32 min-h-9 flex-1 resize-none rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <div className="flex shrink-0 gap-2">
            <TemplateDialog
              contactId={contactId!}
              onSent={async () => {
                await mutate();
                onSent();
              }}
            />
            <Button onClick={send} disabled={sending || !body.trim()}>
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

function MediaAttachment({
  mediaId,
  mime,
  filename,
}: {
  mediaId: string;
  mime: string;
  filename: string;
}) {
  const isImage = mime?.startsWith("image/");
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let obj: string | null = null;
    let alive = true;
    fetchWAMediaObjectURL(mediaId)
      .then((u) => {
        obj = u;
        if (alive) setUrl(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (obj) URL.revokeObjectURL(obj);
    };
  }, [mediaId]);

  if (failed) {
    return (
      <div className="mb-1 flex items-center gap-1.5 rounded bg-black/5 px-2 py-1 text-xs opacity-70 dark:bg-white/10">
        <Paperclip className="h-3.5 w-3.5" /> Media gagal dimuat
      </div>
    );
  }

  if (isImage) {
    if (!url) {
      return (
        <div className="mb-1 flex h-32 w-40 items-center justify-center rounded bg-black/5 dark:bg-white/10">
          <Loader2 className="h-4 w-4 animate-spin opacity-60" />
        </div>
      );
    }
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <a href={url} target="_blank" rel="noreferrer">
        <img
          src={url}
          alt={filename || "gambar"}
          className="mb-1 max-h-64 max-w-full rounded"
        />
      </a>
    );
  }

  return (
    <a
      href={url ?? undefined}
      download={filename || undefined}
      target="_blank"
      rel="noreferrer"
      className="mb-1 flex items-center gap-1.5 rounded bg-black/5 px-2 py-1.5 text-xs hover:underline dark:bg-white/10"
    >
      {url ? <Paperclip className="h-3.5 w-3.5" /> : <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      <span className="truncate">{filename || mime || "Lampiran"}</span>
    </a>
  );
}

function AssigneeEditor({
  value,
  members,
  onSave,
}: {
  value: string;
  members: PICMember[];
  onSave: (v: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(event) => onSave(event.target.value)}
      className="h-7 max-w-48 rounded-full border bg-background px-2.5 text-xs text-muted-foreground outline-none focus:ring-2 focus:ring-ring"
      title="Tetapkan PIC resmi"
    >
      <option value="">Tanpa PIC</option>
      {members.filter((member) => member.status === "active").map((member) => (
        <option key={member.id} value={member.email}>{member.name} · {member.email}</option>
      ))}
    </select>
  );
}

function TagsEditor({
  tags,
  onChange,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");

  function add() {
    const t = draft.trim().toLowerCase();
    if (t && !tags.includes(t)) onChange([...tags, t]);
    setDraft("");
    setAdding(false);
  }

  return (
    <span className="flex flex-wrap items-center gap-1">
      {tags.map((tag) => (
        <span
          key={tag}
          className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary"
        >
          {tag}
          <button onClick={() => onChange(tags.filter((x) => x !== tag))}>
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      {adding ? (
        <Input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
            if (e.key === "Escape") setAdding(false);
          }}
          onBlur={add}
          placeholder="tag…"
          className="h-7 w-24 text-xs"
        />
      ) : (
        <button
          onClick={() => setAdding(true)}
          className="flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted"
          title="Tambah tag"
        >
          <Plus className="h-3 w-3" /> tag
        </button>
      )}
    </span>
  );
}

function NotesPanel({
  contactId,
  notes,
  onAdded,
}: {
  contactId: string;
  notes: WANote[];
  onAdded: () => void;
}) {
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);

  async function add() {
    if (!body.trim()) return;
    setSaving(true);
    try {
      await addWANote(contactId, body.trim());
      setBody("");
      onAdded();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } };
      toast.error(err?.response?.data?.error || "Gagal menyimpan catatan");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-h-64 overflow-y-auto border-t bg-amber-50/40 p-3 dark:bg-amber-950/10">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <StickyNote className="h-3.5 w-3.5" /> Catatan internal (tidak terkirim ke customer)
      </div>
      <div className="mb-2 flex items-end gap-2">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) add();
          }}
          rows={2}
          placeholder="Tulis catatan… (Cmd/Ctrl+Enter untuk simpan)"
          className="flex-1 resize-none rounded-md border bg-background px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <Button size="sm" onClick={add} disabled={saving || !body.trim()}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Simpan"}
        </Button>
      </div>
      <div className="space-y-1.5">
        {notes.length === 0 ? (
          <p className="text-xs text-muted-foreground">Belum ada catatan.</p>
        ) : (
          notes.map((n) => (
            <div key={n.id} className="rounded-md border bg-background p-2 text-sm">
              <div className="whitespace-pre-wrap">{n.body}</div>
              <div className="mt-1 text-[10px] text-muted-foreground">
                {n.author || "admin"} · {fmtTime(n.created_at)}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function TemplateDialog({
  contactId,
  onSent,
}: {
  contactId: string;
  onSent: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { data: templates, isLoading, error, mutate: mutateTpl } = useSWR(
    open ? "wa-templates" : null,
    listWATemplates,
  );
  const [picked, setPicked] = useState<WATemplate | null>(null);
  const [params, setParams] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [creating, setCreating] = useState(false);

  const approved = (templates ?? []).filter((t) => t.status === "APPROVED");
  const pending = (templates ?? []).filter((t) => t.status !== "APPROVED");

  function choose(t: WATemplate) {
    setPicked(t);
    setParams(Array.from({ length: t.param_count }, () => ""));
  }

  async function send() {
    if (!picked) return;
    if (params.some((p) => !p.trim())) {
      toast.error("Isi semua parameter template");
      return;
    }
    setSending(true);
    try {
      await replyWA(contactId, {
        kind: "template",
        template: picked.name,
        lang: picked.language,
        category: picked.category?.toLowerCase(),
        params,
      });
      toast.success("Template terkirim");
      setOpen(false);
      setPicked(null);
      onSent();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } };
      toast.error(err?.response?.data?.error || "Gagal mengirim template");
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setPicked(null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="icon" title="Kirim template">
          <FileText className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Kirim template</DialogTitle>
          <DialogDescription>
            Template yang sudah di-approve Meta. Wajib untuk memulai/melanjutkan
            chat di luar 24 jam window.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="text-sm text-muted-foreground">Memuat template…</div>
        ) : error ? (
          <div className="space-y-1 text-sm text-red-600">
            <div className="font-medium">Gagal memuat template.</div>
            <div className="text-xs">
              {(error as { response?: { data?: { error?: string } } })?.response
                ?.data?.error || String(error)}
            </div>
            <div className="text-xs text-muted-foreground">
              Cek: WABA ID terisi & access token punya izin
              <code> whatsapp_business_management</code>.
            </div>
          </div>
        ) : creating ? (
          <CreateTemplateForm
            onCancel={() => setCreating(false)}
            onCreated={async () => {
              setCreating(false);
              await mutateTpl();
            }}
          />
        ) : !picked ? (
          <div className="max-h-80 space-y-2 overflow-y-auto">
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => setCreating(true)}
            >
              <Plus className="mr-1 h-4 w-4" /> Buat template baru
            </Button>
            {approved.length === 0 && pending.length === 0 ? (
              <div className="pt-1 text-sm text-muted-foreground">
                Belum ada template. Buat lewat tombol di atas, approval Meta
                beberapa menit–jam.
              </div>
            ) : (
              approved.map((t) => (
                <button
                  key={`${t.name}_${t.language}`}
                  onClick={() => choose(t)}
                  className="flex w-full flex-col gap-1 rounded-md border p-3 text-left hover:bg-muted/60"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{t.name}</span>
                    <Badge variant="secondary" className="text-[10px]">
                      {t.category} · {t.language}
                    </Badge>
                  </div>
                  <span className="line-clamp-2 text-xs text-muted-foreground">
                    {t.body_text}
                  </span>
                </button>
              ))
            )}
            {pending.map((t) => (
              <div
                key={`p_${t.name}_${t.language}`}
                className="flex flex-col gap-1 rounded-md border border-dashed p-3 opacity-60"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium">{t.name}</span>
                  <Badge variant="outline" className="text-[10px]">
                    {t.status}
                  </Badge>
                </div>
                <span className="line-clamp-2 text-xs text-muted-foreground">
                  {t.body_text}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-md border bg-muted/40 p-3 text-sm">
              {picked.body_text}
            </div>
            {params.map((val, i) => (
              <div key={i} className="grid gap-1">
                <Label className="text-xs">
                  Parameter {`{{${i + 1}}}`}
                  {picked.param_samples?.[i]
                    ? ` (contoh: ${picked.param_samples[i]})`
                    : ""}
                </Label>
                <Input
                  value={val}
                  onChange={(e) =>
                    setParams((p) =>
                      p.map((x, idx) => (idx === i ? e.target.value : x)),
                    )
                  }
                />
              </div>
            ))}
          </div>
        )}

        <DialogFooter>
          {picked && (
            <Button variant="ghost" onClick={() => setPicked(null)}>
              Kembali
            </Button>
          )}
          {picked && (
            <Button onClick={send} disabled={sending}>
              {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Kirim
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateTemplateForm({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<"MARKETING" | "UTILITY">("UTILITY");
  const [body, setBody] = useState("");
  const [examples, setExamples] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const varCount = (body.match(/\{\{/g) || []).length;
  // Sinkronkan jumlah input contoh dgn jumlah variabel.
  useEffect(() => {
    setExamples((prev) =>
      Array.from({ length: varCount }, (_, i) => prev[i] ?? ""),
    );
  }, [varCount]);

  async function submit() {
    const cleanName = name.trim().toLowerCase();
    if (!/^[a-z0-9_]+$/.test(cleanName)) {
      toast.error("Nama hanya huruf kecil, angka, underscore");
      return;
    }
    if (!body.trim()) {
      toast.error("Body wajib diisi");
      return;
    }
    if (examples.some((e) => !e.trim())) {
      toast.error("Isi contoh nilai untuk tiap variabel {{n}}");
      return;
    }
    setSaving(true);
    try {
      const res = await createWATemplate({
        name: cleanName,
        category,
        language: "id",
        body: body.trim(),
        examples,
      });
      toast.success(`Template dikirim ke Meta (status: ${res.status || "PENDING"})`);
      onCreated();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } };
      toast.error(err?.response?.data?.error || "Gagal membuat template");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
      <div className="grid gap-1">
        <Label className="text-xs">Nama (huruf kecil_underscore)</Label>
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="mis. konfirmasi_demo"
          autoComplete="off"
        />
      </div>
      <div className="grid gap-1">
        <Label className="text-xs">Kategori</Label>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as "MARKETING" | "UTILITY")}
          className="h-9 rounded-md border bg-background px-2 text-sm"
        >
          <option value="UTILITY">UTILITY (transaksional: konfirmasi/pengingat)</option>
          <option value="MARKETING">MARKETING (promo/broadcast)</option>
        </select>
      </div>
      <div className="grid gap-1">
        <Label className="text-xs">Body (pakai {`{{1}}`}, {`{{2}}`} untuk variabel)</Label>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={4}
          placeholder="Halo {{1}}, demo Bookinaja kamu terjadwal {{2}}. Sampai jumpa!"
          className="resize-none rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <p className="text-[10px] text-muted-foreground">
          Jangan mulai/akhiri dengan variabel & jangan dua variabel berdampingan.
        </p>
      </div>
      {examples.map((val, i) => (
        <div key={i} className="grid gap-1">
          <Label className="text-xs">Contoh nilai {`{{${i + 1}}}`}</Label>
          <Input
            value={val}
            onChange={(e) =>
              setExamples((p) => p.map((x, idx) => (idx === i ? e.target.value : x)))
            }
            placeholder={i === 0 ? "mis. Budi" : "mis. Rabu 14.00"}
            autoComplete="off"
          />
        </div>
      ))}
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="ghost" onClick={onCancel}>
          Kembali
        </Button>
        <Button onClick={submit} disabled={saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Kirim ke Meta
        </Button>
      </div>
    </div>
  );
}

function AccountDialog({
  configured,
  account,
}: {
  configured: boolean;
  account?: WAAccount;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    waba_id: "",
    phone_number_id: "",
    display_phone: "",
    display_name: "",
    access_token: "",
    app_secret: "",
    verify_token: "",
  });

  // Prefill nilai akun yang sudah ada saat dialog dibuka (token tetap kosong).
  useEffect(() => {
    if (open && account) {
      setForm((f) => ({
        ...f,
        waba_id: account.waba_id || "",
        phone_number_id: account.phone_number_id || "",
        display_phone: account.display_phone || "",
        display_name: account.display_name || "",
      }));
    }
  }, [open, account]);

  function set(k: keyof typeof form, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function save() {
    if (!form.waba_id.trim() || !form.phone_number_id.trim()) {
      toast.error("WABA ID & Phone Number ID wajib diisi");
      return;
    }
    setSaving(true);
    try {
      await saveWAAccount(form);
      toast.success("Kredensial WABA disimpan");
      setOpen(false);
      window.location.reload();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } };
      toast.error(err?.response?.data?.error || "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={configured ? "outline" : "default"} title="Pengaturan WABA">
          <Settings2 className="h-4 w-4 sm:mr-2" />
          <span className="hidden sm:inline">Pengaturan WABA</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Kredensial WhatsApp Cloud API</DialogTitle>
          <DialogDescription>
            Ambil dari Meta: WhatsApp &gt; API Setup. Access token &amp; app
            secret disimpan terenkripsi dan tak ditampilkan kembali.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {(
            [
              ["waba_id", "WABA ID *"],
              ["phone_number_id", "Phone Number ID *"],
              ["display_phone", "Nomor tampil (mis. 6281…)"],
              ["display_name", "Nama tampil"],
              ["verify_token", "Verify token (webhook)"],
            ] as const
          ).map(([k, label]) => (
            <div key={k} className="grid gap-1">
              <Label className="text-xs">{label}</Label>
              <Input
                value={form[k]}
                onChange={(e) => set(k, e.target.value)}
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
              />
            </div>
          ))}
          <div className="grid gap-1">
            <Label className="text-xs">Access token (permanen)</Label>
            <Input
              type="password"
              value={form.access_token}
              onChange={(e) => set("access_token", e.target.value)}
              placeholder={configured ? "•••• (biarkan kosong = tak diubah)" : ""}
              autoComplete="new-password"
              data-1p-ignore
              data-lpignore="true"
            />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">App secret</Label>
            <Input
              type="password"
              value={form.app_secret}
              onChange={(e) => set("app_secret", e.target.value)}
              placeholder={configured ? "•••• (biarkan kosong = tak diubah)" : ""}
              autoComplete="new-password"
              data-1p-ignore
              data-lpignore="true"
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
