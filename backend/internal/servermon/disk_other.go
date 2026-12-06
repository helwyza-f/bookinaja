//go:build !linux

package servermon

// diskUsage tak didukung di luar Linux (dev lokal Windows/macOS).
func diskUsage(string) (float64, float64) { return 0, 0 }
