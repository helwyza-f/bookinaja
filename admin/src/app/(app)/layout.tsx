"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { getCookie, setCookie, deleteCookie } from "cookies-next";
import { LogOut, Loader2 } from "lucide-react";
import api, {
  PLATFORM_TOKEN_COOKIE,
  PLATFORM_ROLE_COOKIE,
  PLATFORM_PERMS_COOKIE,
  PLATFORM_EMAIL_COOKIE,
} from "@/lib/api";
import { AppSidebar } from "@/components/app-sidebar";
import { isLimitedMember } from "@/lib/role";
import { WACallProvider } from "@/components/wa-call";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";

const TITLES: Record<string, string> = {
  "/": "Overview",
  "/tenants": "Tenant",
  "/tenant-health": "Kesehatan Tenant",
  "/owners": "Akun Owner",
  "/customers": "Pelanggan",
  "/revenue": "Pendapatan",
  "/transactions": "Transaksi",
  "/referral-withdrawals": "Penarikan Referral",
  "/bookinaja-pay": "Bookinaja Pay",
  "/subscription-payments": "Pembayaran Langganan",
  "/discovery": "Discovery",
  "/emails": "Email",
  "/plans": "Matriks Paket",
  "/pricing": "Harga Langganan",
  "/lifecycle": "Trial & Grace",
  "/broadcast": "Broadcast Notifikasi",
  "/otp-logs": "Log OTP",
  "/settings": "Pengaturan",
  "/activation": "Perlu dibantu",
  "/leads": "CRM Leads",
  "/crm-team": "Tim Outreach",
};

function titleFor(pathname: string): string {
  if (TITLES[pathname]) return TITLES[pathname];
  const base = "/" + pathname.split("/")[1];
  return TITLES[base] || "Admin";
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState<string>("");

  useEffect(() => {
    const token = getCookie(PLATFORM_TOKEN_COOKIE);
    const toLogin = () => {
      const next = encodeURIComponent(pathname);
      router.replace(`/login?next=${next}`);
    };
    if (!token) {
      toLogin();
      return;
    }
    const role =
      (getCookie(PLATFORM_ROLE_COOKIE) as string) || "platform_admin";
    const clearAndLogin = () => {
      deleteCookie(PLATFORM_TOKEN_COOKIE);
      deleteCookie(PLATFORM_ROLE_COOKIE);
      deleteCookie(PLATFORM_PERMS_COOKIE);
      toLogin();
    };
    if (role === "crm_pic") {
      // Validasi sesi PIC + segarkan permission dari server.
      api
        .get("/platform/crm/me")
        .then((res) => {
          const perms: string[] = res.data?.permission_keys ?? [];
          setCookie(PLATFORM_PERMS_COOKIE, perms.join(","), {
            maxAge: 60 * 60 * 24 * 3,
            path: "/",
            sameSite: "lax",
          });
          setEmail(res.data?.email || "");
          // Anggota tim hanya punya modul CRM; halaman lain diarahkan ke Leads.
          if (!["/leads", "/crm-team"].includes(pathname)) {
            router.replace("/leads");
          }
          setReady(true);
        })
        .catch(clearAndLogin);
      return;
    }
    api
      .get("/platform/me")
      .then((res) => {
        if (res.data?.role !== "platform_admin") {
          clearAndLogin();
          return;
        }
        setEmail(res.data?.email || "");
        setReady(true);
      })
      .catch(clearAndLogin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function logout() {
    deleteCookie(PLATFORM_TOKEN_COOKIE);
    deleteCookie(PLATFORM_ROLE_COOKIE);
    deleteCookie(PLATFORM_PERMS_COOKIE);
    deleteCookie(PLATFORM_EMAIL_COOKIE);
    router.replace("/login");
  }

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="text-sm">Memuat…</span>
      </div>
    );
  }

  const shell = (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 h-4" />
          <h1 className="text-base font-semibold">{titleFor(pathname)}</h1>
          <div className="ml-auto flex items-center gap-2">
            {email && (
              <span className="hidden text-sm text-muted-foreground sm:inline">
                {email}
              </span>
            )}
            <ThemeToggle />
            <Button
              variant="ghost"
              size="icon"
              onClick={logout}
              aria-label="Keluar"
            >
              <LogOut className="h-[1.2rem] w-[1.2rem]" />
            </Button>
          </div>
        </header>
        <main className="flex flex-1 flex-col gap-4 p-4 md:p-6">
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
  // Telepon WhatsApp Bookinaja bukan untuk anggota tim outreach.
  return isLimitedMember() ? shell : <WACallProvider>{shell}</WACallProvider>;
}
