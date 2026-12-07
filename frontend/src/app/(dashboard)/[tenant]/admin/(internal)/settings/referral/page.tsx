"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import {
  CalendarPlus,
  CheckCircle2,
  Clock3,
  Copy,
  Gift,
  Hourglass,
  Loader2,
  MessageCircle,
  Pencil,
  Ticket,
  Users,
  type LucideIcon,
} from "lucide-react";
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
import api from "@/lib/api";
import { cn } from "@/lib/utils";

// Referral v2: "Ajak teman, kalian berdua dapat 1 bulan gratis" (GET /admin/referral).

type Program = {
  enabled: boolean;
  referrer_months: number;
  referred_months: number;
  yearly_cap: number;
};

type ReferredItem = {
  tenant_id: string;
  name: string;
  slug: string;
  source: string;
  joined_at: string;
  subscription_status: string;
  plan: string;
  credit_status: "applied" | "pending" | "capped" | "repeat" | null;
  via_name: string;
  credit_months: number | null;
  rewarded_at: string | null;
  applied_at: string | null;
};

type OwnedTenant = { id: string; name: string; slug: string };

const rupiah = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

// "Rp149.000–Rp349.000" dari harga paket (diatur admin) × jumlah bulan bonus.
function bonusValue(min: number | undefined, max: number | undefined, months: number) {
  const lo = (min || 0) * months;
  const hi = (max || 0) * months;
  if (!hi) return "";
  return lo && lo !== hi ? `${rupiah(lo)}–${rupiah(hi)}` : rupiah(hi);
}

type Summary = {
  code: string;
  mode: "owner" | "tenant";
  reward_tenant: OwnedTenant | null;
  reward_options: OwnedTenant[];
  can_change_code: boolean;
  program: Program;
  referred_by: { name: string; slug: string; logo_url: string; code: string } | null;
  can_claim: boolean;
  total_referred: number;
  total_subscribed: number;
  months_earned: number;
  months_pending: number;
  quota_remaining: number;
  month_value_min?: number;
  month_value_max?: number;
  items: ReferredItem[];
};

const card =
  "rounded-3xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-950";

const formatDate = (value?: string | null) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", year: "numeric" }).format(date);
};

const errorMessage = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;

const cleanCode = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);

