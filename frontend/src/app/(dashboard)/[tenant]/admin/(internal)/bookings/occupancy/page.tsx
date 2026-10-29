import { redirect } from "next/navigation";

// Okupansi kini jadi tab di dalam layar Bookings (satu halaman, paritas mobile).
// Rute lama dipertahankan sebagai redirect agar bookmark/deep-link tetap jalan.
export default function BookingOccupancyRedirect() {
  redirect("/admin/bookings?view=occupancy");
}
