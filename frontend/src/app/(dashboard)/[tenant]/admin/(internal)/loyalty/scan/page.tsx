"use client";

// Scan kartu loyalti dipensiunkan: stempel otomatis dari booking/transaksi,
// hadiah dipakai di detail booking, form booking, kasir, atau oleh pelanggan
// sendiri. URL lama dialihkan ke Program Loyalti.

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function LoyaltyScanRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/admin/settings/loyalty");
  }, [router]);
  return null;
}
