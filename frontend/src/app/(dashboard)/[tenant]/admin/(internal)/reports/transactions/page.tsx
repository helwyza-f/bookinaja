import { ReportDetailClient } from "../report-detail-client";

type SearchParams = { [key: string]: string | string[] | undefined };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || "";

// ?promo=KODE&from=YYYY-MM-DD&to=YYYY-MM-DD — drill dari "Pemakaian promo" (Penjualan).
export default async function TransactionsReportPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  return (
    <ReportDetailClient
      kind="transactions"
      initial={{ promo: first(sp.promo), from: first(sp.from), to: first(sp.to) }}
    />
  );
}
