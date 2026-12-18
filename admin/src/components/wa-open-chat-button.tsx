"use client";

// "Chat WABA": buka percakapan dengan sebuah nomor di WA Inbox, walau ia belum
// pernah chat. Tidak mengirim apa pun; pesan pertama dipilih di inbox (template).
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, MessageCircle } from "lucide-react";
import { openWAThread } from "@/lib/wa-crm";
import { Button } from "@/components/ui/button";

export function WAOpenChatButton({ phone, name }: { phone?: string | null; name?: string | null }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  if (!phone) return null;

  async function open() {
    setBusy(true);
    try {
      const id = await openWAThread(phone!, name ?? undefined);
      router.push(`/wa-inbox?contact=${id}`);
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal membuka chat");
      setBusy(false);
    }
  }

  return (
    <Button size="sm" variant="outline" className="h-8 gap-1" disabled={busy} onClick={open} title="Chat dari nomor WABA Bookinaja">
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MessageCircle className="h-3.5 w-3.5" />}
      Chat WABA
    </Button>
  );
}
