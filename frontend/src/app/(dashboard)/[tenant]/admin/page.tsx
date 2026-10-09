// Semua mode mendarat di dashboard mode-aware yang berisi (keputusan revisi IA:
// dashboard = "rumah" sesungguhnya, bukan redirect ke POS/Bookings). Dari
// dashboard, kerja harian 1 tap via sidebar. Staff tanpa akses dashboard
// dibelokkan oleh guard di (internal)/layout.tsx.
import { redirect } from "next/navigation";

export default function AdminPage() {
  redirect("/admin/dashboard");
}
