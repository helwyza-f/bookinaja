//go:build linux

package servermon

import "syscall"

// diskUsage = total (GB) & persen terpakai filesystem tempat path berada.
// Di kontainer, "/" (overlay) melaporkan disk host yang mendasarinya.
func diskUsage(path string) (totalGB, usedPct float64) {
	var st syscall.Statfs_t
	if err := syscall.Statfs(path, &st); err != nil {
		return 0, 0
	}
	total := float64(st.Blocks) * float64(st.Bsize)
	free := float64(st.Bavail) * float64(st.Bsize)
	if total <= 0 {
		return 0, 0
	}
	return total / (1 << 30), (total - free) / total * 100
}
