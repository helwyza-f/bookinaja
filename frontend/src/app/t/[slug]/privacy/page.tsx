import type { Metadata } from "next";
import {
  TenantLegalPage,
  legalMetadataTitle,
} from "@/components/tenant/public/tenant-legal";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: await legalMetadataTitle(slug, "privacy"),
    robots: { index: false, follow: false },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <TenantLegalPage slug={slug} kind="privacy" />;
}
