"use client";

import Image from "next/image";
import { readableThemeColor } from "@/lib/readable-color";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { Moon, Sun, UserCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  getCentralCustomerAuthUrl,
  getCustomerPostAuthUrl,
} from "@/lib/tenant";
import type { BuilderSection } from "@/lib/page-builder";
import { getLandingPresetTone } from "./theme-preset";
import { truncateLandingCopy } from "./copy-budget";
import { useCustomerSessionPreview } from "@/lib/customer-session-preview";
import { BOOKINAJA_LOGO_NORMAL_SRC } from "@/lib/brand";

type TenantNavbarProfile = {
  name: string;
  slug?: string;
  business_type?: string;
  primary_color?: string;
  logo_url?: string;
};

type TenantNavbarProps = {
  profile: TenantNavbarProfile;
  landingTheme?: {
    primary: string;
    accent?: string;
    preset?: string;
    radiusStyle?: string;
  };
  previewMode?: "desktop" | "mobile";
  embedded?: boolean;
  enableCustomerContext?: boolean;
  sections?: BuilderSection[];
};

export function TenantNavbar({
  profile,
  landingTheme,
  enableCustomerContext = true,
}: TenantNavbarProps) {
  const { resolvedTheme, setTheme } = useTheme();
  const primaryColor = readableThemeColor(landingTheme?.primary || profile.primary_color || "#3b82f6");
  const preset = landingTheme?.preset || "bookinaja-classic";
  const radiusStyle = landingTheme?.radiusStyle || "rounded";
  const tone = getLandingPresetTone(preset);
  const isDark = resolvedTheme === "dark";
  const businessType = profile.business_type || "Business Hub";
  const { customer, firstName, isAuthenticated } = useCustomerSessionPreview({
    enabled: enableCustomerContext,
  });
  const customerInitials = String(customer?.name || "CU")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
  const customerHref = isAuthenticated
    ? getCustomerPostAuthUrl({
        tenantSlug: profile.slug,
        next: "/user/me",
      })
    : getCentralCustomerAuthUrl("login", {
        tenantSlug: profile.slug,
        next: "/user/me",
      });
  const desktopShellRadiusClass =
    radiusStyle === "square"
      ? "md:rounded-[1.35rem]"
      : radiusStyle === "soft"
        ? "md:rounded-[1.9rem]"
        : "md:rounded-[2rem]";
  const logoRadiusClass =
    radiusStyle === "square"
      ? "rounded-[0.9rem]"
      : radiusStyle === "soft"
        ? "rounded-[1.1rem]"
        : "rounded-[1rem]";
  const buttonRadiusClass =
    radiusStyle === "square"
      ? "rounded-[0.9rem]"
      : radiusStyle === "soft"
        ? "rounded-[1.1rem]"
        : "rounded-[1rem]";
  const hasCustomLogo = Boolean(profile.logo_url);

  return (
    <div
      className={cn(
        "fixed inset-x-0 top-0 z-[100]",
        "px-0 pt-0 md:px-6 md:pt-6",
      )}
    >
      <nav
        className={cn(
          "mx-auto flex items-center justify-between border shadow-[0_18px_45px_rgba(15,23,42,0.12)] backdrop-blur-2xl",
          "h-[82px] w-full max-w-none border-x-0 border-t-0 px-4 shadow-[0_12px_32px_rgba(15,23,42,0.12)] md:h-[88px] md:max-w-6xl md:border md:px-6 md:shadow-[0_18px_45px_rgba(15,23,42,0.12)]",
          cn("rounded-none", desktopShellRadiusClass),
          tone.shell,
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5 md:gap-4">
          <div
            className={cn(
              "relative shrink-0 overflow-hidden",
              cn("h-11 w-11 md:h-14 md:w-14", logoRadiusClass),
              hasCustomLogo
                ? "text-white"
                : "bg-white ring-1 ring-white/18",
            )}
            style={{
              backgroundColor: hasCustomLogo ? primaryColor : undefined,
              boxShadow: hasCustomLogo
                ? `0 12px 28px ${primaryColor}33`
                : "0 12px 24px rgba(15, 23, 42, 0.14)",
            }}
          >
            <Image
              src={profile.logo_url || BOOKINAJA_LOGO_NORMAL_SRC}
              alt={profile.logo_url ? `${profile.name} logo` : "Bookinaja logo"}
              fill
              sizes="56px"
              className={cn(
                "object-center",
                profile.logo_url ? "object-cover" : "object-contain p-1.5",
              )}
            />
          </div>

          <div className="min-w-0">
            <div
              className={cn(
                "truncate font-semibold uppercase tracking-normal",
                "max-w-[156px] text-[15px] sm:max-w-[180px] sm:text-[17px] md:max-w-[320px] md:text-[22px]",
              )}
            >
              {profile.name}
            </div>
            <div className="mt-1 flex items-center gap-2">
              <div
                className={cn(
                  "rounded-full",
                  "h-1 w-4 md:w-5",
                )}
                style={{ backgroundColor: primaryColor }}
              />
                <span
                  className={cn(
                  "truncate font-semibold uppercase",
                  "max-w-[110px] text-[8px] tracking-[0.12em] sm:max-w-[170px] sm:text-[9px] md:max-w-[320px] md:text-[10px]",
                  tone.eyebrow,
                )}
              >
                {`${businessType} via Bookinaja`}
              </span>
            </div>
          </div>
        </div>

        <div className="relative flex shrink-0 items-center gap-2 md:gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => setTheme(isDark ? "light" : "dark")}
            className={cn(
              "inline-flex shrink-0 border font-semibold",
              cn("h-10 w-10 px-0 md:h-12 md:w-12", buttonRadiusClass),
              tone.social,
            )}
            aria-label={isDark ? "Aktifkan mode terang" : "Aktifkan mode gelap"}
          >
            {isDark ? (
              <Sun className="h-4.5 w-4.5" />
            ) : (
              <Moon className="h-4.5 w-4.5" />
            )}
          </Button>

          {/* CTA login tunggal (customer). Pintu masuk bisnis/admin dipindah ke
              link di halaman login agar navbar publik fokus ke customer. Terlihat
              di semua breakpoint (mobile: ikon/avatar; ≥sm: berlabel). */}
          <a href={customerHref} className="shrink-0">
            <Button
              className={cn(
                "border-none font-semibold uppercase tracking-[0.08em] text-white",
                cn(
                  "h-11 px-3 text-[10px] md:h-12 md:w-auto md:px-5 md:text-[11px]",
                  buttonRadiusClass,
                ),
              )}
              style={{
                backgroundColor: primaryColor,
                boxShadow: `0 12px 28px ${primaryColor}33`,
              }}
            >
              {customer?.avatar_url && isAuthenticated ? (
                <Image
                  src={customer.avatar_url}
                  alt={customer?.name || "Customer"}
                  width={28}
                  height={28}
                  unoptimized
                  className="h-7 w-7 rounded-full object-cover object-center"
                />
              ) : isAuthenticated ? (
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/18 text-[11px] font-black text-white">
                  {customerInitials || "CU"}
                </span>
              ) : (
                <UserCircle2 className="h-4 w-4 sm:mr-1.5" />
              )}
              <span className="hidden sm:inline md:hidden">
                {isAuthenticated ? "Akun" : "Customer"}
              </span>
              <span className="hidden md:inline">
                {isAuthenticated
                  ? `Halo, ${truncateLandingCopy(firstName || customer?.name || "Customer", 16)}`
                  : "Masuk Customer"}
              </span>
            </Button>
          </a>
        </div>
      </nav>
    </div>
  );
}
