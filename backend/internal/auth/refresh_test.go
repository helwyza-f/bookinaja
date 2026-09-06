package auth

import (
	"testing"

	"github.com/google/uuid"
)

func TestNewTokenUniqueAndHashed(t *testing.T) {
	raw1, hash1, err := newToken()
	if err != nil {
		t.Fatalf("newToken: %v", err)
	}
	raw2, hash2, err := newToken()
	if err != nil {
		t.Fatalf("newToken: %v", err)
	}
	if raw1 == raw2 {
		t.Fatal("token mentah tidak boleh sama antar-panggilan")
	}
	if hash1 == hash2 {
		t.Fatal("hash tidak boleh sama untuk token berbeda")
	}
	// Hash harus deterministik & bukan berisi token mentah (sha256 hex = 64 char).
	if got := hashToken(raw1); got != hash1 {
		t.Fatalf("hashToken tidak deterministik: %q vs %q", got, hash1)
	}
	if len(hash1) != 64 {
		t.Fatalf("hash sha256 hex harus 64 char, dapat %d", len(hash1))
	}
	if raw1 == hash1 {
		t.Fatal("hash tak boleh sama dengan token mentah")
	}
}

func TestTenantIDString(t *testing.T) {
	if s := (RefreshSubject{}).TenantIDString(); s != "" {
		t.Fatalf("tenant nil harus \"\", dapat %q", s)
	}
	id := uuid.New()
	if s := (RefreshSubject{TenantID: id}).TenantIDString(); s != id.String() {
		t.Fatalf("tenant terisi harus %q, dapat %q", id.String(), s)
	}
}

func TestTruncCap(t *testing.T) {
	if got := trunc("abcdef", 3); got != "abc" {
		t.Fatalf("trunc melebihi cap: %q", got)
	}
	if got := trunc("ab", 5); got != "ab" {
		t.Fatalf("trunc di bawah cap tak boleh berubah: %q", got)
	}
}
