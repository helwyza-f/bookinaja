import type { Metadata } from "next";

// Token ada di alamat: jangan diindeks & jangan bocor lewat header Referer.
export const metadata: Metadata = {
  title: "Atur password baru",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ResetPasswordLayout({ children }: { children: React.ReactNode }) {
  return children;
}
