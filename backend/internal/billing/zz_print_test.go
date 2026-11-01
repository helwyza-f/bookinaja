package billing

import (
	"os"
	"testing"
)

func TestPrintBase(t *testing.T) {
	r := &Repository{}
	os.WriteFile(os.Getenv("OUT_SQL"), []byte(r.revenueReportBaseSQL()), 0644)
}
