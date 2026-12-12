import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { PLAN_PRICING_TAG } from "@/lib/pricing";

// Dipanggil backend setelah platform admin menyimpan harga paket, supaya
// /pricing, beranda & landing use-case langsung memakai harga baru (tanpa
// menunggu cache 5 menit). Hanya membuang cache harga, jadi aman tanpa auth.
export async function POST() {
  revalidateTag(PLAN_PRICING_TAG, { expire: 0 });
  return NextResponse.json({ revalidated: true });
}
