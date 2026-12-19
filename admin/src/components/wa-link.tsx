// No. WhatsApp terformat (0812-3456-7890) + tautan wa.me. Kosong → "-".
import { MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";

function digits(raw?: string | null) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.startsWith("0")) d = `62${d.slice(1)}`;
  else if (d && !d.startsWith("62")) d = `62${d}`;
  return d;
}

export function formatWa(raw?: string | null) {
  const d = digits(raw);
  if (!d) return "";
  const local = `0${d.slice(2)}`;
  return local.replace(/^(\d{4})(\d{4})(\d+)$/, "$1-$2-$3");
}

export function WaLink({ phone, className, muted, text }: { phone?: string | null; className?: string; muted?: boolean; text?: string }) {
  const d = digits(phone);
  if (!d) return <span className={cn("text-muted-foreground", className)}>-</span>;
  return (
    <a
      href={`https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ""}`}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap tabular-nums hover:underline",
        muted ? "text-muted-foreground" : "text-emerald-700 dark:text-emerald-400",
        className,
      )}
    >
      <MessageCircle className="h-3.5 w-3.5" />
      {formatWa(phone)}
    </a>
  );
}
