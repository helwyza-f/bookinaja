// Hub "Lainnya" - mirror 1:1 more_hub.dart mobile: hero Langganan di atas
// (owner), lalu seksi per niat dengan URUTAN & LABEL persis mobile:
// KELOLA → OPERASIONAL → PERTUMBUHAN → KEUANGAN → PENGATURAN → BANTUAN.
// Tiap tile di-gate mode (booking/pos), self-order, permission & plan.
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronRight,
  Clock,
  Award,
  Banknote,
  Boxes,
  Clock3,
  Coins,
  Gift,
  LifeBuoy,
  LineChart,
  Megaphone,
  Printer,
  QrCode,
  RadioTower,
  ReceiptText,
  SlidersHorizontal,
  Store,
  TicketPercent,
  Users,
  UsersRound,
  Utensils,
  Wallet,
  type LucideIcon,
  ShieldCheck,
  CalendarCheck2,
  MessageCircle,
  ListChecks,
  BellRing,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  useAdminSession,
  type TrialInfo,
} from "@/components/dashboard/admin-session-context";
import { getAdminRouteGate, isOwner } from "@/lib/admin-access";
import {
  catalogLabels,
  selfOrderBoardLabel,
  selfOrderSpotCap,
} from "@/lib/category-taxonomy";
import { cn } from "@/lib/utils";
import { graceCopy } from "@/lib/grace-copy";
import { getInventorySettings } from "@/lib/inventory";
import { CRM_RETENTION_VISIBLE } from "@/components/dashboard/admin-nav-config";
import {
  getCentralAdminAuthUrl,
  getGlobalAuthLoginUrl,
  getRootPortalUrl,
  getTenantSlugFromBrowser,
} from "@/lib/tenant";
import { clearTenantSession } from "@/lib/tenant-session";
import { LifetimeHero } from "@/components/dashboard/lifetime-hero";

type Section =
  | "manage"
  | "operational"
  | "growth"
  | "finance"
  | "settings"
  | "help";

// Batasan mode tile (mirror gating more_hub mobile).
type ModeReq = "all" | "booking" | "pos";

type TileDef = {
  section: Section;
  href: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  mode?: ModeReq; // default "all"
  requiresSelfOrder?: boolean;
};

const SECTION_ORDER: { key: Section; title: string }[] = [
  { key: "manage", title: "Kelola" },
  { key: "operational", title: "Operasional" },
  { key: "growth", title: "Pertumbuhan" },
  { key: "finance", title: "Keuangan" },
  { key: "settings", title: "Pengaturan" },
  { key: "help", title: "Bantuan & Dukungan" },
];

