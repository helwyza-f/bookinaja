"use client";

import Link from "next/link";
import { Lock } from "lucide-react";
import { getAdminRouteGate, type AdminSessionUser } from "@/lib/admin-access";

// Judul & manfaat per halaman Pro (paritas FeatureGateWall mobile).
const COPY: { prefix: string; title: string; description: string }[] = [
  { prefix: "/admin/settings/staff", title: "Kelola tim & akses", description: "Tambah akun staf dengan peran & hak akses masing-masing." },
  { prefix: "/admin/inventory", title: "Stok & resep", description: "Lacak stok bahan & menu, restock, stock opname, dan resep — bahan terpotong otomatis." },
  { prefix: "/admin/settings/loyalty", title: "Program loyalti pelanggan", description: "Kartu stempel, member & reward agar pelanggan balik lagi." },
  { prefix: "/admin/loyalty", title: "Program loyalti pelanggan", description: "Kartu stempel, member & reward agar pelanggan balik lagi." },
  { prefix: "/admin/settings/pricing-rules", title: "Aturan harga fleksibel", description: "Atur harga happy hour / jam sibuk otomatis berdasarkan hari & jam." },
  { prefix: "/admin/analytics", title: "Analitik lanjutan", description: "Kapan paling ramai, unit & menu yang laku, dan pelanggan rutin yang mulai hilang — lengkap dengan saran." },
  { prefix: "/admin/settings/bogo-promos", title: "Promo BOGO", description: "Beli 1 gratis 1 otomatis di jam yang sama." },
];

/**
 * Layar gate seragam untuk halaman fitur Pro yang terkunci plan — dipasang
 * sekali di layout admin (paritas FeatureGateWall mobile). Penegakan asli
 * tetap 403 server. null = halaman boleh dirender normal.
 */
export function ProRouteGate({ pathname, user }: { pathname: string; user: AdminSessionUser | null | undefined }) {
  const gate = getAdminRouteGate(pathname, user);
  if (!gate.lockedByPlan) return null;
  const path = pathname.replace(/^\/[^/]+(?=\/admin)/, "");
  const copy = COPY.find((c) => path.startsWith(c.prefix)) ?? {
    title: "Fitur paket Pro",
    description: "Fitur ini tersedia mulai paket Pro.",
  };
  const plan = gate.requiredPlanLabel || "Pro";
  const isOwner = user?.role === "owner";
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-white/5">
        <Lock className="h-6 w-6" />
      </div>
      <span className="mt-4 rounded-full bg-[var(--bookinaja-50)] px-3 py-1 text-[11px] font-extrabold tracking-wide text-[var(--bookinaja-600)] dark:bg-white/5">
        PAKET {plan.toUpperCase()}
      </span>
      <h1 className="mt-3 text-xl font-semibold text-slate-950 dark:text-white">{copy.title}</h1>
      <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
        {copy.description} Aktif mulai paket {plan}.
      </p>
      {isOwner ? (
        <Link
          href="/admin/settings/billing/subscribe"
          className="mt-5 inline-flex h-10 w-full items-center justify-center rounded-xl bg-[var(--bookinaja-600)] px-5 text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
        >
          Lihat paket {plan}
        </Link>
      ) : (
        <p className="mt-4 text-xs text-slate-400">Minta owner workspace untuk upgrade paket.</p>
      )}
    </main>
  );
}
