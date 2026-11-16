"use client";

import { useParams } from "next/navigation";
import { BookingDetailView } from "@/components/booking/booking-detail-view";

export default function BookingDetailPage() {
  const params = useParams();
  return <BookingDetailView bookingId={String(params.id)} />;
}
