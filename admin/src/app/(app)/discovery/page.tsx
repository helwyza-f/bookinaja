"use client";

import useSWR from "swr";
import { useState } from "react";
import { toast } from "sonner";
import { Eye, MousePointerClick, Percent, Megaphone } from "lucide-react";
import {
  getPlatformDiscoveryAnalytics,
  getPlatformDiscoveryFeedSetting,
  updatePlatformDiscoveryFeedSetting,
} from "@/lib/platform-admin";
import { formatNumber } from "@/lib/format";
import { StatCard } from "@/components/stat-card";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function pct(n?: number) {
  return `${((Number(n || 0)) * 100).toFixed(1)}%`;
}

export default function DiscoveryPage() {
  const { data: analytics, isLoading } = useSWR(
    "discovery-analytics",
    getPlatformDiscoveryAnalytics,
  );
  const { data: feed, mutate } = useSWR(
    "discovery-feed",
    getPlatformDiscoveryFeedSetting,
  );
  const [saving, setSaving] = useState(false);

  async function toggleFeed() {
    setSaving(true);
    try {
      await updatePlatformDiscoveryFeedSetting(!feed?.enable_discovery_posts);
      toast.success("Pengaturan feed diperbarui");
      mutate();
    } catch {
      toast.error("Gagal memperbarui");
    } finally {
      setSaving(false);
    }
  }

  const top = analytics?.top_featured;
  const under = analytics?.underperforming_promoted;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Discovery Feed</CardTitle>
            <CardDescription>
              Aktifkan/nonaktifkan postingan discovery lintas tenant
            </CardDescription>
          </div>
          <Button onClick={toggleFeed} disabled={saving}>
            {feed?.enable_discovery_posts ? "Nonaktifkan" : "Aktifkan"}
          </Button>
        </CardHeader>
        <CardContent>
          <span className="text-sm text-muted-foreground">
            Status saat ini:{" "}
            <span className="font-medium text-foreground">
              {feed?.enable_discovery_posts ? "Aktif" : "Nonaktif"}
            </span>
          </span>
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard
          title="Top Featured"
          value={top?.tenant_name || "-"}
          icon={Megaphone}
          hint={top ? `${formatNumber(top.impressions_30d)} impresi · CTR ${pct(top.ctr_30d)}` : undefined}
          loading={isLoading}
        />
        <StatCard
          title="Promoted Underperform"
          value={under?.tenant_name || "-"}
          icon={Percent}
          hint={under ? `CTR ${pct(under.ctr_30d)}` : undefined}
          loading={isLoading}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Performa per Section</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Section</TableHead>
                  <TableHead className="text-right">
                    <Eye className="ml-auto h-4 w-4" />
                  </TableHead>
                  <TableHead className="text-right">
                    <MousePointerClick className="ml-auto h-4 w-4" />
                  </TableHead>
                  <TableHead className="text-right">CTR</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(analytics?.sections ?? []).map((b) => (
                  <TableRow key={b.bucket}>
                    <TableCell className="font-medium">{b.bucket}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(b.impressions_30d)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(b.clicks_30d)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {pct(b.ctr_30d)}
                    </TableCell>
                  </TableRow>
                ))}
                {(analytics?.sections ?? []).length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      Belum ada data analytics.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
