import { AccountPhoneGate } from "@/components/auth/account-phone-gate";

export default function AccountAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#f6f8fb] text-slate-950">
      <AccountPhoneGate>{children}</AccountPhoneGate>
    </div>
  );
}
