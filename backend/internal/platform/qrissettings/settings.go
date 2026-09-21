// Package qrissettings menyimpan konfigurasi QRIS Bookinaja platform-managed
// (gambar QR + nama merchant) di tabel key-value platform_feature_settings key
// 'qris_bookinaja'. Diatur dari admin platform; env `BOOKINAJA_QRIS_IMAGE_URL`
// / `BOOKINAJA_QRIS_MERCHANT_NAME` hanya dipakai sebagai fallback bila DB kosong.
package qrissettings

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"github.com/jmoiron/sqlx"

	platformenv "github.com/helwiza/backend/internal/platform/env"
)

const settingKey = "qris_bookinaja"

type Setting struct {
	ImageURL     string `json:"image_url"`
	MerchantName string `json:"merchant_name"`
}

// Get membaca konfigurasi dari DB, dengan fallback ke env. MerchantName selalu
// terisi (default "Bookinaja").
func Get(ctx context.Context, db *sqlx.DB) (Setting, error) {
	var raw json.RawMessage
	err := db.GetContext(ctx, &raw,
		`SELECT value_json FROM platform_feature_settings WHERE key = $1 LIMIT 1`, settingKey)
	out := Setting{}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return out, err
	}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &out)
	}
	out.ImageURL = strings.TrimSpace(out.ImageURL)
	out.MerchantName = strings.TrimSpace(out.MerchantName)
	if out.ImageURL == "" {
		out.ImageURL = platformenv.BookinajaQRISImageURL()
	}
	if out.MerchantName == "" {
		out.MerchantName = platformenv.BookinajaQRISMerchantName()
	}
	return out, nil
}

// Update menyimpan konfigurasi (upsert). Nilai di-trim; string kosong berarti
// menghapus konfigurasi (kembali ke fallback env).
func Update(ctx context.Context, db *sqlx.DB, imageURL, merchantName string) (Setting, error) {
	imageURL = strings.TrimSpace(imageURL)
	merchantName = strings.TrimSpace(merchantName)
	payload, err := json.Marshal(Setting{ImageURL: imageURL, MerchantName: merchantName})
	if err != nil {
		return Setting{}, err
	}
	_, err = db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ($1, $2::jsonb, NOW())
		ON CONFLICT (key)
		DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
		settingKey, string(payload))
	if err != nil {
		return Setting{}, err
	}
	return Get(ctx, db)
}
