// Package gplaces memanggil Google Places API (New) dari server untuk
// mencarikan profil Google Bisnis tenant. Key server: GOOGLE_PLACES_API_KEY
// (restrict ke Places API + IP server). Tanpa key, fitur dinonaktifkan.
package gplaces

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var ErrDisabled = errors.New("pencarian Google belum diaktifkan")

type Place struct {
	ID          string  `json:"place_id"`
	Name        string  `json:"name"`
	Address     string  `json:"address"`
	Rating      float64 `json:"rating"`
	RatingCount int     `json:"rating_count"`
	Lat         float64 `json:"lat"`
	Lng         float64 `json:"lng"`
	MapsURL     string  `json:"maps_url"`
	// DistanceM jarak dari titik pin tenant (0 bila pin tak ada).
	DistanceM int `json:"distance_m"`
}

func apiKey() string { return strings.TrimSpace(os.Getenv("GOOGLE_PLACES_API_KEY")) }

func Enabled() bool { return apiKey() != "" }

var httpClient = &http.Client{Timeout: 8 * time.Second}

// Search mencari tempat berdasarkan teks, condong ke sekitar (lat,lng) bila ada.
func Search(ctx context.Context, query string, lat, lng *float64) ([]Place, error) {
	key := apiKey()
	if key == "" {
		return nil, ErrDisabled
	}
	query = strings.TrimSpace(query)
	if query == "" {
		return []Place{}, nil
	}
	body := map[string]any{
		"textQuery":      query,
		"languageCode":   "id",
		"regionCode":     "ID",
		"maxResultCount": 5,
	}
	if lat != nil && lng != nil {
		body["locationBias"] = map[string]any{"circle": map[string]any{
			"center": map[string]any{"latitude": *lat, "longitude": *lng},
			"radius": 2000.0,
		}}
	}
	raw, _ := json.Marshal(body)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://places.googleapis.com/v1/places:searchText", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Goog-Api-Key", key)
	req.Header.Set("X-Goog-FieldMask", "places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.location,places.googleMapsUri")
	res, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("google places: status %d", res.StatusCode)
	}
	var out struct {
		Places []struct {
			ID          string `json:"id"`
			DisplayName struct {
				Text string `json:"text"`
			} `json:"displayName"`
			FormattedAddress string  `json:"formattedAddress"`
			Rating           float64 `json:"rating"`
			UserRatingCount  int     `json:"userRatingCount"`
			Location         struct {
				Latitude  float64 `json:"latitude"`
				Longitude float64 `json:"longitude"`
			} `json:"location"`
			GoogleMapsURI string `json:"googleMapsUri"`
		} `json:"places"`
	}
	if err := json.NewDecoder(res.Body).Decode(&out); err != nil {
		return nil, err
	}
	places := make([]Place, 0, len(out.Places))
	for _, p := range out.Places {
		pl := Place{
			ID: p.ID, Name: p.DisplayName.Text, Address: p.FormattedAddress,
			Rating: p.Rating, RatingCount: p.UserRatingCount,
			Lat: p.Location.Latitude, Lng: p.Location.Longitude, MapsURL: p.GoogleMapsURI,
		}
		if lat != nil && lng != nil {
			pl.DistanceM = int(haversine(*lat, *lng, pl.Lat, pl.Lng))
		}
		places = append(places, pl)
	}
	return places, nil
}

var (
	reNamed  = regexp.MustCompile(`/maps/place/([^/@?]+)`)
	reAt     = regexp.MustCompile(`@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)`)
	reDest   = regexp.MustCompile(`!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)`)
	reCoords = regexp.MustCompile(`^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$`)
)

// FromLink mengurai link Google Maps (termasuk maps.app.goo.gl) jadi kandidat.
// Link yang hanya berisi koordinat (bukan profil bisnis) → ErrNotBusiness.
var ErrNotBusiness = errors.New("link ini hanya titik lokasi, bukan profil bisnis Google")

func FromLink(ctx context.Context, link string) ([]Place, error) {
	link = strings.TrimSpace(link)
	u, err := url.Parse(link)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return nil, errors.New("link tidak valid")
	}
	host := strings.ToLower(u.Host)
	if !strings.Contains(host, "google.") && !strings.Contains(host, "goo.gl") && !strings.Contains(host, "g.page") {
		return nil, errors.New("tempel link dari Google Maps")
	}
	final := link
	if strings.Contains(host, "goo.gl") || strings.Contains(host, "g.page") {
		req, _ := http.NewRequestWithContext(ctx, http.MethodGet, link, nil)
		res, err := httpClient.Do(req)
		if err != nil {
			return nil, errors.New("link tidak bisa dibuka")
		}
		res.Body.Close()
		final = res.Request.URL.String()
	}
	decoded, _ := url.QueryUnescape(final)
	var lat, lng *float64
	if m := reDest.FindStringSubmatch(decoded); m != nil {
		lat, lng = pf(m[1]), pf(m[2])
	} else if m := reAt.FindStringSubmatch(decoded); m != nil {
		lat, lng = pf(m[1]), pf(m[2])
	}
	name := ""
	if m := reNamed.FindStringSubmatch(final); m != nil {
		name, _ = url.QueryUnescape(strings.ReplaceAll(m[1], "+", " "))
	}
	if name == "" {
		if fu, err := url.Parse(final); err == nil {
			name = fu.Query().Get("q")
		}
	}
	name = strings.TrimSpace(name)
	if name == "" || reCoords.MatchString(name) || strings.ContainsAny(name, "°\"") {
		return nil, ErrNotBusiness
	}
	return Search(ctx, name, lat, lng)
}

func pf(s string) *float64 {
	v, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return nil
	}
	return &v
}

func haversine(lat1, lng1, lat2, lng2 float64) float64 {
	const r = 6371000.0
	toRad := func(d float64) float64 { return d * math.Pi / 180 }
	dLat, dLng := toRad(lat2-lat1), toRad(lng2-lng1)
	a := math.Sin(dLat/2)*math.Sin(dLat/2) + math.Cos(toRad(lat1))*math.Cos(toRad(lat2))*math.Sin(dLng/2)*math.Sin(dLng/2)
	return 2 * r * math.Atan2(math.Sqrt(a), math.Sqrt(1-a))
}
