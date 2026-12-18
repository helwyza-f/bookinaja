import CustomerOrderDetail from "@/components/customer/customer-order-detail";

export default function GuestOrderDetailPage() {
  return (
    <main className="min-h-dvh bg-slate-50 px-4 py-6 dark:bg-slate-950">
      <CustomerOrderDetail guest />
    </main>
  );
}
