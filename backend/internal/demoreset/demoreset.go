// Package demoreset menjalankan reset harian tenant demo (/demos): transaksi
// pengunjung dihapus dan data contoh dipulihkan. Logika reset tinggal di
// fungsi Postgres demo_reset_all() (dipasang oleh skrip seed demo), supaya
// isi demo bisa diubah tanpa deploy. Tanpa fungsi itu, job ini no-op.
package demoreset

import (
	"context"
	"log"
	"time"

	"github.com/jmoiron/sqlx"
)

// Start menjalankan reset tiap hari pukul 03:00 WIB sampai ctx selesai.
func Start(ctx context.Context, db *sqlx.DB) {
	go func() {
		wib := time.FixedZone("WIB", 7*3600)
		for {
			now := time.Now().In(wib)
			next := time.Date(now.Year(), now.Month(), now.Day(), 3, 0, 0, 0, wib)
			if !next.After(now) {
				next = next.Add(24 * time.Hour)
			}
			select {
			case <-ctx.Done():
				return
			case <-time.After(time.Until(next)):
			}
			Run(ctx, db)
		}
	}()
}

// Run menjalankan satu kali reset (best-effort).
func Run(ctx context.Context, db *sqlx.DB) {
	var exists bool
	if err := db.GetContext(ctx, &exists, `SELECT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'demo_reset_all')`); err != nil || !exists {
		return
	}
	var n int
	if err := db.GetContext(ctx, &n, `SELECT demo_reset_all()`); err != nil {
		log.Printf("[demoreset] gagal: %v", err)
		return
	}
	log.Printf("[demoreset] %d tenant demo direset", n)
}
