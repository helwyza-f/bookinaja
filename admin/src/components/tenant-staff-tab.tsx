"use client";

// Tab Staff di detail tenant: user per-tenant (owner + karyawan) & perannya.
import Link from "next/link";
import useSWR from "swr";
import { getPlatformTenantStaff } from "@/lib/platform-admin";
import { WAOpenChatButton } from "@/components/wa-open-chat-button";
import { WaLink } from "@/components/wa-link";
import { CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { formatDate } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function TenantStaffTab({ tenantId }: { tenantId: string }) {
  const { data, isLoading } = useSWR(["tenant-staff", tenantId], () => getPlatformTenantStaff(tenantId));
  const rows = Array.isArray(data) ? data : [];
  return (
    <Card>
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Peran</TableHead>
                <TableHead>WhatsApp</TableHead>
                <TableHead>Login</TableHead>
                <TableHead className="text-right">Ditambahkan</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={6}>
                    <Skeleton className="h-6 w-full" />
                  </TableCell>
                </TableRow>
              )}
              {!isLoading &&
                rows.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">{s.name || "-"}</TableCell>
                    <TableCell className="text-sm">
                      {s.role === "owner" && s.account_id ? (
                        <Link href={`/owners/${s.account_id}`} className="hover:underline">
                          {s.email}
                        </Link>
                      ) : (
                        s.email
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={s.role === "owner" ? "default" : "outline"} className="capitalize">
                        {s.role === "owner" ? "Owner" : s.role_name || s.role}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">
                      <WaLink phone={s.phone} />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {s.google_linked ? "Google" : "Email"}
                      {s.email_verified_at ? " · terverifikasi" : ""}
                    </TableCell>
                    <TableCell className="text-right text-sm text-muted-foreground">{formatDate(s.created_at)}</TableCell>
                  </TableRow>
                ))}
              {!isLoading && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                    Belum ada staff.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

// Kartu Kontak di tab profil tenant: siapa yang bisa dihubungi (owner dulu,
// lalu staff sbg cadangan) + kontak bisnis.
export function TenantContactsCard({
  tenantId,
  businessWa,
  address,
  category,
}: {
  tenantId: string;
  businessWa?: string | null;
  address?: string | null;
  category?: string | null;
}) {
  const { data, isLoading } = useSWR(["tenant-staff", tenantId], () => getPlatformTenantStaff(tenantId));
  const people = Array.isArray(data) ? data : [];
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Kontak</CardTitle>
        <CardDescription>Owner dulu; staff sebagai cadangan bila owner tak bisa dihubungi.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : people.length === 0 ? (
          <p className="text-muted-foreground">Belum ada akun.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {p.role === "owner" && p.account_id ? (
                      <Link href={`/owners/${p.account_id}`} className="font-medium hover:underline">
                        {p.name || "-"}
                      </Link>
                    ) : (
                      <span className="font-medium">{p.name || "-"}</span>
                    )}
                    <Badge variant={p.role === "owner" ? "default" : "outline"} className="capitalize">
                      {p.role === "owner" ? "Owner" : p.role_name || p.role}
                    </Badge>
                  </div>
                  <div className="truncate text-xs text-muted-foreground">{p.email}</div>
                </div>
                <WaLink phone={p.phone} />
                {p.role === "owner" && <WAOpenChatButton phone={p.phone} name={p.name} />}
              </li>
            ))}
          </ul>
        )}
        <div className="grid gap-2 pt-1 sm:grid-cols-2">
          <div>
            <div className="text-xs text-muted-foreground">WA bisnis</div>
            <WaLink phone={businessWa} />
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Kategori</div>
            <div className="font-medium">{category || "-"}</div>
          </div>
          <div className="sm:col-span-2">
            <div className="text-xs text-muted-foreground">Alamat</div>
            <div className="font-medium">{address || "-"}</div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
