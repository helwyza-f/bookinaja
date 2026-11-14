import {
  BarChart3,
  Boxes,
  BriefcaseBusiness,
  ClipboardList,
  Clock3,
  CreditCard,
  History,
  ReceiptText,
  Grid2x2,
  LayoutDashboard,
  LayoutGrid,
  Megaphone,
  MonitorPlay,
  QrCode,
  Radio,
  RadioTower,
  TicketPercent,
  Sparkles,
  Users,
  UsersRound,
  Award,
  Banknote,
  Utensils,
  Wallet,
  Wand2,
  UserCog,
  Gift,
  MessageSquare,
  LifeBuoy,
  Settings,
  type LucideIcon,
  MessageCircle,
  CalendarCheck2,
  ShieldCheck,
  ListChecks,
  BellRing,
} from "lucide-react";
import type { AppMode } from "@/components/dashboard/use-admin-bootstrap";
import { catalogLabels } from "@/lib/category-taxonomy";

export type AdminNavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  hint?: string;
  // Grup niat (mirror more_hub mobile). Lihat docs/webapp-revamp-plan.md Fase 3.
  //   manage     → KELOLA (customer, resource, menu, meja)
  //   sell       → JUALAN & LAYANAN (pos/kasir, terima pesanan, promo & voucher)
  //   finance    → KEUANGAN (laporan, biaya, pembayaran & kebijakan, nota)
  //   appearance → TAMPILAN & HALAMAN (profil bisnis, page builder, feed, postingan)
  //   system     → SISTEM & AKUN (staff, mode, akun, billing, umpan balik, dst)
  group?: "manage" | "sell" | "finance" | "appearance" | "system";
  // Batasi item ke app_mode tertentu. Kosong/undefined = tampil di semua mode.
  modes?: AppMode[];
  // Kasir A (walk-in/customer) harus aktif (mirror auth_controller mobile
  // `kasirEnabled`) — beda dari `modes`: di `booking_pos` ikut toggle
  // "Walk-in / customer" di Mode Aplikasi, bukan cuma app_mode saja.
  requiresKasir?: boolean;
  // true → fitur self-order (Pesan di Meja/Mandiri). Hanya untuk bisnis
  // ber-tempat-duduk (F&B atau booking seating); no-seating (cuci motor, retail)
  // menyembunyikannya. Lihat offersSelfOrder.
  requiresSelfOrder?: boolean;
  // true → item masuk seksi "Lainnya" (collapsible), bukan nav utama. Mirror
  // mobile: bottom-nav hanya destinasi harian; sisanya di MoreHub ("Lainnya").
  secondary?: boolean;
};

export type WorkspaceUtilityNavItem = {
  key:
    | "upgrade"
    | "refer"
    | "business"
    | "page_builder"
    | "guide"
    | "settings";
  label: string;
  icon: LucideIcon;
  href?: string;
  kind: "route" | "upgrade" | "settings" | "external";
  hint?: string;
  // true → tampil di dalam seksi "Lainnya" (bukan pinned bawah).
  lainnya?: boolean;
};

// Urutan grup niat untuk SIDEBAR UTAMA (beda dari settings): Dashboard pin di
// atas (tanpa grup), lalu Layanan → Kelola → Keuangan. Header grup dirender di
// sidebar.tsx (mirror pengelompokan more_hub mobile).
export const MAIN_NAV_GROUP_ORDER: { key: NonNullable<AdminNavItem["group"]>; label: string }[] = [
  { key: "sell", label: "Layanan & Jualan" },
  { key: "manage", label: "Kelola" },
  { key: "finance", label: "Keuangan" },
];

