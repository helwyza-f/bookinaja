// Order langganan (riwayat pembayaran) — model + helper bersama untuk layar
// Riwayat & Detail pembayaran. Selaras SubscriptionOrder mobile; backend
// mengirim field PascalCase (GORM) atau snake_case, jadi dibaca keduanya.
export type BillingOrder = {
  id: string;
  orderId: string;
  plan: string;
  interval: string;
  amount: number;
  status: string;
  paymentMethod: string;
  proofUrl: string;
  payerNote: string;
  reviewNote: string;
  createdAt: string | null;
};

type RawOrder = Record<string, unknown>;

function pick(o: RawOrder, pascal: string, snake: string): string {
  const v = o[pascal] ?? o[snake];
  return v == null ? "" : String(v);
}

export function parseBillingOrder(o: RawOrder): BillingOrder {
  const amountRaw = o.Amount ?? o.amount;
  return {
    id: pick(o, "ID", "id"),
    orderId: pick(o, "OrderID", "order_id"),
    plan: pick(o, "Plan", "plan").toLowerCase(),
    interval: pick(o, "BillingInterval", "billing_interval").toLowerCase(),
    amount: typeof amountRaw === "number" ? amountRaw : Number(amountRaw) || 0,
    status: pick(o, "Status", "status").toLowerCase(),
    paymentMethod: pick(o, "PaymentMethod", "payment_method").toLowerCase(),
    proofUrl: pick(o, "ProofURL", "proof_url"),
    payerNote: pick(o, "PayerNote", "payer_note"),
    reviewNote: pick(o, "ReviewNote", "review_note"),
    createdAt: pick(o, "CreatedAt", "created_at") || null,
  };
}

export type OrderStatusTone = "pend" | "live" | "crit" | "mut";

// Pemetaan status → label + tone (mirror _orderStatus mobile).
export function orderStatus(raw: string): { label: string; tone: OrderStatusTone } {
  switch ((raw || "").toLowerCase()) {
    case "awaiting_verification":
      return { label: "Menunggu verifikasi", tone: "pend" };
    case "paid":
    case "settlement":
    case "capture":
    case "success":
      return { label: "Berhasil", tone: "live" };
    case "rejected":
      return { label: "Ditolak", tone: "crit" };
    case "cancel":
    case "cancelled":
      return { label: "Dibatalkan", tone: "mut" };
    case "deny":
    case "expire":
    case "failure":
      return { label: "Gagal", tone: "crit" };
    case "pending":
    case "created":
      return { label: "Menunggu pembayaran", tone: "mut" };
    default:
      return { label: raw ? raw : "Tidak diketahui", tone: "mut" };
  }
}

export const orderStatusToneClass: Record<OrderStatusTone, string> = {
  pend: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  live: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  crit: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  mut: "bg-slate-500/10 text-slate-600 dark:text-slate-300",
};

export function canCancelOrder(o: BillingOrder): boolean {
  return (
    o.paymentMethod === "manual_qris" &&
    (o.status === "pending" || o.status === "awaiting_verification")
  );
}

export function orderMethodLabel(o: BillingOrder): string {
  return o.paymentMethod === "manual_qris" ? "QRIS Bookinaja" : "Payment gateway";
}

export function orderPlanLabel(plan: string): string {
  if (!plan) return "Langganan";
  return plan.charAt(0).toUpperCase() + plan.slice(1);
}

export function orderIntervalLabel(interval: string): string {
  return interval === "annual" ? "Tahunan" : "Bulanan";
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

export function formatOrderDate(value: string | null): string {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  const hour = String(d.getHours()).padStart(2, "0");
  const minute = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${hour}.${minute}`;
}
