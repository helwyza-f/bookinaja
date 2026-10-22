"use client";

// Detail satu kartu loyalti customer (MIRROR app mobile). Poin → tampilan
// gamified: hero saldo + nilai rupiah + tombol tukar (QR di dialog, terkunci bila
// di bawah ambang minimum), "Cara kerja", lalu "Riwayat". Stempel → QR + grid
// stempel + hadiah + "Riwayat".
// Sumber: GET /user/me/loyalty/card?tenant_id= + /user/me/loyalty/ledger?tenant_id=

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  Gift,
  Lock,
  Plus,
  QrCode,
  Redo2,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import api from "@/lib/api";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type CardView = {
  kind: string;
  tenant_id: string;
  tenant_name: string;
  primary: { value: string; label: string };
  secondary?: string;
  progress?: { current: number; target: number };
  reward_ready: boolean;
  reward_label?: string;
  qr_token: string;
  rp_per_point?: number;
  earn_per_amount?: number;
  earn_points?: number;
  min_redeem_points?: number;
};

type LedgerEntry = { delta: number; reason: string; created_at?: string };

const RP = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

function ledgerLabel(reason: string, positive: boolean, isPoints: boolean): string {
  const unit = isPoints ? "poin" : "stempel";
  switch (reason) {
    case "earn_booking":
    case "earn_sale":
      return `Dapat ${unit} dari transaksi`;
    case "earn_manual":
      return `Dapat ${unit} dari kasir`;
    case "redeem_points":
      return "Tukar poin jadi diskon";
    case "redeem_reward":
      return "Tebus hadiah";
    case "reverse":
      return positive ? `${unit} dikembalikan` : `${unit} ditarik (batal)`;
    default:
      return positive ? `Dapat ${unit}` : `Pakai ${unit}`;
  }
}

