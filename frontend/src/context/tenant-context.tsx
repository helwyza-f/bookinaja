"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { BuilderProfile, LandingPageConfig } from "@/lib/page-builder";

type TenantContextValue = {
  profile: BuilderProfile | null;
  /** Pakai susunan halaman yang baru disimpan tanpa muat ulang. */
  setLandingPage: (page: LandingPageConfig) => void;
};

const TenantContext = createContext<TenantContextValue | null>(null);

export function TenantProvider({
  children,
  initialData,
}: {
  children: ReactNode;
  initialData: BuilderProfile | null;
}) {
  // Kita simpan data awal dari server ke state
  const [profile, setProfile] = useState(initialData);

  const setLandingPage = useCallback(
    (page: LandingPageConfig) => setProfile((p) => (p ? { ...p, landing_page_config: page } : p)),
    [],
  );

  return (
    <TenantContext.Provider value={{ profile, setLandingPage }}>
      {children}
    </TenantContext.Provider>
  );
}

export const useTenant = () => useContext(TenantContext) ?? { profile: null, setLandingPage: () => {} };