export default function ReferralSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false);
  const [claimCode, setClaimCode] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [codeDialog, setCodeDialog] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [savingCode, setSavingCode] = useState(false);
  const [savingReward, setSavingReward] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const res = await api.get<Summary>("/admin/referral");
      setSummary(res.data);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const program = summary?.program;
  const link = summary?.code ? `https://bookinaja.com/r/${summary.code}` : "";
  const shareText = useMemo(() => {
    if (!link) return "";
    const months = program?.referred_months || 1;
    const upTo = summary?.month_value_max ? ` (senilai hingga ${rupiah(summary.month_value_max * months)})` : "";
    return (
      `Aku pakai Bookinaja buat booking online, kasir, dan laporan usaha. ` +
      `Coba deh, daftar lewat link ini atau pakai kode ${summary?.code}, ` +
      `kamu dapat ${months} bulan gratis${upTo} saat berlangganan:\n${link}`
    );
  }, [link, program?.referred_months, summary?.code, summary?.month_value_max]);

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} disalin.`);
    } catch {
      toast.error("Gagal menyalin.");
    }
  };

  const claim = async () => {
    if (!claimCode) return;
    setClaiming(true);
    try {
      const res = await api.post<Summary>("/admin/referral/claim", { code: claimCode });
      setSummary(res.data);
      setClaimCode("");
      toast.success("Kode undangan terpasang. Bonus aktif saat kamu berlangganan.");
    } catch (err) {
      toast.error(errorMessage(err, "Kode undangan gagal dipakai."));
    } finally {
      setClaiming(false);
    }
  };

  const saveCode = async () => {
    setSavingCode(true);
    try {
      const res = await api.put<Summary>("/admin/referral/code", { code: newCode });
      setSummary(res.data);
      setCodeDialog(false);
      toast.success("Kode diperbarui. Kode lama tetap berlaku.");
    } catch (err) {
      toast.error(errorMessage(err, "Kode gagal diubah."));
    } finally {
      setSavingCode(false);
    }
  };

  const saveRewardTenant = async (tenantId: string) => {
    setSavingReward(true);
    try {
      const res = await api.put<Summary>("/admin/referral/reward-tenant", { tenant_id: tenantId });
      setSummary(res.data);
      toast.success(`Bonus sekarang masuk ke ${res.data.reward_tenant?.name || "bisnis terpilih"}.`);
    } catch (err) {
      toast.error(errorMessage(err, "Gagal mengubah bisnis penerima."));
    } finally {
      setSavingReward(false);
    }
  };

  if (loading && !summary) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Memuat program ajak teman...
      </div>
    );
  }

  if (failed || !summary) {
    return (
      <div className={cn(card, "mx-auto max-w-lg text-center")}>
        <p className="text-sm text-slate-600 dark:text-slate-300">Gagal memuat data ajak teman.</p>
        <Button className="mt-3 rounded-xl" onClick={() => void load()}>
          Coba lagi
        </Button>
      </div>
    );
  }

  const referrerMonths = program?.referrer_months || 1;
  const referredMonths = program?.referred_months || 1;

  return (
    <div className="mx-auto max-w-6xl space-y-3 px-3 pb-10 sm:px-0">
      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#174ea6] to-[#0f3277] p-5 text-white shadow-sm sm:p-6">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-blue-100">
          <Gift className="h-4 w-4" /> Ajak teman
        </div>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
          Kalian berdua dapat {referrerMonths === referredMonths ? `${referrerMonths} bulan` : "bulan"} gratis
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-blue-100">
          Ajak pemilik usaha lain pakai Bookinaja. Begitu mereka berlangganan, langgananmu diperpanjang{" "}
          {referrerMonths} bulan dan mereka juga dapat {referredMonths} bulan gratis.
        </p>
        {bonusValue(summary?.month_value_min, summary?.month_value_max, referrerMonths) ? (
          <p className="mt-3 inline-flex rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
            Bonusmu senilai {bonusValue(summary?.month_value_min, summary?.month_value_max, referrerMonths)} per bisnis,
            sesuai paketmu
          </p>
        ) : null}
        {!program?.enabled ? (
          <p className="mt-3 inline-flex rounded-full bg-white/15 px-3 py-1 text-xs font-semibold">
            Program sedang dijeda, hadiah baru belum diberikan.
          </p>
        ) : null}
      </section>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className={card}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-950 dark:text-white">Kode & link undanganmu</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Bagikan ke sesama pemilik usaha. Mereka bisa klik link atau ketik kodenya saat daftar.
              </p>
            </div>
            {summary.can_change_code ? (
              <Button
                variant="outline"
                size="sm"
                className="shrink-0 rounded-xl"
                onClick={() => {
                  setNewCode(summary.code);
                  setCodeDialog(true);
                }}
              >
                <Pencil className="mr-1.5 h-3.5 w-3.5" /> Ubah kode
              </Button>
            ) : null}
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)]">
            <button
              type="button"
              onClick={() => void copy(summary.code, "Kode")}
              className="rounded-2xl border border-dashed border-[#174ea6]/40 bg-[#edf4ff] px-4 py-3 text-left dark:bg-blue-500/10"
            >
              <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">Kode</div>
              <div className="mt-0.5 font-mono text-2xl font-semibold tracking-wider text-[#174ea6] dark:text-blue-300">
                {summary.code}
              </div>
            </button>
            <div className="flex min-w-0 items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2 dark:bg-white/[0.03]">
              <span className="min-w-0 flex-1 truncate font-mono text-sm text-slate-700 dark:text-slate-200">{link}</span>
              <Button size="sm" variant="ghost" className="rounded-xl" onClick={() => void copy(link, "Link")}>
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {summary.mode === "owner" && summary.reward_options.length > 1 ? (
            <div className="mt-3 flex flex-col gap-1.5 rounded-2xl border border-slate-200 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
              <div>
                <div className="text-sm font-medium text-slate-900 dark:text-white">Bonus masuk ke</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Kode ini milikmu untuk semua bisnismu. Pilih bisnis yang langganannya diperpanjang.
                </div>
              </div>
              <div className="flex items-center gap-2">
                {savingReward ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : null}
                <select
                  value={summary.reward_tenant?.id || ""}
                  disabled={savingReward}
                  onChange={(e) => void saveRewardTenant(e.target.value)}
                  className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium dark:border-slate-700 dark:bg-slate-900"
                >
                  {summary.reward_options.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name || t.slug}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap gap-2">
            <Button asChild className="rounded-xl bg-emerald-600 hover:bg-emerald-700">
              <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer">
                <MessageCircle className="mr-2 h-4 w-4" /> Bagikan ke WhatsApp
              </a>
            </Button>
            <Button variant="outline" className="rounded-xl" onClick={() => void copy(shareText, "Pesan ajakan")}>
              <Copy className="mr-2 h-4 w-4" /> Salin pesan
            </Button>
          </div>
        </section>

        <section className={card}>
          <h2 className="text-base font-semibold text-slate-950 dark:text-white">Cara kerjanya</h2>
          <div className="mt-3 space-y-3">
            <Step n="1" title="Bagikan kode">Teman daftar lewat link atau ketik kodemu.</Step>
            <Step n="2" title="Teman berlangganan">Hadiah aktif di pembayaran langganan pertama mereka.</Step>
            <Step n="3" title="Kalian berdua dapat bonus">
              Kamu +{referrerMonths} bulan, mereka +{referredMonths} bulan. Kalau kamu belum berlangganan, bonusmu
              disimpan dan ditambahkan saat kamu bayar.
            </Step>
          </div>
          <p className="mt-3 text-xs text-slate-400">
            Maks {program?.yearly_cap ?? 12} bulan hadiah per 12 bulan. Bonus pengajak hanya untuk owner baru, bisnis
            tambahan dari owner yang sama tidak dihitung lagi.
          </p>
        </section>
      </div>

      <section className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Metric icon={Users} label="Bisnis diajak" value={summary.total_referred} />
        <Metric icon={CheckCircle2} label="Sudah berlangganan" value={summary.total_subscribed} />
        <Metric icon={CalendarPlus} label="Bulan gratis didapat" value={summary.months_earned} />
        <Metric
          icon={Hourglass}
          label="Bulan menunggu"
          value={summary.months_pending}
          hint={summary.months_pending ? "Ditambahkan saat kamu berlangganan" : `Sisa kuota ${summary.quota_remaining} bln`}
        />
      </section>

      <section className={card}>
        <div className="flex items-center gap-2">
          <Ticket className="h-4 w-4 text-[#174ea6]" />
          <h2 className="text-base font-semibold text-slate-950 dark:text-white">Kode undangan untuk bisnismu</h2>
        </div>
        {summary.referred_by ? (
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Kamu diundang oleh <b>{summary.referred_by.name}</b>. Bonus {referredMonths} bulan diberikan otomatis di
            pembayaran langganan pertamamu.
          </p>
        ) : summary.can_claim ? (
          <div className="mt-2 space-y-2">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Lupa isi kode saat daftar? Masukkan kode dari bisnis yang mengajakmu, kamu dapat bonus {referredMonths}{" "}
              bulan saat berlangganan.
            </p>
            <div className="flex max-w-md gap-2">
              <Input
                value={claimCode}
                onChange={(e) => setClaimCode(cleanCode(e.target.value))}
                placeholder="Contoh: WHITEBOX"
                className="font-mono uppercase"
              />
              <Button className="rounded-xl" disabled={claimCode.length < 4 || claiming} onClick={() => void claim()}>
                {claiming ? <Loader2 className="h-4 w-4 animate-spin" /> : "Pakai"}
              </Button>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-sm text-slate-500">Program sedang dijeda.</p>
        )}
      </section>

      <section className={card}>
        <h2 className="text-base font-semibold text-slate-950 dark:text-white">Bisnis yang kamu ajak</h2>
        {summary.items.length === 0 ? (
          <p className="mt-3 rounded-2xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500 dark:bg-white/[0.03]">
            Belum ada. Bagikan kodemu ke sesama pemilik usaha.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {summary.items.map((it) => (
              <li key={it.tenant_id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-900 dark:text-white">{it.name || it.slug}</div>
                  <div className="text-xs text-slate-500">
                    Bergabung {formatDate(it.joined_at)}
                    {summary.reward_options.length > 1 && it.via_name ? ` · bonus ke ${it.via_name}` : ""}
                  </div>
                </div>
                <RewardBadge item={it} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={codeDialog} onOpenChange={setCodeDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ubah kode undangan</DialogTitle>
            <DialogDescription>
              Hanya bisa diubah satu kali. Kode lama tetap berlaku, jadi link yang sudah dibagikan tidak rusak.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="new-code">Kode baru (4-16 huruf/angka)</Label>
            <Input
              id="new-code"
              value={newCode}
              onChange={(e) => setNewCode(cleanCode(e.target.value))}
              className="font-mono uppercase"
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCodeDialog(false)}>
              Batal
            </Button>
            <Button disabled={newCode.length < 4 || savingCode} onClick={() => void saveCode()}>
              {savingCode ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Step({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#edf4ff] text-xs font-bold text-[#174ea6] dark:bg-blue-500/15 dark:text-blue-300">
        {n}
      </span>
      <div>
        <div className="text-sm font-semibold text-slate-900 dark:text-white">{title}</div>
        <div className="text-xs text-slate-500 dark:text-slate-400">{children}</div>
      </div>
    </div>
  );
}

function Metric({ icon: Icon, label, value, hint }: { icon: LucideIcon; label: string; value: number; hint?: string }) {
  return (
    <div className={cn(card, "p-3")}>
      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <Icon className="h-3.5 w-3.5" /> {label}
      </div>
      <div className="mt-1 text-2xl font-semibold text-slate-950 dark:text-white">{value}</div>
      {hint ? <div className="text-[11px] text-slate-400">{hint}</div> : null}
    </div>
  );
}

function RewardBadge({ item }: { item: ReferredItem }) {
  const base = "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1";
  const months = item.credit_months || 1;
  switch (item.credit_status) {
    case "applied":
      return (
        <span className={cn(base, "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-200 dark:ring-emerald-500/20")}>
          <CheckCircle2 className="h-3.5 w-3.5" /> +{months} bln didapat
        </span>
      );
    case "pending":
      return (
        <span className={cn(base, "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/20")}>
          <Hourglass className="h-3.5 w-3.5" /> +{months} bln menunggu
        </span>
      );
    case "repeat":
      return (
        <span
          title="Owner ini sudah pernah kamu ajak lewat bisnis lain. Bonus pengajak hanya untuk owner baru."
          className={cn(base, "bg-slate-50 text-slate-600 ring-slate-200 dark:bg-white/5 dark:text-slate-300 dark:ring-slate-700")}
        >
          Bisnis tambahan (tanpa bonus)
        </span>
      );
    case "capped":
      return (
        <span className={cn(base, "bg-slate-50 text-slate-600 ring-slate-200 dark:bg-white/5 dark:text-slate-300 dark:ring-slate-700")}>
          Kuota penuh
        </span>
      );
    default:
      return (
        <span className={cn(base, "bg-slate-50 text-slate-600 ring-slate-200 dark:bg-white/5 dark:text-slate-300 dark:ring-slate-700")}>
          <Clock3 className="h-3.5 w-3.5" /> {item.subscription_status === "trial" ? "Masih trial" : "Belum berlangganan"}
        </span>
      );
  }
}
