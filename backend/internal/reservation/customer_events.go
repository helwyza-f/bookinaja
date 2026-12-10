package reservation

import "strings"

// Timeline booking untuk customer: hanya perubahan yang relevan bagi pelanggan,
// tanpa nama/email staf dan tanpa catatan internal admin. Admin tetap melihat
// timeline lengkap (FindByID).

// customerHiddenEvents - kejadian internal yang tidak ditampilkan ke customer.
var customerHiddenEvents = map[string]bool{
	"booking.deleted":              true, // "dihapus dari laporan" = urusan internal
	"booking.note_updated":         true, // catatan internal admin
	"booking.dp_override.enabled":  true,
	"booking.form_answers.updated": true,
	"loyalty.reward_detached":      true,
	"reminder.20m.sent":            true,
	"reminder.5m.sent":             true,
}

var customerStatusLabel = map[string]string{
	"pending":   "menunggu",
	"confirmed": "dikonfirmasi",
	"active":    "berjalan",
	"ongoing":   "berjalan",
	"completed": "selesai",
	"cancelled": "dibatalkan",
}

func sanitizeEventsForCustomer(events []BookingEvent) []BookingEvent {
	out := make([]BookingEvent, 0, len(events))
	for _, e := range events {
		if customerHiddenEvents[e.EventType] || strings.HasPrefix(e.EventType, "reminder.") {
			continue
		}
		e.ActorUserID = nil
		e.ActorName = ""
		e.ActorEmail = ""
		e.ActorRole = ""
		e.Metadata = []byte("{}")
		e.Description = customerDescription(e)
		if e.EventType == "booking_cancelled" || e.EventType == "booking.cancelled" {
			e.Title = "Booking dibatalkan"
		}
		out = append(out, e)
	}
	return out
}

func customerDescription(e BookingEvent) string {
	switch e.EventType {
	case "booking_cancelled", "booking.cancelled":
		// Alasan yang diketik admin bisa berisi catatan internal.
		if e.ActorType == "customer" {
			return "Dibatalkan olehmu."
		}
		return "Dibatalkan oleh bisnis."
	}
	d := strings.TrimSpace(e.Description)
	// "Status berubah dari pending ke confirmed." → bahasa pelanggan.
	if strings.HasPrefix(d, "Status berubah dari ") {
		rest := strings.TrimSuffix(strings.TrimPrefix(d, "Status berubah dari "), ".")
		if parts := strings.SplitN(rest, " ke ", 2); len(parts) == 2 {
			if to, ok := customerStatusLabel[strings.TrimSpace(parts[1])]; ok {
				return "Status booking: " + to + "."
			}
		}
	}
	d = strings.ReplaceAll(d, " dicatat staf dan langsung diterima", " diterima")
	d = strings.ReplaceAll(d, "Admin ", "Bisnis ")
	return d
}
