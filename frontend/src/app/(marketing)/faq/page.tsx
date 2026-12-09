import type { Metadata } from "next";
import FAQPage from "./page.client";

export const metadata: Metadata = {
  title: "FAQ",
  description:
    "Jawaban cepat seputar Bookinaja: tenant/subdomain, booking, POS, billing langganan, keamanan, dan dukungan.",
  alternates: { canonical: "/faq" },
};

export default function Page() {
  return <FAQPage />;
}

