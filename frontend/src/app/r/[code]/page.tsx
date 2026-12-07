import { redirect } from "next/navigation";

// Link undangan pendek: bookinaja.com/r/KODE → halaman daftar dengan kode terisi.
export default async function ReferralShortLinkPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const clean = decodeURIComponent(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
  redirect(clean ? `/signup?ref=${encodeURIComponent(clean)}` : "/signup");
}