const MON = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
function fmtDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()} · ${hh}:${mm}`;
}

export default function LoyaltyCardDetailPage() {
  const params = useParams<{ tenant: string }>();
  const tenantId = params?.tenant || "";
  const [card, setCard] = useState<CardView | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    if (!tenantId) return;
    let alive = true;
    (async () => {
      try {
        const res = await api.get("/user/me/loyalty/card", {
          params: { tenant_id: tenantId },
        });
        if (alive) setCard(res.data || null);
      } catch {
        if (alive) setCard(null);
      } finally {
        if (alive) setLoading(false);
      }
      try {
        const lres = await api.get("/user/me/loyalty/ledger", {
          params: { tenant_id: tenantId },
        });
        if (alive) setLedger(lres.data?.items || []);
      } catch {
        if (alive) setLedger([]);
      } finally {
        if (alive) setLedgerLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [tenantId]);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-32 rounded-lg" />
        <Skeleton className="h-56 w-full rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    );
  }

  if (!card) {
    return (
      <div className="space-y-4">
        <BackLink />
        <div className="rounded-2xl border border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
          Kartu tidak ditemukan.
        </div>
      </div>
    );
  }

  const isPoints = card.kind === "points";

  return (
    <div className="space-y-5">
      <BackLink />
      <div className="text-lg font-extrabold text-slate-950 dark:text-white">
        {card.tenant_name || "Kartu Loyalti"}
      </div>

      {isPoints ? (
        <PointsBody card={card} onRedeem={() => setQrOpen(true)} />
      ) : (
        <StampBody card={card} />
      )}

      <HistorySection loading={ledgerLoading} items={ledger} isPoints={isPoints} />

      <QrDialog
        open={qrOpen}
        onOpenChange={setQrOpen}
        token={card.qr_token}
        min={card.min_redeem_points ?? 0}
      />
    </div>
  );
}

function BackLink() {
  return (
    <Link
      href="/user/me/loyalty"
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
    >
      <ArrowLeft className="h-4 w-4" />
      Kartu Loyalti
    </Link>
  );
}

// ---- POIN: gamified --------------------------------------------------------
function PointsBody({ card, onRedeem }: { card: CardView; onRedeem: () => void }) {
  const balance = Number(card.primary?.value) || 0;
  const rpPerPoint = card.rp_per_point ?? 0;
  const valueRp = balance * rpPerPoint;
  const min = card.min_redeem_points ?? 0;
  const canRedeem = balance > 0 && balance >= min;
  const redeemLabel = canRedeem
    ? "Tukar poin"
    : balance <= 0
      ? "Belum ada poin"
      : `Min. ${min.toLocaleString("id-ID")} poin buat tukar`;

  return (
    <div className="space-y-4">
      {/* Hero saldo poin + nilai rupiah */}
      <div className="rounded-2xl bg-gradient-to-br from-amber-300 to-amber-500 p-5 text-amber-950 shadow-lg shadow-amber-500/30">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/35">
            <Sparkles className="h-5 w-5" />
          </div>
          <div className="text-base font-extrabold">Poinmu ✨</div>
        </div>
        <div className="mt-4 flex items-baseline gap-1.5">
          <div className="text-5xl font-black leading-none">
            {balance.toLocaleString("id-ID")}
          </div>
          <div className="text-lg font-bold">poin</div>
        </div>
        <div className="mt-2 inline-block rounded-full bg-white/45 px-3 py-1 text-xs font-extrabold">
          {valueRp > 0
            ? `≈ ${RP(valueRp)} buat diskon`
            : "Belanja untuk mulai kumpulkan poin"}
        </div>
        <button
          type="button"
          onClick={canRedeem ? onRedeem : undefined}
          disabled={!canRedeem}
          className={cn(
            "mt-5 flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-extrabold transition-colors",
            canRedeem
              ? "bg-slate-950 text-white hover:bg-slate-800"
              : "cursor-not-allowed bg-white/40 text-amber-900/70",
          )}
        >
          {canRedeem ? <QrCode className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
          {redeemLabel}
        </button>
      </div>

      {/* Cara kerja */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.02]">
        <div className="text-sm font-extrabold text-slate-950 dark:text-white">
          Cara kerja
        </div>
        <div className="mt-3 space-y-2.5">
          {(card.earn_per_amount ?? 0) > 0 && (
            <HowRow
              icon={<ShoppingBag className="h-4 w-4" />}
              title="Dapat poin"
              desc={`Tiap belanja ${RP(card.earn_per_amount ?? 0)} → ${card.earn_points ?? 0} poin`}
            />
          )}
          {rpPerPoint > 0 && (
            <HowRow
              icon={<Redo2 className="h-4 w-4" />}
              title="Tukar poin"
              desc={`1 poin = ${RP(rpPerPoint)} diskon, dipakai saat bayar`}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function HowRow({
  icon,
  title,
  desc,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-sm font-bold text-slate-900 dark:text-white">{title}</div>
        <div className="text-xs text-slate-500 dark:text-slate-400">{desc}</div>
      </div>
    </div>
  );
}

// ---- STEMPEL ---------------------------------------------------------------
function StampBody({ card }: { card: CardView }) {
  const target = Math.max(1, Math.round(card.progress?.target ?? 1));
  const current = Math.min(target, Math.round(card.progress?.current ?? 0));
  const ready = card.reward_ready;

  return (
    <div className="space-y-4">
      <div
        className={cn(
          "flex flex-col items-center gap-3 rounded-2xl border bg-white p-5 dark:bg-white/[0.02]",
          ready
            ? "border-emerald-400 dark:border-emerald-500/40"
            : "border-slate-200 dark:border-white/10",
        )}
      >
        {ready && (
          <span className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-extrabold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            <Gift className="h-3.5 w-3.5" />
            Hadiah siap ditebus
          </span>
        )}
        <div className="rounded-xl bg-white p-3">
          <QRCodeSVG value={card.qr_token} size={200} />
        </div>
        <div className="text-center text-xs text-slate-500 dark:text-slate-400">
          Tunjukkan ke kasir untuk tambah stempel / tebus hadiah
        </div>
      </div>

      <div className="text-base font-extrabold text-slate-950 dark:text-white">
        {current} / {target} {card.primary.label.toLowerCase()}
      </div>
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: target }).map((_, i) => (
          <div
            key={i}
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-full border text-xs",
              i < current
                ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-500)] text-white"
                : "border-slate-300 text-slate-300 dark:border-white/20",
            )}
          >
            {i < current ? "✓" : i === target - 1 ? <Gift className="h-3.5 w-3.5" /> : i + 1}
          </div>
        ))}
      </div>

      {card.reward_label && (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm font-semibold text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
          <Gift className="h-4 w-4 shrink-0" />
          Hadiah: {card.reward_label}
        </div>
      )}
    </div>
  );
}

// ---- RIWAYAT ---------------------------------------------------------------
function HistorySection({
  loading,
  items,
  isPoints,
}: {
  loading: boolean;
  items: LedgerEntry[];
  isPoints: boolean;
}) {
  return (
    <div>
      <div className="mb-3 text-sm font-extrabold text-slate-950 dark:text-white">
        Riwayat
      </div>
      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-14 w-full rounded-xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 p-4 text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
          {isPoints ? "Belum ada aktivitas poin." : "Belum ada aktivitas."}
        </div>
      ) : (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-white/[0.02]">
          {items.map((e, i) => {
            const pos = e.delta >= 0;
            const unit = isPoints ? "poin" : "stempel";
            return (
              <div key={i} className="flex items-center gap-3 p-3.5">
                <div
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                    pos
                      ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300"
                      : "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300",
                  )}
                >
                  {pos ? <Plus className="h-4 w-4" /> : <Redo2 className="h-4 w-4" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold text-slate-900 dark:text-white">
                    {ledgerLabel(e.reason, pos, isPoints)}
                  </div>
                  {e.created_at && (
                    <div className="text-[11px] text-slate-400 dark:text-slate-500">
                      {fmtDate(e.created_at)}
                    </div>
                  )}
                </div>
                <div
                  className={cn(
                    "shrink-0 text-sm font-extrabold",
                    pos ? "text-emerald-600 dark:text-emerald-400" : "text-slate-900 dark:text-white",
                  )}
                >
                  {pos ? "+" : "−"}
                  {Math.abs(Math.round(e.delta)).toLocaleString("id-ID")} {unit}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---- QR dialog (tukar poin di kasir) ---------------------------------------
function QrDialog({
  open,
  onOpenChange,
  token,
  min,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  token: string;
  min: number;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Tukar poin di kasir</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col items-center gap-4 pb-2">
          <p className="text-center text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {min > 1
              ? `Tunjukkan QR ini ke kasir. Minimal ${min.toLocaleString("id-ID")} poin per penukaran.`
              : "Tunjukkan QR ini ke kasir untuk tukar poin jadi diskon."}
          </p>
          <div className="rounded-xl bg-white p-4">
            <QRCodeSVG value={token} size={220} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
