"use client";

// Tool kasir loyalti (web): pindai QR kamera ATAU masukkan/tempel token kartu
// pelanggan ("lc_…"), lihat status, lalu tambah stempel atau tebus hadiah.
// Kontrak: GET /admin/loyalty/card?token= , POST /admin/loyalty/scan.

import { useMemo, useState } from "react";
import { Award, Camera, Gift, Search } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { analyzeTenantFeatureAccess, type TenantFeatureKey } from "@/lib/plan-access";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";
import { QrCameraScanner } from "@/components/dashboard/qr-camera-scanner";

const FEATURE: TenantFeatureKey[] = ["membership_enabled"];

type CardView = {
  kind: string;
  tenant_name: string;
  primary: { value: string; label: string };
  secondary?: string;
  progress?: { current: number; target: number };
  reward_ready: boolean;
  reward_label?: string;
  cardholder?: string;
};

type Lookup = { card: CardView; redeemable: boolean };

export default function LoyaltyScanPage() {
  const { user } = useAdminSession();
  const planGate = useMemo(
    () => analyzeTenantFeatureAccess(user || {}, { anyFeatures: FEATURE }),
    [user],
  );
  const featureLocked = planGate.state !== "available";

  const [token, setToken] = useState("");
  const [card, setCard] = useState<CardView | null>(null);
  const [redeemable, setRedeemable] = useState(false);
  const [loading, setLoading] = useState(false);
  const [acting, setActing] = useState(false);
  const [scanning, setScanning] = useState(false);

  // Hasil pindai kamera: isi token + langsung cek. Abaikan QR non-loyalti.
  const onScanned = (text: string) => {
    const tk = text.trim();
    if (!tk.startsWith("lc_")) {
      toast.error("QR ini bukan kartu loyalti");
      return;
    }
    setScanning(false);
    setToken(tk);
    void lookup(tk);
  };

  const lookup = async (t: string) => {
    const tk = t.trim();
    if (!tk) return;
    setLoading(true);
    setCard(null);
    try {
      const res = await api.get(`/admin/loyalty/card?token=${encodeURIComponent(tk)}`);
      const data: Lookup = res.data;
      setCard(data.card);
      setRedeemable(data.redeemable);
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Kartu tidak ditemukan";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const act = async (action: "redeem" | "earn") => {
    const tk = token.trim();
    if (!tk) return;
    setActing(true);
    try {
      const res = await api.post("/admin/loyalty/scan", {
        card_token: tk,
        action,
      });
      setCard(res.data?.card ?? null);
      setRedeemable(res.data?.card?.reward_ready ?? false);
      toast.success(res.data?.message || "Berhasil");
    } catch (err) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Gagal";
      toast.error(msg);
    } finally {
      setActing(false);
    }
  };

  const target = card?.progress?.target ?? 1;
  const current = card?.progress?.current ?? 0;
  const dots = Math.min(Math.max(Math.round(target), 1), 20);

  return (
    <div className="mx-auto max-w-lg space-y-5 pb-16">
      <PlanFeatureCallout
        input={user || {}}
        title="Loyalti — kasir"
        description="Tambah stempel & tebus hadiah pelanggan. Aktif mulai paket Pro."
        requirement={{ anyFeatures: FEATURE }}
      />

      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
          Scan kartu loyalti
        </h1>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Pindai QR kartu pelanggan dengan kamera, atau masukkan token manual, lalu
          tambah stempel atau tebus hadiah.
        </p>
      </div>

      {scanning ? (
        <QrCameraScanner onDetect={onScanned} onClose={() => setScanning(false)} />
      ) : (
        <Button
          variant="outline"
          className="w-full"
          disabled={featureLocked}
          onClick={() => setScanning(true)}
        >
          <Camera className="mr-1.5 h-4 w-4" />
          Pindai dengan kamera
        </Button>
      )}

      <div className="flex items-end gap-2">
        <div className="flex-1 space-y-1.5">
          <Label>Token kartu</Label>
          <Input
            value={token}
            disabled={featureLocked}
            placeholder="lc_…"
            onChange={(e) => setToken(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void lookup(token);
            }}
          />
        </div>
        <Button
          variant="outline"
          disabled={featureLocked || loading || !token.trim()}
          onClick={() => void lookup(token)}
        >
          <Search className="mr-1.5 h-4 w-4" />
          Cek
        </Button>
      </div>

      {card && (
        <div
          className={cn(
            "space-y-4 rounded-2xl border bg-white p-5 dark:bg-[#0f0f17]",
            card.reward_ready
              ? "border-emerald-400 dark:border-emerald-500/40"
              : "border-slate-200 dark:border-white/10",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Award className="h-4 w-4 text-[var(--bookinaja-500)]" />
                <span className="truncate text-sm font-bold text-slate-950 dark:text-white">
                  {card.cardholder || "Pelanggan"}
                </span>
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {card.primary.value}
                {card.secondary ? ` ${card.secondary}` : ""}{" "}
                {card.primary.label.toLowerCase()}
              </div>
            </div>
            {card.reward_ready && (
              <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                <Gift className="h-3.5 w-3.5" />
                Hadiah siap
              </span>
            )}
          </div>

          {card.kind === "stamp" && (
            <div className="flex flex-wrap gap-1.5">
              {Array.from({ length: dots }).map((_, i) => (
                <div
                  key={i}
                  className={cn(
                    "flex h-6 w-6 items-center justify-center rounded-full border text-[10px]",
                    i < current
                      ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-500)] text-white"
                      : "border-slate-300 text-slate-300 dark:border-white/20",
                  )}
                >
                  {i < current ? "✓" : i + 1}
                </div>
              ))}
            </div>
          )}

          {card.reward_label && (
            <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm font-semibold text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
              <Gift className="h-4 w-4 shrink-0" />
              Hadiah: {card.reward_label}
            </div>
          )}

          {card.kind === "stamp" ? (
            <div className="flex gap-2">
              {redeemable && (
                <Button className="flex-1" disabled={acting} onClick={() => void act("redeem")}>
                  Tebus hadiah
                </Button>
              )}
              <Button
                variant="outline"
                className="flex-1"
                disabled={acting}
                onClick={() => void act("earn")}
              >
                +1 stempel
              </Button>
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-500 dark:bg-white/[0.03] dark:text-slate-300">
              Poin bertambah otomatis dari transaksi. Penukaran poin jadi diskon dilakukan
              saat pembayaran di kasir (tukar poin di order), bukan dari layar ini.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
