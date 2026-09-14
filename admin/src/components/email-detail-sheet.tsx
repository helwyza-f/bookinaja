"use client";

import useSWR from "swr";
import { useState } from "react";
import { toast } from "sonner";
import { Send, Loader2 } from "lucide-react";
import { getEmailLog, sendPlatformEmail } from "@/lib/platform-admin";
import { formatDateTime } from "@/lib/format";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

function Field({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="col-span-2 break-words">{value ?? "-"}</span>
    </div>
  );
}

export function EmailDetailSheet({
  id,
  onClose,
}: {
  id: string | null;
  onClose: () => void;
}) {
  const { data, isLoading } = useSWR(id ? ["email-log", id] : null, () =>
    getEmailLog(id as string),
  );
  const [resending, setResending] = useState(false);

  async function resend() {
    if (!data) return;
    const p = data.request_payload;
    const to = p?.to?.length ? p.to : [data.recipient];
    if (!to?.length) {
      toast.error("Penerima tidak diketahui");
      return;
    }
    setResending(true);
    try {
      await sendPlatformEmail({
        to,
        subject: p?.subject || data.subject,
        html: p?.html,
        text: p?.text,
        event_key: data.event_key,
        template_key: data.template_key,
        source: "platform_admin_resend",
      });
      toast.success("Email dikirim ulang");
    } catch {
      toast.error("Gagal mengirim ulang");
    } finally {
      setResending(false);
    }
  }

  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Detail Email</SheetTitle>
          <SheetDescription>
            {isLoading ? "Memuat…" : data?.subject || "-"}
          </SheetDescription>
        </SheetHeader>

        {data && (
          <div className="mt-4 space-y-4 px-4 pb-6">
            <div className="divide-y rounded-lg border p-3">
              <Field label="Penerima" value={data.recipient} />
              <Field label="Status" value={<StatusBadge status={data.status} />} />
              <Field label="Event" value={data.event_key} />
              <Field label="Template" value={data.template_key || "-"} />
              <Field label="Provider" value={data.provider} />
              <Field label="Message ID" value={data.provider_message_id || "-"} />
              <Field label="Dibuat" value={formatDateTime(data.created_at)} />
              <Field label="Terkirim" value={formatDateTime(data.sent_at)} />
            </div>

            {data.error_message && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
                {data.error_message}
              </div>
            )}

            {data.request_payload?.html && (
              <div className="space-y-2">
                <span className="text-sm font-medium">Pratinjau</span>
                <iframe
                  title="email-preview"
                  className="h-96 w-full rounded-lg border bg-white"
                  sandbox=""
                  srcDoc={data.request_payload.html}
                />
              </div>
            )}

            <Button onClick={resend} disabled={resending} className="w-full">
              {resending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Kirim ulang
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
