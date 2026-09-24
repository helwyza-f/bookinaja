package pricing

import (
	"encoding/json"
	"testing"
)

// Regression: kolom jsonb NULL harus bisa di-scan (json.RawMessage tak bisa →
// bikin GetByID/List 500. JSONB harus menangani nil).
func TestJSONB_ScanNull(t *testing.T) {
	var j JSONB
	if err := j.Scan(nil); err != nil {
		t.Fatalf("scan nil error: %v", err)
	}
	if j != nil {
		t.Fatalf("nil jsonb harus nil, dapat %v", j)
	}
}

func TestJSONB_ScanBytesAndValue(t *testing.T) {
	var j JSONB
	if err := j.Scan([]byte(`[{"name":"x","delta":-1}]`)); err != nil {
		t.Fatalf("scan bytes error: %v", err)
	}
	v, err := j.Value()
	if err != nil {
		t.Fatalf("value error: %v", err)
	}
	if b, ok := v.([]byte); !ok || string(b) != `[{"name":"x","delta":-1}]` {
		t.Fatalf("value = %v", v)
	}
}

func TestJSONB_EmptyValueIsNull(t *testing.T) {
	var j JSONB
	v, err := j.Value()
	if err != nil || v != nil {
		t.Fatalf("empty JSONB harus NULL, dapat %v err %v", v, err)
	}
}

func TestJSONB_MarshalRaw(t *testing.T) {
	j := JSONB(`[{"name":"Happy Hour"}]`)
	out, err := json.Marshal(map[string]any{"snap": j})
	if err != nil {
		t.Fatalf("marshal error: %v", err)
	}
	if string(out) != `{"snap":[{"name":"Happy Hour"}]}` {
		t.Fatalf("marshal = %s (harus JSON mentah, bukan base64)", out)
	}
}
