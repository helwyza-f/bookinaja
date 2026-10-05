import api from "@/lib/api";

// Klien API QRIS Bookinaja (platform-managed) untuk sisi tenant.
// Endpoint backend: /admin/bookinaja-* (owner-only, lihat router protected).

export type BookinajaBalance = {
  available: number;
  reserved: number;
  ledger_balance: number;
  total_paid_out: number;
  currency: string;
};

export type BookinajaWithdrawal = {
  id: string;
  tenant_id: string;
  amount: number;
  status: "pending" | "processing" | "paid_out" | "rejected" | "cancelled";
  bank_name: string;
  account_name: string;
  account_number: string;
  tenant_note: string;
  admin_note: string;
  payout_reference: string;
  payout_proof_url: string;
  reviewed_by: string;
  requested_at: string;
  reviewed_at?: string | null;
  paid_out_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type BookinajaBalanceTransaction = {
  id: string;
  source_type: "booking" | "sales_order";
  source_id: string;
  reference_code: string;
  gross_amount: number;
  provider_fee: number;
  net_amount: number;
  settlement_status: string;
  reserved_amount: number;
  paid_out_amount: number;
  created_at: string;
};

export type QRISServiceTerms = {
  id: string;
  version: string;
  title: string;
  content_url: string;
  content_text: string;
  content_hash: string;
  effective_at: string;
  accepted: boolean;
  accepted_at?: string | null;
};

export type BookinajaPayoutAccount = {
  payout_bank_name: string;
  payout_account_name: string;
  payout_account_number: string;
  payout_whatsapp?: string;
};

// Provider tetap milik platform; identik dengan backend.
export const BOOKINAJA_QRIS_PROVIDER = "bookinaja_qris_static";

// Fee model pilot (lihat qrisfee.Calculate 70 bps + platform fee Rp0).
export const BOOKINAJA_MDR_BPS = 70; // 0,70%
export const BOOKINAJA_PLATFORM_FEE = 0;

export function estimateNetAmount(gross: number): number {
  const mdr = Math.round((gross * BOOKINAJA_MDR_BPS) / 10000);
  const net = gross - mdr - BOOKINAJA_PLATFORM_FEE;
  return net < 0 ? 0 : net;
}

export const WITHDRAWAL_STATUS_LABEL: Record<BookinajaWithdrawal["status"], string> = {
  pending: "Menunggu diproses",
  processing: "Sedang diproses",
  paid_out: "Sudah dibayarkan",
  rejected: "Ditolak",
  cancelled: "Dibatalkan",
};

export async function fetchBookinajaBalance() {
  const res = await api.get<BookinajaBalance>("/admin/bookinaja-balance");
  return res.data;
}

export async function fetchBookinajaWithdrawals() {
  const res = await api.get<{ items: BookinajaWithdrawal[] }>(
    "/admin/bookinaja-balance/withdrawals",
  );
  return res.data.items || [];
}

export async function fetchBookinajaBalanceTransactions() {
  const res = await api.get<{ items: BookinajaBalanceTransaction[] }>(
    "/admin/bookinaja-balance/transactions",
  );
  return res.data.items || [];
}

export async function requestBookinajaWithdrawal(amount: number, note: string) {
  const res = await api.post<BookinajaWithdrawal>(
    "/admin/bookinaja-balance/withdrawals",
    { amount, note },
  );
  return res.data;
}

export async function cancelBookinajaWithdrawal(id: string) {
  await api.post(`/admin/bookinaja-balance/withdrawals/${id}/cancel`, {});
}

export async function fetchBookinajaPayoutAccount() {
  const res = await api.get<BookinajaPayoutAccount>("/admin/bookinaja-payout-account");
  return res.data;
}

export async function updateBookinajaPayoutAccount(input: {
  payout_bank_name: string;
  payout_account_name: string;
  payout_account_number: string;
}) {
  const res = await api.put<{ message: string; data: BookinajaPayoutAccount }>(
    "/admin/bookinaja-payout-account",
    {
      bank_name: input.payout_bank_name,
      account_name: input.payout_account_name,
      account_number: input.payout_account_number,
    },
  );
  return res.data.data;
}

// Terms mengembalikan 404 saat belum diterbitkan platform — anggap null.
export async function fetchActiveQRISTerms(): Promise<QRISServiceTerms | null> {
  try {
    const res = await api.get<QRISServiceTerms>("/admin/bookinaja-qris/terms");
    return res.data;
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response?.status;
    if (status === 404) return null;
    throw error;
  }
}

export async function acceptActiveQRISTerms(acceptanceText: string) {
  const res = await api.post<QRISServiceTerms>(
    "/admin/bookinaja-qris/terms/accept",
    { acceptance_text: acceptanceText },
  );
  return res.data;
}

export type TenantPaymentMethodItem = {
  code: string;
  display_name: string;
  category: string;
  verification_type: string;
  channel?: string;
  provider: string;
  instructions: string;
  is_active: boolean;
  sort_order: number;
  metadata?: Record<string, unknown>;
};

export async function fetchTenantPaymentMethods() {
  const res = await api.get<{ items: TenantPaymentMethodItem[] }>(
    "/admin/payment-methods",
  );
  return res.data.items || [];
}

// Aktivasi/deaktivasi QRIS Bookinaja: backend memakai PUT seluruh list, jadi
// kita baca dulu daftar terbaru lalu flip is_active pada item provider platform.
export async function setBookinajaQRISActive(active: boolean) {
  const items = await fetchTenantPaymentMethods();
  const hasBookinaja = items.some((it) => it.provider === BOOKINAJA_QRIS_PROVIDER);
  const next = items.map((it) =>
    it.provider === BOOKINAJA_QRIS_PROVIDER ? { ...it, is_active: active } : it,
  );
  if (!hasBookinaja) {
    // Belum ter-seed di daftar tenant: sisipkan entri kanonik.
    next.push({
      code: BOOKINAJA_QRIS_PROVIDER,
      display_name: "QRIS Bookinaja",
      category: "manual",
      verification_type: "manual",
      channel: "online",
      provider: BOOKINAJA_QRIS_PROVIDER,
      instructions:
        "Scan QRIS Bookinaja, unggah bukti, lalu tunggu verifikasi tim Bookinaja.",
      is_active: active,
      sort_order: next.length + 1,
      metadata: {},
    });
  }
  await api.put("/admin/payment-methods", { items: next });
}
