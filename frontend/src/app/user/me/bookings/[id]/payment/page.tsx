"use client";

// Halaman pembayaran terpisah dihapus - pembayaran kini inline di detail
// booking (mirror mobile). Route ini dipertahankan sebagai redirect agar tautan
// lama / alur verify tidak 404.

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";

export default function BookingPaymentRedirect() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  useEffect(() => {
    router.replace(`/user/me/bookings/${params.id}`);
  }, [params.id, router]);
  return null;
}
