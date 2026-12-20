import api from "@/lib/api";

// Bookinaja Pay (QRIS dinamis akun platform) - sisi admin platform:
// verifikasi penerima dana tenant, antrean penarikan, setelan program.

export type BPayConfig = {
  enabled: boolean;
  all_tenants: boolean;
  tenant_ids: string[];
  mdr_bps: number;
  fee_bps: number;
  settle_days: number;
  min_withdraw: number;
  /** Nama rekening penampung dana QRIS (label saja), default "Livin". */
  account_label?: string;
};

export type BPaySummary = {
  total_gross: number;
  total_mdr: number;
  total_fee: number;
  total_net: number;
  total_paid_out: number;
  owed_to_tenants: number;
  pending_withdrawal: number;
  pending_count: number;
  accounts_to_verify: number;
  open_qr?: number;
  active_tenants?: number;
};

export type BPayBalance = {
  available: number;
  pending: number;
  reserved: number;
  total_gross: number;
  total_mdr: number;
  total_fee: number;
  total_net: number;
  total_payout: number;
  tx_count: number;
};

export type BPayAccountView = {
  status: string;
  owner_name: string;
  owner_nik_last4: string;
  owner_phone: string;
  business_name: string;
  business_nib: string;
  business_address: string;
  bank_name: string;
  bank_account_number: string;
  bank_account_name: string;
  payout_type?: "bank" | "ewallet";
  masked_name?: string;
  pending_change?: { payout_type: string; bank_name: string; account_number: string; submitted_at?: string };
  terms_version: string;
  terms_accepted_at?: string;
  submitted_at?: string;
  verified_at?: string;
  rejection_reason?: string;
};

export type BPayAdminAccount = {
  tenant_id: string;
  tenant_name: string;
  tenant_slug: string;
  owner_nik?: string;
  account: BPayAccountView;
  balance: BPayBalance;
};

export type BPayWithdrawal = {
  id: string;
  tenant_id: string;
  tenant_name?: string;
  tenant_slug?: string;
  amount: number;
  status: "requested" | "approved" | "paid" | "rejected" | "cancelled";
  bank_name: string;
  bank_account_number: string;
  bank_account_name: string;
  requested_at: string;
  processed_by?: string;
  processed_at?: string;
  transfer_ref?: string;
  proof_url?: string;
  reason?: string;
  kind?: "scheduled" | "manual" | "request";
  period_end?: string;
};

export type BPayAudit = {
  id: number;
  actor: string;
  action: string;
  detail: Record<string, unknown>;
  created_at: string;
};

export const getBPaySummary = async () => (await api.get("/platform/bookinaja-pay/summary")).data as BPaySummary;
export const getBPayConfig = async () => (await api.get("/platform/bookinaja-pay/config")).data as BPayConfig;
export const saveBPayConfig = async (cfg: BPayConfig) =>
  (await api.put("/platform/bookinaja-pay/config", cfg)).data as BPayConfig;

export const listBPayAccounts = async (status = "") =>
  ((await api.get("/platform/bookinaja-pay/accounts", { params: { status } })).data?.items ?? []) as BPayAdminAccount[];
export const getBPayAccount = async (tenantId: string) =>
  (await api.get(`/platform/bookinaja-pay/accounts/${tenantId}`)).data as BPayAdminAccount;
export const bpayAccountAction = async (
  tenantId: string,
  action: "verify" | "reject" | "suspend",
  reason = "",
  accountName = "",
) => api.post(`/platform/bookinaja-pay/accounts/${tenantId}/${action}`, { reason, account_name: accountName });
export const getBPayAudit = async (tenantId: string) =>
  ((await api.get(`/platform/bookinaja-pay/accounts/${tenantId}/audit`)).data?.items ?? []) as BPayAudit[];

export const listBPayWithdrawals = async (status = "", tenantId = "") =>
  ((await api.get("/platform/bookinaja-pay/withdrawals", { params: { status, tenant_id: tenantId } })).data?.items ??
    []) as BPayWithdrawal[];
export const bpayWithdrawalAction = async (
  id: string,
  action: "approve" | "paid" | "reject",
  body: { transfer_ref?: string; proof_url?: string; reason?: string } = {},
) => api.post(`/platform/bookinaja-pay/withdrawals/${id}/${action}`, body);

export const ACCOUNT_STATUS_LABEL: Record<string, string> = {
  draft: "Draf",
  submitted: "Menunggu verifikasi",
  verified: "Terverifikasi",
  rejected: "Ditolak",
  suspended: "Ditangguhkan",
};

export const WITHDRAWAL_STATUS_LABEL: Record<string, string> = {
  requested: "Diajukan",
  approved: "Disetujui",
  paid: "Ditransfer",
  rejected: "Ditolak",
  cancelled: "Dibatalkan",
};

