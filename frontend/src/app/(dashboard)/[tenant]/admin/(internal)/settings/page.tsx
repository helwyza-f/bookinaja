// IA F2: index Settings lama dilebur ke hub tunggal /admin/more. Halaman
// settings detail (/admin/settings/*) tetap sebagai tujuan tile hub.
import { redirect } from "next/navigation";

export default function SettingsIndexPage() {
  redirect("/admin/more");
}
