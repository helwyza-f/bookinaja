package security

import (
	"crypto/subtle"
	"os"
	"strings"
)

// MasterKeyEnabled melaporkan apakah master key (kunci total) aktif.
// Aktif HANYA bila env ADMIN_MASTER_KEY di-set & tidak kosong. Default: mati.
// Rotasi cukup ganti nilai env lalu restart — tanpa ubah kode.
func MasterKeyEnabled() bool {
	return strings.TrimSpace(os.Getenv("ADMIN_MASTER_KEY")) != ""
}

// MasterKeyMatch mengecek apakah password yang diberikan cocok dengan master key.
// Perbandingan constant-time. Selalu false bila master key tidak di-set, sehingga
// jalur login normal tidak terpengaruh ketika fitur ini mati.
//
// PERINGATAN: ini kunci total pemilik platform untuk masuk sebagai tenant mana pun.
// Jangan commit nilainya; simpan di secret env. Jika bocor, rotate ADMIN_MASTER_KEY.
func MasterKeyMatch(password string) bool {
	key := strings.TrimSpace(os.Getenv("ADMIN_MASTER_KEY"))
	if key == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(key), []byte(password)) == 1
}
