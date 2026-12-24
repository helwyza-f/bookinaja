"use client";
import Image from "next/image";
import Link from "next/link";
import axios from "axios";
import { getCookie } from "cookies-next";
import { Button } from "@/components/ui/button";
import {
  BriefcaseBusiness,
  CalendarDays,
  ShoppingCart,
  MessageCircle,
  Phone,
  MapPin,
  Moon,
  Sun,
  Menu,
  X,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Plus,
  User,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { DISCOVERY_PUBLIC_ENABLED } from "@/lib/feature-flags";
import { demoSectors } from "./demos/demo-data";
import { WhatsAppFab } from "./whatsapp-fab";
import { MarketingClickTracker } from "./click-tracker";
import { useCases } from "./_use-case/data";
import {
  BOOKINAJA_LEGAL_NAME,
  BOOKINAJA_LOGO_NORMAL_SRC,
  BOOKINAJA_PLAY_URL,
  BOOKINAJA_SOCIALS,
  BOOKINAJA_WA_DISPLAY,
  bookinajaWaLink,
} from "@/lib/brand";
import { clearAccountSession, clearAdminSession } from "@/lib/tenant-session";
import { getRootPortalUrl } from "@/lib/tenant";

const apiBaseURL =
  process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";

function SocialIcon({
  name,
}: {
  name: (typeof BOOKINAJA_SOCIALS)[number]["key"];
}) {
  if (name === "instagram") {
    return (
      <svg
        className="h-5 w-5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
      </svg>
    );
  }
  return (
    <svg
      className="h-5 w-5"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden
    >
      {name === "tiktok" ? (
        <path d="M16.5 2h-3.4v13.4a2.8 2.8 0 1 1-2.8-2.8c.3 0 .6 0 .8.1V9.2a6.3 6.3 0 1 0 5.4 6.2V8.6a7.6 7.6 0 0 0 4.5 1.5V6.7A4.5 4.5 0 0 1 16.5 2z" />
      ) : name === "facebook" ? (
        <path d="M14 22v-8.2h2.8l.5-3.4H14V8.3c0-1 .5-1.9 2-1.9h1.5V3.5S16.100 3.2 14.800 3.200c-2.800 0-4.600 1.700-4.600 4.700v2.500H7.100v3.400h3.100V22z" />
      ) : (
        <path d="M22.5 7.2a2.8 2.8 0 0 0-2-2C18.8 4.8 12 4.8 12 4.8s-6.8 0-8.5.4a2.8 2.8 0 0 0-2 2A29 29 0 0 0 1 12a29 29 0 0 0 .5 4.8 2.8 2.8 0 0 0 2 2c1.7.4 8.5.4 8.5.4s6.8 0 8.5-.4a2.8 2.8 0 0 0 2-2A29 29 0 0 0 23 12a29 29 0 0 0-.5-4.8zM9.8 15.3V8.7l5.7 3.3z" />
      )}
    </svg>
  );
}

type MarketingAccount = {
  id: string;
  name: string;
  email: string;
};

type MarketingWorkspace = {
  id: string;
  name: string;
  slug: string;
  role?: string;
  onboarding_state?: {
    current_step?: string;
    is_completed?: boolean;
  };
};

type MarketingSession = {
  account: MarketingAccount;
  workspaces: MarketingWorkspace[];
};

function getOwnerEntryHref(session: MarketingSession | null) {
  return session?.workspaces?.length
    ? getRootPortalUrl("/app/workspaces")
    : getRootPortalUrl("/app/workspaces/new");
}

function getInitials(name?: string | null, email?: string | null) {
  const source = (name || email || "A").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

function MenuItem({
  href,
  icon: Icon,
  label,
  onClick,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className="flex items-center gap-3 rounded-2xl px-3 py-3 text-sm font-semibold text-foreground/80 transition hover:bg-blue-500/10 hover:text-blue-600"
    >
      <Icon className="h-4 w-4" />
      {label}
    </Link>
  );
}

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [openMobileSubmenu, setOpenMobileSubmenu] = useState<string | null>(
    null,
  );
  const [isScrolled, setIsScrolled] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [accountSession, setAccountSession] = useState<MarketingSession | null>(
    null,
  );
  const [profileOpen, setProfileOpen] = useState(false);
  const currentTheme = resolvedTheme || theme;
  const ownerEntryHref = getOwnerEntryHref(accountSession);
  const accountInitials = getInitials(
    accountSession?.account.name,
    accountSession?.account.email,
  );

  // Mencegah hydration mismatch
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setMounted(true));
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", handleScroll);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", handleScroll);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const token = String(
      getCookie("account_token") || getCookie("auth_token") || "",
    ).trim();
    if (!token) return;

    let active = true;
    axios
      .get<MarketingSession>(`${apiBaseURL}/auth/account/me`, {
        headers: { Authorization: `Bearer ${token}` },
        withCredentials: true,
      })
      .then((res) => {
        if (active) setAccountSession(res.data);
      })
      .catch(() => {
        if (active) setAccountSession(null);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleOwnerLogout = () => {
    clearAccountSession();
    clearAdminSession({ keepTenantSlug: false });
    setAccountSession(null);
    setProfileOpen(false);
  };

  const closeMobileMenu = () => {
    setIsMobileMenuOpen(false);
    setOpenMobileSubmenu(null);
  };

  const demoNavLinks = demoSectors.map((sector) => ({
    name: sector.shortTitle,
    href: `/demos/${sector.slug}`,
  }));

  const solusiNavLinks = useCases.map((u) => ({
    name: u.eyebrow,
    href: `/${u.slug}`,
  }));

  // Logo sudah menuju landing, jadi tanpa "Home". Menu utama dibuat pendek;
  // halaman pendukung masuk "Lainnya".
  const navLinks: {
    name: string;
    href?: string;
    allLabel?: string;
    children?: { name: string; href: string }[];
  }[] = [
    {
      name: "Solusi",
      href: "/booking-kasir",
      allLabel: "Lihat semua solusi",
      children: solusiNavLinks,
    },
    {
      name: "Demo",
      href: "/demos",
      allLabel: "Lihat semua demo",
      children: demoNavLinks,
    },
    { name: "Harga", href: "/pricing" },
    { name: "Blog", href: "/blog" },
    {
      name: "Lainnya",
      children: [
        { name: "Tentang kami", href: "/tentang-kami" },
        { name: "Pertanyaan umum", href: "/faq" },
        // Jelajah = feed customer di /jelajah (root `/` = landing bisnis).
        ...(DISCOVERY_PUBLIC_ENABLED
          ? [{ name: "Jelajah bisnis", href: "/jelajah" }]
          : []),
      ],
    },
  ];

  return (
    <div className="marketing-calm flex min-h-screen flex-col selection:bg-blue-600/30 font-plus-jakarta transition-colors duration-300 relative">
      {isMobileMenuOpen ? (
        <button
          type="button"
          aria-label="Tutup menu"
          onClick={closeMobileMenu}
          className="fixed inset-0 z-[90] bg-slate-950/35 backdrop-blur-[2px] transition-opacity duration-300 lg:hidden"
        />
      ) : null}
      {/* --- HEADER (MELAYANG / FIXED) --- */}
      {/* Kita pakai fixed agar Hero naik ke paling atas layar */}
      <header className="fixed top-0 left-0 right-0 z-[100] w-full px-4 py-3 md:py-5 transition-all duration-300">
        <div className="container mx-auto max-w-7xl">
          <div
            className={cn(
              "flex h-[3.75rem] md:h-[4.5rem] items-center justify-between rounded-[1rem] border px-4 md:px-6 xl:px-8 transition-all duration-500 backdrop-blur-xl",
              isScrolled
                ? "border-border/70 bg-background/92 shadow-[0_18px_48px_rgba(15,23,42,0.10)] dark:border-white/10 dark:bg-[#07070d]/88"
                : "border-border/55 bg-background/82 shadow-[0_12px_34px_rgba(15,23,42,0.06)] dark:border-white/10 dark:bg-[#07070d]/72",
            )}
          >
            {/* Logo → landing bisnis (root kini feed customer). */}
            <Link
              href="/"
              className="group flex items-center gap-2 sm:gap-3 shrink-0"
            >
              {/* Logo bare (sama seperti header root/discovery) - tanpa box gelap. */}
              <Image
                src={BOOKINAJA_LOGO_NORMAL_SRC}
                alt="Bookinaja"
                width={40}
                height={52}
                priority
                className="h-9 md:h-10 w-auto transition-transform group-hover:scale-105"
              />
              <span className="text-lg sm:text-xl md:text-2xl lg:text-xl xl:text-2xl font-[850] tracking-tighter text-foreground italic uppercase">
                <span className="text-blue-500">book</span>inaja
              </span>
            </Link>

            {/* Navigation - Desktop */}
            <nav className="hidden lg:flex items-center gap-5 xl:gap-8">
              {navLinks.map((link) => {
                const cls =
                  "flex h-10 items-center gap-1.5 whitespace-nowrap text-[13px] font-extrabold uppercase italic !tracking-[0.06em] text-foreground transition-colors hover:text-blue-600";
                if (!link.children) {
                  return (
                    <Link
                      key={link.name}
                      href={link.href ?? "/"}
                      className={cls}
                    >
                      {link.name}
                    </Link>
                  );
                }
                const label = (
                  <>
                    {link.name}
                    <ChevronDown className="h-3.5 w-3.5 transition-transform group-hover:rotate-180" />
                  </>
                );
                return (
                  <div key={link.name} className="group relative">
                    {link.href ? (
                      <Link href={link.href} className={cls}>
                        {label}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        aria-haspopup="true"
                        className={cls}
                      >
                        {label}
                      </button>
                    )}
                    {/* pt-3 = jembatan kursor dari menu ke panel. */}
                    <div className="invisible absolute left-1/2 top-full z-[120] -translate-x-1/2 translate-y-2 pt-3 opacity-0 transition-all duration-200 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100">
                      <div
                        className={cn(
                          "rounded-2xl border border-border bg-background p-2 shadow-2xl",
                          link.children.length > 8
                            ? "w-[37rem]"
                            : link.href
                              ? "w-72"
                              : "w-56",
                        )}
                      >
                        <div
                          className={cn(
                            link.children.length > 8 && "grid grid-cols-2",
                          )}
                        >
                          {link.children.map((child) => (
                            <Link
                              key={child.href}
                              href={child.href}
                              className="block rounded-xl px-3 py-2.5 text-sm font-medium text-foreground/80 transition-colors hover:bg-blue-500/10 hover:text-blue-600"
                            >
                              {child.name}
                            </Link>
                          ))}
                        </div>
                        {link.href && link.allLabel ? (
                          <Link
                            href={link.href}
                            className="mt-1 block rounded-xl border-t border-border px-3 py-2.5 text-sm font-semibold text-blue-600 transition-colors hover:bg-blue-500/10"
                          >
                            {link.allLabel} →
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </nav>

            {/* Actions */}
            <div className="flex items-center gap-2 md:gap-3 lg:gap-2 xl:gap-3">
              {mounted ? (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() =>
                    setTheme(currentTheme === "dark" ? "light" : "dark")
                  }
                  className="rounded-xl hidden md:flex hover:bg-secondary/80 text-foreground"
                >
                  <Sun className="h-5 w-5 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
                  <Moon className="absolute h-5 w-5 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
                </Button>
              ) : (
                <div className="w-10 h-10 hidden md:block" />
              )}

              {accountSession ? (
                <div className="hidden sm:flex items-center gap-2">
                  <Link href={ownerEntryHref}>
                    <Button className="rounded-xl md:rounded-2xl bg-blue-600 px-5 md:px-6 h-10 md:h-11 font-bold text-white hover:bg-blue-700 shadow-lg shadow-blue-500/20 active:scale-95 transition-all text-xs md:text-sm">
                      Dashboard
                    </Button>
                  </Link>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setProfileOpen((open) => !open)}
                      className="flex h-11 items-center gap-2 rounded-2xl border border-border bg-background/80 px-2.5 pr-3 text-left shadow-sm transition hover:border-blue-500/40 hover:bg-blue-500/5"
                      aria-label="Buka menu akun"
                    >
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-[11px] font-black uppercase tracking-tight text-white">
                        {accountInitials}
                      </span>
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 text-muted-foreground transition-transform",
                          profileOpen && "rotate-180",
                        )}
                      />
                    </button>

                    <div
                      className={cn(
                        "absolute right-0 top-full z-[130] mt-3 w-80 origin-top-right rounded-[1.5rem] border border-border bg-background/96 p-3 shadow-2xl backdrop-blur-xl transition-all duration-200",
                        profileOpen
                          ? "visible translate-y-0 scale-100 opacity-100"
                          : "invisible -translate-y-2 scale-95 opacity-0",
                      )}
                    >
                      <div className="rounded-2xl bg-secondary/60 p-4">
                        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
                          Akun owner
                        </p>
                        <p className="mt-2 truncate text-sm font-bold text-foreground">
                          {accountSession.account.name ||
                            accountSession.account.email}
                        </p>
                        <p className="truncate text-xs font-medium text-muted-foreground">
                          {accountSession.account.email}
                        </p>
                      </div>

                      <div className="mt-3 space-y-1">
                        <MenuItem
                          href={ownerEntryHref}
                          icon={LayoutDashboard}
                          label="Dashboard bisnis"
                          onClick={() => setProfileOpen(false)}
                        />
                        <MenuItem
                          href={getRootPortalUrl("/app/workspaces")}
                          icon={BriefcaseBusiness}
                          label="Workspace"
                          onClick={() => setProfileOpen(false)}
                        />
                        <MenuItem
                          href={getRootPortalUrl("/app/workspaces/new")}
                          icon={Plus}
                          label="Tambah bisnis"
                          onClick={() => setProfileOpen(false)}
                        />
                      </div>

                      <div className="my-3 border-t border-border" />
                      <p className="px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                        Sebagai customer
                      </p>
                      <MenuItem
                        href="/user/me"
                        icon={User}
                        label="Portal customer"
                        onClick={() => setProfileOpen(false)}
                      />

                      <button
                        type="button"
                        onClick={handleOwnerLogout}
                        className="mt-2 flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left text-sm font-semibold text-foreground/80 transition hover:bg-red-500/10 hover:text-red-600"
                      >
                        <LogOut className="h-4 w-4" />
                        Keluar dari owner
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <Link
                    href="/login"
                    className="hidden px-2 text-sm font-semibold text-foreground/80 hover:text-foreground sm:block"
                  >
                    Masuk
                  </Link>
                  <Link href="/signup?trial=1" className="hidden sm:block">
                    <Button className="rounded-xl md:rounded-2xl bg-blue-600 px-5 md:px-6 h-10 md:h-11 font-bold text-white hover:bg-blue-700 shadow-lg shadow-blue-500/20 active:scale-95 transition-all text-xs md:text-sm">
                      Coba Gratis
                    </Button>
                  </Link>
                  <Link href="/user/me" aria-label="Login pelanggan">
                    <Button
                      variant="outline"
                      className="h-9 rounded-xl px-3 text-xs font-semibold text-foreground md:h-11 md:rounded-2xl md:px-4 md:text-sm"
                    >
                      <span className="xl:hidden">Pelanggan</span>
                      <span className="hidden xl:inline">Login pelanggan</span>
                    </Button>
                  </Link>
                </>
              )}

              {/* Mobile Menu Toggle */}
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden rounded-xl text-foreground"
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                aria-label={isMobileMenuOpen ? "Tutup menu" : "Buka menu"}
              >
                {isMobileMenuOpen ? <X /> : <Menu />}
              </Button>
            </div>
          </div>
        </div>

        {/* Mobile Menu Dropdown */}
        <div
          className={cn(
            "lg:hidden absolute top-20 left-4 right-4 flex max-h-[calc(100svh-6rem)] flex-col overflow-hidden rounded-[1.5rem] border border-border bg-background/98 shadow-[0_26px_80px_rgba(15,23,42,0.22)] transition-all duration-300 origin-top backdrop-blur-2xl dark:bg-[#07070d]/98",
            isMobileMenuOpen
              ? "scale-y-100 opacity-100 visible translate-y-0"
              : "scale-y-95 opacity-0 invisible -translate-y-4",
          )}
        >
          <nav className="flex-1 overflow-y-auto px-3 py-2">
            {navLinks.map((link) => {
              if (!link.children) {
                return (
                  <Link
                    key={link.name}
                    href={link.href ?? "/"}
                    onClick={closeMobileMenu}
                    className="flex h-12 items-center rounded-xl px-3 text-[15px] font-semibold text-foreground transition hover:bg-secondary"
                  >
                    {link.name}
                  </Link>
                );
              }
              const open = openMobileSubmenu === link.name;
              const isSolusi = link.name === "Solusi";
              const groups = isSolusi
                ? [
                    {
                      title: "Booking & reservasi",
                      icon: CalendarDays,
                      items: useCases
                        .filter((u) => u.signupMode !== "pos_only")
                        .map((u) => ({ name: u.eyebrow, href: `/${u.slug}` })),
                    },
                    {
                      title: "Kasir / POS",
                      icon: ShoppingCart,
                      items: useCases
                        .filter((u) => u.signupMode === "pos_only")
                        .map((u) => ({ name: u.eyebrow, href: `/${u.slug}` })),
                    },
                  ]
                : [
                    {
                      title: "",
                      icon: null,
                      items: link.children,
                    },
                  ];
              return (
                <div key={link.name}>
                  <button
                    type="button"
                    onClick={() =>
                      setOpenMobileSubmenu((current) =>
                        current === link.name ? null : link.name,
                      )
                    }
                    aria-expanded={open}
                    className={cn(
                      "flex h-12 w-full items-center justify-between rounded-xl px-3 text-left text-[15px] font-semibold text-foreground transition hover:bg-secondary",
                      open && "bg-secondary",
                    )}
                  >
                    {link.name}
                    <ChevronDown
                      className={cn(
                        "h-4 w-4 text-muted-foreground transition-transform",
                        open && "rotate-180",
                      )}
                    />
                  </button>
                  {open && (
                    <div className="space-y-3 px-3 pb-3 pt-2">
                      {groups.map((g) => (
                        <div key={g.title || link.name}>
                          {g.title && (
                            <p className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                              {g.icon && <g.icon className="h-3.5 w-3.5" />}
                              {g.title}
                            </p>
                          )}
                          <div className="grid">
                            {g.items.map((child) => (
                              <Link
                                key={child.href}
                                href={child.href}
                                onClick={closeMobileMenu}
                                className="rounded-lg py-2 pl-5 pr-2 text-sm font-medium text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                              >
                                {child.name}
                              </Link>
                            ))}
                          </div>
                        </div>
                      ))}
                      {link.href && link.allLabel ? (
                        <Link
                          href={link.href}
                          onClick={closeMobileMenu}
                          className="inline-flex items-center gap-1 pl-5 text-sm font-semibold text-blue-600 dark:text-blue-400"
                        >
                          {link.allLabel} →
                        </Link>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })}
            {mounted && (
              <button
                type="button"
                onClick={() =>
                  setTheme(currentTheme === "dark" ? "light" : "dark")
                }
                className="flex h-12 w-full items-center justify-between rounded-xl px-3 text-left text-[15px] font-semibold text-foreground transition hover:bg-secondary"
              >
                {currentTheme === "dark" ? "Mode terang" : "Mode gelap"}
                {currentTheme === "dark" ? (
                  <Sun className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <Moon className="h-4 w-4 text-muted-foreground" />
                )}
              </button>
            )}
          </nav>

          <div className="border-t border-border bg-background/95 p-4 dark:bg-[#07070d]/95">
            {accountSession ? (
              <div className="space-y-2">
                <p className="truncate px-1 text-xs font-medium text-muted-foreground">
                  Masuk sebagai{" "}
                  <span className="font-semibold text-foreground">
                    {accountSession.account.name ||
                      accountSession.account.email}
                  </span>
                </p>
                <Link
                  href={ownerEntryHref}
                  onClick={closeMobileMenu}
                  className="block"
                >
                  <Button className="h-12 w-full rounded-xl bg-blue-600 text-[15px] font-bold text-white hover:bg-blue-700">
                    Buka Dashboard
                  </Button>
                </Link>
                <div className="flex items-center justify-between px-1 pt-1 text-sm">
                  <Link
                    href="/user/me"
                    onClick={closeMobileMenu}
                    className="font-semibold text-muted-foreground hover:text-foreground"
                  >
                    Portal pelanggan
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      handleOwnerLogout();
                      closeMobileMenu();
                    }}
                    className="inline-flex items-center gap-1.5 font-semibold text-muted-foreground hover:text-red-600"
                  >
                    <LogOut className="h-4 w-4" />
                    Keluar
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <Link
                  href="/signup?trial=1"
                  onClick={closeMobileMenu}
                  className="block"
                >
                  <Button className="h-12 w-full rounded-xl bg-blue-600 text-[15px] font-bold text-white shadow-lg shadow-blue-500/25 hover:bg-blue-700">
                    Coba Gratis 30 Hari
                  </Button>
                </Link>
                <div className="flex items-center justify-between px-1 text-sm">
                  <span className="text-muted-foreground">
                    Sudah punya akun?{" "}
                    <Link
                      href="/login"
                      onClick={closeMobileMenu}
                      className="font-bold text-blue-600 dark:text-blue-400"
                    >
                      Masuk
                    </Link>
                  </span>
                  <Link
                    href="/user/me"
                    onClick={closeMobileMenu}
                    className="font-semibold text-muted-foreground hover:text-foreground"
                  >
                    Login pelanggan
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* --- MAIN CONTENT --- */}
      {/* Karena header fixed, main content akan otomatis naik ke atas (0,0) */}
      <main className="flex-1 w-full bg-background">{children}</main>

      <WhatsAppFab hidden={isMobileMenuOpen} />
      <MarketingClickTracker />

      {/* --- FOOTER --- */}
      <footer className="relative z-10 border-t border-border/70 bg-background pt-12 pb-8">
        <div className="container mx-auto max-w-7xl px-6">
          <div className="rounded-[1.5rem] border border-border/70 bg-card/70 p-6 shadow-[0_18px_55px_rgba(15,23,42,0.05)] md:p-8">
            <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-4 text-sm">
              <div className="space-y-8">
                <div>
                  <div className="flex items-center gap-2.5 text-2xl font-[850] text-foreground tracking-tighter uppercase italic">
                    <span className="relative h-8 w-8 shrink-0">
                      <Image
                        src={BOOKINAJA_LOGO_NORMAL_SRC}
                        alt="Bookinaja"
                        fill
                        sizes="32px"
                        className="object-contain"
                      />
                    </span>
                    <span>
                      <span className="text-blue-500">book</span>inaja
                    </span>
                  </div>
                  <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.12em] text-foreground/70">
                    {BOOKINAJA_LEGAL_NAME}
                  </p>
                </div>
                <div className="space-y-4 text-foreground/75 font-semibold">
                  <p className="flex items-start gap-4">
                    <MapPin className="h-5 w-5 text-blue-500 shrink-0 mt-1" />
                    <span className="leading-relaxed text-[11px] font-bold uppercase tracking-[0.08em]">
                      Kec. Batam Kota, Kota Batam,
                      <br />
                      Kepulauan Riau 29464
                    </span>
                  </p>
                  <p className="flex items-center gap-4">
                    <MessageCircle className="h-5 w-5 text-blue-500" />
                    <a
                      href={bookinajaWaLink(
                        "Halo Bookinaja, saya mau konsultasi soal produk.",
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-bold uppercase tracking-[0.08em] hover:text-blue-500 transition-colors"
                    >
                      Chat via WhatsApp
                    </a>
                  </p>
                  <p className="flex items-center gap-4">
                    <Phone className="h-5 w-5 text-blue-500" />
                    <a
                      href={bookinajaWaLink(
                        "Halo Bookinaja, saya mau tanya soal produk.",
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] font-bold uppercase tracking-[0.08em] hover:text-blue-500 transition-colors"
                    >
                      {BOOKINAJA_WA_DISPLAY}
                    </a>
                  </p>
                </div>
              </div>

              {/* Rest of the footer links... */}
              <div>
                <h4 className="mb-5 text-[10px] font-bold uppercase tracking-[0.18em] text-blue-600">
                  Layanan
                </h4>
                <ul className="space-y-3 text-foreground/70 font-bold text-[10px] uppercase tracking-[0.1em] italic">
                  <li>
                    <Link
                      href="/tentang-kami"
                      className="hover:text-blue-500 transition-colors"
                    >
                      Tentang Kami
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/pricing"
                      className="hover:text-blue-500 transition-colors"
                    >
                      Pricing Paket
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/demos"
                      className="hover:text-blue-500 transition-colors"
                    >
                      Demo Bisnis
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/aplikasi-kasir"
                      className="hover:text-blue-500 transition-colors"
                    >
                      Aplikasi Kasir
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/aplikasi-booking"
                      className="hover:text-blue-500 transition-colors"
                    >
                      Aplikasi Booking
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/booking-kasir"
                      className="hover:text-blue-500 transition-colors"
                    >
                      Booking + Kasir
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/blog"
                      className="hover:text-blue-500 transition-colors"
                    >
                      Blog
                    </Link>
                  </li>
                  {DISCOVERY_PUBLIC_ENABLED ? (
                    <li>
                      <Link
                        href="/jelajah"
                        className="hover:text-blue-500 transition-colors"
                      >
                        Jelajah Bisnis
                      </Link>
                    </li>
                  ) : null}
                  <li>
                    <Link
                      href="/faq"
                      className="hover:text-blue-500 transition-colors"
                    >
                      FAQ
                    </Link>
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="mb-5 text-[10px] font-bold uppercase tracking-[0.18em] text-blue-600">
                  Kebijakan
                </h4>
                <ul className="space-y-3 text-foreground/70 font-bold text-[10px] uppercase tracking-[0.1em] italic">
                  <li>
                    <Link
                      href="/terms"
                      className="hover:text-blue-500 transition-colors"
                    >
                      Syarat & Ketentuan
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/privacy"
                      className="hover:text-blue-500 transition-colors"
                    >
                      Kebijakan Privasi
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/terms/bookinaja-pay"
                      className="hover:text-blue-500 transition-colors"
                    >
                      Syarat Bookinaja Pay
                    </Link>
                  </li>
                </ul>
              </div>

              <div className="space-y-8">
                <div>
                  <h4 className="mb-5 text-[10px] font-bold uppercase tracking-[0.18em] text-blue-600">
                    Ikuti kami
                  </h4>
                  <div className="flex flex-wrap gap-3 lg:gap-1.5 xl:gap-3">
                    {BOOKINAJA_SOCIALS.map((social) => (
                      <a
                        key={social.key}
                        href={social.href}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`${social.label} Bookinaja`}
                        title={social.label}
                        className="flex h-11 w-11 items-center justify-center rounded-2xl border border-border/50 lg:h-10 lg:w-10 xl:h-11 xl:w-11 bg-background transition-colors hover:border-blue-500 hover:bg-blue-500 hover:text-white"
                      >
                        <SocialIcon name={social.key} />
                      </a>
                    ))}
                  </div>
                  <p className="mt-3 text-xs font-medium text-foreground/70">
                    @bookinajacom
                  </p>
                </div>
                <div>
                  <h4 className="mb-3 text-[10px] font-bold uppercase tracking-[0.18em] text-blue-600">
                    Aplikasi Android
                  </h4>
                  <a
                    href={BOOKINAJA_PLAY_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-semibold text-foreground/80 transition-colors hover:text-blue-500"
                  >
                    Unduh di Google Play
                  </a>
                </div>
              </div>
            </div>

            <div className="mt-10 border-t border-border/60 pt-6 flex flex-col md:flex-row justify-between items-center gap-5 text-center md:text-left">
              <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-foreground/75 italic">
                © 2026 {BOOKINAJA_LEGAL_NAME} · Indonesia 🇮🇩
              </div>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
