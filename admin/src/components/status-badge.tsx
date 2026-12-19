import { Badge } from "@/components/ui/badge";

type BadgeVariant = React.ComponentProps<typeof Badge>["variant"];

export function statusVariant(status?: string): BadgeVariant {
  const s = (status || "").toLowerCase();
  if (["active", "settlement", "paid", "success", "capture", "sent", "approved", "delivered", "opened", "clicked"].includes(s))
    return "default";
  if (["trial", "pending", "processing", "queued"].includes(s)) return "secondary";
  if (["suspended", "failed", "expire", "expired", "cancel", "denied", "rejected", "error", "bounced", "suppressed", "complained"].includes(s))
    return "destructive";
  return "outline";
}

export function StatusBadge({ status }: { status?: string }) {
  return <Badge variant={statusVariant(status)}>{status || "-"}</Badge>;
}
