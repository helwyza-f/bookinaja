package resource

import (
	"encoding/json"
	"testing"
)

func TestMergeItemMetadata(t *testing.T) {
	raw := func(s string) *json.RawMessage {
		m := json.RawMessage(s)
		return &m
	}
	cases := []struct {
		name               string
		existing, incoming *json.RawMessage
		want               string
	}{
		{"klien lama tidak menghapus group", raw(`{"group":"Couple","time_lock":{"enabled":true}}`), raw(`{"time_lock":{"enabled":false}}`), `{"group":"Couple","time_lock":{"enabled":false}}`},
		{"group dikosongkan ikut tersimpan", raw(`{"group":"Couple"}`), raw(`{"group":""}`), `{"group":""}`},
		{"tanpa metadata masuk tetap yang lama", raw(`{"group":"Couple"}`), nil, `{"group":"Couple"}`},
		{"belum punya metadata", nil, raw(`{"group":"Kids"}`), `{"group":"Kids"}`},
		{"metadata lama null", raw(`null`), raw(`{"group":"Kids"}`), `{"group":"Kids"}`},
		{"objek kosong tidak menghapus", raw(`{"group":"Kids"}`), raw(`{}`), `{"group":"Kids"}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := mergeItemMetadata(tc.existing, tc.incoming)
			if got == nil || string(*got) != tc.want {
				t.Fatalf("got %v, want %s", got, tc.want)
			}
		})
	}
}
