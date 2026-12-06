"use client";

// Detail akun owner: profil login + workspace yang dimiliki/diikuti + hapus akun.

import { use, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { toast } from "sonner";
import { ArrowLeft, Trash2 } from "lucide-react";
import { deletePlatformOwner, getPlatformOwner, type OwnerWorkspace } from "@/lib/platform-admin";
import { formatDate } from "@/lib/format";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { WaLink } from "@/components/wa-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

function subLabel(w: OwnerWorkspace) {
  if (w.lifetime_deal || (w.subscription_status === "active" && !w.subscription_current_period_end)) {
    return w.subscription_current_period_end ? "Lifetime · belum lunas" : "Lifetime";
  }
  if (w.subscription_status === "trial") return "Trial";
  if (w.subscription_status === "active") return w.plan === "starter" ? "Starter" : "Pro";
  return w.plan === "free" ? "Free" : "Tidak aktif";
}

export default function OwnerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { data: a, isLoading, error } = useSWR(["platform-owner", id], () => getPlatformOwner(id));
  const [deleting, setDeleting] = useState(false);

  const workspaces = a?.workspaces ?? [];
  const willDelete = workspaces.filter((w) => w.sole_owner);
  const willKeep = workspaces.filter((w) => !w.sole_owner);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/owners">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h2 className="text-xl font-bold">{isLoading ? "Memuat…" : a?.name || "-"}</h2>
            <div className="text-sm text-muted-foreground">{a?.email}</div>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="text-destructive hover:text-destructive"
          disabled={!a}
          onClick={() => setDeleting(true)}
        >
          <Trash2 className="h-4 w-4" />
          Hapus akun
        </Button>
      </div>

      {error ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">Akun tidak ditemukan.</CardContent>
        </Card>
      ) : isLoading || !a ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          {/* Level 1 - Owner: ringkas, satu kartu. */}
          <Card>
            <CardContent className="flex flex-wrap items-center gap-x-8 gap-y-3 p-5 text-sm">
              <Info label="WhatsApp" node={<WaLink phone={a.phone} />} />
              <Info label="Login" value={`${a.google_linked ? "Google" : "Email & password"}${a.email_verified_at ? " · terverifikasi" : ""}`} />
              <Info label="Bergabung" value={formatDate(a.created_at)} />
              {a.utm_source ? <Info label="Sumber" value={a.utm_source} /> : null}
              <Info label="Bisnis" value={`${a.owned_count} dimiliki${a.member_count ? ` · staff di ${a.member_count}` : ""}`} />
            </CardContent>
          </Card>

          {/* Level 2 - Bisnis, Level 3 - Staff di dalamnya. */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-muted-foreground">Bisnis</h3>
            {workspaces.length === 0 && (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">Belum punya bisnis.</CardContent>
              </Card>
            )}
            {workspaces.map((w) => (
              <Card key={w.workspace_id} className={w.archived_at ? "opacity-70" : undefined}>
                <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/tenants/${w.tenant_id}`} className="text-base font-semibold hover:underline">
                        {w.name || <span className="italic text-muted-foreground">(tanpa nama)</span>}
                      </Link>
                      <Badge variant={w.role === "owner" ? "default" : "outline"} className="capitalize">
                        {w.role}
                      </Badge>
                      {w.archived_at && <Badge variant="secondary">Diarsipkan</Badge>}
                      {w.role === "owner" && !w.sole_owner && <Badge variant="outline">+ owner lain</Badge>}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">{w.slug}</div>
                  </div>
                  <div className="text-right text-sm">
                    <div className="font-medium">{subLabel(w)}</div>
                    <div className="text-xs text-muted-foreground">
                      {w.subscription_current_period_end ? `s/d ${formatDate(w.subscription_current_period_end)}` : "tanpa batas"}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="rounded-lg border">
                    <div className="border-b px-3 py-2 text-xs font-medium text-muted-foreground">
                      Staff ({w.staff?.length ?? 0})
                    </div>
                    {(w.staff ?? []).length === 0 ? (
                      <div className="px-3 py-3 text-xs text-muted-foreground">Belum ada staff.</div>
                    ) : (
                      <ul className="divide-y">
                        {(w.staff ?? []).map((st) => (
                          <li key={st.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-sm">
                            <div className="min-w-0 flex-1">
                              <span className="font-medium">{st.name || "-"}</span>
                              <span className="ml-2 text-xs text-muted-foreground">{st.email}</span>
                            </div>
                            <Badge variant="outline" className="capitalize">
                              {st.role === "owner" ? "Owner" : st.role_name || st.role}
                            </Badge>
                            <WaLink phone={st.phone} className="w-36 justify-end" />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      <ConfirmDeleteDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Hapus akun ${a?.name || a?.email || ""}?`}
        confirmText={a?.email || ""}
        confirmLabel="Hapus permanen"
        description={
          <>
            <p>Akun login ini dihapus permanen dan tidak bisa dipulihkan.</p>
            {willDelete.length > 0 ? (
              <div>
                <p className="font-medium text-destructive">
                  Tenant berikut IKUT DIHAPUS beserta semua datanya (booking, pesanan, pelanggan, laporan):
                </p>
                <ul className="mt-1 list-disc pl-5">
                  {willDelete.map((w) => (
                    <li key={w.workspace_id}>
                      {w.name || w.slug} <span className="text-xs">({w.slug} · {subLabel(w)})</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p>Tidak ada tenant yang ikut terhapus.</p>
            )}
            {willKeep.length > 0 && (
              <p>Tetap ada (akun ini hanya dicabut aksesnya): {willKeep.map((w) => w.name || w.slug).join(", ")}</p>
            )}
          </>
        }
        onConfirm={async (typed) => {
          try {
            const gone = await deletePlatformOwner(id, typed);
            toast.success(gone.length ? `Akun dihapus, beserta ${gone.length} tenant` : "Akun dihapus");
            setDeleting(false);
            router.push("/owners");
          } catch (e) {
            const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
            toast.error(msg || "Gagal menghapus akun");
          }
        }}
      />
    </div>
  );
}

function Info({ label, value, node }: { label: string; value?: string | null; node?: ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium">{node ?? (value || "-")}</div>
    </div>
  );
}
