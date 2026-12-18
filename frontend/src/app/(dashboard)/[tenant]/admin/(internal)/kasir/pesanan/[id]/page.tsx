"use client";

import { use } from "react";
import { KasirOrderDetail } from "@/components/pos/kasir-order-detail";

export default function KasirPesananDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <KasirOrderDetail key={id} orderId={id} />;
}
