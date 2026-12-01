import { permanentRedirect } from "next/navigation";

// Feed jelajah kini di /jelajah. URL lama dikonsolidasi ke sana.
export default function DiscoveryRedirect() {
  permanentRedirect("/jelajah");
}
