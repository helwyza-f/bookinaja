"use client";

// Tab Profil customer (MIRROR customer_profile_screen.dart): header identitas +
// tile Kartu Loyalti, grup AKUN (kelola akun, favorit, beri ulasan), grup
// BANTUAN & INFORMASI (bantuan WA, syarat, privasi, tentang), lalu Keluar +
// versi. Sumber identitas: GET /user/me/summary. Nomor WA bantuan: /public/app-config.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Briefcase,
  ChevronRight,
  FileText,
  Heart,
  Info,
  LogOut,
  MessageCircle,
  Phone,
  Settings,
  ShieldCheck,
  Star,
  WalletCards,
  X,
} from "lucide-react";
import api from "@/lib/api";
import { clearTenantSession } from "@/lib/tenant-session";
import { peekCustomerPortalCache } from "@/lib/customer-portal-cache";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type Summary = {
  customer?: { name?: string; phone?: string; avatar_url?: string | null };
};

const BIZ_PROMO_KEY = "bookinaja_biz_promo_dismissed";
const BIZ_SIGNUP_URL = "/signup?utm_source=customer-profile";

export default function ProfilePage() {
  const router = useRouter();
  const cached = peekCustomerPortalCache<Summary>("customer-summary");
  const [data, setData] = useState<Summary | null>(cached);
  const [loading, setLoading] = useState(!cached);
  const [supportWa, setSupportWa] = useState("");
  // Ajakan "punya usaha?" - disembunyikan bila sudah punya bisnis; bisa ditutup
  // (jadi satu baris kecil di grup bawah).
  const [hasBusiness, setHasBusiness] = useState(true);
  const [promoDismissed, setPromoDismissed] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await api.get("/user/me/summary");
        if (alive) setData(res.data || null);
      } catch {
        /* abaikan: tampilkan seadanya */
      } finally {
        if (alive) setLoading(false);
      }
    })();
    setPromoDismissed(window.localStorage.getItem(BIZ_PROMO_KEY) === "1");
    api
      .get("/user/me/has-business")
      .then((res) => alive && setHasBusiness(Boolean(res.data?.has_business)))
      .catch(() => undefined);
    (async () => {
      try {
        const res = await api.get("/public/app-config");
        if (alive) setSupportWa(String(res.data?.support_whatsapp || "").trim());
      } catch {
        /* abaikan */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const customer = data?.customer;
  const initials = useMemo(
    () =>
      String(customer?.name || "?")
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || "")
        .join("") || "?",
    [customer?.name],
  );

  const logout = () => {
    clearTenantSession({ keepTenantSlug: true });
    router.push("/user/login");
  };

  const helpHref = supportWa
    ? `https://wa.me/${supportWa}?text=${encodeURIComponent("Halo, saya butuh bantuan terkait aplikasi Bookinaja.")}`
    : "";

  return (
    <div className="space-y-5">
      {/* Header identitas */}
      {loading ? (
        <Skeleton className="h-20 w-full rounded-2xl" />
      ) : (
        <div className="flex items-center gap-3.5 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.02]">
          <span className="rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 p-[2.5px]">
            {customer?.avatar_url ? (
              <span
                className="block h-14 w-14 rounded-full bg-cover bg-center"
                style={{ backgroundImage: `url(${customer.avatar_url})` }}
              />
            ) : (
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-xl font-black text-blue-600 dark:bg-slate-900">
                {initials}
              </span>
            )}
          </span>
          <div className="min-w-0">
            <div className="truncate text-lg font-extrabold text-slate-950 dark:text-white">
              {customer?.name || "Pelanggan"}
            </div>
            {customer?.phone && (
              <div className="mt-0.5 flex items-center gap-1 text-sm text-slate-500 dark:text-slate-400">
                <Phone className="h-3.5 w-3.5" />
                {customer.phone}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tile Kartu Loyalti */}
      <Link
        href="/user/me/loyalty"
        className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 dark:border-amber-500/20 dark:bg-amber-500/10"
      >
        <WalletCards className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-300" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-extrabold text-amber-700 dark:text-amber-200">
            Kartu Loyalti
          </div>
          <div className="text-xs text-amber-600/80 dark:text-amber-200/70">
            Reward & stempel per bisnis
          </div>
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 text-amber-500" />
      </Link>

      {/* Grup AKUN */}
      <Group label="Akun">
        <Tile icon={<Settings className="h-4 w-4" />} title="Kelola akun" subtitle="Profil, password, WhatsApp" href="/user/me/settings" />
        <Tile icon={<Heart className="h-4 w-4" />} title="Favorit" subtitle="Tenant yang kamu simpan" href="/user/me/favorites" />
        <Tile icon={<Star className="h-4 w-4" />} title="Beri ulasan" subtitle="Booking selesai yang belum diulas" href="/user/me/history" />
      </Group>

      {!hasBusiness && !promoDismissed ? (
        <div className="relative overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50 to-white p-4 dark:border-blue-500/20 dark:from-blue-500/10 dark:to-transparent">
          <button
            type="button"
            aria-label="Tutup"
            onClick={() => {
              window.localStorage.setItem(BIZ_PROMO_KEY, "1");
              setPromoDismissed(true);
            }}
            className="absolute right-2 top-2 rounded-md p-1 text-slate-400 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="flex gap-3 pr-5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
              <Briefcase className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-white">Punya usaha sendiri?</p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Kelola booking, kasir & pelanggan bisnismu pakai Bookinaja. Coba gratis.
              </p>
              <a
                href={BIZ_SIGNUP_URL}
                className="mt-3 inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                Coba gratis
                <ChevronRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      ) : null}

      {/* Grup BANTUAN & INFORMASI */}
      <Group label="Bantuan & Informasi">
        {helpHref && (
          <Tile
            icon={<MessageCircle className="h-4 w-4" />}
            title="Bantuan"
            subtitle="Chat customer service via WhatsApp"
            href={helpHref}
            external
            tint="emerald"
          />
        )}
        <Tile icon={<FileText className="h-4 w-4" />} title="Syarat & ketentuan" href="/terms" external />
        <Tile icon={<ShieldCheck className="h-4 w-4" />} title="Kebijakan privasi" href="/privacy" external />
        {!hasBusiness && promoDismissed ? (
          <Tile icon={<Briefcase className="h-4 w-4" />} title="Daftarkan bisnismu" subtitle="Coba Bookinaja gratis" href={BIZ_SIGNUP_URL} external />
        ) : null}
        <Tile icon={<Info className="h-4 w-4" />} title="Tentang Bookinaja" href="/" external />
      </Group>

      <button
        type="button"
        onClick={logout}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 py-3.5 text-sm font-bold text-rose-600 transition hover:bg-rose-50 dark:border-white/10 dark:text-rose-400 dark:hover:bg-rose-500/10"
      >
        <LogOut className="h-4 w-4" />
        Keluar
      </button>

      <div className="pb-2 text-center text-xs text-slate-400 dark:text-slate-500">
        Bookinaja · Customer
      </div>
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2 ml-1 text-[11px] font-bold uppercase tracking-[0.1em] text-slate-400 dark:text-slate-500">
        {label}
      </div>
      <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-white/[0.02]">
        {children}
      </div>
    </div>
  );
}

function Tile({
  icon,
  title,
  subtitle,
  href,
  external = false,
  tint = "blue",
}: {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  href: string;
  external?: boolean;
  tint?: "blue" | "emerald";
}) {
  const inner = (
    <div className="flex items-center gap-3 p-3.5">
      <div
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
          tint === "emerald"
            ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300"
            : "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300",
        )}
      >
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-slate-900 dark:text-white">{title}</div>
        {subtitle && <div className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</div>}
      </div>
      <ChevronRight className="h-5 w-5 shrink-0 text-slate-300 dark:text-white/30" />
    </div>
  );
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className="block transition hover:bg-slate-50 dark:hover:bg-white/[0.03]">
        {inner}
      </a>
    );
  }
  return (
    <Link href={href} className="block transition hover:bg-slate-50 dark:hover:bg-white/[0.03]">
      {inner}
    </Link>
  );
}
