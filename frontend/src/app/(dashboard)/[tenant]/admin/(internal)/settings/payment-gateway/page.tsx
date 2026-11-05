"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Payment gateway BYO (Midtrans/Xendit milik tenant) dipensiunkan (2026-11).
// Pembayaran online pelanggan kini lewat QRIS otomatis (Bookinaja Pay) —
// arahkan tautan lama ke halaman barunya.
export default function PaymentGatewayRetiredPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/admin/settings/bookinaja-pay");
  }, [router]);
  return null;
}
