package account

import (
	"strings"
	"testing"
	"time"
)

func TestSubscriptionReminderCopy(t *testing.T) {
	tn := reminderTenant{Name: "Kopi Senja", Slug: "kopi-senja", PeriodEnd: time.Date(2026, 12, 10, 5, 0, 0, 0, time.UTC)}
	subj, html, text := subscriptionReminderCopy("Budi", tn, 3, true, "https://x/auth/link?token=abc", "https://wa.me/1")
	if subj != "Masa coba gratis Kopi Senja berakhir 3 hari lagi" {
		t.Fatalf("subject: %q", subj)
	}
	if !strings.Contains(html, "https://x/auth/link?token=abc") || !strings.Contains(text, "Pilih paket") || !strings.Contains(html, "10 Desember 2026") {
		t.Fatal("link/cta hilang")
	}
	subj, _, _ = subscriptionReminderCopy("", tn, 0, false, "l", "https://wa.me/1")
	if subj != "Langganan Kopi Senja berakhir hari ini" {
		t.Fatalf("subject d0: %q", subj)
	}
}
