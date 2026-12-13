package reservation

import (
	"strings"
	"time"
)

// addBookingUnits menghitung waktu selesai booking: start + n unit paket.
//
// Paket bulanan & tahunan memakai BULAN/TAHUN KALENDER di zona tenant
// (13 Des + 1 bulan = 13 Jan, bukan +30 hari). Tanggal yang tidak ada di
// bulan tujuan dijepit ke hari terakhir bulan itu (31 Jan + 1 bulan = 28/29
// Feb, bukan 3 Mar). Satuan lain tetap start + n × unitMinutes.
func addBookingUnits(start time.Time, n, unitMinutes int, priceUnit string, loc *time.Location) time.Time {
	switch strings.ToLower(strings.TrimSpace(priceUnit)) {
	case "month":
		return addCalendarMonths(start, n, loc)
	case "year":
		return addCalendarMonths(start, n*12, loc)
	default:
		return start.Add(time.Duration(n*unitMinutes) * time.Minute)
	}
}

func addCalendarMonths(start time.Time, months int, loc *time.Location) time.Time {
	if loc == nil {
		loc = time.UTC
	}
	local := start.In(loc)
	y, m, d := local.Date()
	// Hari pertama bulan tujuan, lalu jepit hari ke panjang bulan itu.
	first := time.Date(y, m+time.Month(months), 1, 0, 0, 0, 0, loc)
	lastDay := first.AddDate(0, 1, -1).Day()
	if d > lastDay {
		d = lastDay
	}
	return time.Date(first.Year(), first.Month(), d,
		local.Hour(), local.Minute(), local.Second(), local.Nanosecond(), loc).In(start.Location())
}

// priceUnitWord: kata satuan untuk teks timeline ("2 bulan"). Paritas web unitWord.
func priceUnitWord(priceUnit string) string {
	switch strings.ToLower(strings.TrimSpace(priceUnit)) {
	case "hour":
		return "jam"
	case "day":
		return "hari"
	case "week":
		return "minggu"
	case "month":
		return "bulan"
	case "year":
		return "tahun"
	default:
		return "sesi"
	}
}
