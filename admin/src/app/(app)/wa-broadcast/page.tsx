"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Loader2, Send, Plus, Ban, Users } from "lucide-react";
import {
  listWABroadcasts,
  getWABroadcast,
  createWABroadcast,
  cancelWABroadcast,
  audienceCount,
  listWATemplates,
  CONTACT_STATUSES,
  type WABroadcast,
  type BroadcastStatus,
  type WATemplate,
  type WAContactStatus,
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
  if (!s) return "-";
  return new Date(s).toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const STATUS_BADGE: Record<BroadcastStatus, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  queued: { label: "Antre", variant: "secondary" },
  running: { label: "Berjalan", variant: "default" },
  done: { label: "Selesai", variant: "outline" },
  canceled: { label: "Dibatalkan", variant: "secondary" },
  failed: { label: "Gagal", variant: "destructive" },
};

export default function WABroadcastPage() {
  const { data, isLoading, mutate } = useSWR("wa-broadcasts", listWABroadcasts, {
    refreshInterval: 8000,
  });
  const [detailId, setDetailId] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">WhatsApp Broadcast</h1>
          <p className="text-sm text-muted-foreground">
            Kirim template ke banyak kontak sekaligus. Hormati opt-out & pakai
            template approved sesuai kategori.
          </p>
        </div>
        <CreateDialog onCreated={() => mutate()} />
      </div>

      <Card>
        <CardHeader className="py-3">
          <CardTitle className="text-sm">Kampanye</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-4 text-sm text-muted-foreground">Memuat…</div>
          ) : (data?.length ?? 0) === 0 ? (
            <div className="p-4 text-sm text-muted-foreground">
              Belum ada kampanye. Klik &quot;Buat broadcast&quot;.
            </div>
          ) : (
            <div className="divide-y">
              {data!.map((b) => (
                <BroadcastRow
                  key={b.id}
                  b={b}
                  onOpen={() => setDetailId(b.id)}
                  onCancel={async () => {
                    try {
                      await cancelWABroadcast(b.id);
                      toast.success("Kampanye dibatalkan");
                      mutate();
                    } catch {
                      toast.error("Gagal membatalkan");
                    }
                  }}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {detailId && (
        <DetailDialog id={detailId} onClose={() => setDetailId(null)} />
      )}
    </div>
  );
}

function BroadcastRow({
  b,
  onOpen,
  onCancel,
}: {
  b: WABroadcast;
  onOpen: () => void;
  onCancel: () => void;
}) {
  const badge = STATUS_BADGE[b.status];
  const pct = b.total > 0 ? Math.round(((b.sent + b.failed) / b.total) * 100) : 0;
  const cancelable = b.status === "queued" || b.status === "running";
  return (
    <div className="flex items-center gap-4 px-4 py-3">
      <button onClick={onOpen} className="min-w-0 flex-1 text-left">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium">
            {b.name || b.template_name}
          </span>
          <Badge variant={badge.variant} className="text-[10px]">
            {badge.label}
          </Badge>
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">
          Template: {b.template_name} · {fmtTime(b.created_at)}
          {b.created_by ? ` · oleh ${b.created_by}` : ""}
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <div className="h-1.5 w-40 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
          <span className="text-xs text-muted-foreground">
            {b.sent}/{b.total} terkirim
            {b.failed > 0 ? ` · ${b.failed} gagal` : ""}
          </span>
        </div>
      </button>
      {cancelable && (
        <Button variant="ghost" size="sm" onClick={onCancel}>
          <Ban className="mr-1 h-3.5 w-3.5" /> Batalkan
        </Button>
      )}
    </div>
  );
}

function CreateDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const { data: templates } = useSWR(open ? "wa-templates" : null, listWATemplates);
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<WATemplate | null>(null);
  const [params, setParams] = useState<string[]>([]);
  const [status, setStatus] = useState<WAContactStatus | "">("");
  const [tags, setTags] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const approved = (templates ?? []).filter((t) => t.status === "APPROVED");

  // Pratinjau jumlah audiens saat filter berubah.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const tagList = tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    audienceCount({ status: status || undefined, tags: tagList })
      .then((n) => alive && setCount(n))
      .catch(() => alive && setCount(null));
    return () => {
      alive = false;
    };
  }, [open, status, tags]);

  function choose(t: WATemplate) {
    setPicked(t);
    setParams(Array.from({ length: t.param_count }, () => ""));
  }

  function reset() {
    setName("");
    setPicked(null);
    setParams([]);
    setStatus("");
    setTags("");
    setCount(null);
  }

  async function submit() {
    if (!picked) {
      toast.error("Pilih template dulu");
      return;
    }
    if (params.some((p) => !p.trim())) {
      toast.error("Isi semua parameter template");
      return;
    }
    if ((count ?? 0) === 0) {
      toast.error("Audiens kosong - longgarkan filter");
      return;
    }
    setSaving(true);
    try {
      await createWABroadcast({
        name: name.trim(),
        template_name: picked.name,
        template_lang: picked.language,
        category: picked.category?.toLowerCase(),
        params,
        audience: {
          status: status || undefined,
          tags: tags
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
        },
      });
      toast.success("Broadcast dibuat & mulai dikirim");
      setOpen(false);
      reset();
      onCreated();
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } };
      toast.error(err?.response?.data?.error || "Gagal membuat broadcast");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-2 h-4 w-4" /> Buat broadcast
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Buat broadcast</DialogTitle>
          <DialogDescription>
            Pilih template approved, isi parameter, lalu tentukan audiens. Kontak
            yang opt-out otomatis dikecualikan.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
          <div className="grid gap-1">
            <Label className="text-xs">Nama kampanye (internal)</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. Promo Ramadhan" />
          </div>

          {!picked ? (
            <div className="grid gap-1">
              <Label className="text-xs">Template</Label>
              <div className="max-h-52 space-y-2 overflow-y-auto">
                {approved.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Belum ada template approved.
                  </p>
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
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Template terpilih</Label>
                <Button variant="ghost" size="sm" onClick={() => setPicked(null)}>
                  Ganti
                </Button>
              </div>
              <div className="rounded-md border bg-muted/40 p-3 text-sm">
                <div className="mb-1 font-medium">{picked.name}</div>
                {picked.body_text}
              </div>
              {params.map((val, i) => (
                <div key={i} className="grid gap-1">
                  <Label className="text-xs">
                    Parameter {`{{${i + 1}}}`}
                    {picked.param_samples?.[i] ? ` (contoh: ${picked.param_samples[i]})` : ""}
                  </Label>
                  <Input
                    value={val}
                    onChange={(e) =>
                      setParams((p) => p.map((x, idx) => (idx === i ? e.target.value : x)))
                    }
                  />
                </div>
              ))}
            </div>
          )}

          <div className="grid gap-2 rounded-md border p-3">
            <Label className="text-xs font-medium">Audiens</Label>
            <div className="grid gap-1">
              <Label className="text-xs text-muted-foreground">Status kontak</Label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as WAContactStatus | "")}
                className="h-9 rounded-md border bg-background px-2 text-sm"
              >
                <option value="">Semua status</option>
                {CONTACT_STATUSES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1">
              <Label className="text-xs text-muted-foreground">
                Tag (pisahkan koma, cocok salah satu)
              </Label>
              <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="mis. lead, vip" />
            </div>
            <div className="flex items-center gap-1.5 text-sm">
              <Users className="h-4 w-4 text-muted-foreground" />
              {count === null ? (
                <span className="text-muted-foreground">Menghitung audiens…</span>
              ) : (
                <span>
                  <strong>{count}</strong> kontak akan menerima
                </span>
              )}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={submit} disabled={saving || !picked}>
            {saving ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-2 h-4 w-4" />
            )}
            Kirim ke {count ?? 0} kontak
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DetailDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useSWR(["wa-broadcast", id], () => getWABroadcast(id), {
    refreshInterval: 5000,
  });
  const b = data?.broadcast;
  const recs = data?.recipients ?? [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{b?.name || b?.template_name || "Detail broadcast"}</DialogTitle>
          <DialogDescription>
            {b ? (
              <>
                Template {b.template_name} · {b.sent}/{b.total} terkirim
                {b.failed > 0 ? ` · ${b.failed} gagal` : ""}
              </>
            ) : (
              "Memuat…"
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-background text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="py-2">Nomor</th>
                <th className="py-2">Status</th>
                <th className="py-2">Keterangan</th>
              </tr>
            </thead>
            <tbody>
              {recs.map((r) => (
                <tr key={r.id} className="border-b">
                  <td className="py-1.5">{r.wa_phone}</td>
                  <td className="py-1.5">
                    <Badge
                      variant={
                        r.status === "sent"
                          ? "outline"
                          : r.status === "failed"
                            ? "destructive"
                            : "secondary"
                      }
                      className="text-[10px]"
                    >
                      {r.status === "sent" ? "Terkirim" : r.status === "failed" ? "Gagal" : "Antre"}
                    </Badge>
                  </td>
                  <td className="py-1.5 text-xs text-muted-foreground">
                    {r.error || "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
