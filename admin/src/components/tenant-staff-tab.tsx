"use client";

// Tab Staff di detail tenant: user per-tenant (owner + karyawan) & perannya.
import Link from "next/link";
import useSWR from "swr";
import { getPlatformTenantStaff } from "@/lib/platform-admin";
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
                <TableHead>Login</TableHead>
                <TableHead className="text-right">Ditambahkan</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={5}>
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
                    <TableCell className="text-xs text-muted-foreground">
                      {s.google_linked ? "Google" : "Email"}
                      {s.email_verified_at ? " · terverifikasi" : ""}
                    </TableCell>
                    <TableCell className="text-right text-sm text-muted-foreground">{formatDate(s.created_at)}</TableCell>
                  </TableRow>
                ))}
              {!isLoading && rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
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
