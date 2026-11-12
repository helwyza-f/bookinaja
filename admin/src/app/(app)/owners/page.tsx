"use client";

// Akun owner/bisnis (accounts): siapa pemilik tenant mana, kontak, sumber
// daftar. Hapus akun = permanen, ikut menghapus tenant yang ia miliki sendirian.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { toast } from "sonner";
import { Search, Trash2 } from "lucide-react";
import {
  deletePlatformOwner,
  getPlatformOwner,
  getPlatformOwners,
  type OwnerAccount,
} from "@/lib/platform-admin";
import { formatDate } from "@/lib/format";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

function subLabel(w: OwnerAccount["workspaces"][number]) {
  if (w.archived_at) return "arsip";
  if (w.lifetime_deal || (w.subscription_status === "active" && !w.subscription_current_period_end)) return "lifetime";
  if (w.subscription_status === "trial") return "trial";
  return w.plan || "-";
}

export default function OwnersPage() {
  const { data, isLoading, mutate } = useSWR("platform-owners", getPlatformOwners);
  const [q, setQ] = useState("");
  // ?q=<email> dari tautan owner di halaman Tenant.
  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get("q");
    if (initial) setQ(initial);
  }, []);
  const [target, setTarget] = useState<OwnerAccount | null>(null);
  const { data: detail } = useSWR(target ? ["platform-owner", target.id] : null, () => getPlatformOwner(target!.id));

  const rows = useMemo(() => {
    const list = Array.isArray(data) ? data : [];
    const k = q.trim().toLowerCase();
    if (!k) return list;
    return list.filter(
      (a) =>
        a.name?.toLowerCase().includes(k) ||
        a.email?.toLowerCase().includes(k) ||
        a.phone?.toLowerCase().includes(k) ||
        a.workspaces.some((w) => w.name?.toLowerCase().includes(k) || w.slug?.toLowerCase().includes(k)),
    );
  }, [data, q]);

  const willDelete = (detail?.workspaces ?? []).filter((w) => w.sole_owner);
  const willKeep = (detail?.workspaces ?? []).filter((w) => !w.sole_owner);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-md">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Cari nama, email, No. WA, atau tenant…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="text-sm text-muted-foreground">{rows.length} akun</div>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Akun</TableHead>
                  <TableHead>Kontak</TableHead>
                  <TableHead>Workspace</TableHead>
                  <TableHead>Login</TableHead>
                  <TableHead className="text-right">Daftar</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading &&
                  Array.from({ length: 6 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={6}>
                        <Skeleton className="h-6 w-full" />
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading &&
                  rows.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>
                        <Link href={`/owners/${a.id}`} className="font-medium hover:underline">
                          {a.name || "-"}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          {a.owned_count > 0 ? `Owner ${a.owned_count} workspace` : "Belum punya bisnis"}
                          {a.member_count > 0 ? ` · staff di ${a.member_count}` : ""}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">
                        <div>{a.email}</div>
                        <div className="text-xs text-muted-foreground">{a.phone || "Tanpa No. WA"}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex max-w-md flex-wrap gap-1">
                          {a.workspaces.length === 0 && <span className="text-xs text-muted-foreground">—</span>}
                          {a.workspaces.map((w) => (
                            <Link key={w.workspace_id} href={`/tenants/${w.tenant_id}`}>
                              <Badge
                                variant={w.role === "owner" ? "outline" : "secondary"}
                                className={w.archived_at ? "opacity-60" : "hover:bg-muted"}
                              >
                                {w.name || w.slug}
                                <span className="ml-1 font-normal text-muted-foreground">
                                  {w.role !== "owner" ? `${w.role} · ` : ""}
                                  {subLabel(w)}
                                </span>
                              </Badge>
                            </Link>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {a.google_linked ? "Google" : "Email"}
                        {a.email_verified_at ? " · terverifikasi" : ""}
                      </TableCell>
                      <TableCell className="text-right text-sm text-muted-foreground">
                        {formatDate(a.created_at)}
                        {a.utm_source ? <div className="text-xs">{a.utm_source}</div> : null}
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="text-muted-foreground hover:text-destructive"
                          title="Hapus akun"
                          onClick={() => setTarget(a)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading && rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                      Tidak ada akun yang cocok.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <ConfirmDeleteDialog
        open={Boolean(target)}
        onOpenChange={(v) => !v && setTarget(null)}
        title={`Hapus akun ${target?.name || target?.email || ""}?`}
        confirmText={target?.email || ""}
        confirmLabel="Hapus permanen"
        description={
          <>
            <p>Akun login ini dihapus permanen dan tidak bisa dipulihkan.</p>
            {!detail ? (
              <p>Memuat workspace…</p>
            ) : (
              <>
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
                  <p>
                    Tetap ada (akun ini hanya dicabut aksesnya):{" "}
                    {willKeep.map((w) => w.name || w.slug).join(", ")}
                  </p>
                )}
              </>
            )}
          </>
        }
        onConfirm={async (typed) => {
          if (!target) return;
          try {
            const gone = await deletePlatformOwner(target.id, typed);
            toast.success(gone.length ? `Akun dihapus, beserta ${gone.length} tenant` : "Akun dihapus");
            setTarget(null);
            await mutate();
          } catch (e) {
            const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
            toast.error(msg || "Gagal menghapus akun");
          }
        }}
      />
    </div>
  );
}
