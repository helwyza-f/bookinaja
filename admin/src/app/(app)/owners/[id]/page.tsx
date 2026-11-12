"use client";

// Detail akun owner: profil login + workspace yang dimiliki/diikuti + hapus akun.

import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { toast } from "sonner";
import { ArrowLeft, Trash2 } from "lucide-react";
import { deletePlatformOwner, getPlatformOwner, type OwnerWorkspace } from "@/lib/platform-admin";
import { formatDate, formatDateTime } from "@/lib/format";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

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
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Profil akun</CardTitle>
            </CardHeader>
            <CardContent>
              {isLoading || !a ? (
                <Skeleton className="h-24 w-full" />
              ) : (
                <div className="grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <Info label="Nama" value={a.name} />
                  <Info label="Email" value={a.email} />
                  <Info label="No. WhatsApp" value={a.phone || "-"} />
                  <Info label="Metode login" value={a.google_linked ? "Google" : "Email & password"} />
                  <Info label="Email terverifikasi" value={a.email_verified_at ? formatDateTime(a.email_verified_at) : "Belum"} />
                  <Info label="Terdaftar" value={formatDateTime(a.created_at)} />
                  <Info label="Sumber (UTM)" value={a.utm_source || "-"} />
                  <Info label="Owner" value={`${a.owned_count} workspace`} />
                  <Info label="Staff di" value={`${a.member_count} workspace`} />
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Workspace</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Bisnis</TableHead>
                      <TableHead>Peran</TableHead>
                      <TableHead>Langganan</TableHead>
                      <TableHead>Berakhir</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {workspaces.map((w) => (
                      <TableRow key={w.workspace_id} className={w.archived_at ? "opacity-60" : undefined}>
                        <TableCell>
                          <Link href={`/tenants/${w.tenant_id}`} className="font-medium hover:underline">
                            {w.name || <span className="italic text-muted-foreground">(tanpa nama)</span>}
                          </Link>
                          <div className="text-xs text-muted-foreground">{w.slug}</div>
                          {w.archived_at && (
                            <Badge variant="secondary" className="mt-1">
                              Diarsipkan
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={w.role === "owner" ? "default" : "outline"} className="capitalize">
                            {w.role}
                          </Badge>
                          {w.role === "owner" && !w.sole_owner && (
                            <div className="mt-1 text-xs text-muted-foreground">+ owner lain</div>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">{subLabel(w)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {w.subscription_current_period_end ? formatDate(w.subscription_current_period_end) : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                    {!isLoading && workspaces.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4} className="py-10 text-center text-sm text-muted-foreground">
                          Belum punya workspace.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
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

function Info({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium">{value || "-"}</div>
    </div>
  );
}
