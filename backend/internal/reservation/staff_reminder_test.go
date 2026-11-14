package reservation

import (
	"testing"
	"time"
)

func TestStaffReminderText(t *testing.T) {
	j := staffReminderJob{Timezone: "Asia/Jakarta", ResourceName: "Studio 3", CustomerName: "Little Miracle",
		StartTime: time.Date(2026, 11, 14, 9, 0, 0, 0, time.UTC), Status: "confirmed", Offset: 60}
	title, body := staffReminderText(j)
	if title != "Pengingat: Studio 3 1 jam lagi" || body != "Mulai 16:00 · Little Miracle" {
		t.Fatalf("got %q / %q", title, body)
	}
	j.Offset, j.Status = 1440, "pending"
	if _, body := staffReminderText(j); body != "Mulai 14 Nov 16:00 · Little Miracle · belum dibayar" {
		t.Fatalf("got %q", body)
	}
	if offsetLabel(15) != "15 menit" || offsetLabel(120) != "2 jam" {
		t.Fatal("label offset")
	}
}
