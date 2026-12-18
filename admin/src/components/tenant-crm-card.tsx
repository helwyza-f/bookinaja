"use client";

// Asal lead & chat WABA milik sebuah tenant (dicocokkan lewat nomor WA).
import Link from "next/link";
import useSWR from "swr";
import { MessageCircle, Target } from "lucide-react";
import { getTenantLeads, LEAD_STAGES } from "@/lib/wa-crm";
import { formatDate } from "@/lib/format";
import { formatWa } from "@/components/wa-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const SOURCE: Record<string, string> = {
  whatsapp: "Chat WhatsApp",
  import: "Impor",
  manual: "Input manual",
  landing: "Landing page",
  referral: "Referral",
};

export function TenantCrmCard({ tenantId }: { tenantId: string }) {
  const { data, isLoading, error } = useSWR(["tenant-leads", tenantId], () => getTenantLeads(tenantId));
  return (
    <Card className="lg:col-span-2">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Asal lead & chat</CardTitle>
        <CardDescription>Dicocokkan lewat nomor WA owner dan WA bisnis.</CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        {isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : error ? (
          <p className="text-muted-foreground">Gagal memuat data lead.</p>
        ) : !data?.length ? (
          <p className="text-muted-foreground">Nomor tenant ini belum pernah jadi lead atau chat ke WABA.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {data.map((l) => (
              <li key={l.lead_id} className="space-y-2 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{l.lead_name || formatWa(l.phone)}</span>
                  <Badge variant="secondary">{LEAD_STAGES.find((s) => s.key === l.stage)?.label ?? l.stage}</Badge>
                  {!l.linked && (
                    <Badge variant="outline" title="Nomornya sama, tapi lead belum ditautkan ke tenant ini">
                      Cocok nomor
                    </Badge>
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  {SOURCE[l.source] ?? l.source} · lead sejak {formatDate(l.lead_created_at)}
                  {l.last_inbound_at && <> · chat terakhir {formatDate(l.last_inbound_at)}</>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {l.contact_id ? (
                    <>
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/wa-inbox?contact=${l.contact_id}`}>
                          <MessageCircle className="h-4 w-4" /> Buka chat
                          {l.unread_in > 0 && ` (${l.unread_in})`}
                        </Link>
                      </Button>
                      <Button asChild size="sm" variant="ghost">
                        <Link href={`/leads?contact=${l.contact_id}`}>
                          <Target className="h-4 w-4" /> Lihat lead
                        </Link>
                      </Button>
                    </>
                  ) : (
                    <span className="text-xs text-muted-foreground">Belum pernah chat ke WABA.</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
