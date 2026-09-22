"use client";

// Halaman pembayaran terpisah dihapus — pembayaran kini inline di detail order
// (mirror mobile). Route ini dipertahankan sebagai redirect agar tautan lama /
// alur verify tidak 404.

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";

export default function OrderPaymentRedirect() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  useEffect(() => {
    router.replace(`/user/me/orders/${params.id}`);
  }, [params.id, router]);
  return null;
}
