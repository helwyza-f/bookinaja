import { headers } from "next/headers";
import { redirect } from "next/navigation";

import TableQrClientFallback from "./table-qr-client";

/// QR "Pesan di Meja" (apex): `bookinaja.com/table/<token>`.
/// App terpasang + App/Universal Links → OS buka app. Tanpa app → browser
/// mendarat di sini. Resolve token di SERVER (tanpa layar spinner) → redirect
/// ke landing tenant `<slug>.<host>/?table=<token>&t_label=<label>` (self-order
/// web, Fase 2). `t_label` dioper agar landing tak perlu resolve token lagi.
///
/// Bila resolve server gagal (mis. Next server tak menjangkau API saat SSR),
/// jatuh ke <TableQrClientFallback> yang resolve di browser - tanpa regresi.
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
          table_label?: string;
        };
        const slug = String(data?.tenant_slug || "").trim();
        if (slug) {
          const h = await headers();
          const host = h.get("host") || "";
          const proto =
            h.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
          if (host) {
            const qs = new URLSearchParams({ table: t });
            const label = String(data?.table_label || "").trim();
            if (label) qs.set("t_label", label);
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
