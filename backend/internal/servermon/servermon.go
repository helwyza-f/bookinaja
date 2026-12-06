// Package servermon memantau VPS tempat API berjalan: tiap 5 menit membaca
// RAM, swap, CPU, load & disk (dari /proc & statfs - di kontainer tanpa limit
// nilainya = milik host), menyimpannya ke server_metrics, dan mengirim
// peringatan ke grup ops (opsnotify) bila ambang terlewati. Ambang & riwayat
// diatur/dilihat dari panel platform admin.
//
// Aktif hanya di Linux & bila SERVER_MONITOR != "off". Semua best-effort.
package servermon

import (
	"bufio"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/helwiza/backend/internal/opsnotify"
	"github.com/jmoiron/sqlx"
)

const (
	settingKey = "server_monitor"
	interval   = 5 * time.Minute
)

// Nama metrik untuk peringatan.
const (
	MetricMemAvailable = "mem_available"
	MetricDisk         = "disk_used"
	MetricLoad         = "load5"
	MetricSwap         = "swap_used"
)

// Settings - ambang peringatan (disimpan JSON di platform_feature_settings).
type Settings struct {
	AlertsEnabled        bool    `json:"alerts_enabled"`
	MemAvailableMinMB    int     `json:"mem_available_min_mb"`
	DiskUsedMaxPct       float64 `json:"disk_used_max_pct"`
	Load5Max             float64 `json:"load5_max"`
	SwapUsedMaxMB        int     `json:"swap_used_max_mb"`
	AlertCooldownMinutes int     `json:"alert_cooldown_minutes"`
	RetentionDays        int     `json:"retention_days"`
}

func defaults() Settings {
	return Settings{
		AlertsEnabled:        true,
		MemAvailableMinMB:    300,
		DiskUsedMaxPct:       85,
		Load5Max:             2,
		SwapUsedMaxMB:        1024,
		AlertCooldownMinutes: 60,
		RetentionDays:        30,
	}
}

