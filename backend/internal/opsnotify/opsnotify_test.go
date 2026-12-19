package opsnotify

import (
	"strings"
	"testing"
	"time"
)

// Data dari WhatsApp Business Platform tidak boleh sampai ke Fonnte.
func TestWABANotifCarriesNoCustomerData(t *testing.T) {
	sent := make(chan string, 4)
	s := defaults()
	s.Enabled, s.GroupID = true, "grup@g.us"

	mu.Lock()
	oldSender, oldCached, oldAt, oldLast := sender, cached, cachedAt, lastWABA
	sender = func(_, message string) (bool, error) { sent <- message; return true, nil }
	cached, cachedAt, lastWABA = &s, time.Now(), map[string]time.Time{}
	mu.Unlock()
	t.Cleanup(func() {
		mu.Lock()
		sender, cached, cachedAt, lastWABA = oldSender, oldCached, oldAt, oldLast
		mu.Unlock()
	})

	receive := func() string {
		select {
		case m := <-sent:
			return m
		case <-time.After(2 * time.Second):
			t.Fatal("notif tidak terkirim")
			return ""
		}
	}

	NotifyWABAInbound("kontak-a")
	if m := receive(); !strings.HasPrefix(m, wabaChatMessage+"\n_") || strings.Contains(m, "kontak-a") {
		t.Fatalf("isi notif chat tidak sesuai: %q", m)
	}
	NotifyWABACall("kontak-b")
	if m := receive(); !strings.HasPrefix(m, wabaCallMessage+"\n_") || strings.Contains(m, "kontak-b") {
		t.Fatalf("isi notif telepon tidak sesuai: %q", m)
	}

	NotifyWABAInbound("kontak-a") // masih dalam jeda
	select {
	case m := <-sent:
		t.Fatalf("notif dalam jeda seharusnya ditahan: %q", m)
	case <-time.After(200 * time.Millisecond):
	}
}