// Mode-aware (mirror mobile): booking_only sembunyikan POS/Kasir/Menu;
// pos_only sembunyikan Kalender/Bookings/Resources. Item tanpa `modes`
// tampil di semua mode. Diurutkan per grup niat (Dashboard tetap paling atas).
// Nav utama = destinasi HARIAN (mirror bottom-nav mobile): Dashboard, operasi
// jual (Kalender/Bookings atau POS/Kasir sesuai mode), dan Laporan. Sisanya
// (katalog, analitik, biaya) ditandai `secondary` → masuk seksi "Lainnya".
export const operationalNavItems: AdminNavItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, href: "/admin/dashboard" },
  // Kalender & Okupansi kini jadi tab di dalam layar Bookings (satu halaman,
  // paritas mobile) — tak lagi entri nav terpisah.
  { label: "Bookings", icon: ClipboardList, href: "/admin/bookings", group: "sell", modes: ["booking_only", "booking_pos"] },
  // "Pesanan" = papan order terbuka; "Kasir" = alur buat order. Keduanya nav
  // harian (tombol "Order baru" di board Pesanan tetap ada sbg shortcut).
  { label: "Pesanan", icon: MonitorPlay, href: "/admin/pos", group: "sell", modes: ["pos_only", "booking_pos"] },
  { label: "Kasir", icon: CreditCard, href: "/admin/kasir", group: "sell", modes: ["pos_only", "booking_pos"], requiresKasir: true },
  { label: "Laporan", icon: ReceiptText, href: "/admin/reports", group: "finance" },
  // --- "Lainnya" (collapsible) — dipakai sesekali, bukan tiap menit ---
  { label: "Resources", icon: Grid2x2, href: "/admin/resources", group: "manage", modes: ["booking_only", "booking_pos"], secondary: true, hint: "Unit yang bisa dibooking" },
  { label: "Menu", icon: Utensils, href: "/admin/fnb", group: "manage", modes: ["pos_only", "booking_pos"], secondary: true, hint: "Kelola item & harga jual" },
  { label: "Stok", icon: Boxes, href: "/admin/inventory", group: "manage", modes: ["pos_only", "booking_pos"], secondary: true, hint: "Lacak stok, terima barang & opname" },
  { label: "Customers", icon: Users, href: "/admin/customers", group: "manage", secondary: true, hint: "Profil & histori pelanggan" },
  { label: "Scan Loyalti", icon: QrCode, href: "/admin/loyalty/scan", group: "manage", secondary: true, hint: "Tambah stempel / tebus hadiah pelanggan" },
  { label: "Analitik lanjutan", icon: BarChart3, href: "/admin/analytics", group: "finance", modes: ["booking_only", "booking_pos", "pos_only"], secondary: true, hint: "Jam ramai, unit & menu laku, pelanggan yang hilang" },
  { label: "Pengeluaran", icon: Banknote, href: "/admin/expenses", group: "finance", secondary: true, hint: "Catat biaya operasional" },
];

export const simpleOwnerOperationalNavHrefs = [
  "/admin/dashboard",
  "/admin/bookings",
  "/admin/pos",
  "/admin/kasir",
  "/admin/resources",
  "/admin/customers",
  "/admin/fnb",
  "/admin/inventory",
  "/admin/expenses",
  "/admin/analytics",
  "/admin/reports",
];

export const simpleOwnerUtilityNavKeys: WorkspaceUtilityNavItem["key"][] = [
  "refer",
  "business",
  "page_builder",
  "guide",
  "settings",
];

export const workspaceUtilityNavItems: WorkspaceUtilityNavItem[] = [
  { key: "upgrade", label: "Upgrade", icon: CreditCard, kind: "upgrade" },
  // Masuk "Lainnya" (dipakai sesekali, bukan harian):
  { key: "business", label: "Profil bisnis", icon: BriefcaseBusiness, href: "/admin/brand", kind: "route", lainnya: true, hint: "Identitas, jam, branding, landing" },
  { key: "page_builder", label: "Page Builder", icon: Wand2, href: "/admin/page-builder", kind: "route", lainnya: true, hint: "Susun halaman bisnis" },
  { key: "refer", label: "Refer & Earn", icon: Gift, href: "/admin/referral", kind: "route", lainnya: true, hint: "Ajak teman, dapat bonus" },
  // Pinned paling bawah (pintu lanjutan):
  { key: "guide", label: "Bantuan", icon: LifeBuoy, href: "/admin/help", kind: "route" },
  { key: "settings", label: "Settings", icon: Settings, kind: "settings" },
];

export function isAdminNavItemActive(
  pathname: string,
  href: string,
  allHrefs: string[],
) {
  if (pathname === href) return true;
  if (!pathname.startsWith(`${href}/`)) return false;

  return !allHrefs.some(
    (candidate) =>
      candidate !== href &&
      candidate.startsWith(`${href}/`) &&
      (pathname === candidate || pathname.startsWith(`${candidate}/`)),
  );
}

