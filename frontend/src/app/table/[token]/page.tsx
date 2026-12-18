import { headers } from "next/headers";
import { redirect } from "next/navigation";

import TableQrClientFallback from "./table-qr-client";

// URL cetak QR meja. Pelanggan melanjutkan pemesanan di website tenant.
const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";

export default async function TableQrApexLanding({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const t = String(token || "").trim();

  // Resolve di server dulu; sukses → siapkan URL target. redirect() harus
  // dipanggil DI LUAR try/catch (ia melempar NEXT_REDIRECT).
  let target = "";
  if (t) {
    try {
      const res = await fetch(
        `${API_BASE}/public/customer/tables/${encodeURIComponent(t)}`,
        { cache: "no-store" },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          tenant_slug?: string;
        };
        const slug = String(data?.tenant_slug || "").trim();
        if (slug) {
          const h = await headers();
          const host = h.get("host") || "";
          const proto =
            h.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
          if (host) {
            const qs = new URLSearchParams({ table: t });
            target = `${proto}://${slug}.${host}/?${qs.toString()}`;
          }
        }
      }
    } catch {
      /* jatuh ke fallback client di bawah */
    }
  }

  if (target) redirect(target);

  // Token kosong, tak resolve, atau server tak bisa reach API → biar browser
  // yang resolve (perilaku lama). Token tak dikenal ditangani di sana.
  return <TableQrClientFallback token={t} />;
}
