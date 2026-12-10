package reservation

import "testing"

func TestSanitizeEventsForCustomer(t *testing.T) {
	in := []BookingEvent{
		{EventType: "booking.created", ActorType: "customer", Title: "Booking dibuat", Description: "Booking tercatat."},
		{EventType: "booking.deleted", ActorType: "admin", ActorName: "Whitebox Calendar", Description: "Booking dihapus dari laporan oleh admin."},
		{EventType: "booking_cancelled", ActorType: "admin", ActorName: "Desy", Title: "Booking dibatalkan oleh admin", Description: "ubah sesi pagi"},
		{EventType: "booking.cancelled", ActorType: "admin", ActorName: "Desy", Description: "Status berubah dari confirmed ke cancelled."},
		{EventType: "session.activated", ActorType: "admin", ActorName: "wira", ActorEmail: "w@x", Description: "Status berubah dari confirmed ke active."},
		{EventType: "reminder.5m.sent", ActorType: "system"},
	}
	out := sanitizeEventsForCustomer(in)
	if len(out) != 4 {
		t.Fatalf("want 4 events, got %d", len(out))
	}
	for _, e := range out {
		if e.ActorName != "" || e.ActorEmail != "" {
			t.Errorf("actor leaked: %+v", e)
		}
	}
	if out[1].Title != "Booking dibatalkan" || out[1].Description != "Dibatalkan oleh bisnis." {
		t.Errorf("cancel not sanitized: %+v", out[1])
	}
	if out[3].Description != "Status booking: berjalan." {
		t.Errorf("status desc: %q", out[3].Description)
	}
}
