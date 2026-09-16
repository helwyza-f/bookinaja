import {
  BarChart3,
  BriefcaseBusiness,
  CalendarRange,
  CalendarX2,
  ClipboardList,
  CreditCard,
  KeyRound,
  Landmark,
  ReceiptText,
  Printer,
  Grid2x2,
  LayoutDashboard,
  Megaphone,
  MonitorPlay,
  Radio,
  TicketPercent,
  Sparkles,
  Users,
  UsersRound,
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
} from "lucide-react";
import type { AppMode } from "@/components/dashboard/use-admin-bootstrap";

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
export const operationalNavItems: AdminNavItem[] = [
  { label: "Dashboard", icon: LayoutDashboard, href: "/admin/dashboard" },
  { label: "Kalender", icon: CalendarRange, href: "/admin/bookings/calendar", group: "sell", modes: ["booking_only", "booking_pos"] },
  { label: "Bookings", icon: ClipboardList, href: "/admin/bookings", group: "sell", modes: ["booking_only", "booking_pos"] },
  { label: "POS", icon: MonitorPlay, href: "/admin/pos", group: "sell", modes: ["pos_only", "booking_pos"] },
  { label: "Kasir", icon: CreditCard, href: "/admin/kasir", group: "sell", modes: ["pos_only", "booking_pos"] },
  { label: "Resources", icon: Grid2x2, href: "/admin/resources", group: "manage", modes: ["booking_only", "booking_pos"] },
  { label: "Menu F&B", icon: Utensils, href: "/admin/fnb", group: "manage", modes: ["pos_only", "booking_pos"] },
  { label: "Customers", icon: Users, href: "/admin/customers", group: "manage" },
  { label: "Pengeluaran", icon: Banknote, href: "/admin/expenses", group: "finance" },
  { label: "Analitik", icon: BarChart3, href: "/admin/analytics", group: "finance" },
  { label: "Laporan", icon: ReceiptText, href: "/admin/reports", group: "finance" },
];

export const simpleOwnerOperationalNavHrefs = [
  "/admin/dashboard",
  "/admin/bookings/calendar",
  "/admin/bookings",
  "/admin/pos",
  "/admin/kasir",
  "/admin/resources",
  "/admin/customers",
  "/admin/fnb",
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
  { key: "refer", label: "Refer & Earn", icon: Gift, href: "/admin/referral", kind: "route" },
  { key: "business", label: "Profil bisnis", icon: BriefcaseBusiness, href: "/admin/brand", kind: "route" },
  { key: "page_builder", label: "Page Builder", icon: Wand2, href: "/admin/page-builder", kind: "route" },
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
  {
    label: "CRM",
    href: "/admin/settings/crm",
    icon: Megaphone,
    hint: "Blast & migrasi pelanggan",
    group: "manage",
  },
  {
    label: "Mode Aplikasi",
    href: "/admin/settings/menu",
    icon: Utensils,
    hint: "Nyatu / terpisah / off",
    group: "system",
    modes: ["pos_only", "booking_pos"],
  },
  {
    label: "Smart Point",
    href: "/admin/settings/smart-point",
    icon: Radio,
    hint: "Alat & pairing",
    group: "system",
  },
  {
    label: "Kebijakan Pembayaran",
    href: "/admin/settings/payment-policy",
    icon: Wallet,
    hint: "Kapan & berapa bayar",
    group: "finance",
  },
  {
    label: "Metode Bayar",
    href: "/admin/settings/payment-methods",
    icon: Landmark,
    hint: "Transfer & gateway",
    group: "finance",
  },
  {
    label: "Payment Gateway",
    href: "/admin/settings/payment-gateway",
    icon: KeyRound,
    hint: "Midtrans & Xendit",
    group: "finance",
  },
  {
    label: "Pembatalan",
    href: "/admin/settings/cancellation",
    icon: CalendarX2,
    hint: "Kebijakan cancel booking",
    group: "sell",
    modes: ["booking_only", "booking_pos"],
  },
  {
    label: "Promo & voucher",
    href: "/admin/settings/promo",
    icon: TicketPercent,
    hint: "Voucher & diskon",
    group: "sell",
  },
  {
    label: "Nota",
    href: "/admin/settings/nota",
    icon: Printer,
    hint: "Struk & printer",
    group: "finance",
  },
  {
    label: "Umpan balik",
    href: "/admin/settings/feedback",
    icon: MessageSquare,
    hint: "Masukan produk",
    group: "system",
  },
  {
    label: "Discord",
    href: "/admin/settings/discord",
    icon: LifeBuoy,
    hint: "Komunitas & bantuan",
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