// Urutan & label grup niat untuk sidebar/halaman Settings (mirror more_hub).
export const SETTINGS_GROUP_ORDER: { key: NonNullable<AdminNavItem["group"]>; label: string }[] = [
  { key: "manage", label: "Kelola" },
  { key: "sell", label: "Jualan & Layanan" },
  { key: "finance", label: "Keuangan" },
  { key: "appearance", label: "Tampilan & Halaman" },
  { key: "system", label: "Sistem & Akun" },
];

/** CRM Retensi disembunyikan sementara (belum matang). Nyalakan lagi = true. */
export const CRM_RETENTION_VISIBLE = false;

export const settingsNavItems: AdminNavItem[] = [
  {
    label: "Akun",
    href: "/admin/settings/akun",
    icon: UserCog,
    hint: "Profil & keamanan",
    group: "system",
  },
  {
    label: "Billing",
    href: "/admin/settings/billing",
    icon: CreditCard,
    hint: "Paket & langganan",
    group: "system",
  },
  {
    label: "Workspaces",
    href: "/admin/settings/workspaces",
    icon: BriefcaseBusiness,
    hint: "Ganti & tambah",
    group: "system",
  },
  {
    label: "Staff & akses",
    href: "/admin/settings/staff",
    icon: UsersRound,
    hint: "Staf & hak akses",
    group: "system",
  },
  // CRM disembunyikan sementara (belum matang) — lihat CRM_RETENTION_VISIBLE.
  ...(CRM_RETENTION_VISIBLE
    ? [
        {
          label: "CRM",
          href: "/admin/settings/crm",
          icon: Megaphone,
          hint: "Blast & migrasi pelanggan",
          group: "manage",
        } as AdminNavItem,
      ]
    : []),
  {
    // Master switch fnb_published (mirror dinein_publish_screen mobile) — hanya
    // relevan saat mode jual F&B (kasir / hibrida).
    label: "Halaman & pesanan online",
    href: "/admin/settings/terima-pesanan",
    icon: RadioTower,
    hint: "Halaman publik, menu, & terima pesanan",
    group: "sell",
    modes: ["pos_only", "booking_pos"],
    requiresSelfOrder: true,
  },
  {
    // Kelola meja + QR "Pesan di Meja" (mirror tables_admin_screen mobile).
    label: "Meja & QR",
    href: "/admin/settings/meja",
    icon: QrCode,
    hint: "Self-order via QR",
    group: "sell",
    modes: ["pos_only", "booking_pos"],
    requiresSelfOrder: true,
  },
  {
    label: "Mode Aplikasi",
    href: "/admin/settings/menu",
    icon: LayoutGrid,
    hint: "Booking, kasir, atau keduanya",
    group: "system",
  },
  {
    label: "Smart Point",
    href: "/admin/settings/smart-point",
    icon: Radio,
    hint: "Alat & pairing",
    group: "system",
  },
  {
    // Hub pembayaran (mirror payment_settings_hub mobile) — kolaps metode,
    // gateway, nota, kebijakan bayar & pembatalan jadi satu pintu.
    label: "Pembayaran & kebijakan",
    href: "/admin/settings/pembayaran",
    icon: Wallet,
    hint: "Metode, gateway, nota & kebijakan",
    group: "finance",
  },
  {
    // Promo berlaku juga di kasir (apply-promo di order POS), jadi tampil di
    // semua mode — mirror more_hub mobile (cukup izin promos.read).
    label: "Promo & voucher",
    href: "/admin/settings/promo",
    icon: TicketPercent,
    hint: "Voucher & diskon",
    group: "sell",
    modes: ["booking_only", "booking_pos", "pos_only"],
  },
  {
    // Aturan harga fleksibel (Pro) — mirror pricing_rules_screen mobile.
    // Happy hour / peak berbasis hari & jam; relevan saat booking aktif.
    label: "Aturan harga",
    href: "/admin/settings/pricing-rules",
    icon: Clock3,
    hint: "Happy hour / peak otomatis",
    group: "sell",
    modes: ["booking_only", "booking_pos"],
  },
  {
    // Pertanyaan booking kustom (opsional) — tanpa entri ini header jatuh ke "Akun".
    label: "Pertanyaan booking",
    href: "/admin/settings/booking-questions",
    icon: ListChecks,
    hint: "Opsional — tanya customer sebelum booking",
    group: "sell",
    modes: ["booking_only", "booking_pos"],
  },
  {
    // Pengingat sesi untuk staff (push ke HP admin/staff sebelum sesi mulai).
    label: "Pengingat sesi",
    href: "/admin/settings/staff-reminders",
    icon: BellRing,
    hint: "Notifikasi ke staff sebelum sesi mulai",
    group: "sell",
    modes: ["booking_only", "booking_pos"],
  },
  {
    // Promo BOGO (beli 1 gratis 1 di jam sama) — hanya relevan untuk booking.
    label: "Promo BOGO",
    href: "/admin/settings/bogo-promos",
    icon: Gift,
    hint: "Beli 1 gratis 1 di jam sama",
    group: "sell",
    modes: ["booking_only", "booking_pos"],
  },
  {
    // Program Loyalti terpadu (greenfield, menggantikan kartu stempel). Satu
    // tipe per tenant; Fase 0 = Stempel. Relevan untuk semua mode.
    label: "Program Loyalti",
    href: "/admin/settings/loyalty",
    icon: Award,
    hint: "Kartu loyalti pelanggan (stempel)",
    group: "manage",
  },
  {
    label: "Umpan balik",
    href: "/admin/settings/feedback",
    icon: MessageSquare,
    hint: "Masukan produk",
    group: "system",
  },
  {
    // Log aktivitas tenant (mirror activity_log_screen mobile) — akuntabilitas tim.
    label: "Log aktivitas",
    href: "/admin/settings/log-aktivitas",
    icon: History,
    hint: "Siapa mengubah apa & kapan",
    group: "system",
  },
  {
    label: "Nomor WhatsApp",
    href: "/admin/settings/whatsapp-sender",
    icon: MessageCircle,
    hint: "Kirim notifikasi booking dari nomor bisnismu",
    group: "system",
    modes: ["booking_only", "booking_pos"],
  },
  {
    label: "Google Calendar",
    href: "/admin/settings/google-calendar",
    icon: CalendarCheck2,
    hint: "Sinkron booking ke kalender",
    group: "system",
    modes: ["booking_only", "booking_pos"],
  },
  {
    label: "PIN Manajer",
    href: "/admin/settings/manager-pin",
    icon: ShieldCheck,
    hint: "Kunci aksi krusial dengan PIN",
    group: "system",
  },
  {
    label: "Discord",
    href: "/admin/settings/discord",
    icon: LifeBuoy,
    hint: "Komunitas & bantuan",
    group: "system",
  },
  {
    // Hub setelan jarang-dibuka (mirror advanced_settings_screen mobile):
    // mode aplikasi, akun owner, log aktivitas.
    label: "Pengaturan lanjutan",
    href: "/admin/settings/lanjutan",
    icon: Settings,
    hint: "Mode aplikasi, akun owner, log aktivitas",
    group: "system",
  },
];

