import { CustomerPortalShell } from "./portal-shell";
import { WebPushPrompt } from "@/components/dashboard/web-push-prompt";

export default function UserMeLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <CustomerPortalShell>
      {children}
      <WebPushPrompt audience="customer" />
    </CustomerPortalShell>
  );
}
