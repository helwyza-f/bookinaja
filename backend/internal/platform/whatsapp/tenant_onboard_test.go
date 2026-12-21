package whatsapp

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

type rtFunc func(*http.Request) (*http.Response, error)

func (f rtFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestFindBizAppPhone(t *testing.T) {
	cases := []struct{ name, body, want string }{
		{"satu nomor app", `{"data":[{"id":"1","is_on_biz_app":false},{"id":"2","is_on_biz_app":true}]}`, "2"},
		{"bukan nomor app", `{"data":[{"id":"1","is_on_biz_app":false}]}`, ""},
		{"kosong", `{"data":[]}`, ""},
		{"ambigu", `{"data":[{"id":"1","is_on_biz_app":true},{"id":"2","is_on_biz_app":true}]}`, ""},
	}
	old := httpClient.Transport
	defer func() { httpClient.Transport = old }()
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			httpClient.Transport = rtFunc(func(r *http.Request) (*http.Response, error) {
				if !strings.HasSuffix(r.URL.Path, "/WABA/phone_numbers") || r.Header.Get("Authorization") != "Bearer tok" {
					t.Errorf("request salah: %s", r.URL)
				}
				return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(c.body))}, nil
			})
			got, err := FindBizAppPhone(context.Background(), "WABA", "tok")
			if got != c.want || (err == nil) != (c.want != "") {
				t.Fatalf("got %q err %v", got, err)
			}
		})
	}
}
