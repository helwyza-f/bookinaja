package pricing

import (
	"database/sql/driver"
	"encoding/json"
	"fmt"
)

// JSONB adalah pembungkus payload JSONB yang aman-NULL. Berbeda dari
// json.RawMessage (yang TIDAK mengimplementasi sql.Scanner → gagal saat kolom
// NULL), tipe ini menangani NULL → nil dengan benar, dan serialisasi sebagai JSON
// mentah (bukan base64). Dipakai untuk kolom pricing_rule_snapshot lintas paket.
type JSONB []byte

// Scan mengisi dari nilai DB. NULL → nil (kolom kosong), []byte/string → disalin.
func (j *JSONB) Scan(src any) error {
	switch v := src.(type) {
	case nil:
		*j = nil
	case []byte:
		b := make([]byte, len(v))
		copy(b, v)
		*j = b
	case string:
		*j = JSONB(v)
	default:
		return fmt.Errorf("pricing.JSONB: tipe sumber tak didukung %T", src)
	}
	return nil
}

// Value mengirim ke DB. Kosong → NULL; selain itu bytes mentah (JSONB).
func (j JSONB) Value() (driver.Value, error) {
	if len(j) == 0 {
		return nil, nil
	}
	if !json.Valid(j) {
		return nil, fmt.Errorf("pricing.JSONB: payload JSON tidak valid")
	}
	return []byte(j), nil
}

// MarshalJSON memancarkan JSON mentah (kosong → null) agar respons API menampilkan
// objek/array asli, bukan string base64.
func (j JSONB) MarshalJSON() ([]byte, error) {
	if len(j) == 0 {
		return []byte("null"), nil
	}
	return j, nil
}

// UnmarshalJSON menyimpan JSON apa adanya.
func (j *JSONB) UnmarshalJSON(data []byte) error {
	if j == nil {
		return fmt.Errorf("pricing.JSONB: UnmarshalJSON pada nil")
	}
	b := make([]byte, len(data))
	copy(b, data)
	*j = b
	return nil
}
