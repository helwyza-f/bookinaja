"use client";

// CRM Retensi — daftar pelanggan tersegmen (RFM) untuk aksi retention & win-back.
// Pilih segmen, edit pesan WhatsApp, kirim ke customer satu per satu.
// Mirror crm_segments_screen.dart mobile. GET /admin/crm/segments?type=&lapsed_days=&limit=
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Cake,
  Clock,
  Heart,
  MessageCircle,
  Sparkles,
  Star,
  type LucideIcon,
} from "lucide-react";
import api from "@/lib/api";
import { analyzeTenantFeatureAccess } from "@/lib/plan-access";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type SegmentCustomer = {
  id: string;
  name: string;
  phone: string;
  visits: number;
  spent: number;
  last_visit?: string | null;
};

type SegmentDef = {
  type: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  // Warna identitas segmen (teks + latar lembut).
  text: string;
  soft: string;
};

const SEGMENTS: SegmentDef[] = [
  { type: "lapsed", label: "Lama tak kembali", hint: "Belum transaksi > 30 hari", icon: Clock, text: "text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-200)]", soft: "bg-[var(--bookinaja-50)] dark:bg-[var(--bookinaja-500)]/10" },
  { type: "vip", label: "VIP", hint: "Pelanggan paling sering", icon: Star, text: "text-amber-600 dark:text-amber-300", soft: "bg-amber-50 dark:bg-amber-500/10" },
  { type: "loyal", label: "Loyal", hint: "Repeat aktif", icon: Heart, text: "text-emerald-600 dark:text-emerald-300", soft: "bg-emerald-50 dark:bg-emerald-500/10" },
  { type: "birthday", label: "Ulang tahun", hint: "Berulang tahun bulan ini", icon: Cake, text: "text-rose-500 dark:text-rose-300", soft: "bg-rose-50 dark:bg-rose-500/10" },
  { type: "new", label: "Baru", hint: "Baru sekali transaksi", icon: Sparkles, text: "text-cyan-600 dark:text-cyan-300", soft: "bg-cyan-50 dark:bg-cyan-500/10" },
];

// Template pesan default per segmen. {nama} otomatis diganti nama pelanggan.
const TEMPLATES: Record<string, string> = {
  lapsed:
    "Halo {nama}, sudah lama tak jumpa! 😊 Kami kangen. Ada penawaran spesial buat kamu kalau mampir lagi minggu ini.",
  vip: "Halo {nama}, terima kasih sudah jadi pelanggan setia kami! 🙌 Sebagai apresiasi, ada perk khusus buat kamu.",
  loyal:
    "Halo {nama}, makasih ya sering mampir! Ada promo menarik yang sayang dilewatkan.",
  birthday:
    "Selamat ulang tahun, {nama}! 🎉 Rayakan bareng kami — ada hadiah spesial menunggu.",
  new: "Halo {nama}, senang kamu sudah mencoba kami! Yuk mampir lagi, ada penawaran buat kunjungan berikutnya.",
};

function waNumber(raw: string): string {
  const d = (raw || "").replace(/[^0-9]/g, "");
  if (d.startsWith("0")) return `62${d.slice(1)}`;
  if (d.startsWith("62")) return d;
  if (d) return `62${d}`;
  return d;
}

function agoLabel(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return "hari ini";
  if (days === 1) return "kemarin";
  if (days < 30) return `${days} hari lalu`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} bln lalu`;
  return `${Math.floor(months / 12)} thn lalu`;
}

function shortRp(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}jt`;
  if (v >= 1_000) return `${Math.round(v / 1_000)}rb`;
  return `${v}`;
}

// Warna avatar deterministik dari nama (identitas visual per orang).
const AVATAR_TONES = [
  "bg-rose-500",
  "bg-amber-500",
  "bg-emerald-500",
  "bg-cyan-500",
  "bg-violet-500",
  "bg-[var(--bookinaja-600)]",
];
function avatarTone(label: string): string {
  let sum = 0;
  for (let i = 0; i < label.length; i++) sum += label.charCodeAt(i);
  return AVATAR_TONES[sum % AVATAR_TONES.length];
}

