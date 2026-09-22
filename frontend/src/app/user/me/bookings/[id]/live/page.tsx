"use client";

// Live controller digabung ke detail booking (satu screen, state-driven,
// mirror mobile). Route ini dipertahankan sebagai redirect agar tautan lama
// tidak 404.

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";

export default function BookingLiveRedirect() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  useEffect(() => {
    router.replace(`/user/me/bookings/${params.id}`);
  }, [params.id, router]);
  return null;
}
