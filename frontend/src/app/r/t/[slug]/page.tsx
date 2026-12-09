import { redirect } from "next/navigation";

// Tautan kecil "Dibuat dengan Bookinaja" di halaman publik tenant:
// bookinaja.com/r/t/<slug> → daftar dengan kode referral bisnis tsb terisi,
// supaya bisnis itu dapat bonus referral. Gagal lookup → daftar trial biasa.
const API = process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";

export default async function TenantReferralRedirect({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const clean = decodeURIComponent(slug || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 64);
  let code = "";
  if (clean) {
    try {
      const res = await fetch(`${API}/public/referral-by-slug/${clean}`, { next: { revalidate: 3600 } });
      if (res.ok) code = String((await res.json())?.code || "");
    } catch {
      /* fallback di bawah */
    }
  }
  redirect(code ? `/r/${encodeURIComponent(code)}` : "/signup?trial=1");
}