// Daftar tile berurutan PERSIS more_hub mobile (label & subjudul mobile).
// Tile khusus web (Scan Loyalti, Refer & Earn, Page Builder, Billing, dll) TIDAK
// ditaruh di sini - tetap terjangkau dari sidebar.
function buildTiles(
  catalogTitle: string,
  selfOrderLabel: string,
  selfOrder: boolean,
  inventoryOn: boolean,
  bookingOn: boolean,
): TileDef[] {
  return [
    // ── KELOLA ──
    { section: "manage", href: "/admin/customers", label: "Customer", hint: "Profil & histori pelanggan", icon: Users },
    { section: "manage", href: "/admin/resources", label: "Resource", hint: "Unit yang dibooking", icon: Store, mode: "booking" },
    { section: "manage", href: "/admin/settings/booking-questions", label: "Pertanyaan booking", hint: "Ditanyakan ke customer saat booking", icon: ListChecks, mode: "booking" },
    { section: "manage", href: "/admin/settings/staff-reminders", label: "Pengingat sesi", hint: "Notifikasi ke staff sebelum sesi mulai", icon: BellRing, mode: "booking" },
    { section: "manage", href: "/admin/fnb", label: catalogTitle, hint: "Kelola item & stok", icon: Utensils, mode: "pos" },
    { section: "manage", href: "/admin/inventory", label: "Stok & Inventory", hint: inventoryOn ? "Lacak stok, terima barang & opname" : "Aktifkan pelacakan stok dan bahan baku", icon: Boxes, mode: "pos" },

    // ── OPERASIONAL ──
    { section: "operational", href: "/admin/settings/meja", label: selfOrderLabel, hint: "QR self-order", icon: QrCode, mode: "pos", requiresSelfOrder: true },
    { section: "operational", href: "/admin/settings/terima-pesanan", label: "Halaman & pesanan online", hint: selfOrder ? "Halaman publik, menu, & terima pesanan" : "Halaman publik & etalase katalog", icon: RadioTower, mode: "pos" },

    // ── PERTUMBUHAN ──
    { section: "growth", href: "/admin/settings/promo", label: "Promo & voucher", hint: "Diskon & kode promo", icon: TicketPercent },
    { section: "growth", href: "/admin/settings/loyalty", label: "Program Loyalti", hint: "Kartu loyalti pelanggan, pilih tipe (stempel dst.)", icon: Award },
    // CRM Retensi disembunyikan sementara (belum matang) - lihat CRM_RETENTION_VISIBLE.
    ...(CRM_RETENTION_VISIBLE
      ? [{ section: "growth", href: "/admin/settings/crm", label: "CRM Retensi", hint: "Segmen pelanggan: win-back, VIP, ulang tahun", icon: Megaphone } as TileDef]
      : []),
    { section: "growth", href: "/admin/settings/pricing-rules", label: "Aturan harga", hint: "Happy hour / peak per jam & hari", icon: Clock3, mode: "booking" },
    { section: "growth", href: "/admin/settings/bogo-promos", label: "Promo BOGO", hint: "Beli 1 gratis 1 di jam sama", icon: Gift, mode: "booking" },
    { section: "growth", href: "/admin/referral", label: "Ajak teman", hint: "Kalian berdua dapat 1 bulan gratis", icon: Gift },

    // ── KEUANGAN ──
    { section: "finance", href: "/admin/reports", label: "Laporan", hint: "Pendapatan & transaksi", icon: ReceiptText },
    { section: "finance", href: "/admin/settings/bookinaja-pay", label: "Saldo Bookinaja Pay", hint: "Saldo, transaksi masuk & pencairan", icon: Wallet },
    { section: "finance", href: "/admin/analytics", label: "Analitik lanjutan", hint: "Jam ramai, menu laku, retensi pelanggan", icon: LineChart },
    { section: "finance", href: "/admin/expenses", label: "Biaya operasional", hint: "Catat pengeluaran", icon: Banknote },
    // Kasir saja: hub cuma berisi Metode → langsung ke sana tanpa perantara.
    bookingOn
      ? { section: "finance", href: "/admin/settings/pembayaran", label: "Pembayaran & kebijakan", hint: "Metode bayar, DP & pembatalan", icon: Wallet }
      : { section: "finance", href: "/admin/settings/payment-methods", label: "Metode pembayaran", hint: "Transfer, e-wallet, QRIS, tunai", icon: Wallet },

    // ── PENGATURAN ── (mobile: profil bisnis, nota, cash drawer, staff, lanjutan)
    { section: "settings", href: "/admin/brand", label: "Website", hint: "Analitik, profil, tampilan & halaman", icon: Store },
    { section: "settings", href: "/admin/settings/nota", label: "Nota / struk", hint: "Branding, template & printer", icon: Printer },
    { section: "settings", href: "/admin/settings/cash-drawer", label: "Cash drawer", hint: "Laci kas & sesi shift (opsional)", icon: Coins },
    { section: "settings", href: "/admin/settings/staff", label: "Staff & akses", hint: "Anggota tim & peran", icon: UsersRound },
    { section: "settings", href: "/admin/settings/whatsapp-sender", label: "Nomor WhatsApp", hint: "Kirim notifikasi booking dari nomor bisnismu", icon: MessageCircle, mode: "booking" },
    { section: "settings", href: "/admin/settings/google-calendar", label: "Google Calendar", hint: "Sinkron booking ke kalender", icon: CalendarCheck2, mode: "booking" },
    { section: "settings", href: "/admin/settings/manager-pin", label: "PIN Manajer", hint: "Kunci hapus & batal transaksi dengan PIN", icon: ShieldCheck },
    // Mode Aplikasi, Akun owner & Log aktivitas diciutkan ke "Pengaturan
    // lanjutan" (mirror advanced_settings_screen mobile).
    { section: "settings", href: "/admin/settings/lanjutan", label: "Pengaturan lanjutan", hint: "Mode aplikasi, akun owner, log aktivitas", icon: SlidersHorizontal },

    // ── BANTUAN ──
    { section: "help", href: "/admin/help", label: "Bantuan & Dukungan", hint: "FAQ, kontak, beri rating", icon: LifeBuoy },
  ];
}

type ResolvedTile = TileDef & {
  locked: boolean;
  requiredPlanLabel?: string;
};

