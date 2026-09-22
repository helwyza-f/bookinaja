// Package subsettings menyimpan konfigurasi metode pembayaran LANGGANAN
// (subscription tenant→platform) di platform_feature_settings key
// 'subscription_payment'. Granular: manual QRIS on/off, gateway on/off, dan
// penanda gateway masih sandbox (untuk peringatan "demo" di UI tenant).
package subsettings

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/jmoiron/sqlx"
)

const settingKey = "subscription_payment"

type Config struct {
	// ManualQRISEnabled: tampilkan jalur bayar langganan via QRIS Bookinaja
	// (statis + verifikasi manual admin).
	ManualQRISEnabled bool `json:"manual_qris_enabled"`
	// GatewayEnabled: tampilkan jalur bayar via gateway (Midtrans/Xendit).
	GatewayEnabled bool `json:"gateway_enabled"`
	// GatewayIsSandbox: gateway masih sandbox → UI tenant beri peringatan jelas
	// "masih demo, belum bisa dipakai" dan jalur gateway tidak benar-benar
	// menagih (dipakai untuk review provider, bukan produksi).
	GatewayIsSandbox bool `json:"gateway_is_sandbox"`
}

// Default: sebelum gateway prod ada, hanya manual QRIS yang aktif.
func defaults() Config {
	return Config{ManualQRISEnabled: true, GatewayEnabled: false, GatewayIsSandbox: true}
}

// Get membaca konfigurasi (default bila belum diset).
func Get(ctx context.Context, db *sqlx.DB) (Config, error) {
	var raw json.RawMessage
	err := db.GetContext(ctx, &raw,
		`SELECT value_json FROM platform_feature_settings WHERE key = $1 LIMIT 1`, settingKey)
	if errors.Is(err, sql.ErrNoRows) {
		return defaults(), nil
	}
	if err != nil {
		return defaults(), err
	}
	out := defaults()
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &out)
	}
	return out, nil
}

// Update menyimpan konfigurasi (upsert).
func Update(ctx context.Context, db *sqlx.DB, cfg Config) (Config, error) {
	payload, err := json.Marshal(cfg)
	if err != nil {
		return Config{}, err
	}
	_, err = db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ($1, $2, NOW())
		ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
		settingKey, payload)
	if err != nil {
		return Config{}, err
	}
	return cfg, nil
}
