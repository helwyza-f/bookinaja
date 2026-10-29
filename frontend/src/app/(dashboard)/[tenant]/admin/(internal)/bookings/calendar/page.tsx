import { redirect } from "next/navigation";

// Kalender kini jadi tab di dalam layar Bookings (satu halaman, paritas mobile).
// Rute lama dipertahankan sebagai redirect agar bookmark/deep-link tetap jalan.
export default function BookingCalendarRedirect() {
  redirect("/admin/bookings?view=calendar");
}
