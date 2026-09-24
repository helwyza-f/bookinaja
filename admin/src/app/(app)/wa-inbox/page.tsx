"use client";

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Send, Loader2, Settings2, MessageSquare, FileText } from "lucide-react";
import {
  listWAThreads,
  listWAAccounts,
  saveWAAccount,
  getWAThread,
  replyWA,
  listWATemplates,
  type WAThread,
  type WATemplate,
} from "@/lib/wa-crm";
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

export default function WAInboxPage() {
  const { data: accounts } = useSWR("wa-accounts", listWAAccounts);
  const {
    data: threads,
    isLoading,
    mutate: mutateThreads,
  } = useSWR("wa-threads", listWAThreads, { refreshInterval: 15000 });

  const [selected, setSelected] = useState<WAThread | null>(null);
  const hasAccount = (accounts?.length ?? 0) > 0;

  return (
    <div className="flex h-[calc(100vh-8rem)] flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">WhatsApp Inbox</h1>
          <p className="text-sm text-muted-foreground">
            Percakapan masuk ke nomor WA Bookinaja. Balas dalam 24 jam; di luar
            itu wajib pakai template.
          </p>
        </div>
        <AccountDialog configured={hasAccount} />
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
        <div className="grid flex-1 grid-cols-[320px_1fr] gap-4 overflow-hidden">
          <ThreadList
            threads={threads ?? []}
            loading={isLoading}
            selectedId={selected?.contact.id}
            onSelect={setSelected}
          />
          <Conversation
            thread={selected}
            onSent={() => {
              mutateThreads();
            }}
          />
        </div>
      )}
    </div>
  );
}

function ThreadList({
  threads,
  loading,
  selectedId,
  onSelect,
}: {
  threads: WAThread[];
  loading: boolean;
  selectedId?: string;
  onSelect: (t: WAThread) => void;
}) {
  return (
    <Card className="flex flex-col overflow-hidden">
      <CardHeader className="py-3">
        <CardTitle className="text-sm">Percakapan</CardTitle>
      </CardHeader>
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="p-4 text-sm text-muted-foreground">Memuat…</div>
        ) : threads.length === 0 ? (
          <div className="p-4 text-sm text-muted-foreground">
            Belum ada percakapan.
          </div>
        ) : (
          threads.map((t) => (
            <button
              key={t.contact.id}
              onClick={() => onSelect(t)}
              className={`flex w-full flex-col gap-0.5 border-b px-4 py-3 text-left hover:bg-muted/60 ${
                selectedId === t.contact.id ? "bg-muted" : ""
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="truncate font-medium">
                  {t.contact.profile_name || t.contact.wa_phone}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {fmtTime(t.last_at)}
                </span>
              </div>
              <span className="truncate text-sm text-muted-foreground">
                {t.last_direction === "out" ? "Anda: " : ""}
                {t.last_message || "—"}
              </span>
            </button>
          ))
        )}
      </div>
    </Card>
  );
}

function Conversation({
  thread,
  onSent,
}: {
  thread: WAThread | null;
  onSent: () => void;
}) {
  const contactId = thread?.contact.id;
  const { data, isLoading, mutate } = useSWR(
    contactId ? ["wa-thread", contactId] : null,
    () => getWAThread(contactId!),
    { refreshInterval: 10000 },
  );
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [data?.messages.length]);

  if (!thread) {
    return (
      <Card className="flex items-center justify-center text-muted-foreground">
        <div className="flex flex-col items-center gap-2">
          <MessageSquare className="h-8 w-8" />
          <span>Pilih percakapan untuk membalas</span>
        </div>
      </Card>
    );
  }

  const windowOpen = data?.window_open ?? false;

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
          "Di luar 24 jam window — pelanggan harus chat dulu, atau kirim template.",
        );
      } else {
        toast.error(err?.response?.data?.error || "Gagal mengirim pesan");
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <Card className="flex flex-col overflow-hidden">
      <CardHeader className="flex-row items-center justify-between border-b py-3">
        <div>
          <CardTitle className="text-base">
            {thread.contact.profile_name || thread.contact.wa_phone}
          </CardTitle>
          <CardDescription>{thread.contact.wa_phone}</CardDescription>
        </div>
        <Badge variant={windowOpen ? "default" : "secondary"}>
          {windowOpen ? "Window terbuka" : "Window tertutup"}
        </Badge>
      </CardHeader>

      <div ref={scrollRef} className="flex-1 space-y-2 overflow-y-auto p-4">
        {isLoading ? (
          <div className="text-sm text-muted-foreground">Memuat…</div>
        ) : (
          data?.messages.map((m) => (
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
                    Template: {m.template_name}
                  </div>
                )}
                <div className="whitespace-pre-wrap">{m.body || "—"}</div>
                <div className="mt-1 text-right text-[10px] opacity-60">
                  {fmtTime(m.created_at)}
                  {m.direction === "out" && m.status ? ` · ${m.status}` : ""}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="border-t p-3">
        {!windowOpen && (
          <p className="mb-2 text-xs text-amber-600">
            Di luar 24 jam window — kirim teks bebas akan ditolak. Gunakan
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
            rows={2}
            placeholder="Tulis balasan…"
            className="flex-1 resize-none rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <div className="flex flex-col gap-2">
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

function TemplateDialog({
  contactId,
  onSent,
}: {
  contactId: string;
  onSent: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { data: templates, isLoading, error } = useSWR(
    open ? "wa-templates" : null,
    listWATemplates,
  );
  const [picked, setPicked] = useState<WATemplate | null>(null);
  const [params, setParams] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  const approved = (templates ?? []).filter((t) => t.status === "APPROVED");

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
          <div className="text-sm text-red-600">
            Gagal memuat template. Pastikan WABA ID terisi (env
            WHATSAPP_WABA_ID).
          </div>
        ) : !picked ? (
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {approved.length === 0 ? (
              <div className="text-sm text-muted-foreground">
                Belum ada template approved. Buat dulu di WhatsApp Manager.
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

function AccountDialog({ configured }: { configured: boolean }) {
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
        <Button variant={configured ? "outline" : "default"}>
          <Settings2 className="mr-2 h-4 w-4" />
          Pengaturan WABA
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
            />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">App secret</Label>
            <Input
              type="password"
              value={form.app_secret}
              onChange={(e) => set("app_secret", e.target.value)}
              placeholder={configured ? "•••• (biarkan kosong = tak diubah)" : ""}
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
