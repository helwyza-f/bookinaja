"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { getCookie } from "cookies-next";
import { PLATFORM_ROLE_COOKIE, PLATFORM_PERMS_COOKIE } from "@/lib/api";
import {
  LayoutDashboard,
  HeartPulse,
  Building2,
  TrendingUp,
  Receipt,
  Users,
  Compass,
  Wallet,
  QrCode,
  Mail,
  Layers,
  ShieldCheck,
  Tag,
  CreditCard,
  Hourglass,
  Megaphone,
  Send,
  KeyRound,
  MessageCircle,
  UserPlus,
  Settings,
  UserRound,
  UsersRound,
  Server,
  Gift,
  LifeBuoy,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";

// crm: item ini bagian modul CRM (boleh dilihat PIC). perm: permission minimal
// yang harus dimiliki PIC. Item tanpa `crm` = khusus owner (platform_admin).
type NavItem = {
  title: string;
  url: string;
  icon: React.ElementType;
  crm?: boolean;
  perm?: string;
};

const groups: { label: string; items: NavItem[] }[] = [
  {
    label: "Utama",
    items: [
      { title: "Overview", url: "/", icon: LayoutDashboard },
    ],
  },
  {
    label: "Operasional",
    items: [
      { title: "Tenant", url: "/tenants", icon: Building2 },
      { title: "Kesehatan Tenant", url: "/tenant-health", icon: HeartPulse },
      { title: "Akun Owner", url: "/owners", icon: UserRound },
      { title: "Pelanggan", url: "/customers", icon: Users },
    ],
  },
  {
    label: "Sales & CRM",
    items: [
      { title: "Perlu dibantu", url: "/activation", icon: LifeBuoy },
      { title: "Leads", url: "/leads", icon: UserPlus, crm: true, perm: "leads.read" },
      { title: "Tim Outreach", url: "/crm-team", icon: UsersRound, crm: true, perm: "team.manage" },
      { title: "WhatsApp Inbox", url: "/wa-inbox", icon: MessageCircle },
    ],
  },
  {
    label: "Keuangan",
    items: [
      { title: "Pendapatan", url: "/revenue", icon: TrendingUp },
      { title: "Transaksi", url: "/transactions", icon: Receipt },
      { title: "Pembayaran Langganan", url: "/subscription-payments", icon: CreditCard },
      { title: "Bookinaja Pay", url: "/bookinaja-pay", icon: QrCode },
      { title: "Referral", url: "/referral", icon: Gift },
      { title: "Penarikan Referral (lama)", url: "/referral-withdrawals", icon: Wallet },
    ],
  },
  {
    label: "Growth",
    items: [
      { title: "Discovery", url: "/discovery", icon: Compass },
      { title: "WA Broadcast", url: "/wa-broadcast", icon: Send },
      { title: "Broadcast", url: "/broadcast", icon: Megaphone },
    ],
  },
  {
    label: "Sistem & Tools",
    items: [
      { title: "Harga Langganan", url: "/pricing", icon: Tag },
      { title: "Matriks Paket", url: "/plans", icon: Layers },
      { title: "Trial & Grace", url: "/lifecycle", icon: Hourglass },
      { title: "Email", url: "/emails", icon: Mail },
      { title: "Log OTP", url: "/otp-logs", icon: KeyRound },
      { title: "Server", url: "/server", icon: Server },
      { title: "Pengaturan", url: "/settings", icon: Settings },
    ],
  },
];

export function AppSidebar() {
  const pathname = usePathname();
  const isActive = (url: string) =>
    url === "/" ? pathname === "/" : pathname.startsWith(url);

  const [role, setRole] = useState<string>("platform_admin");
  const [perms, setPerms] = useState<string[]>([]);
  useEffect(() => {
    setRole((getCookie(PLATFORM_ROLE_COOKIE) as string) || "platform_admin");
    const raw = (getCookie(PLATFORM_PERMS_COOKIE) as string) || "";
    setPerms(raw ? raw.split(",").map((p) => p.trim()).filter(Boolean) : []);
  }, []);

  const isPIC = role === "crm_pic";
  const canSee = (item: NavItem) => {
    if (!isPIC) return true; // owner lihat semua
    if (!item.crm) return false; // PIC hanya modul CRM
    return !item.perm || perms.includes(item.perm);
  };

  const visibleGroups = groups
    .map((group) => ({ ...group, items: group.items.filter(canSee) }))
    .filter((group) => group.items.length > 0);

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link href="/">
                <div
                  className="flex aspect-square size-8 items-center justify-center rounded-lg text-white shadow-sm ring-1 ring-inset ring-white/15"
                  style={{
                    backgroundImage:
                      "linear-gradient(135deg, var(--brand-500), var(--brand-600))",
                  }}
                >
                  <ShieldCheck className="size-4" />
                </div>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-semibold">Bookinaja</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {isPIC ? "Tim CRM" : "Platform Admin"}
                  </span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {visibleGroups.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarMenu>
              {group.items.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton
                    asChild
                    isActive={isActive(item.url)}
                    tooltip={item.title}
                  >
                    <Link href={item.url}>
                      <item.icon />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}
