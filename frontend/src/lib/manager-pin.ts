// PIN Manajer - PIN global per tenant untuk aksi krusial (hapus/batal transaksi,
// buka laci manual). Server menolak aksi berpelindung dgn 403
// {code: "MANAGER_PIN_REQUIRED" | "WRONG_PIN", action}; interceptor di lib/api.ts
// lalu memanggil prompter (keypad, dipasang <ManagerPinGate/>) dan mengulang
// request dgn header X-Manager-Pin. Jadi tombol hapus/batal mana pun otomatis
// minta PIN tanpa diubah satu per satu.

import type { AxiosError, InternalAxiosRequestConfig } from "axios";

export const MANAGER_PIN_HEADER = "X-Manager-Pin";

export type ManagerPinAction =
  | "drawer_open"
  | "order_delete"
  | "order_cancel"
  | "cash_out"
  | "payment_verify"
  | "shift_adjust"
  | "bpay_payout"
  | "member_manage"
  | "order_refund";

export const MANAGER_PIN_ACTIONS: {
  key: ManagerPinAction;
  title: string;
  desc: string;
  needsDrawer?: boolean;
}[] = [
  { key: "order_delete", title: "Hapus transaksi", desc: "Hapus pesanan atau booking dari riwayat & laporan." },
  {
    key: "order_cancel",
    title: "Batalkan pesanan",
    desc: "Batal pesanan yang sudah ada pembayaran atau open bill yang sudah berjalan > 30 menit.",
  },
  { key: "drawer_open", title: "Buka laci manual", desc: "Tombol buka laci tanpa transaksi.", needsDrawer: true },
  { key: "cash_out", title: "Kas keluar dari laci", desc: "Catat uang keluar dari laci saat shift berjalan." },
  {
    key: "payment_verify",
    title: "Verifikasi pembayaran manual",
    desc: "Tandai lunas transfer/QRIS manual. Pastikan uang benar-benar masuk.",
  },
  { key: "shift_adjust", title: "Koreksi hitung kas shift", desc: "Ubah hitungan kas fisik shift yang sudah ditutup." },
  { key: "bpay_payout", title: "Refund & tarik saldo", desc: "Refund pembayaran & tarik saldo Bookinaja Pay." },
  {
    key: "member_manage",
    title: "Member & stempel",
    desc: "Tandai/cabut member dan atur jumlah stempel pelanggan secara manual.",
  },
  { key: "order_refund", title: "Refund pesanan", desc: "Catat uang yang dikembalikan ke pelanggan (batal setelah bayar, bayar dobel, item dikurangi)." },
];

export const ACTION_LABEL: Record<string, string> = {
  order_refund: "Refund pesanan",
  order_delete: "Hapus transaksi",
  order_cancel: "Batalkan pesanan",
  drawer_open: "Buka laci",
  cash_out: "Kas keluar",
  payment_verify: "Verifikasi pembayaran",
  shift_adjust: "Koreksi hitung kas",
  bpay_payout: "Refund / tarik saldo",
  member_manage: "Ubah member / stempel",
};

/** Prompter mengembalikan PIN yang SUDAH terverifikasi, atau null bila batal. */
type Prompter = (action: string) => Promise<string | null>;
let prompter: Prompter | null = null;

export function registerManagerPinPrompter(fn: Prompter | null) {
  prompter = fn;
}

type RetryConfig = InternalAxiosRequestConfig & { _managerPinTried?: boolean; skipManagerPin?: boolean };

/**
 * Dipanggil interceptor response. Mengembalikan config baru (dgn header PIN)
 * untuk diulang, atau null bila bukan kasus PIN Manajer / user batal.
 */
export async function resolveManagerPinRetry(err: AxiosError): Promise<RetryConfig | null> {
  const res = err.response as { status?: number; data?: { code?: string; action?: string } } | undefined;
  const code = res?.data?.code;
  if (res?.status !== 403 || (code !== "MANAGER_PIN_REQUIRED" && code !== "WRONG_PIN")) return null;
  const config = err.config as RetryConfig | undefined;
  if (!config || config.skipManagerPin || config._managerPinTried || !prompter) return null;
  const pin = await prompter(String(res?.data?.action || ""));
  if (!pin) return null;
  config._managerPinTried = true;
  config.headers.set(MANAGER_PIN_HEADER, pin);
  return config;
}

declare module "axios" {
  interface AxiosRequestConfig {
    /** Jangan munculkan keypad PIN Manajer (mis. buang draft kasir di latar). */
    skipManagerPin?: boolean;
  }
}