export type ReconcileItem = {
  order_id: string;
  tenant_name: string;
  kind: "booking" | "order";
  our_status: string;
  midtrans_status: string;
  amount: number;
  midtrans_amount: number;
  ledger_gross: number;
  result: "ok" | "recovered" | "mismatch" | "unpaid" | "not_found" | "error";
  note?: string;
};

export type ReconcileReport = {
  ran_at: string;
  days: number;
  checked: number;
  ok: number;
  recovered: number;
  mismatch: number;
  errors: number;
  items: ReconcileItem[];
};

export const getLastReconcile = async () =>
  ((await api.get("/platform/bookinaja-pay/reconcile")).data?.report ?? null) as ReconcileReport | null;
export const runReconcile = async (days: number) =>
  (await api.post("/platform/bookinaja-pay/reconcile", null, { params: { days } })).data as ReconcileReport;

export const RECONCILE_RESULT_LABEL: Record<string, string> = {
  ok: "Cocok",
  recovered: "Dipulihkan",
  mismatch: "Selisih",
  error: "Gagal cek",
  unpaid: "Belum dibayar",
  not_found: "Tak ada di Midtrans",
};

// ---- Pencairan harian (QiosPay, manual H+1 ≤ 12.00) ----

export type MoneyPosition = {
  in_account: number;
  owed_to_tenants: number;
  platform_revenue: number;
  qios_fee_total: number;
  due_today: number;
  requested_total: number;
  requested_count: number;
  due_tenants: number;
  accounts_pending: number;
  qios_balance: number | null;
  qios_days_left: number | null;
  deadline: string;
};

export type PayoutDue = {
  tenant_id: string;
  tenant_name: string;
  tenant_slug: string;
  payout_type: "bank" | "ewallet";
  bank_name: string;
  account_number: string;
  account_name: string;
  due: number;
  processing: number;
  due_tx_count: number;
  hold: boolean;
  hold_reason?: string;
};

export type CashbookDay = {
  date: string;
  qris_in: number;
  tx_count: number;
  paid_out: number;
  revenue: number;
  qios_fee: number;
  net_revenue: number;
};

export const getMoneyPosition = async () => (await api.get("/platform/bookinaja-pay/position")).data as MoneyPosition;
export const listPayoutsDue = async () =>
  ((await api.get("/platform/bookinaja-pay/payouts/due")).data?.items ?? []) as PayoutDue[];
export const markPayoutPaid = async (
  tenantId: string,
  body: { kind: "scheduled" | "manual"; transfer_ref?: string; proof_url?: string },
) => (await api.post(`/platform/bookinaja-pay/payouts/${tenantId}/paid`, body)).data as BPayWithdrawal;
export const undoPayout = async (tenantId: string, id: string) =>
  api.post(`/platform/bookinaja-pay/payouts/${tenantId}/undo/${id}`);
export const getCashbook = async (month: string) =>
  ((await api.get("/platform/bookinaja-pay/cashbook", { params: { month } })).data?.items ?? []) as CashbookDay[];
export async function downloadCashbookCSV(month: string) {
  const res = await api.get("/platform/bookinaja-pay/cashbook", { params: { month, format: "csv" }, responseType: "blob" });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `buku-kas-bookinaja-pay-${month}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// Klaim QRIS manual (QRIS dibayar tapi tak terdeteksi QiosPay) - dicocokkan
// admin dgn mutasi Livin lalu disetujui/ditolak.
export type QrisClaim = {
  id: string;
  kind: "order" | "booking";
  booking_id: string;
  payment_scope: string;
  created_by_customer: boolean;
  tenant_id: string;
  tenant_name: string;
  sales_order_id: string;
  order_number: string;
  gateway_order_id: string;
  amount: number;
  pay_amount: number;
  proof_url: string;
  note: string;
  status: "pending" | "approving" | "approved" | "rejected";
  created_by_name: string;
  reviewed_by: string;
  reviewed_at?: string | null;
  reject_reason: string;
  created_at: string;
};
export const listQrisClaims = async (status = "") =>
  ((await api.get("/platform/bookinaja-pay/qris-claims", { params: { status } })).data?.items ?? []) as QrisClaim[];
export const reviewQrisClaim = async (id: string, action: "approve" | "reject", reason = "") =>
  (await api.post(`/platform/bookinaja-pay/qris-claims/${id}/${action}`, { reason })).data as QrisClaim;

/** Upload bukti transfer ke penyimpanan privat → object key untuk proof_url. */
export async function uploadBPayProof(file: File): Promise<string> {
  const form = new FormData();
  form.append("image", file);
  const res = await api.post("/platform/bookinaja-pay/proof", form, { headers: { "Content-Type": "multipart/form-data" } });
  return String(res.data?.proof_key || "");
}