export default function AdminMoreHubPage() {
  const { user, appMode, tenantCategory, offersSelfOrder, trialInfo } =
    useAdminSession();

  // Teks tile Stok ikut status pelacakan (mirror InventoryController mobile).
  const [inventoryOn, setInventoryOn] = useState(true);
  useEffect(() => {
    getInventorySettings()
      .then((st) => setInventoryOn(st.inventory_enabled))
      .catch(() => {});
  }, []);

  // Keluar - sama dgn handleSignOut layout admin.
  const signOut = () => {
    const ownerRole = user?.role === "owner";
    clearTenantSession({ keepTenantSlug: !ownerRole });
    window.location.href = ownerRole
      ? getGlobalAuthLoginUrl({ signed_out: 1 })
      : getCentralAdminAuthUrl({ tenantSlug: getTenantSlugFromBrowser(), next: "/admin/dashboard" });
  };

  const isBooking = appMode === "booking_only" || appMode === "booking_pos";
  const isPos = appMode === "pos_only" || appMode === "booking_pos";
  const catalogTitle = catalogLabels(tenantCategory).title;
  // Label self-order adaptif ke jenis bisnis (mirror more_hub mobile:
  // "$spotCap / $boardLabel", mis. "Titik / Pesan Mandiri" / "Meja / Pesan di Meja").
  const selfOrderLabel = `${selfOrderSpotCap(tenantCategory)} / ${selfOrderBoardLabel(tenantCategory)}`;

  const resolved: ResolvedTile[] = buildTiles(catalogTitle, selfOrderLabel, Boolean(offersSelfOrder), inventoryOn, isBooking)
    .filter((tile) => {
      if (tile.mode === "booking" && !isBooking) return false;
      if (tile.mode === "pos" && !isPos) return false;
      if (tile.requiresSelfOrder && !offersSelfOrder) return false;
      return true;
    })
    .map((tile): ResolvedTile | null => {
      const gate = getAdminRouteGate(tile.href, user);
      if (!gate.visible) return null;
      return {
        ...tile,
        locked: gate.lockedByPlan,
        requiredPlanLabel: gate.requiredPlanLabel,
      };
    })
    .filter((tile): tile is ResolvedTile => tile !== null);

  const buckets = SECTION_ORDER.map((bucket) => ({
    ...bucket,
    items: resolved.filter((tile) => tile.section === bucket.key),
  })).filter((bucket) => bucket.items.length > 0);

  const owner = isOwner(user);

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-3 pb-16 pt-2 md:px-4">
      {owner ? <SubscriptionHero trial={trialInfo} plan={user?.plan} appMode={appMode} /> : null}

      {buckets.map((bucket) => (
        <section key={bucket.key} className="space-y-2.5">
          <h2 className="px-1 text-xs font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">
            {bucket.title}
          </h2>
          <div className="space-y-2">
            {bucket.items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 transition hover:bg-slate-50 dark:border-white/10 dark:bg-[#0f0f17] dark:hover:bg-white/[0.03]"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
                  <item.icon className="h-[18px] w-[18px]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="text-sm font-semibold text-slate-950 dark:text-white">
                      {item.label}
                    </div>
                    {item.locked ? (
                      <Badge className="rounded-full border-0 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                        {item.requiredPlanLabel || "Upgrade"}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                    {item.hint}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-500 dark:text-slate-600 dark:group-hover:text-slate-400" />
              </Link>
            ))}
          </div>
        </section>
      ))}

      {/* Footer - mirror more_hub mobile: Ganti workspace, Keluar, versi. */}
      <div className="space-y-2 pt-1">
        <a
          href={getRootPortalUrl("/app/workspaces")}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-3.5 text-sm font-bold text-slate-900 hover:bg-slate-50 dark:border-white/10 dark:bg-[#0f0f17] dark:text-white dark:hover:bg-white/[0.03]"
        >
          <ArrowLeftRight className="h-4 w-4" />
          Ganti workspace
        </a>
        <button
          type="button"
          onClick={signOut}
          className="w-full rounded-2xl bg-rose-50 py-3.5 text-sm font-bold text-rose-600 hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300"
        >
          Keluar
        </button>
        <p className="pt-2 text-center text-xs text-slate-400">Bookinaja · Web</p>
      </div>
    </div>
  );
}

// Kartu Langganan - aktif = kartu tenang; grace/non-aktif = hero berwarna
// (soft amber, friksi oranye, lock merah). Mirror LanggananHero mobile.
function SubscriptionHero({
  trial,
  plan,
  appMode,
}: {
  trial?: TrialInfo | null;
  plan?: string;
  appMode?: string;
}) {
  if (trial?.lifetime && !trial.graceActive) {
    return <LifetimeHero href="/admin/billing" cta="Lihat langganan" dueDate={trial.lifetimeDue} />;
  }
  const planKey = (trial?.plan || plan || "free").toString();
  const planName = planKey.charAt(0).toUpperCase() + planKey.slice(1);

  const grace = Boolean(trial?.graceActive);
  const phase = trial?.gracePhase ?? 0;
  const lockDay = trial?.lockDay ?? 15;
  const graceDays = trial?.graceDays ?? 0;
  const daysToLock = Math.max(0, lockDay - graceDays);
  const daysLeft = trial?.daysLeft;
  // Teks fase grace mode-aware (sumber sama dgn banner & mobile).
  const gc = graceCopy({
    phase: Math.max(1, phase),
    appMode,
    wasTrial: String(trial?.status || "").toLowerCase() === "trial",
    daysToLock,
  });

  const tone: "calm" | "soft" | "friction" | "locked" = grace
    ? phase >= 3
      ? "locked"
      : phase === 2
        ? "friction"
        : "soft"
    : "calm";

  const colored = tone !== "calm"; // grace → bg peringatan flat
  // Trial (belum grace) → hero gradient brand biru, mirror brandHero mobile.
  const isTrial =
    !grace &&
    (String(trial?.status || "").toLowerCase() === "trial" || planKey === "trial");
  const onDark = colored || isTrial; // teks putih di atas bg gelap/berwarna

  const shell = grace
    ? {
        soft: "border-transparent bg-amber-500",
        friction: "border-transparent bg-orange-500",
        locked: "border-transparent bg-rose-600",
      }[tone as "soft" | "friction" | "locked"]
    : isTrial
      ? "border-transparent bg-gradient-to-br from-[var(--bookinaja-600)] to-[#12224A]"
      : "border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]";

  const headline = grace
    ? gc.title
    : isTrial
      ? "Coba Gratis Paket Pro"
      : `Paket ${planName} aktif`;

  // Baris hitung mundur (bold) - hanya saat trial, mirror countdown mobile.
  const countdown =
    isTrial && typeof daysLeft === "number" && daysLeft >= 0 ? `Sisa ${daysLeft} hari` : null;

  const meaning = grace
    ? gc.body
    : isTrial
      ? "Semua fitur Pro terbuka selama masa coba."
      : typeof daysLeft === "number" && daysLeft >= 0
        ? `Sisa ${daysLeft} hari. Kelola paket & pembayaran.`
        : "Kelola paket & pembayaran kapan saja.";

  const cta = grace ? gc.cta : isTrial ? "Pilih paket" : "Kelola langganan";
  // Label pill: aktif → "Aktif" (hijau); trial → "Trial" (+ jam); grace →
  // status singkat sesuai fase.
  const pillLabel = grace
    ? gc.pill
    : isTrial
      ? "Trial"
      : "Aktif";

  return (
    <Link
      href="/admin/billing"
      className={cn(
        "block rounded-2xl border p-4 shadow-sm transition active:scale-[0.99]",
        shell,
      )}
    >
      {/* Eyebrow + pill status - mirror LanggananHero mobile (tanpa crown). */}
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "text-[11px] font-semibold uppercase tracking-[0.16em]",
            onDark ? "text-white/80" : "text-slate-400 dark:text-slate-500",
          )}
        >
          Langganan
        </span>
        <span
          className={cn(
            "ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
            onDark
              ? "bg-white/20 text-white"
              : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
          )}
        >
          {isTrial ? <Clock className="h-3 w-3" /> : null}
          {pillLabel}
        </span>
      </div>

      <div
        className={cn(
          "mt-2 text-lg font-bold leading-tight",
          onDark ? "text-white" : "text-slate-950 dark:text-white",
        )}
      >
        {headline}
      </div>
      {countdown ? (
        <div className="mt-0.5 text-sm font-bold text-white">{countdown}</div>
      ) : null}
      <p
        className={cn(
          "mt-1 text-sm leading-5",
          onDark ? "text-white/90" : "text-slate-500 dark:text-slate-400",
        )}
      >
        {meaning}
      </p>

      {/* CTA: tenang → outline (tanpa panah); trial/grace → tombol putih solid
          + panah (teks biru saat trial, mirror brandHero mobile). */}
      <div
        className={cn(
          "mt-3 flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-sm font-bold",
          onDark
            ? isTrial
              ? "bg-white text-[var(--bookinaja-700)]"
              : "bg-white text-slate-900"
            : "border border-slate-200 bg-slate-50 text-slate-900 dark:border-white/10 dark:bg-white/5 dark:text-white",
        )}
      >
        {cta}
        {onDark ? <ArrowRight className="h-4 w-4" /> : null}
      </div>
    </Link>
  );
}