func clampF(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func clampI(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func (s *Settings) normalize() {
	s.MemAvailableMinMB = clampI(s.MemAvailableMinMB, 0, 1<<20)
	s.DiskUsedMaxPct = clampF(s.DiskUsedMaxPct, 0, 100)
	s.Load5Max = clampF(s.Load5Max, 0, 1000)
	s.SwapUsedMaxMB = clampI(s.SwapUsedMaxMB, 0, 1<<20)
	s.AlertCooldownMinutes = clampI(s.AlertCooldownMinutes, 5, 1440)
	s.RetentionDays = clampI(s.RetentionDays, 1, 365)
}

// Sample = satu pembacaan metrik.
type Sample struct {
	Bucket         time.Time `db:"bucket" json:"bucket"`
	SampledAt      time.Time `db:"sampled_at" json:"sampled_at"`
	CPUCount       int       `db:"cpu_count" json:"cpu_count"`
	CPUPct         float64   `db:"cpu_pct" json:"cpu_pct"`
	Load1          float64   `db:"load1" json:"load1"`
	Load5          float64   `db:"load5" json:"load5"`
	MemTotalMB     int       `db:"mem_total_mb" json:"mem_total_mb"`
	MemAvailableMB int       `db:"mem_available_mb" json:"mem_available_mb"`
	SwapUsedMB     int       `db:"swap_used_mb" json:"swap_used_mb"`
	DiskTotalGB    float64   `db:"disk_total_gb" json:"disk_total_gb"`
	DiskUsedPct    float64   `db:"disk_used_pct" json:"disk_used_pct"`
}

// Alert = satu peringatan yang pernah dikirim.
type Alert struct {
	ID        int64     `db:"id" json:"id"`
	Metric    string    `db:"metric" json:"metric"`
	Value     float64   `db:"value" json:"value"`
	Threshold float64   `db:"threshold" json:"threshold"`
	Message   string    `db:"message" json:"message"`
	CreatedAt time.Time `db:"created_at" json:"created_at"`
}

// ---- pembacaan /proc ------------------------------------------------------

// parseMeminfo mengembalikan MemTotal, MemAvailable, SwapTotal, SwapFree (kB).
func parseMeminfo(r io.Reader) map[string]int64 {
	out := map[string]int64{}
	sc := bufio.NewScanner(r)
	for sc.Scan() {
		k, rest, ok := strings.Cut(sc.Text(), ":")
		if !ok {
			continue
		}
		f := strings.Fields(rest)
		if len(f) == 0 {
			continue
		}
		if v, err := strconv.ParseInt(f[0], 10, 64); err == nil {
			out[k] = v
		}
	}
	return out
}

// parseLoadavg mengembalikan load 1 & 5 menit.
func parseLoadavg(s string) (float64, float64) {
	f := strings.Fields(s)
	if len(f) < 2 {
		return 0, 0
	}
	l1, _ := strconv.ParseFloat(f[0], 64)
	l5, _ := strconv.ParseFloat(f[1], 64)
	return l1, l5
}

// parseCPUStat mengembalikan (idle, total) jiffies dari baris "cpu" agregat.
func parseCPUStat(r io.Reader) (idle, total uint64) {
	sc := bufio.NewScanner(r)
	for sc.Scan() {
		line := sc.Text()
		if !strings.HasPrefix(line, "cpu ") {
			continue
		}
		f := strings.Fields(line)[1:]
		for i, x := range f {
			v, _ := strconv.ParseUint(x, 10, 64)
			total += v
			if i == 3 || i == 4 { // idle + iowait
				idle += v
			}
		}
		return idle, total
	}
	return 0, 0
}

func cpuCountFromStat(r io.Reader) int {
	n := 0
	sc := bufio.NewScanner(r)
	for sc.Scan() {
		line := sc.Text()
		if strings.HasPrefix(line, "cpu") && len(line) > 3 && line[3] >= '0' && line[3] <= '9' {
			n++
		}
	}
	return n
}

var (
	cpuMu    sync.Mutex
	lastIdle uint64
	lastTot  uint64
)

func readSample(now time.Time) (Sample, error) {
	s := Sample{SampledAt: now, Bucket: now.Truncate(interval)}

	mf, err := os.Open("/proc/meminfo")
	if err != nil {
		return s, err
	}
	mi := parseMeminfo(mf)
	mf.Close()
	s.MemTotalMB = int(mi["MemTotal"] / 1024)
	s.MemAvailableMB = int(mi["MemAvailable"] / 1024)
	s.SwapUsedMB = int((mi["SwapTotal"] - mi["SwapFree"]) / 1024)

	if b, err := os.ReadFile("/proc/loadavg"); err == nil {
		s.Load1, s.Load5 = parseLoadavg(string(b))
	}

	if b, err := os.ReadFile("/proc/stat"); err == nil {
		s.CPUCount = cpuCountFromStat(strings.NewReader(string(b)))
		idle, tot := parseCPUStat(strings.NewReader(string(b)))
		cpuMu.Lock()
		if lastTot > 0 && tot > lastTot {
			dt := float64(tot - lastTot)
			s.CPUPct = clampF((dt-float64(idle-lastIdle))/dt*100, 0, 100)
		}
		lastIdle, lastTot = idle, tot
		cpuMu.Unlock()
	}
	if s.CPUCount == 0 {
		s.CPUCount = runtime.NumCPU()
	}

	s.DiskTotalGB, s.DiskUsedPct = diskUsage("/")
	return s, nil
}

// ---- penyimpanan ----------------------------------------------------------

type Store struct{ db *sqlx.DB }

func NewStore(db *sqlx.DB) *Store { return &Store{db: db} }

func (st *Store) LoadSettings(ctx context.Context) (Settings, error) {
	s := defaults()
	var raw json.RawMessage
	err := st.db.GetContext(ctx, &raw, `SELECT value_json FROM platform_feature_settings WHERE key = $1 LIMIT 1`, settingKey)
	if errors.Is(err, sql.ErrNoRows) {
		return s, nil
	}
	if err != nil {
		return s, err
	}
	_ = json.Unmarshal(raw, &s)
	s.normalize()
	return s, nil
}

func (st *Store) SaveSettings(ctx context.Context, s Settings) (Settings, error) {
	s.normalize()
	b, _ := json.Marshal(s)
	_, err := st.db.ExecContext(ctx, `
		INSERT INTO platform_feature_settings (key, value_json, updated_at)
		VALUES ($1, $2::jsonb, NOW())
		ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
		settingKey, string(b))
	return s, err
}

func (st *Store) insert(ctx context.Context, s Sample) (bool, error) {
	res, err := st.db.ExecContext(ctx, `
		INSERT INTO server_metrics (bucket, sampled_at, cpu_count, cpu_pct, load1, load5,
			mem_total_mb, mem_available_mb, swap_used_mb, disk_total_gb, disk_used_pct)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
		ON CONFLICT (bucket) DO NOTHING`,
		s.Bucket, s.SampledAt, s.CPUCount, s.CPUPct, s.Load1, s.Load5,
		s.MemTotalMB, s.MemAvailableMB, s.SwapUsedMB, s.DiskTotalGB, s.DiskUsedPct)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// breach = satu ambang yang terlewati.
type breach struct {
	metric    string
	value     float64
	threshold float64
	label     string
}

// evaluate mencocokkan sampel dengan ambang (ambang 0 = metrik itu tak dipantau).
func evaluate(s Sample, cfg Settings) []breach {
	var out []breach
	if cfg.MemAvailableMinMB > 0 && s.MemTotalMB > 0 && s.MemAvailableMB < cfg.MemAvailableMinMB {
		out = append(out, breach{MetricMemAvailable, float64(s.MemAvailableMB), float64(cfg.MemAvailableMinMB),
			fmt.Sprintf("RAM tersedia tinggal %d MB (batas %d MB, total %d MB)", s.MemAvailableMB, cfg.MemAvailableMinMB, s.MemTotalMB)})
	}
	if cfg.DiskUsedMaxPct > 0 && s.DiskTotalGB > 0 && s.DiskUsedPct > cfg.DiskUsedMaxPct {
		out = append(out, breach{MetricDisk, s.DiskUsedPct, cfg.DiskUsedMaxPct,
			fmt.Sprintf("Disk terpakai %.0f%% (batas %.0f%%, total %.0f GB)", s.DiskUsedPct, cfg.DiskUsedMaxPct, s.DiskTotalGB)})
	}
	if cfg.Load5Max > 0 && s.Load5 > cfg.Load5Max {
		out = append(out, breach{MetricLoad, s.Load5, cfg.Load5Max,
			fmt.Sprintf("Load 5 menit %.2f (batas %.2f, %d CPU)", s.Load5, cfg.Load5Max, s.CPUCount)})
	}
	if cfg.SwapUsedMaxMB > 0 && s.SwapUsedMB > cfg.SwapUsedMaxMB {
		out = append(out, breach{MetricSwap, float64(s.SwapUsedMB), float64(cfg.SwapUsedMaxMB),
			fmt.Sprintf("Swap terpakai %d MB (batas %d MB)", s.SwapUsedMB, cfg.SwapUsedMaxMB)})
	}
	return out
}

// recordAlert menyimpan peringatan bila metrik itu belum diperingatkan dalam
// masa cooldown (dicek di DB agar dua instance tak mengirim ganda).
func (st *Store) recordAlert(ctx context.Context, b breach, cooldown time.Duration) (bool, error) {
	res, err := st.db.ExecContext(ctx, `
		INSERT INTO server_alerts (metric, value, threshold, message)
		SELECT $1, $2, $3, $4
		WHERE NOT EXISTS (
			SELECT 1 FROM server_alerts WHERE metric = $1 AND created_at > NOW() - make_interval(secs => $5)
		)`, b.metric, b.value, b.threshold, b.label, cooldown.Seconds())
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

func (st *Store) prune(ctx context.Context, days int) {
	_, _ = st.db.ExecContext(ctx, `DELETE FROM server_metrics WHERE bucket < NOW() - make_interval(days => $1)`, days)
	_, _ = st.db.ExecContext(ctx, `DELETE FROM server_alerts WHERE created_at < NOW() - make_interval(days => $1)`, days)
}

// ---- sampler --------------------------------------------------------------

// Start menjalankan sampler di background (no-op di luar Linux / bila dimatikan).
func Start(db *sqlx.DB) {
	if runtime.GOOS != "linux" || strings.EqualFold(strings.TrimSpace(os.Getenv("SERVER_MONITOR")), "off") {
		return
	}
	st := NewStore(db)
	go func() {
		defer func() {
			if r := recover(); r != nil {
				log.Printf("[servermon] panic: %v", r)
			}
		}()
		_, _ = readSample(time.Now()) // pembacaan awal untuk baseline CPU
		t := time.NewTicker(interval)
		defer t.Stop()
		tick := 0
		for range t.C {
			st.tick(tick)
			tick++
		}
	}()
}

func (st *Store) tick(n int) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	s, err := readSample(time.Now())
	if err != nil {
		log.Printf("[servermon] baca metrik gagal: %v", err)
		return
	}
	inserted, err := st.insert(ctx, s)
	if err != nil {
		log.Printf("[servermon] simpan metrik gagal: %v", err)
		return
	}
	cfg, err := st.LoadSettings(ctx)
	if err != nil {
		return
	}
	if n%288 == 0 { // ±sehari sekali
		st.prune(ctx, cfg.RetentionDays)
	}
	// Hanya instance yang berhasil menulis bucket ini yang mengevaluasi.
	if !inserted || !cfg.AlertsEnabled || alertsOff() {
		return
	}
	cooldown := time.Duration(cfg.AlertCooldownMinutes) * time.Minute
	for _, b := range evaluate(s, cfg) {
		ok, err := st.recordAlert(ctx, b, cooldown)
		if err != nil || !ok {
			continue
		}
		opsnotify.Notify(opsnotify.EventServer, "⚠️ *Peringatan server Bookinaja*\n"+b.label+"\n\nCek di admin panel → Server.")
	}
}

// alertsOff = SERVER_MONITOR_ALERTS=off (dipasang di staging: satu VPS & grup
// WA yang sama dengan produksi, jadi cukup produksi yang mengirim).
func alertsOff() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv("SERVER_MONITOR_ALERTS")), "off")
}

// ---- query untuk panel -----------------------------------------------------

func (st *Store) Latest(ctx context.Context) (*Sample, error) {
	var s Sample
	err := st.db.GetContext(ctx, &s, `SELECT bucket, sampled_at, cpu_count, cpu_pct, load1, load5, mem_total_mb,
		mem_available_mb, swap_used_mb, disk_total_gb, disk_used_pct FROM server_metrics ORDER BY bucket DESC LIMIT 1`)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &s, err
}

// Series mengembalikan sampel dalam rentang, diratakan ke langkah step
// (rata-rata, kecuali RAM tersedia = minimum supaya titik terburuk terlihat).
func (st *Store) Series(ctx context.Context, since time.Duration, step time.Duration) ([]Sample, error) {
	rows := []Sample{}
	err := st.db.SelectContext(ctx, &rows, `
		SELECT to_timestamp(floor(extract(epoch FROM bucket) / $2) * $2) AS bucket,
			MAX(sampled_at) AS sampled_at,
			MAX(cpu_count) AS cpu_count,
			ROUND(AVG(cpu_pct), 1) AS cpu_pct,
			ROUND(AVG(load1), 2) AS load1,
			ROUND(MAX(load5), 2) AS load5,
			MAX(mem_total_mb) AS mem_total_mb,
			MIN(mem_available_mb) AS mem_available_mb,
			MAX(swap_used_mb) AS swap_used_mb,
			MAX(disk_total_gb) AS disk_total_gb,
			ROUND(MAX(disk_used_pct), 1) AS disk_used_pct
		FROM server_metrics
		WHERE bucket > NOW() - make_interval(secs => $1)
		GROUP BY 1 ORDER BY 1`, since.Seconds(), step.Seconds())
	return rows, err
}

func (st *Store) Alerts(ctx context.Context, limit int) ([]Alert, error) {
	rows := []Alert{}
	err := st.db.SelectContext(ctx, &rows, `SELECT id, metric, value, threshold, message, created_at
		FROM server_alerts ORDER BY created_at DESC LIMIT $1`, limit)
	return rows, err
}
