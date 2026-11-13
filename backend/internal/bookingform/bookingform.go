// Package bookingform: pertanyaan booking kustom per tenant & validasi
// jawabannya. Generik (bukan khusus studio foto): owner menulis label, tipe,
// dan pilihan sendiri.
package bookingform

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
)

const (
	TypeSingle = "single" // pilih satu
	TypeMulti  = "multi"  // pilih beberapa
	TypeText   = "text"   // isian singkat

	MaxQuestions = 5
	MaxOptions   = 20
	maxLabel     = 80
	maxAnswer    = 200
)

type Question struct {
	ID         string   `json:"id"`
	Label      string   `json:"label"`
	Type       string   `json:"type"`
	Options    []string `json:"options"`
	AllowOther bool     `json:"allow_other"` // "Lain-lain (isi sendiri)"
	Required   bool     `json:"required"`
	// ResourceIDs kosong = berlaku utk semua resource; terisi = hanya itu.
	ResourceIDs []string `json:"resource_ids"`
}

// ForResource menyaring pertanyaan yang berlaku utk resource tertentu.
func ForResource(qs []Question, resourceID string) []Question {
	out := make([]Question, 0, len(qs))
	for _, q := range qs {
		if len(q.ResourceIDs) == 0 {
			out = append(out, q)
			continue
		}
		for _, id := range q.ResourceIDs {
			if strings.EqualFold(id, resourceID) {
				out = append(out, q)
				break
			}
		}
	}
	return out
}

// AnswerInput dari klien. Values = opsi terpilih; Other = isian "lain-lain"
// (atau jawaban utk tipe text).
type AnswerInput struct {
	QuestionID string   `json:"question_id"`
	Values     []string `json:"values"`
	Other      string   `json:"other"`
}

// Answer = snapshot tersimpan di booking.
type Answer struct {
	QuestionID string   `json:"question_id"`
	Label      string   `json:"label"`
	Values     []string `json:"values,omitempty"`
	Other      string   `json:"other,omitempty"`
	Answer     string   `json:"answer"` // teks siap tampil
}

func clip(s string, n int) string {
	s = strings.TrimSpace(s)
	if len([]rune(s)) > n {
		return string([]rune(s)[:n])
	}
	return s
}

// Normalize membersihkan & memvalidasi daftar pertanyaan dari owner.
func Normalize(in []Question) ([]Question, error) {
	if len(in) > MaxQuestions {
		return nil, fmt.Errorf("maksimal %d pertanyaan", MaxQuestions)
	}
	out := make([]Question, 0, len(in))
	for _, q := range in {
		q.Label = clip(q.Label, maxLabel)
		if q.Label == "" {
			return nil, errors.New("label pertanyaan wajib diisi")
		}
		if q.ID == "" {
			q.ID = uuid.NewString()[:8]
		}
		switch q.Type {
		case TypeSingle, TypeMulti, TypeText:
		default:
			q.Type = TypeSingle
		}
		opts := make([]string, 0, len(q.Options))
		seen := map[string]bool{}
		for _, o := range q.Options {
			o = clip(o, maxLabel)
			k := strings.ToLower(o)
			if o == "" || seen[k] {
				continue
			}
			seen[k] = true
			opts = append(opts, o)
		}
		if len(opts) > MaxOptions {
			return nil, fmt.Errorf("maksimal %d pilihan per pertanyaan", MaxOptions)
		}
		if q.Type == TypeText {
			opts, q.AllowOther = nil, false
		} else if len(opts) == 0 && !q.AllowOther {
			return nil, fmt.Errorf("pertanyaan \"%s\" butuh minimal 1 pilihan", q.Label)
		}
		q.Options = opts
		ids := []string{}
		seenID := map[string]bool{}
		for _, id := range q.ResourceIDs {
			if _, err := uuid.Parse(strings.TrimSpace(id)); err == nil && !seenID[strings.ToLower(id)] {
				seenID[strings.ToLower(id)] = true
				ids = append(ids, strings.TrimSpace(id))
			}
		}
		q.ResourceIDs = ids
		out = append(out, q)
	}
	return out, nil
}

func Parse(raw []byte) []Question {
	var qs []Question
	if len(raw) == 0 || json.Unmarshal(raw, &qs) != nil {
		return nil
	}
	return qs
}

// Resolve memvalidasi jawaban terhadap pertanyaan tenant & menghasilkan
// snapshot. enforce=false (klien lama tanpa field form_answers) → wajib tak
// ditegakkan, jawaban yang ada tetap disimpan.
func Resolve(questions []Question, inputs []AnswerInput, enforce bool) ([]Answer, error) {
	byID := map[string]AnswerInput{}
	for _, in := range inputs {
		byID[in.QuestionID] = in
	}
	out := []Answer{}
	for _, q := range questions {
		in := byID[q.ID]
		other := clip(in.Other, maxAnswer)
		values := []string{}
		if q.Type != TypeText {
			allowed := map[string]bool{}
			for _, o := range q.Options {
				allowed[o] = true
			}
			for _, v := range in.Values {
				if allowed[v] {
					values = append(values, v)
				}
			}
			if q.Type == TypeSingle && len(values) > 1 {
				values = values[:1]
			}
			if !q.AllowOther {
				other = ""
			}
			if q.Type == TypeSingle && len(values) == 1 {
				other = "" // pilih opsi ATAU lain-lain
			}
		}
		parts := append([]string{}, values...)
		if other != "" {
			parts = append(parts, other)
		}
		if len(parts) == 0 {
			if q.Required && enforce {
				return nil, fmt.Errorf("MOHON ISI: %s", strings.ToUpper(q.Label))
			}
			continue
		}
		out = append(out, Answer{
			QuestionID: q.ID,
			Label:      q.Label,
			Values:     values,
			Other:      other,
			Answer:     strings.Join(parts, ", "),
		})
	}
	return out, nil
}
