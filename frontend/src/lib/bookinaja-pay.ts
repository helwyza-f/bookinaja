import api from "@/lib/api";

// Bookinaja Pay - QRIS dinamis akun platform (QiosPay; pelanggan bayar, lunas
// otomatis), dana dicatat sbg saldo tenant lalu dicairkan H+1 ≤ 12.00 WIB. Paritas mobile
// lib/repositories/bookinaja_pay_repository.dart.

export type BPayStatus = "none" | "draft" | "submitted" | "verified" | "rejected" | "suspended";

export type BPayAccount = {
  status: BPayStatus;
  owner_name: string;
  owner_nik_last4: string;
  owner_phone: string;
  business_name: string;
  business_nib: string;
  business_address: string;
  bank_name: string;
  bank_account_number: string;
  bank_account_name: string;
  payout_type: "bank" | "ewallet";
  /** Nama penerima tersamar (diisi admin saat verifikasi), mis. "B*** W***". */
  masked_name?: string;
  /** Ganti nomor yang menunggu dicek; pencairan ditahan sampai disetujui. */
  pending_change?: { payout_type: "bank" | "ewallet"; bank_name: string; account_number: string; submitted_at?: string };
  terms_version: string;
  terms_accepted_at?: string;
  terms_current: boolean;
  submitted_at?: string;
  verified_at?: string;
  rejection_reason?: string;
};

export type BPayBalance = {
  available: number;
  pending: number;
  total_gross: number;
  total_mdr: number;
  total_fee: number;
  total_net: number;
  total_payout: number;
  tx_count: number;
  reserved: number;
};

export type BPayWithdrawal = {
  id: string;
  amount: number;
  status: "requested" | "approved" | "paid" | "rejected" | "cancelled";
  bank_name: string;
  bank_account_number: string;
  bank_account_name: string;
  requested_at: string;
  processed_at?: string;
  transfer_ref?: string;
  proof_url?: string;
  reason?: string;
  kind?: "scheduled" | "manual" | "request";
  payout_type?: "bank" | "ewallet";
  period_end?: string;
};

export const WITHDRAWAL_STATUS: Record<BPayWithdrawal["status"], { label: string; tone: "info" | "ok" | "bad" | "muted" }> = {
  requested: { label: "Diajukan", tone: "info" },
  approved: { label: "Diproses", tone: "info" },
  paid: { label: "Ditransfer", tone: "ok" },
  rejected: { label: "Ditolak", tone: "bad" },
  cancelled: { label: "Dibatalkan", tone: "muted" },
};

export async function listBPayWithdrawals(): Promise<BPayWithdrawal[]> {
  const { data } = await api.get("/admin/bookinaja-pay/withdrawals");
  return Array.isArray(data?.items) ? (data.items as BPayWithdrawal[]) : [];
}

export async function requestBPayWithdrawal(amount: number): Promise<BPayWithdrawal> {
  const { data } = await api.post("/admin/bookinaja-pay/withdrawals", { amount });
  return data as BPayWithdrawal;
}

export async function cancelBPayWithdrawal(id: string): Promise<void> {
  await api.post(`/admin/bookinaja-pay/withdrawals/${id}/cancel`);
}

export type BPayOverview = {
  program_enabled: boolean;
  active: boolean;
  online_enabled: boolean;
  kasir_enabled: boolean;
  mdr_bps: number;
  fee_bps: number;
  settle_days: number;
  min_withdraw: number;
  terms_version: string;
  terms: string[];
  account: BPayAccount;
  balance: BPayBalance;
  stats?: BPayStats;
};

export type BPayStats = {
  today_net: number;
  today_count: number;
  month_gross: number;
  month_net: number;
  month_count: number;
  month_fee: number;
  month_paid_out: number;
  last_payout_at?: string;
  last_payout_amount: number;
};

export type BPayLedgerItem = {
  id: string;
  source_type: string;
  source_id?: string;
  reference: string;
  direction: "credit" | "debit";
  gross: number;
  mdr: number;
  fee: number;
  net: number;
  status: string;
  payment_type: string;
  created_at: string;
  available_at: string;
  label: string;
  refunded: number;
  settlement?: "paid" | "processing" | "pending";
};

export async function refundBPay(input: { ledger_id: string; amount: number; reason: string }) {
  const { data } = await api.post("/admin/bookinaja-pay/refunds", input);
  return data as { order_id: string; refund_key: string; amount: number; status: string };
}

// Tenant cukup isi tujuan cair - tanpa nama/NIK (data pribadi).
export type BPaySaveInput = {
  payout_type: "bank" | "ewallet";
  bank_name: string;
  bank_account_number: string;
  accept_terms: boolean;
};

export async function listBPayPayoutTransactions(id: string): Promise<BPayLedgerItem[]> {
  const { data } = await api.get(`/admin/bookinaja-pay/payouts/${id}/transactions`);
  return Array.isArray(data?.items) ? (data.items as BPayLedgerItem[]) : [];
}

export async function getBPayOverview(): Promise<BPayOverview> {
  const { data } = await api.get("/admin/bookinaja-pay");
  return data as BPayOverview;
}

export async function saveBPayAccount(input: BPaySaveInput): Promise<BPayAccount> {
  const { data } = await api.put("/admin/bookinaja-pay/account", input);
  return data as BPayAccount;
}

export async function listBPayLedger(limit = 50, offset = 0): Promise<BPayLedgerItem[]> {
  const { data } = await api.get("/admin/bookinaja-pay/ledger", { params: { limit, offset } });
  return Array.isArray(data?.items) ? (data.items as BPayLedgerItem[]) : [];
}

export async function downloadBPayLedgerCSV() {
  const res = await api.get("/admin/bookinaja-pay/ledger.csv", { responseType: "blob" });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "saldo-bookinaja-pay.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export const BPAY_STATUS_META: Record<BPayStatus, { label: string; tone: "muted" | "info" | "ok" | "bad" }> = {
  none: { label: "Belum daftar", tone: "muted" },
  draft: { label: "Draf", tone: "muted" },
  submitted: { label: "Menunggu verifikasi", tone: "info" },
  verified: { label: "Terverifikasi", tone: "ok" },
  rejected: { label: "Perlu perbaikan", tone: "bad" },
  suspended: { label: "Ditangguhkan", tone: "bad" },
};

export const BANKS = [
  "BCA", "BRI", "BNI", "Mandiri", "BSI", "CIMB Niaga", "Permata", "Danamon",
  "BTN", "OCBC", "Maybank", "Bank Jago", "SeaBank", "Blu (BCA Digital)", "Lainnya",
];

export const EWALLETS = ["DANA", "GoPay", "OVO", "ShopeePay", "LinkAja"];

/** "BCA •••7890" */
export const maskedDest = (bank: string, number: string) => `${bank} •••${String(number || "").slice(-4)}`;

export const pct = (bps: number) => `${(bps / 100).toLocaleString("id-ID", { maximumFractionDigits: 2 })}%`;

export async function setBPayChannels(online_enabled: boolean, kasir_enabled: boolean): Promise<void> {
  await api.put("/admin/bookinaja-pay/channels", { online_enabled, kasir_enabled });
}

export async function acceptBPayTerms(): Promise<void> {
  await api.post("/admin/bookinaja-pay/terms/accept", {});
}
