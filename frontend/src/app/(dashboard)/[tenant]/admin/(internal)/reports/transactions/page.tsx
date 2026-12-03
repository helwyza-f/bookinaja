import { ReportDetailClient } from "../report-detail-client";

type SearchParams = { [key: string]: string | string[] | undefined };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || "";

// ?promo_id=UUID&promo_label=NAMA&from=YYYY-MM-DD&to=YYYY-MM-DD — drill dari
// "Pemakaian promo" (Penjualan). promo=KODE tetap didukung (tautan lama).
export default async function TransactionsReportPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  return (
    <ReportDetailClient
      kind="transactions"
      initial={{
        promo: first(sp.promo),
        promoId: first(sp.promo_id),
        promoLabel: first(sp.promo_label),
        resource: first(sp.resource),
        from: first(sp.from),
        to: first(sp.to),
      }}
    />
  );
}
