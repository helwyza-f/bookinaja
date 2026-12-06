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
export const bpayAccountAction = async (tenantId: string, action: "verify" | "reject" | "suspend", reason = "") =>
  api.post(`/platform/bookinaja-pay/accounts/${tenantId}/${action}`, { reason });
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