export const growthNavItems: AdminNavItem[] = [
  {
    label: "Feed Bookinaja",
    href: "/growth/feed",
    icon: Sparkles,
    hint: "Pantau tampilan feed",
    group: "appearance",
  },
  {
    label: "Tampilan Bisnis",
    href: "/growth/profile",
    icon: Wand2,
    hint: "Yang dilihat customer",
    group: "appearance",
  },
  {
    label: "Postingan & Konten",
    href: "/growth/posts",
    icon: Megaphone,
    hint: "Kelola postingan",
    group: "appearance",
  },
  {
    label: "Performa",
    href: "/growth/insights",
    icon: BarChart3,
    hint: "Reach & performa",
    group: "appearance",
  },
];

// Label nav yang adaptif jenis bisnis. Saat ini hanya entri katalog (/admin/fnb)
// yang berubah: "Menu" (F&B) vs "Katalog" (non-F&B). Dipanggil renderer nav
// (sidebar/mobile/more) dgn tenantCategory dari sesi. Lihat catalogLabels.
export function navLabel(item: AdminNavItem, tenantCategory?: string): string {
  if (item.href === "/admin/fnb") return catalogLabels(tenantCategory).title;
  return item.label;
}

// Item self-order (requiresSelfOrder) hanya tampil bila tenant mengaktifkan
// self-order (efektif: override tenant + default kategori, dihitung backend).
// Default true agar tak mengunci saat flag belum termuat.
export function navItemAllowedForCategory(
  item: Pick<AdminNavItem, "requiresSelfOrder">,
  offersSelfOrderEffective: boolean = true,
): boolean {
  return !item.requiresSelfOrder || offersSelfOrderEffective;
}
