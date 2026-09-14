import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bookinaja Admin",
  description: "Platform admin console for Bookinaja",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
