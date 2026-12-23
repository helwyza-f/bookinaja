package resource

import "encoding/json"

// mergeItemMetadata menimpa hanya kunci yang dikirim klien. Klien lama (app yang
// belum mengenal kunci baru seperti "group") mengirim metadata tanpa kunci itu;
// tanpa penggabungan, menyimpan dari sana akan menghapusnya diam-diam.
func mergeItemMetadata(existing, incoming *json.RawMessage) *json.RawMessage {
	if incoming == nil {
		return existing
	}
	if existing == nil {
		return incoming
	}
	var base, patch map[string]json.RawMessage
	if json.Unmarshal(*existing, &base) != nil || base == nil {
		return incoming
	}
	if json.Unmarshal(*incoming, &patch) != nil {
		return incoming
	}
	for key, value := range patch {
		base[key] = value
	}
	out, err := json.Marshal(base)
	if err != nil {
		return incoming
	}
	merged := json.RawMessage(out)
	return &merged
}
