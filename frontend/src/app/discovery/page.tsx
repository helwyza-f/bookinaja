import { redirect } from "next/navigation";

// Feed pindah ke root `/` (customer-first). URL lama dikonsolidasi ke root.
export default function DiscoveryRedirect() {
  redirect("/");
}
