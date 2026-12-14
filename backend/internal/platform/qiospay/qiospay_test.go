package qiospay

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"testing"
	"time"
)

func sign(secret, ts string, body []byte) string {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte(ts + "." + string(body)))
	return hex.EncodeToString(m.Sum(nil))
}

func TestVerifySignature(t *testing.T) {
	t.Setenv("QIOSPAY_PRIVATE_KEY", "whsec_test")
	body := []byte(`{"event":"invoice.paid"}`)
	now := time.Unix(1760000000, 0)
	ts := fmt.Sprint(now.Unix())
	good := fmt.Sprintf("t=%s,v1=%s", ts, sign("whsec_test", ts, body))
	if err := VerifySignature(good, body, now); err != nil {
		t.Fatalf("valid signature rejected: %v", err)
	}
	if err := VerifySignature(good, []byte(`{"event":"x"}`), now); err == nil {
		t.Fatal("tampered body accepted")
	}
	if err := VerifySignature(good, body, now.Add(48*time.Hour)); err == nil {
		t.Fatal("stale signature accepted")
	}
	if err := VerifySignature("v1=abc", body, now); err == nil {
		t.Fatal("missing timestamp accepted")
	}
}

func TestServiceFee(t *testing.T) {
	for in, want := range map[int64]int64{10000: 50, 50000: 150, 200000: 600, 1000000: 1500} {
		if got := ServiceFee(in); got != want {
			t.Errorf("ServiceFee(%d)=%d want %d", in, got, want)
		}
	}
}
