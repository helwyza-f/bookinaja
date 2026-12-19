"use client";

// "Perlu dibantu": tenant trial yang belum punya transaksi, macet di langkah
// apa, dan tombol untuk langsung menghubungi owner-nya.
import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import {
  getActivation,
  getActivationPreview,
  saveActivationEnabled,
  type ActivationRow,
  type ActivationStage,
} from "@/lib/activation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { WaLink } from "@/components/wa-link";
import { WAOpenChatButton } from "@/components/wa-open-chat-button";

const DAY = 86_400_000;

const STAGES: Record<ActivationStage, { label: string; help: string }> = {
  setup: { label: "Belum isi unit/menu", help: "menyiapkan unit, layanan, atau menunya" },
  publish: { label: "Belum terbitkan halaman", help: "menerbitkan halaman bookingnya" },
  first_tx: { label: "Belum ada transaksi", help: "mencoba booking atau penjualan pertama" },
};
const STEP: Record<string, string> = { d1: "H+1", d4: "H+4", d10: "H+10" };

function ago(iso: string) {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / DAY);
  return d <= 0 ? "hari ini" : `${d} hari lalu`;
}

function greeting(r: ActivationRow) {
  const name = r.owner_name.trim();
  return `Halo kak${name ? ` ${name}` : ""}, saya dari Bookinaja 🙏 Terima kasih sudah daftar untuk ${r.name || r.slug}. Mau saya bantu ${STAGES[r.stage].help}?`;
}

const isDead = (r: ActivationRow) => ["bounced", "suppressed", "complained"].includes(r.email_status);

export default function ActivationPage() {
  const { data, error, isLoading, mutate } = useSWR("activation", getActivation);
  const items = data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-xl font-bold">Perlu dibantu</h2>
        <p className="text-sm text-muted-foreground">
          Tenant yang masih trial dan belum punya booking atau penjualan. Hilang sendiri setelah transaksi pertama.
        </p>
      </div>

      {data && <AutoMessages enabled={data.settings.enabled} onChanged={() => mutate()} />}

      {error ? (
        <Card>
          <CardContent className="py-6 text-sm">
            <p className="text-destructive">Daftar gagal dimuat.</p>
            <Button size="sm" variant="outline" className="mt-2" onClick={() => mutate()}>
              Coba lagi
            </Button>
          </CardContent>
        </Card>
      ) : isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : items.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Tidak ada yang macet. Semua tenant trial sudah punya transaksi.
          </CardContent>
        </Card>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {items.map((r) => (
            <Item key={r.tenant_id} r={r} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Item({ r }: { r: ActivationRow }) {
  const left = Math.max(0, Math.ceil((new Date(r.trial_end).getTime() - Date.now()) / DAY));
  const steps = r.steps.split(",").filter(Boolean);
  return (
    <li className="min-w-0 rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={`/tenants/${r.tenant_id}`} className="block truncate font-semibold hover:underline">
            {r.name || r.slug}
          </Link>
          <p className="truncate text-xs text-muted-foreground">
            {r.owner_name || r.email} · daftar {ago(r.created_at)}
          </p>
        </div>
        <Badge variant={left <= 7 ? "destructive" : "secondary"} className="shrink-0">
          sisa {left} hari
        </Badge>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        <Badge variant="outline">{STAGES[r.stage].label}</Badge>
        {r.chatted && <Badge variant="outline">Sudah chat</Badge>}
        {isDead(r) && <Badge variant="destructive">Email tidak sampai</Badge>}
        {r.opted_out && <Badge variant="outline">Berhenti email</Badge>}
        {steps.length > 0 && (
          <span className="text-muted-foreground">Pengingat terkirim: {steps.map((s) => STEP[s] ?? s).join(", ")}</span>
        )}
      </div>
      {r.phone ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <WaLink phone={r.phone} text={greeting(r)} />
          <WAOpenChatButton phone={r.phone} name={r.owner_name} />
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          Belum ada nomor WhatsApp. Email: <a className="underline" href={`mailto:${r.email}`}>{r.email}</a>
        </p>
      )}
    </li>
  );
}

function AutoMessages({ enabled, onChanged }: { enabled: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<ActivationStage>("setup");
  const { data: msgs, error } = useSWR(open ? ["activation-preview", stage] : null, () => getActivationPreview(stage));

  async function toggle() {
    setBusy(true);
    try {
      await saveActivationEnabled(!enabled);
      toast.success(enabled ? "Pengingat otomatis dimatikan" : "Pengingat otomatis dinyalakan");
      onChanged();
    } catch {
      toast.error("Gagal menyimpan");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="gap-0 py-0">
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-60">
            <p className="font-medium">
              Pengingat otomatis{" "}
              <Badge variant={enabled ? "default" : "secondary"}>{enabled ? "Nyala" : "Mati"}</Badge>
            </p>
            <p className="text-xs text-muted-foreground">
              Email H+1, H+4, dan H+10 (H+1 juga notifikasi HP), jam 09.00–20.00 WIB. Hanya untuk yang daftar setelah
              dinyalakan. Berhenti kalau sudah ada transaksi, sudah chat, atau berhenti berlangganan.
            </p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setOpen((v) => !v)}>
              {open ? "Tutup isi" : "Lihat isi"}
            </Button>
            <Button size="sm" variant={enabled ? "outline" : "default"} disabled={busy} onClick={toggle}>
              {enabled ? "Matikan" : "Nyalakan"}
            </Button>
          </div>
        </div>
        {open && (
          <div className="space-y-3 border-t pt-3">
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value as ActivationStage)}
              className="h-9 w-full rounded-md border bg-background px-2 text-sm sm:w-auto"
              aria-label="Langkah yang macet"
            >
              {Object.entries(STAGES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
            {error && <p className="text-sm text-destructive">Gagal memuat isi pesan.</p>}
            <div className="grid gap-3 md:grid-cols-3">
              {msgs?.map((m) => (
                <div key={m.step} className="rounded-lg border p-3 text-sm">
                  <p className="text-xs text-muted-foreground">
                    {STEP[m.step]} · {m.push_title ? "email + notifikasi HP" : "email"}
                  </p>
                  <p className="mt-1 font-medium">{m.subject}</p>
                  <p className="mt-2 text-muted-foreground">{m.intro}</p>
                  <p className="mt-2 text-muted-foreground">{m.body}</p>
                  <p className="mt-2 text-xs font-medium">[{m.button}] · Chat tim Bookinaja di WhatsApp</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
