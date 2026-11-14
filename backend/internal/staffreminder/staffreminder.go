// Package staffreminder: pengaturan pengingat sesi untuk staff/admin tenant
// (push ke HP staff N menit sebelum sesi booking mulai).
package staffreminder

import (
	"encoding/json"
	"sort"
)

// AllowedOffsets = pilihan menit sebelum sesi mulai (15m, 30m, 1j, 2j, 1 hari).
var AllowedOffsets = []int{15, 30, 60, 120, 1440}

type Settings struct {
	Enabled bool  `json:"enabled"`
	Offsets []int `json:"offsets"`
}

func Default() Settings { return Settings{Enabled: false, Offsets: []int{60}} }

// Normalize membuang offset yang tak dikenal/duplikat & mengurutkan menurun.
func Normalize(s Settings) Settings {
	allowed := map[int]bool{}
	for _, o := range AllowedOffsets {
		allowed[o] = true
	}
	seen := map[int]bool{}
	out := []int{}
	for _, o := range s.Offsets {
		if allowed[o] && !seen[o] {
			seen[o] = true
			out = append(out, o)
		}
	}
	sort.Sort(sort.Reverse(sort.IntSlice(out)))
	if len(out) == 0 {
		// Aktif tanpa offset tak bermakna → matikan.
		s.Enabled = false
	}
	s.Offsets = out
	return s
}

func Parse(raw []byte) Settings {
	s := Default()
	if len(raw) == 0 || json.Unmarshal(raw, &s) != nil {
		return Default()
	}
	return Normalize(s)
}
