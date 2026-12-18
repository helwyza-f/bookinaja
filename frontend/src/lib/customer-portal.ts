export type CustomerPortalItem = {
  id: string;
  kind?: string;
  tenant_name?: string;
  tenant_slug?: string;
  resource?: string;
  date?: string;
  status?: string;
  payment_status?: string;
  grand_total?: number;
  balance_due?: number;
  // Kanal self-order: 'dinein' | 'takeaway' | 'kasir' - untuk badge jenis order.
  channel?: string;
  table_label?: string;
};

// Jenis order untuk badge (parity mobile): Pesan di Meja / Bawa pulang / Order.
export function getOrderKindMeta(item: CustomerPortalItem): {
  label: string;
  variant: "dinein" | "takeaway" | "order";
} {
  const channel = String(item.channel || "").toLowerCase();
  if (channel === "dinein") {
    return {
      label: item.table_label ? `Pesan di Meja · ${item.table_label}` : "Pesan di Meja",
      variant: "dinein",
    };
  }
  if (channel === "takeaway") return { label: "Bawa pulang", variant: "takeaway" };
  return { label: "Order", variant: "order" };
}

type StatusMeta = {
  label: string;
  className: string;
  hint?: string;
};

export function getBookingStatusMeta(status?: string): StatusMeta {
  const normalized = String(status || "").toLowerCase();
  if (normalized === "active" || normalized === "ongoing") {
    return {
      label: "Sedang berjalan",
      className: "rounded-full border-none bg-emerald-500 text-white",
    };
  }
  if (normalized === "confirmed") {
    return {
      label: "Terjadwal",
      className: "rounded-full border-none bg-blue-600 text-white",
    };
  }
  if (normalized === "pending") {
    return {
      label: "Menunggu konfirmasi",
      className: "rounded-full border-none bg-amber-500 text-white",
    };
  }
  if (normalized === "completed") {
    return {
      label: "Selesai",
      className: "rounded-full border-none bg-slate-900 text-white dark:bg-white/15",
    };
  }
  if (normalized === "cancelled") {
    return {
      label: "Dibatalkan",
      className: "rounded-full border-none bg-rose-500 text-white",
    };
  }
  return {
    label: "Booking",
    className: "rounded-full border-none bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200",
  };
}

export function getOrderStatusMeta(status?: string, paymentStatus?: string, balanceDue?: number): StatusMeta {
  const flow = String(status || "").toLowerCase();
  const payment = String(paymentStatus || "").toLowerCase();
  const due = Number(balanceDue || 0);

  if (payment === "awaiting_verification" || payment === "submitted") {
    return {
      label: "Menunggu verifikasi",
      className: "rounded-full border-none bg-amber-500 text-white",
      hint: "Bukti bayar sedang diperiksa admin.",
    };
  }
  // Batal dicek dulu: pesanan batal yg sempat lunas bisa masih "settled".
  if (flow === "cancelled") {
    if (payment === "refunded" || payment === "partial_refunded") {
      return {
        label: "Dibatalkan · dana dikembalikan",
        className: "rounded-full border-none bg-rose-500 text-white",
        hint: "Pesanan dibatalkan dan dana sudah dikembalikan.",
      };
    }
    return {
      label: "Dibatalkan",
      className: "rounded-full border-none bg-rose-500 text-white",
    };
  }
  if (payment === "settled" || payment === "paid" || (flow === "completed" && due <= 0)) {
    return {
      label: "Lunas",
      className: "rounded-full border-none bg-emerald-600 text-white",
      hint: flow === "completed" ? "Pembayaran sudah masuk." : "Sudah dibayar, pesanan sedang diproses.",
    };
  }
  if (payment === "failed" || payment === "denied") {
    return {
      label: "Pembayaran gagal",
      className: "rounded-full border-none bg-rose-500 text-white",
    };
  }
  if (payment === "cancelled") {
    return {
      label: "Pembayaran dibatalkan",
      className: "rounded-full border-none bg-rose-500 text-white",
    };
  }
  if (payment === "expired") {
    return {
      label: "Kedaluwarsa",
      className: "rounded-full border-none bg-rose-500 text-white",
    };
  }
  if (payment === "pending" || flow === "pending_payment") {
    return {
      label: "Diproses",
      className: "rounded-full border-none bg-blue-600 text-white",
      hint: "Pembayaran sedang diproses oleh gateway.",
    };
  }
  if (payment === "unpaid" || flow === "open") {
    return {
      label: "Belum dibayar",
      className: "rounded-full border-none bg-slate-900 text-white dark:bg-white/15",
      hint: "Order sudah dibuat, tinggal bayar.",
    };
  }
  return {
    label: "Order",
    className: "rounded-full border-none bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200",
  };
}

export function formatPortalDate(value?: string, withYear = false) {
  if (!value) return "-";
  return new Date(value).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  });
}

export function formatPortalTime(value?: string) {
  if (!value) return "-";
  return new Date(value).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });
}
