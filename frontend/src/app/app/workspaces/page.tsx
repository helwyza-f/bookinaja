"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArrowRight, Building2, Infinity as InfinityIcon, LogOut, Plus } from "lucide-react";
import { ArchiveWorkspaceDialog } from "@/components/workspace/archive-workspace-dialog";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { getAccountMe, type AuthMeResponse } from "@/lib/auth-client";
import { clearTenantSession } from "@/lib/tenant-session";
import { getTenantAdminEntryUrl } from "@/lib/workspace-entry";

export default function WorkspacesPage() {
  const router = useRouter();
  const [items, setItems] = useState<AuthMeResponse["workspaces"]>([]);
  const [account, setAccount] = useState<AuthMeResponse["account"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [archiveTarget, setArchiveTarget] = useState<AuthMeResponse["workspaces"][number] | null>(null);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const me = await getAccountMe();
        if (!alive) return;
        setAccount(me.account);
        setItems(me.workspaces);
        if (me.workspaces.length === 0) {
          router.replace("/app/workspaces/new");
        }
      } catch {
        if (!alive) return;
        router.replace("/login?next=/app/workspaces");
      } finally {
        if (alive) setLoading(false);
      }
    }
    void load();
    return () => {
      alive = false;
    };
  }, [router]);

  function handleSignOut() {
    clearTenantSession();
    router.replace("/login?signed_out=1");
  }

  const initials =
    (account?.name || account?.email || "A")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((item) => item[0])
      .join("")
      .toUpperCase() || "A";

  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl px-5 py-8">
      <div className="mb-8 flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            Login sebagai
          </p>
          <div className="mt-1 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-sm font-bold text-white">
              {initials}
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-950">
                {account?.name || "Owner Bookinaja"}
              </p>
              <p className="text-xs text-slate-500">
                {account?.email || "Memuat akun..."}
              </p>
            </div>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-10 shrink-0"
          onClick={handleSignOut}
        >
          <LogOut className="mr-2 h-4 w-4" />
          Keluar
        </Button>
      </div>

      <header className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-[#10275c] text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <h1 className="text-3xl font-semibold tracking-normal">Workspace</h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Pilih bisnis yang mau dikelola. Area admin tetap terbuka di subdomain masing-masing.
          </p>
        </div>
        <Button asChild className="h-10 w-full sm:w-auto">
          <Link href="/app/workspaces/new">
            <Plus className="mr-2 h-4 w-4" />
            Workspace baru
          </Link>
        </Button>
      </header>

      <section className="mt-6">
        {loading ? (
          <div className="rounded-lg border border-slate-200 bg-white p-5 text-sm text-slate-500 shadow-sm">
            Memuat workspace...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-semibold">Belum ada workspace</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Buat workspace pertama untuk mulai onboarding bisnis.
            </p>
            <Button asChild className="mt-4 h-10">
              <Link href="/app/workspaces/new">Buat workspace</Link>
            </Button>
          </div>
        ) : (
          <div className="grid gap-3">
            {items.map((item) => (
              <a
                key={item.id}
                href={getTenantAdminEntryUrl(item.slug, "/admin/dashboard")}
                className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-[#174ea6] sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold">{item.name}</span>
                    <SubBadge item={item} />
                  </div>
                  <div className="mt-1 text-sm text-slate-500">
                    {item.slug}.bookinaja.com / {item.role || "member"} /{" "}
                    {item.onboarding_state?.is_completed ? "live" : "onboarding"}
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  {/* Arsip hanya owner; workspace tak terpakai/dobel. */}
                  {(!item.role || item.role === "owner") && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setArchiveTarget(item);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-rose-600"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      Arsipkan
                    </button>
                  )}
                  <div className="inline-flex items-center text-sm font-semibold text-[#174ea6]">
                    {item.onboarding_state?.is_completed ? "Buka admin" : "Lanjut onboarding"}
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </div>
                </div>
              </a>
            ))}
          </div>
        )}
      </section>
      <ArchiveWorkspaceDialog
        target={archiveTarget ? { id: archiveTarget.id, name: archiveTarget.name, slug: archiveTarget.slug } : null}
        onClose={() => setArchiveTarget(null)}
        onArchived={(id) => {
          setArchiveTarget(null);
          const rest = items.filter((w) => w.id !== id);
          setItems(rest);
          if (rest.length === 0) router.replace("/app/workspaces/new");
        }}
      />
    </main>
  );
}

// Badge langganan — mirror _subPill mobile (SubView.of): grace didahulukan,
// lalu trial, lalu Lifetime (aktif tanpa tanggal akhir), lalu aktif.
function SubBadge({ item }: { item: AuthMeResponse["workspaces"][number] }) {
  const status = String(item.subscription_status || "").toLowerCase();
  const phase = item.grace_phase ?? 0;
  const badge =
    phase >= 3
      ? { label: "Terkunci", cls: "bg-rose-500/10 text-rose-600" }
      : phase === 2
        ? { label: "Dibatasi", cls: "bg-orange-500/10 text-orange-600" }
        : phase === 1
          ? { label: "Berakhir", cls: "bg-amber-500/10 text-amber-600" }
          : status === "trial"
            ? { label: "Trial", cls: "bg-blue-500/10 text-blue-600" }
            : status === "active" && (!item.subscription_period_end || item.lifetime_deal)
              ? { label: "Lifetime", cls: "bg-amber-100 text-amber-700", lifetime: true }
              : status === "active"
                ? { label: "Aktif", cls: "bg-emerald-500/10 text-emerald-600" }
                : null;
  if (!badge) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold",
        badge.cls,
      )}
    >
      {"lifetime" in badge ? <InfinityIcon className="h-3 w-3" /> : null}
      {badge.label}
    </span>
  );
}
