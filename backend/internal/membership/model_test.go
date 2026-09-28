package membership

import (
	"encoding/json"
	"testing"
)

// JSONRaw harus: (a) scan NULL dari DB tanpa error, (b) scan []byte jsonb,
// (c) marshal sebagai JSON objek apa adanya (bukan base64), (d) unmarshal objek
// dari request. Ini regresi bug "unsupported Scan ... into *json.RawMessage" &
// "reward_value bukan base64".
func TestJSONRawScanAndMarshal(t *testing.T) {
	// (a) NULL → nil, tanpa error.
	var j JSONRaw
	if err := j.Scan(nil); err != nil {
		t.Fatalf("scan nil: %v", err)
	}
	if j != nil {
		t.Fatalf("scan nil harus nil, dapat %q", j)
	}

	// (b) []byte jsonb.
	if err := j.Scan([]byte(`{"amount":25000}`)); err != nil {
		t.Fatalf("scan bytes: %v", err)
	}

	// (c) marshal objek apa adanya di dalam struct.
	out, err := json.Marshal(struct {
		V JSONRaw `json:"reward_value"`
	}{V: j})
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	if string(out) != `{"reward_value":{"amount":25000}}` {
		t.Fatalf("marshal salah: %s", out)
	}

	// (d) unmarshal objek dari request.
	var req struct {
		V JSONRaw `json:"reward_value"`
	}
	if err := json.Unmarshal([]byte(`{"reward_value":{"amount":5000}}`), &req); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if got := rewardValueAmount(req.V); got != 5000 {
		t.Fatalf("rewardValueAmount = %d, mau 5000", got)
	}

	// Empty → amount 0 (guarded di PrepareRewardForOrder).
	if got := rewardValueAmount(nil); got != 0 {
		t.Fatalf("rewardValueAmount(nil) = %d, mau 0", got)
	}
}