export default function AdminCrmPage() {
  const { user } = useAdminSession();
  const [type, setType] = useState("lapsed");
  const [items, setItems] = useState<SegmentCustomer[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState(TEMPLATES.lapsed);

  const planGate = useMemo(
    () => analyzeTenantFeatureAccess(user || {}, { feature: "crm_basic" }),
    [user],
  );
  const featureLocked = planGate.state !== "available";

  const seg = useMemo(
    () => SEGMENTS.find((s) => s.type === type) ?? SEGMENTS[0],
    [type],
  );

  const fetchSegment = useCallback(
    (t: string) =>
      api
        .get(`/admin/crm/segments?type=${t}&lapsed_days=30&limit=200`)
        .then((res) => (res.data?.items as SegmentCustomer[]) || []),
    [],
  );

  const load = useCallback(async () => {
    if (featureLocked) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setItems(await fetchSegment(type));
    } catch (e) {
      setError(
        e instanceof Error ? e.message.replace(/^Error:\s*/, "") : "Gagal memuat",
      );
    } finally {
      setLoading(false);
    }
  }, [featureLocked, fetchSegment, type]);

  useEffect(() => {
    void load();
  }, [load]);

  // Hitungan per segmen untuk badge di chip.
  useEffect(() => {
    if (featureLocked) return;
    let cancelled = false;
    (async () => {
      for (const s of SEGMENTS) {
        try {
          const rows = await fetchSegment(s.type);
          if (!cancelled) setCounts((prev) => ({ ...prev, [s.type]: rows.length }));
        } catch {
          // Hitungan gagal — abaikan diam-diam.
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [featureLocked, fetchSegment]);

  const selectSegment = (t: string) => {
    if (t === type) return;
    setType(t);
    setMessage(TEMPLATES[t] ?? "");
  };

  const openWa = (c: SegmentCustomer) => {
    const num = waNumber(c.phone);
    if (!num) return;
    const nama = c.name.trim() || "Kak";
    const text = message.trim().replace(/\{nama\}/g, nama);
    window.open(
      `https://wa.me/${num}?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const SegIcon = seg.icon;

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4 md:p-6">
      <PlanFeatureCallout
        input={user || {}}
        title="CRM Retensi"
        description="Segmen pelanggan (RFM) untuk retention & win-back lewat WhatsApp."
        requirement={{ feature: "crm_basic" }}
      />

      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-2xl">
          CRM Retensi
        </h1>
        <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
          Pilih segmen, sesuaikan pesan, lalu kirim WhatsApp ke pelanggan.
        </p>
      </div>

      {/* Chip segmen + jumlah */}
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {SEGMENTS.map((s) => {
          const active = s.type === type;
          const Icon = s.icon;
          const count = counts[s.type];
          return (
            <button
              key={s.type}
              type="button"
              onClick={() => selectSegment(s.type)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold transition",
                active
                  ? "border-transparent bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:bg-white/5",
              )}
            >
              <Icon className={cn("h-4 w-4", active ? "" : s.text)} />
              {s.label}
              {typeof count === "number" ? (
                <span
                  className={cn(
                    "rounded-full px-1.5 text-[11px] font-bold",
                    active
                      ? "bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-900"
                      : "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400",
                  )}
                >
                  {count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Kartu pesan WhatsApp */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
        <div className="flex items-center gap-3">
          <span className={cn("flex h-8 w-8 items-center justify-center rounded-lg", seg.soft)}>
            <SegIcon className={cn("h-4 w-4", seg.text)} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              {seg.label}
            </div>
            <div className="truncate text-xs text-slate-400">{seg.hint}</div>
          </div>
          <span className="shrink-0 text-xs font-semibold text-slate-400">
            {items.length} orang
          </span>
        </div>
        <Textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={3}
          placeholder="Edit pesan sesuai kebutuhan…"
          className="resize-none"
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] leading-4 text-slate-400">
            {"{nama} diganti otomatis dengan nama pelanggan saat kirim."}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="shrink-0 text-slate-500"
            onClick={() => setMessage(TEMPLATES[type] ?? "")}
          >
            Reset
          </Button>
        </div>
      </div>

      {/* Daftar pelanggan */}
      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-16 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5"
            />
          ))}
        </div>
      ) : error ? (
        <div className="space-y-3 rounded-2xl border border-dashed border-rose-200 p-10 text-center dark:border-rose-500/30">
          <p className="text-sm font-semibold text-rose-600 dark:text-rose-300">Gagal memuat</p>
          <p className="text-xs text-slate-400">{error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
            Coba lagi
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center dark:border-white/10">
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            Belum ada pelanggan di sini
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Segmen ini kosong untuk saat ini — coba segmen lain.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-white/[0.03]">
          {items.map((c) => {
            const label = c.name || c.phone;
            const initial = (label || "?").slice(0, 1).toUpperCase();
            return (
              <div key={c.id} className="flex items-center gap-3 px-4 py-3">
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white",
                    avatarTone(label),
                  )}
                >
                  {initial}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                    {label}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
                    <span>{agoLabel(c.last_visit)}</span>
                    <span>·</span>
                    <span>{c.visits}x</span>
                    <span>·</span>
                    <span>Rp{shortRp(c.spent)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openWa(c)}
                  disabled={!waNumber(c.phone)}
                  aria-label={`Chat WhatsApp ${label}`}
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40",
                    seg.soft,
                  )}
                >
                  <MessageCircle className={cn("h-5 w-5", seg.text)} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
