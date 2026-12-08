package tenant

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/helwiza/backend/internal/platform/paymethods"
	"github.com/helwiza/backend/internal/referral"
	"log"
	"net/url"
	"os"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/auth"
	"github.com/helwiza/backend/internal/fnb"
	"github.com/helwiza/backend/internal/opsnotify"
	"github.com/helwiza/backend/internal/platform/access"
	platformenv "github.com/helwiza/backend/internal/platform/env"
	"github.com/helwiza/backend/internal/platform/mailer"
	platformrealtime "github.com/helwiza/backend/internal/platform/realtime"
	"github.com/helwiza/backend/internal/platformadmin"
	"github.com/helwiza/backend/internal/resource"
	"github.com/lib/pq"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/bcrypt"
	"google.golang.org/api/idtoken"
)

const defaultTenantTimezone = "Asia/Jakarta"
const ownerEmailActionTTL = 30 * time.Minute

const (
	tenantBootstrapBlank   = "blank"
	tenantBootstrapStarter = "starter"
	tenantBootstrapFull    = "full_template"
	ownerEmailActionVerify = "owner-verify-email"
	ownerEmailActionReset  = "owner-reset-password"
)

type tenantTemplateCatalog struct {
	Resources  []tenantTemplateResource `json:"resources"`
	MainItems  []tenantTemplateItem     `json:"main_items"`
	UnitAddons []tenantTemplateItem     `json:"unit_addons"`
	FnbCatalog []tenantTemplateFnbItem  `json:"fnb_catalog"`
}

type tenantTemplateResource struct {
	Name        string `json:"name"`
	Category    string `json:"category"`
	Description string `json:"description"`
	ImageURL    string `json:"image_url"`
}

type tenantTemplateItem struct {
	Name         string  `json:"name"`
	Price        float64 `json:"price"`
	PriceUnit    string  `json:"price_unit"`
	UnitDuration int     `json:"unit_duration"`
	IsDefault    bool    `json:"is_default"`
}

type tenantTemplateFnbItem struct {
	Name     string  `json:"name"`
	Price    float64 `json:"price"`
	Category string  `json:"category"`
	ImageURL string  `json:"image_url"`
}

type Service struct {
	repo        *Repository
	authService *auth.Service
	redis       *redis.Client
	mailer      mailer.Provider
	emailAudit  *platformadmin.Repository
	realtime    interface {
		Publish(string, platformrealtime.Event) error
	}
}

type serviceOption func(*Service)

type tenantGoogleIdentity struct {
	Subject       string
	Email         *string
	Name          string
	AvatarURL     *string
	EmailVerified bool
}

func WithRedisClient(rdb *redis.Client) serviceOption {
	return func(s *Service) {
		s.redis = rdb
	}
}

func WithMailer(provider mailer.Provider) serviceOption {
	return func(s *Service) {
		s.mailer = provider
	}
}

func WithEmailAudit(logger *platformadmin.Repository) serviceOption {
	return func(s *Service) {
		s.emailAudit = logger
	}
}

func WithRealtime(b interface {
	Publish(string, platformrealtime.Event) error
}) serviceOption {
	return func(s *Service) { s.realtime = b }
}

func NewService(r *Repository, authService *auth.Service, opts ...serviceOption) *Service {
	svc := &Service{
		repo:        r,
		authService: authService,
	}
	for _, opt := range opts {
		if opt != nil {
			opt(svc)
		}
	}
	return svc
}

func normalizeTenantTimezone(value string) (string, error) {
	timezone := strings.TrimSpace(value)
	if timezone == "" {
		timezone = defaultTenantTimezone
	}
	if _, err := time.LoadLocation(timezone); err != nil {
		return "", fmt.Errorf("timezone tenant tidak valid")
	}
	return timezone, nil
}

func normalizeTenantBootstrapMode(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case tenantBootstrapBlank:
		return tenantBootstrapBlank
	case tenantBootstrapFull, "full", "template":
		return tenantBootstrapFull
	default:
		return tenantBootstrapStarter
	}
}

// GetPublicProfile Baru: Jalur cepat buat ambil tema & identitas (Granular)
func (s *Service) GetPublicProfile(ctx context.Context, slug string) (*PublicTenantProfile, error) {
	profile, err := s.repo.GetPublicProfileBySlug(ctx, slug)
	if err != nil || profile == nil {
		return profile, err
	}
	s.applyBuilderDefaultsToPublicProfile(profile)
	return profile, nil
}

// GetPublicLandingData mengambil full data (Profile + Resources)
func (s *Service) GetPublicLandingData(ctx context.Context, slug string) (map[string]interface{}, error) {
	data, err := s.repo.GetPublicLandingData(ctx, slug)
	if err != nil {
		return nil, err
	}
	if tenant, ok := data["profile"].(*Tenant); ok && tenant != nil {
		s.applyBuilderDefaults(tenant)
		// Segmen Discover: paparkan app_mode & fnb_published di top-level agar
		// profil universal (sisi customer) tahu mode bisnis → CTA yang tepat
		// (booking / pesan makan / keduanya). Diturunkan, bukan kategori.
		data["app_mode"] = NormalizeAppMode(AppModeFromBookingFormConfig(tenant.BookingFormConfig))
		data["fnb_published"] = tenant.FnbPublished
		data["menu_public"] = tenant.MenuPublic
	}
	return data, nil
}

func (s *Service) GetPageBuilder(ctx context.Context, id uuid.UUID) (*PageBuilderState, error) {
	tenant, err := s.repo.GetByID(ctx, id)
	if err != nil || tenant == nil {
		return nil, errors.New("tenant tidak ditemukan")
	}
	s.applyBuilderDefaults(tenant)
	return &PageBuilderState{
		Profile:       tenant,
		Page:          s.decodeLandingPageConfig(tenant),
		Theme:         s.decodeLandingThemeConfig(tenant),
		BookingForm:   s.decodeBookingFormConfig(tenant),
		PreviewURL:    fmt.Sprintf("https://%s.bookinaja.com?preview=1", tenant.Slug),
		PreviewMobile: true,
	}, nil
}

func (s *Service) UpdatePageBuilder(ctx context.Context, actorUserID, id uuid.UUID, page LandingPageConfig, theme LandingThemeConfig, form BookingFormConfig) (*PageBuilderState, error) {
	tenant, err := s.repo.GetByID(ctx, id)
	if err != nil || tenant == nil {
		return nil, errors.New("tenant tidak ditemukan")
	}

	page = NormalizeLandingPageConfig(page, AppModeFromBookingFormConfig(tenant.BookingFormConfig))
	theme = NormalizeLandingThemeConfig(theme, tenant.PrimaryColor)
	form = NormalizeBookingFormConfig(form)

	pageJSON, _ := json.Marshal(page)
	themeJSON, _ := json.Marshal(theme)
	formJSON, _ := json.Marshal(form)
	tenant.LandingPageConfig = JSONB(pageJSON)
	tenant.LandingThemeConfig = JSONB(themeJSON)
	tenant.BookingFormConfig = MergeBookingFormConfigJSON(tenant.BookingFormConfig, JSONB(formJSON))

	if err := s.repo.Update(ctx, *tenant); err != nil {
		return nil, err
	}

	metadata, _ := json.Marshal(map[string]any{
		"sections":      len(page.Sections),
		"theme_preset":  theme.Preset,
		"primary_color": theme.PrimaryColor,
	})
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     id,
		ActorUserID:  &actorUserID,
		Action:       "update_page_builder",
		ResourceType: "tenant",
		ResourceID:   &id,
		Metadata:     metadata,
		CreatedAt:    time.Now().UTC(),
	})

	return &PageBuilderState{
		Profile:       tenant,
		Page:          page,
		Theme:         theme,
		BookingForm:   form,
		PreviewURL:    fmt.Sprintf("https://%s.bookinaja.com?preview=1", tenant.Slug),
		PreviewMobile: true,
	}, nil
}

func (s *Service) applyBuilderDefaults(tenant *Tenant) {
	if tenant == nil {
		return
	}
	if len(tenant.LandingPageConfig) == 0 || string(tenant.LandingPageConfig) == "{}" {
		mode := AppModeFromBookingFormConfig(tenant.BookingFormConfig)
		if payload, err := json.Marshal(DefaultLandingPageConfigForMode(mode)); err == nil {
			tenant.LandingPageConfig = JSONB(payload)
		}
	}
	if len(tenant.LandingThemeConfig) == 0 || string(tenant.LandingThemeConfig) == "{}" {
		if payload, err := json.Marshal(DefaultLandingThemeConfig(tenant.PrimaryColor)); err == nil {
			tenant.LandingThemeConfig = JSONB(payload)
		}
	}
	tenant.BookingFormConfig = MergeBookingFormConfigJSON(tenant.BookingFormConfig, nil)
}

func (s *Service) applyBuilderDefaultsToPublicProfile(profile *PublicTenantProfile) {
	if profile == nil {
		return
	}
	if len(profile.LandingPageConfig) == 0 || string(profile.LandingPageConfig) == "{}" {
		mode := AppModeFromBookingFormConfig(profile.BookingFormConfig)
		if payload, err := json.Marshal(DefaultLandingPageConfigForMode(mode)); err == nil {
			profile.LandingPageConfig = JSONB(payload)
		}
	}
	if len(profile.LandingThemeConfig) == 0 || string(profile.LandingThemeConfig) == "{}" {
		if payload, err := json.Marshal(DefaultLandingThemeConfig(profile.PrimaryColor)); err == nil {
			profile.LandingThemeConfig = JSONB(payload)
		}
	}
	profile.BookingFormConfig = MergeBookingFormConfigJSON(profile.BookingFormConfig, nil)
}

func (s *Service) decodeLandingPageConfig(tenant *Tenant) LandingPageConfig {
	appMode := AppModeBookingPos
	if tenant != nil {
		appMode = AppModeFromBookingFormConfig(tenant.BookingFormConfig)
	}
	config := DefaultLandingPageConfigForMode(appMode)
	if tenant == nil || len(tenant.LandingPageConfig) == 0 {
		return config
	}
	_ = json.Unmarshal(tenant.LandingPageConfig, &config)
	return NormalizeLandingPageConfig(config, appMode)
}

func (s *Service) decodeLandingThemeConfig(tenant *Tenant) LandingThemeConfig {
	config := DefaultLandingThemeConfig("")
	if tenant != nil {
		config = DefaultLandingThemeConfig(tenant.PrimaryColor)
	}
	if tenant == nil || len(tenant.LandingThemeConfig) == 0 {
		return config
	}
	_ = json.Unmarshal(tenant.LandingThemeConfig, &config)
	if tenant != nil {
		return NormalizeLandingThemeConfig(config, tenant.PrimaryColor)
	}
	return NormalizeLandingThemeConfig(config, "")
}

func (s *Service) decodeBookingFormConfig(tenant *Tenant) BookingFormConfig {
	config := DefaultBookingFormConfig()
	if tenant == nil || len(tenant.BookingFormConfig) == 0 {
		return config
	}
	_ = json.Unmarshal(tenant.BookingFormConfig, &config)
	return NormalizeBookingFormConfig(config)
}

func (s *Service) ListPublicTenants(ctx context.Context) ([]TenantDirectoryItem, error) {
	items, err := s.repo.ListPublicTenants(ctx)
	if err != nil {
		return nil, err
	}
	return s.decorateDiscoveryItems(items), nil
}

func (s *Service) GetPublicDiscoverFeed(ctx context.Context) (*PublicDiscoverFeedResponse, error) {
	if s.repo != nil {
		if cached, ok := s.repo.GetCachedPublicDiscoverFeed(ctx); ok {
			return cached, nil
		}
	}

	items, err := s.ListPublicTenants(ctx)
	if err != nil {
		return nil, err
	}
	posts, postMetrics, err := s.loadActiveDiscoveryPosts(ctx)
	if err != nil {
		return nil, err
	}
	feedItems := s.buildUnifiedDiscoveryFeedItems(items, posts, postMetrics, nil)
	feed := s.buildPublicDiscoverFeed(feedItems, false)
	if s.repo != nil {
		s.repo.CachePublicDiscoverFeed(ctx, feed, 3*time.Minute)
	}
	return feed, nil
}

func (s *Service) GetCustomerDiscoverFeed(ctx context.Context, customerID uuid.UUID) (*PublicDiscoverFeedResponse, error) {
	items, err := s.ListPublicTenants(ctx)
	if err != nil {
		return nil, err
	}

	signals, err := s.repo.GetCustomerDiscoverySignals(ctx, customerID)
	if err != nil {
		return nil, err
	}

	posts, postMetrics, err := s.loadActiveDiscoveryPosts(ctx)
	if err != nil {
		return nil, err
	}

	personalized := s.personalizeDiscoveryItems(items, signals)
	feedItems := s.buildUnifiedDiscoveryFeedItems(personalized, posts, postMetrics, signals)
	return s.buildCustomerDiscoverFeed(feedItems, signals), nil
}

func (s *Service) GetOwnerDiscoverFeed(ctx context.Context, tenantID uuid.UUID) (*PublicDiscoverFeedResponse, error) {
	items, err := s.ListPublicTenants(ctx)
	if err != nil {
		return nil, err
	}
	posts, postMetrics, err := s.loadActiveDiscoveryPosts(ctx)
	if err != nil {
		return nil, err
	}
	feedItems := s.buildUnifiedDiscoveryFeedItems(items, posts, postMetrics, nil)
	feed := s.buildPublicDiscoverFeed(feedItems, false)
	if feed == nil {
		return nil, nil
	}
	feed.Hero.Eyebrow = "Feed Bookinaja"
	feed.Hero.Title = "Lihat apa yang sedang tampil di Feed Bookinaja."
	feed.Hero.Description = "Gunakan tampilan ini untuk membaca kualitas visual, ritme promosi, dan posisi bisnis lain di feed yang sama dengan customer."

	if tenantID != uuid.Nil {
		for i, item := range feed.Featured {
			if item.TenantID == tenantID {
				feed.Featured[i].FeedReason = "Ini bisnis kamu di feed publik saat ini"
				break
			}
		}
	}

	return feed, nil
}

func (s *Service) GetPublicDiscoveryPostDetail(ctx context.Context, postID uuid.UUID) (*PublicDiscoveryPostDetailResponse, error) {
	if !s.discoveryPostsEnabled(ctx) {
		return nil, nil
	}

	post, err := s.repo.GetActiveDiscoveryPostByID(ctx, postID)
	if err != nil {
		return nil, err
	}
	if post == nil {
		return nil, nil
	}

	tenants, err := s.ListPublicTenants(ctx)
	if err != nil {
		return nil, err
	}
	var tenantItem *TenantDirectoryItem
	for i := range tenants {
		if tenants[i].ID == post.TenantID {
			tenantItem = &tenants[i]
			break
		}
	}
	if tenantItem == nil {
		return nil, nil
	}

	postMetrics, err := s.repo.GetDiscoveryPostMetrics(ctx, []uuid.UUID{post.ID})
	if err != nil {
		return nil, err
	}

	item := discoveryPostFeedItem(*tenantItem, *post)
	if metric, ok := postMetrics[post.ID]; ok {
		item.PostImpressions7d = metric.Impressions7d
		item.PostClicks7d = metric.Clicks7d
		item.PostCTR7d = metric.CTR7d
		item.PostDetailViews7d = metric.DetailViews7d
		item.PostTenantOpens7d = metric.TenantOpens7d
		item.PostRelatedClicks7d = metric.RelatedClicks7d
		item.PostRelatedTenantOpens7d = metric.RelatedTenantOpens7d
		item.PostBookingStarts7d = metric.BookingStarts7d
		item.PostLastInteractionAt = metric.LastInteractionAt
	}
	item.FeedScore = (discoveryRank(*tenantItem) / 2) + discoveryPostScore(*post, *tenantItem) + discoveryPostPerformanceScore(item)

	posts, relatedPostMetrics, err := s.loadActiveDiscoveryPosts(ctx)
	if err != nil {
		return nil, err
	}
	feedItems := s.buildUnifiedDiscoveryFeedItems(tenants, posts, relatedPostMetrics, nil)
	related := make([]DiscoveryFeedItem, 0, 4)
	for _, candidate := range feedItems {
		if candidate.ID == item.ID {
			continue
		}
		if candidate.TenantID == item.TenantID || candidate.BusinessCategory == item.BusinessCategory {
			related = append(related, candidate)
		}
		if len(related) >= 4 {
			break
		}
	}

	return &PublicDiscoveryPostDetailResponse{
		Item:    item,
		Tenant:  *tenantItem,
		Related: related,
	}, nil
}

func (s *Service) GetGrowthSettings(ctx context.Context) map[string]any {
	return map[string]any{
		"enable_discovery_posts": s.discoveryPostsEnabled(ctx),
	}
}

func (s *Service) discoveryPostsEnabled(ctx context.Context) bool {
	if s.repo != nil {
		enabled, found, err := s.repo.GetPlatformBooleanSetting(ctx, "discovery_feed", "enable_discovery_posts")
		if err == nil && found {
			return enabled
		}
	}

	value := strings.TrimSpace(strings.ToLower(os.Getenv("BOOKINAJA_ENABLE_DISCOVERY_POSTS")))
	return value == "1" || value == "true" || value == "yes" || value == "on"
}

func (s *Service) loadActiveDiscoveryPosts(ctx context.Context) ([]TenantPost, map[uuid.UUID]TenantPostMetric, error) {
	if !s.discoveryPostsEnabled(ctx) {
		return nil, map[uuid.UUID]TenantPostMetric{}, nil
	}

	posts, err := s.repo.ListActiveDiscoveryPosts(ctx)
	if err != nil {
		return nil, nil, err
	}
	postIDs := make([]uuid.UUID, 0, len(posts))
	for _, post := range posts {
		postIDs = append(postIDs, post.ID)
	}
	postMetrics, err := s.repo.GetDiscoveryPostMetrics(ctx, postIDs)
	if err != nil {
		return nil, nil, err
	}
	return posts, postMetrics, nil
}

func (s *Service) ListTenantPosts(ctx context.Context, tenantID uuid.UUID) ([]TenantPost, error) {
	posts, err := s.repo.ListTenantPosts(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	postIDs := make([]uuid.UUID, 0, len(posts))
	for _, post := range posts {
		postIDs = append(postIDs, post.ID)
	}
	postMetrics, err := s.repo.GetDiscoveryPostMetrics(ctx, postIDs)
	if err != nil {
		return nil, err
	}
	for i := range posts {
		metadata := parseTenantPostMediaMetadata(posts[i].Metadata)
		normalized, _ := normalizeTenantPostMetadata(
			posts[i].Metadata,
			posts[i].Type,
			posts[i].CoverMediaURL,
			posts[i].ThumbnailURL,
		)
		posts[i].Metadata = normalized
		if metric, ok := postMetrics[posts[i].ID]; ok {
			posts[i].Impressions7d = metric.Impressions7d
			posts[i].Clicks7d = metric.Clicks7d
			posts[i].CTR7d = metric.CTR7d
			posts[i].DetailViews7d = metric.DetailViews7d
			posts[i].TenantOpens7d = metric.TenantOpens7d
			posts[i].RelatedClicks7d = metric.RelatedClicks7d
			posts[i].RelatedTenantOpens7d = metric.RelatedTenantOpens7d
			posts[i].BookingStarts7d = metric.BookingStarts7d
			posts[i].LastInteractionAt = metric.LastInteractionAt
		}
		if len(posts[i].Metadata) == 0 {
			posts[i].Metadata, _ = json.Marshal(metadata)
		}
	}
	return posts, nil
}

func (s *Service) CreateTenantPost(ctx context.Context, actorUserID, tenantID uuid.UUID, req TenantPostUpsertReq) (*TenantPost, error) {
	post, err := normalizeTenantPostReq(req)
	if err != nil {
		return nil, err
	}

	now := time.Now().UTC()
	post.ID = uuid.New()
	post.TenantID = tenantID
	post.AuthorUserID = &actorUserID
	post.CreatedAt = now
	post.UpdatedAt = now
	post.PublishedAt = derivePublishedAt(post.Status, now)

	created, err := s.repo.CreateTenantPost(ctx, post)
	if err != nil {
		return nil, err
	}

	metadata, _ := json.Marshal(map[string]any{
		"title":  created.Title,
		"type":   created.Type,
		"status": created.Status,
	})
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     tenantID,
		ActorUserID:  &actorUserID,
		Action:       "create_tenant_post",
		ResourceType: "tenant_post",
		ResourceID:   &created.ID,
		Metadata:     metadata,
		CreatedAt:    now,
	})

	return created, nil
}

func (s *Service) UpdateTenantPost(ctx context.Context, actorUserID, tenantID, postID uuid.UUID, req TenantPostUpsertReq) (*TenantPost, error) {
	current, err := s.repo.GetTenantPostByID(ctx, tenantID, postID)
	if err != nil {
		return nil, err
	}
	if current == nil {
		return nil, errors.New("postingan tidak ditemukan")
	}

	next, err := normalizeTenantPostReq(req)
	if err != nil {
		return nil, err
	}
	next.ID = current.ID
	next.TenantID = current.TenantID
	next.AuthorUserID = current.AuthorUserID
	next.CreatedAt = current.CreatedAt
	next.UpdatedAt = time.Now().UTC()
	if current.PublishedAt != nil && current.Status == "published" && next.Status == "published" {
		next.PublishedAt = current.PublishedAt
	} else {
		next.PublishedAt = derivePublishedAt(next.Status, next.UpdatedAt)
	}

	updated, err := s.repo.UpdateTenantPost(ctx, next)
	if err != nil {
		return nil, err
	}

	metadata, _ := json.Marshal(map[string]any{
		"title":  updated.Title,
		"type":   updated.Type,
		"status": updated.Status,
	})
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     tenantID,
		ActorUserID:  &actorUserID,
		Action:       "update_tenant_post",
		ResourceType: "tenant_post",
		ResourceID:   &updated.ID,
		Metadata:     metadata,
		CreatedAt:    updated.UpdatedAt,
	})

	return updated, nil
}

func (s *Service) DeleteTenantPost(ctx context.Context, actorUserID, tenantID, postID uuid.UUID) error {
	current, err := s.repo.GetTenantPostByID(ctx, tenantID, postID)
	if err != nil {
		return err
	}
	if current == nil {
		return errors.New("postingan tidak ditemukan")
	}
	if err := s.repo.DeleteTenantPost(ctx, tenantID, postID); err != nil {
		return err
	}

	metadata, _ := json.Marshal(map[string]any{
		"title":  current.Title,
		"type":   current.Type,
		"status": current.Status,
	})
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     tenantID,
		ActorUserID:  &actorUserID,
		Action:       "delete_tenant_post",
		ResourceType: "tenant_post",
		ResourceID:   &postID,
		Metadata:     metadata,
		CreatedAt:    time.Now().UTC(),
	})

	return nil
}

func (s *Service) buildPublicDiscoverFeed(items []DiscoveryFeedItem, personalized bool) *PublicDiscoverFeedResponse {
	quickCategories := buildQuickCategories(items)
	hasPosts := hasPostFeedItems(items)
	postItems := filterFeedItemsByKind(items, "post")
	tenantItems := filterFeedItemsByKind(items, "tenant")
	selection := newFeedSelectionState()
	featured := pickFeedSectionItems(items, feedSectionConfig{
		Limit:                4,
		GlobalTenantCap:      1,
		AllowFallbackReuse:   false,
		RequirePositiveScore: true,
		Score:                scoreFeaturedSectionItem,
	}, selection)
	contentSpotlight := pickFeedSectionItems(postItems, feedSectionConfig{
		Limit:                6,
		GlobalTenantCap:      2,
		AllowFallbackReuse:   true,
		RequirePositiveScore: true,
		Score:                scoreTrendingSectionItem,
	}, selection)
	businessPicks := pickFeedSectionItems(tenantItems, feedSectionConfig{
		Limit:                6,
		GlobalTenantCap:      2,
		AllowFallbackReuse:   true,
		RequirePositiveScore: true,
		Predicate: func(item DiscoveryFeedItem) bool {
			return item.StartingPrice > 0
		},
		Score: scoreValueSectionItem,
	}, selection)
	freshProfiles := pickFeedSectionItems(tenantItems, feedSectionConfig{
		Limit:                6,
		GlobalTenantCap:      2,
		AllowFallbackReuse:   true,
		RequirePositiveScore: true,
		Predicate: func(item DiscoveryFeedItem) bool {
			return item.IsNew || isRecentPost(item, 21*24*time.Hour)
		},
		Score: scoreFreshSectionItem,
	}, selection)
	lateNight := pickFeedSectionItems(tenantItems, feedSectionConfig{
		Limit:                6,
		GlobalTenantCap:      2,
		AllowFallbackReuse:   true,
		RequirePositiveScore: true,
		Predicate: func(item DiscoveryFeedItem) bool {
			return closesLate(item.CloseTime)
		},
		Score: scoreLateNightSectionItem,
	}, selection)
	sections := make([]PublicDiscoverySection, 0, 4)
	if len(contentSpotlight) > 0 {
		sections = append(sections, PublicDiscoverySection{
			ID:          "content-spotlight",
			Title:       "Konten dari Tenant",
			Description: "Postingan foto, video, dan promo yang paling layak dibuka dulu sebelum masuk ke halaman bisnisnya.",
			Style:       "content",
			Items:       contentSpotlight,
		})
	}
	if len(businessPicks) > 0 {
		sections = append(sections, PublicDiscoverySection{
			ID:          "business-picks",
			Title:       "Profil Bisnis yang Layak Dicoba",
			Description: "Profil bisnis yang lebih enak dibandingkan langsung, dengan titik masuk harga dan kualitas yang lebih jelas.",
			Style:       "business",
			Items:       businessPicks,
		})
	}
	if len(freshProfiles) > 0 {
		sections = append(sections, PublicDiscoverySection{
			ID:          "fresh-profiles",
			Title:       "Bisnis Baru yang Layak Dijelajahi",
			Description: sectionDescription(hasPosts, "Bisnis baru tetap dipisahkan dari konten, supaya customer tahu kapan sedang melihat postingan dan kapan sedang melihat profil bisnis.", "Bisnis baru yang layak dijelajahi lebih awal."),
			Style:       "fresh-business",
			Items:       freshProfiles,
		})
	}
	if len(lateNight) > 0 {
		sections = append(sections, PublicDiscoverySection{
			ID:          "late-night-business",
			Title:       "Profil Bisnis untuk Sore Sampai Malam",
			Description: "Profil bisnis yang lebih cocok untuk customer dengan preferensi slot sore hingga malam.",
			Style:       "night-business",
			Items:       lateNight,
		})
	}

	return &PublicDiscoverFeedResponse{
		Hero: PublicDiscoveryHero{
			Eyebrow:     "Feed Bookinaja",
			Title:       sectionDescription(hasPosts, "Temukan konten tenant dan profil bisnis tanpa bingung bedanya.", "Temukan tempat dan aktivitas yang layak dicoba duluan."),
			Description: publicFeedHeroDescription(hasPosts),
			SearchHint:  "Cari tempat, kategori, aktivitas, atau suasana yang kamu cari",
		},
		QuickCategories: quickCategories,
		Featured:        featured,
		Personalized:    personalized,
		Sections:        sections,
	}
}

func (s *Service) buildCustomerDiscoverFeed(items []DiscoveryFeedItem, signals *CustomerDiscoverySignals) *PublicDiscoverFeedResponse {
	quickCategories := buildQuickCategories(items)
	hasPosts := hasPostFeedItems(items)
	postItems := filterFeedItemsByKind(items, "post")
	tenantItems := filterFeedItemsByKind(items, "tenant")

	title := "Temukan sesuatu yang lebih nyambung buat kamu."
	description := customerFeedHeroDescription(hasPosts)
	if signals == nil || signals.TotalBookings == 0 {
		title = "Mulai dari yang paling siap dijelajahi."
		description = sectionDescription(hasPosts, "Saat jejak booking kamu masih sedikit, Bookinaja memulai dari bisnis dan postingan yang paling rapi, paling menarik, dan paling mudah dicoba.", "Saat jejak booking kamu masih sedikit, Bookinaja memulai dari bisnis yang paling rapi, paling menarik, dan paling mudah dicoba.")
	}

	selection := newFeedSelectionState()
	featured := pickFeedSectionItems(items, feedSectionConfig{
		Limit:                4,
		GlobalTenantCap:      1,
		AllowFallbackReuse:   false,
		RequirePositiveScore: true,
		Score: func(item DiscoveryFeedItem) int {
			return scoreForYouSectionItem(item, signals) + scoreFeaturedSectionItem(item)/2
		},
	}, selection)
	contentPreference := pickFeedSectionItems(postItems, feedSectionConfig{
		Limit:                6,
		GlobalTenantCap:      2,
		AllowFallbackReuse:   true,
		RequirePositiveScore: true,
		Predicate: func(item DiscoveryFeedItem) bool {
			return strings.TrimSpace(item.FeedReason) != ""
		},
		Score: func(item DiscoveryFeedItem) int {
			return scoreForYouSectionItem(item, signals)
		},
	}, selection)
	businessPreference := pickFeedSectionItems(tenantItems, feedSectionConfig{
		Limit:                6,
		GlobalTenantCap:      2,
		AllowFallbackReuse:   true,
		RequirePositiveScore: true,
		Predicate: func(item DiscoveryFeedItem) bool {
			return strings.TrimSpace(item.FeedReason) != ""
		},
		Score: func(item DiscoveryFeedItem) int {
			return scoreForYouSectionItem(item, signals)
		},
	}, selection)
	rebook := pickFeedSectionItems(tenantItems, feedSectionConfig{
		Limit:                6,
		GlobalTenantCap:      2,
		AllowFallbackReuse:   true,
		RequirePositiveScore: true,
		Predicate: func(item DiscoveryFeedItem) bool {
			return signals != nil && signals.VisitedTenants[item.TenantID] > 0
		},
		Score: func(item DiscoveryFeedItem) int {
			return scoreRepeatSectionItem(item, signals)
		},
	}, selection)
	fresh := pickFeedSectionItems(postItems, feedSectionConfig{
		Limit:                6,
		GlobalTenantCap:      2,
		AllowFallbackReuse:   true,
		RequirePositiveScore: true,
		Score: func(item DiscoveryFeedItem) int {
			return scoreFreshCustomerSectionItem(item, signals)
		},
	}, selection)
	budgetFit := pickFeedSectionItems(tenantItems, feedSectionConfig{
		Limit:                6,
		GlobalTenantCap:      2,
		AllowFallbackReuse:   true,
		RequirePositiveScore: true,
		Predicate: func(item DiscoveryFeedItem) bool {
			return signals != nil && signals.AverageSpend > 0 && item.StartingPrice > 0
		},
		Score: func(item DiscoveryFeedItem) int {
			return scoreBudgetSectionItem(item, signals)
		},
	}, selection)
	sections := make([]PublicDiscoverySection, 0, 4)
	if len(contentPreference) > 0 {
		sections = append(sections, PublicDiscoverySection{
			ID:          "content-for-you",
			Title:       "Konten yang Nyambung Buat Kamu",
			Description: "Postingan tenant yang paling dekat dengan kategori, minat, dan pola klik kamu belakangan ini.",
			Style:       "content-personal",
			Items:       contentPreference,
		})
	}
	if len(businessPreference) > 0 {
		sections = append(sections, PublicDiscoverySection{
			ID:          "business-for-you",
			Title:       "Profil Bisnis yang Nyambung Buat Kamu",
			Description: "Profil bisnis yang lebih masuk ke pola booking kamu, tanpa tercampur dengan konten postingan.",
			Style:       "business-personal",
			Items:       businessPreference,
		})
	}
	if len(rebook) > 0 {
		sections = append(sections, PublicDiscoverySection{
			ID:          "rebook-favorites",
			Title:       "Bisnis yang Pernah Kamu Pilih",
			Description: sectionDescription(hasPosts, "Cocok untuk repeat booking yang lebih cepat, sambil tetap membedakan profil bisnis dari konten barunya.", "Cocok untuk repeat booking yang lebih cepat dari bisnis yang sudah kamu kenal."),
			Style:       "repeat",
			Items:       rebook,
		})
	}
	if len(fresh) > 0 {
		sections = append(sections, PublicDiscoverySection{
			ID:          "fresh-content",
			Title:       "Konten Baru yang Masih Relevan",
			Description: "Postingan baru yang masih terasa dekat dengan minat dan pola booking kamu.",
			Style:       "fresh-content",
			Items:       fresh,
		})
	}
	if len(budgetFit) > 0 {
		sections = append(sections, PublicDiscoverySection{
			ID:          "budget-fit",
			Title:       "Profil Bisnis yang Masuk Pola Budget Kamu",
			Description: "Pilihan profil bisnis dengan titik masuk yang lebih dekat ke kebiasaan booking kamu sejauh ini.",
			Style:       "budget",
			Items:       budgetFit,
		})
	}

	return &PublicDiscoverFeedResponse{
		Hero: PublicDiscoveryHero{
			Eyebrow:     "Feed Personal",
			Title:       title,
			Description: description,
			SearchHint:  "Cari tempat, kategori, aktivitas, atau suasana yang kamu cari",
		},
		QuickCategories: quickCategories,
		Featured:        featured,
		Personalized:    true,
		Sections:        sections,
	}
}

func (s *Service) TrackDiscoveryEvent(ctx context.Context, req DiscoveryEventReq) error {
	eventType := strings.ToLower(strings.TrimSpace(req.EventType))
	switch eventType {
	case "impression", "click", "detail_view", "tenant_open", "booking_start", "related_click", "tenant_profile_open_from_related":
	default:
		return errors.New("event_type tidak valid")
	}

	var tenantRef *Tenant
	var err error
	if rawID := strings.TrimSpace(req.TenantID); rawID != "" {
		tenantUUID, parseErr := uuid.Parse(rawID)
		if parseErr != nil {
			return errors.New("tenant_id tidak valid")
		}
		tenantRef, err = s.repo.GetByID(ctx, tenantUUID)
		if err != nil {
			return err
		}
	} else if slug := strings.TrimSpace(strings.ToLower(req.TenantSlug)); slug != "" {
		tenantRef, err = s.repo.GetBySlug(ctx, slug)
		if err != nil {
			return err
		}
	} else {
		return errors.New("tenant diperlukan")
	}

	if tenantRef == nil {
		return errors.New("tenant tidak ditemukan")
	}

	metadata := req.Metadata
	if len(metadata) == 0 {
		metadata = json.RawMessage(`{}`)
	}

	return s.repo.CreateDiscoveryFeedEvent(ctx, DiscoveryFeedEvent{
		ID:            uuid.New(),
		TenantID:      tenantRef.ID,
		EventType:     eventType,
		Surface:       firstNonEmpty(req.Surface, "discover"),
		SectionID:     strings.TrimSpace(req.SectionID),
		CardVariant:   strings.TrimSpace(req.CardVariant),
		PositionIndex: req.PositionIndex,
		SessionID:     strings.TrimSpace(req.SessionID),
		PromoLabel:    strings.TrimSpace(req.PromoLabel),
		Metadata:      metadata,
		CreatedAt:     time.Now().UTC(),
	})
}

func (s *Service) TrackDiscoveryEvents(ctx context.Context, requests []DiscoveryEventReq) error {
	for _, req := range requests {
		if err := s.TrackDiscoveryEvent(ctx, req); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) decorateDiscoveryItems(items []TenantDirectoryItem) []TenantDirectoryItem {
	decorated := make([]TenantDirectoryItem, 0, len(items))
	now := time.Now()

	for _, item := range items {
		entry := item
		promoActive := promoWindowActive(item.PromoStartsAt, item.PromoEndsAt, now)
		entry.DiscoveryHeadline = firstNonEmpty(item.DiscoveryHeadline, buildDiscoveryHeadline(item))
		entry.DiscoverySubheadline = firstNonEmpty(item.DiscoverySubheadline, buildDiscoverySubheadline(item))
		entry.DiscoveryTags = firstStringSlice(item.DiscoveryTags, buildDiscoveryTags(item))
		entry.DiscoveryBadges = firstStringSlice(item.DiscoveryBadges, buildDiscoveryBadges(item))
		entry.IsNew = now.Sub(item.CreatedAt) <= 45*24*time.Hour
		entry.IsPromoted = (item.DiscoveryPromoted && promoActive) || shouldAutoPromote(item)
		entry.IsFeatured = item.DiscoveryFeatured || shouldAutoFeature(item, entry)
		entry.PromoLabel = firstNonEmpty(curatedPromoLabel(item, promoActive), buildPromoLabel(item, entry))
		entry.FeaturedReason = firstNonEmpty(item.HighlightCopy, buildFeaturedReason(item, entry))
		entry.AvailabilityHint = buildAvailabilityHint(item)
		decorated = append(decorated, entry)
	}

	sort.SliceStable(decorated, func(i, j int) bool {
		left := discoveryRank(decorated[i])
		right := discoveryRank(decorated[j])
		if left != right {
			return left > right
		}
		if decorated[i].DiscoveryPriority != decorated[j].DiscoveryPriority {
			return decorated[i].DiscoveryPriority > decorated[j].DiscoveryPriority
		}
		if !decorated[i].CreatedAt.Equal(decorated[j].CreatedAt) {
			return decorated[i].CreatedAt.After(decorated[j].CreatedAt)
		}
		return strings.ToLower(decorated[i].Name) < strings.ToLower(decorated[j].Name)
	})

	return decorated
}

func (s *Service) personalizeDiscoveryItems(items []TenantDirectoryItem, signals *CustomerDiscoverySignals) []TenantDirectoryItem {
	if signals == nil {
		return items
	}

	personalized := make([]TenantDirectoryItem, 0, len(items))
	for _, item := range items {
		entry := item
		entry.PersonalizationScore, entry.RecommendationReason = scorePersonalization(item, signals)
		personalized = append(personalized, entry)
	}

	sort.SliceStable(personalized, func(i, j int) bool {
		left := discoveryRank(personalized[i]) + personalized[i].PersonalizationScore
		right := discoveryRank(personalized[j]) + personalized[j].PersonalizationScore
		if left != right {
			return left > right
		}
		if personalized[i].DiscoveryCtr30d != personalized[j].DiscoveryCtr30d {
			return personalized[i].DiscoveryCtr30d > personalized[j].DiscoveryCtr30d
		}
		return personalized[i].CreatedAt.After(personalized[j].CreatedAt)
	})

	return personalized
}

func (s *Service) buildUnifiedDiscoveryFeedItems(
	tenants []TenantDirectoryItem,
	posts []TenantPost,
	postMetrics map[uuid.UUID]TenantPostMetric,
	signals *CustomerDiscoverySignals,
) []DiscoveryFeedItem {
	tenantByID := make(map[uuid.UUID]TenantDirectoryItem, len(tenants))
	items := make([]DiscoveryFeedItem, 0, len(tenants)+len(posts))

	for _, tenantItem := range tenants {
		tenantByID[tenantItem.ID] = tenantItem
		feedItem := discoveryTenantFeedItem(tenantItem)
		if signals != nil {
			feedItem.PersonalizationScore = tenantItem.PersonalizationScore
			if strings.TrimSpace(tenantItem.RecommendationReason) != "" {
				feedItem.FeedReason = tenantItem.RecommendationReason
			}
		}
		feedItem.FeedScore = discoveryRank(tenantItem) + feedItem.PersonalizationScore
		items = append(items, feedItem)
	}

	for _, post := range posts {
		tenantItem, exists := tenantByID[post.TenantID]
		if !exists {
			continue
		}
		feedItem := discoveryPostFeedItem(tenantItem, post)
		if metric, ok := postMetrics[post.ID]; ok {
			feedItem.PostImpressions7d = metric.Impressions7d
			feedItem.PostClicks7d = metric.Clicks7d
			feedItem.PostCTR7d = metric.CTR7d
			feedItem.PostDetailViews7d = metric.DetailViews7d
			feedItem.PostTenantOpens7d = metric.TenantOpens7d
			feedItem.PostRelatedClicks7d = metric.RelatedClicks7d
			feedItem.PostRelatedTenantOpens7d = metric.RelatedTenantOpens7d
			feedItem.PostBookingStarts7d = metric.BookingStarts7d
			feedItem.PostLastInteractionAt = metric.LastInteractionAt
		}
		if signals != nil {
			feedItem.PersonalizationScore = tenantItem.PersonalizationScore
			if strings.TrimSpace(tenantItem.RecommendationReason) != "" {
				feedItem.FeedReason = tenantItem.RecommendationReason
			}
		}
		feedItem.FeedScore = (discoveryRank(tenantItem) / 2) +
			discoveryPostScore(post, tenantItem) +
			discoveryPostPerformanceScore(feedItem) +
			feedItem.PersonalizationScore
		items = append(items, feedItem)
	}

	sort.SliceStable(items, func(i, j int) bool {
		if items[i].FeedScore != items[j].FeedScore {
			return items[i].FeedScore > items[j].FeedScore
		}
		leftTime := discoveryFeedItemSortTime(items[i])
		rightTime := discoveryFeedItemSortTime(items[j])
		if !leftTime.Equal(rightTime) {
			return leftTime.After(rightTime)
		}
		if items[i].ItemKind != items[j].ItemKind {
			return items[i].ItemKind == "post"
		}
		return strings.ToLower(items[i].FeedTitle) < strings.ToLower(items[j].FeedTitle)
	})

	return items
}

func buildQuickCategories(items []DiscoveryFeedItem) []string {
	categoriesSet := map[string]struct{}{}
	for _, item := range items {
		category := strings.TrimSpace(item.BusinessCategory)
		if category == "" {
			continue
		}
		categoriesSet[category] = struct{}{}
	}

	quickCategories := make([]string, 0, len(categoriesSet))
	for category := range categoriesSet {
		quickCategories = append(quickCategories, category)
	}
	sort.Strings(quickCategories)
	if len(quickCategories) > 6 {
		quickCategories = quickCategories[:6]
	}
	return quickCategories
}

type feedSelectionState struct {
	usedItemIDs       map[string]struct{}
	tenantAppearances map[uuid.UUID]int
}

type feedSectionConfig struct {
	Limit                int
	GlobalTenantCap      int
	AllowFallbackReuse   bool
	RequirePositiveScore bool
	Predicate            func(DiscoveryFeedItem) bool
	Score                func(DiscoveryFeedItem) int
}

func newFeedSelectionState() *feedSelectionState {
	return &feedSelectionState{
		usedItemIDs:       map[string]struct{}{},
		tenantAppearances: map[uuid.UUID]int{},
	}
}

func pickFeedSectionItems(items []DiscoveryFeedItem, cfg feedSectionConfig, state *feedSelectionState) []DiscoveryFeedItem {
	if cfg.Limit <= 0 || len(items) == 0 {
		return []DiscoveryFeedItem{}
	}
	ranked := rankSectionCandidates(items, cfg)
	selected := make([]DiscoveryFeedItem, 0, cfg.Limit)
	selectedIDs := map[string]struct{}{}
	selectedTenants := map[uuid.UUID]struct{}{}

	tryAppend := func(item DiscoveryFeedItem, allowReuse bool, ignoreGlobalCap bool) bool {
		if cfg.Predicate != nil && !cfg.Predicate(item) {
			return false
		}
		score := 0
		if cfg.Score != nil {
			score = cfg.Score(item)
		}
		if cfg.RequirePositiveScore && score <= 0 {
			return false
		}
		if _, exists := selectedIDs[item.ID]; exists {
			return false
		}
		if _, exists := selectedTenants[item.TenantID]; exists {
			return false
		}
		if !allowReuse {
			if _, exists := state.usedItemIDs[item.ID]; exists {
				return false
			}
		}
		if !ignoreGlobalCap && cfg.GlobalTenantCap > 0 && state.tenantAppearances[item.TenantID] >= cfg.GlobalTenantCap {
			return false
		}

		selected = append(selected, item)
		selectedIDs[item.ID] = struct{}{}
		selectedTenants[item.TenantID] = struct{}{}
		return len(selected) >= cfg.Limit
	}

	for _, item := range ranked {
		if tryAppend(item, false, false) {
			break
		}
	}
	if len(selected) < cfg.Limit {
		for _, item := range ranked {
			if tryAppend(item, false, true) {
				break
			}
		}
	}
	if cfg.AllowFallbackReuse && len(selected) < cfg.Limit {
		for _, item := range ranked {
			if tryAppend(item, true, true) {
				break
			}
		}
	}

	for _, item := range selected {
		state.usedItemIDs[item.ID] = struct{}{}
		state.tenantAppearances[item.TenantID]++
	}

	return selected
}

func rankSectionCandidates(items []DiscoveryFeedItem, cfg feedSectionConfig) []DiscoveryFeedItem {
	ranked := make([]DiscoveryFeedItem, 0, len(items))
	for _, item := range items {
		if cfg.Predicate != nil && !cfg.Predicate(item) {
			continue
		}
		ranked = append(ranked, item)
	}
	sort.SliceStable(ranked, func(i, j int) bool {
		left := cfg.Score(ranked[i])
		right := cfg.Score(ranked[j])
		if left != right {
			return left > right
		}
		if ranked[i].FeedScore != ranked[j].FeedScore {
			return ranked[i].FeedScore > ranked[j].FeedScore
		}
		leftTime := discoveryFeedItemSortTime(ranked[i])
		rightTime := discoveryFeedItemSortTime(ranked[j])
		if !leftTime.Equal(rightTime) {
			return leftTime.After(rightTime)
		}
		if ranked[i].ItemKind != ranked[j].ItemKind {
			return ranked[i].ItemKind == "post"
		}
		return strings.ToLower(ranked[i].FeedTitle) < strings.ToLower(ranked[j].FeedTitle)
	})
	return ranked
}

func discoveryTenantFeedItem(item TenantDirectoryItem) DiscoveryFeedItem {
	return DiscoveryFeedItem{
		ID:                   item.ID.String(),
		ItemKind:             "tenant",
		TenantID:             item.ID,
		TenantDirectoryItem:  item,
		FeedTitle:            firstNonEmpty(item.DiscoveryHeadline, item.Name),
		FeedSummary:          firstNonEmpty(item.HighlightCopy, item.DiscoverySubheadline, item.Tagline, item.AboutUs),
		FeedImageURL:         firstNonEmpty(item.FeaturedImageURL, item.BannerURL, item.LogoURL),
		FeedLabel:            firstNonEmpty(item.PromoLabel, prettifyLabel(item.BusinessCategory), "Feed Bookinaja"),
		FeedReason:           firstNonEmpty(item.RecommendationReason, item.FeaturedReason, item.AvailabilityHint),
		FeedTags:             cloneStringSlice(item.DiscoveryTags),
		FeedBadges:           cloneStringSlice(item.DiscoveryBadges),
		FeedCTA:              "Lihat bisnis",
		FeedScore:            discoveryRank(item),
		PersonalizationScore: item.PersonalizationScore,
	}
}

func discoveryPostFeedItem(tenantItem TenantDirectoryItem, post TenantPost) DiscoveryFeedItem {
	postTitle := strings.TrimSpace(post.Title)
	postCaption := strings.TrimSpace(post.Caption)
	postLabel := strings.TrimSpace(post.CTA)
	if postLabel == "" {
		postLabel = firstNonEmpty(tenantItem.PromoLabel, labelForPostType(post.Type))
	}
	mediaMeta := parseTenantPostMediaMetadata(post.Metadata)

	return DiscoveryFeedItem{
		ID:                   post.ID.String(),
		ItemKind:             "post",
		TenantID:             tenantItem.ID,
		TenantDirectoryItem:  tenantItem,
		FeedTitle:            firstNonEmpty(postTitle, tenantItem.DiscoveryHeadline, tenantItem.Name),
		FeedSummary:          firstNonEmpty(postCaption, tenantItem.HighlightCopy, tenantItem.DiscoverySubheadline),
		FeedImageURL:         firstNonEmpty(post.CoverMediaURL, post.ThumbnailURL, tenantItem.FeaturedImageURL, tenantItem.BannerURL, tenantItem.LogoURL),
		FeedLabel:            firstNonEmpty(postLabel, labelForPostType(post.Type), "Postingan baru"),
		FeedReason:           firstNonEmpty(tenantItem.RecommendationReason, tenantItem.AvailabilityHint, "Postingan terbaru dari bisnis ini"),
		FeedTags:             cloneStringSlice(tenantItem.DiscoveryTags),
		FeedBadges:           appendUniqueStrings(cloneStringSlice(tenantItem.DiscoveryBadges), labelForPostType(post.Type)),
		FeedCTA:              firstNonEmpty(post.CTA, "Lihat bisnis"),
		PostID:               &post.ID,
		PostType:             post.Type,
		PostStatus:           post.Status,
		PostVisibility:       post.Visibility,
		PostCaption:          post.Caption,
		PostCoverMediaURL:    post.CoverMediaURL,
		PostThumbnailURL:     post.ThumbnailURL,
		PostPosterURL:        firstNonEmpty(mediaMeta.PosterURL, post.ThumbnailURL),
		PostMimeType:         mediaMeta.MIMEType,
		PostStreamURLHLS:     mediaMeta.StreamURLHLS,
		PostDurationSeconds:  mediaMeta.DurationSeconds,
		PostWidth:            mediaMeta.Width,
		PostHeight:           mediaMeta.Height,
		PostPublishedAt:      post.PublishedAt,
		PersonalizationScore: tenantItem.PersonalizationScore,
	}
}

func discoveryPostScore(post TenantPost, tenantItem TenantDirectoryItem) int {
	score := 20
	meta := parseTenantPostMediaMetadata(post.Metadata)
	if strings.TrimSpace(post.CoverMediaURL) != "" || strings.TrimSpace(post.ThumbnailURL) != "" {
		score += 12
	}
	if strings.TrimSpace(meta.PosterURL) != "" {
		score += 4
	}
	if strings.TrimSpace(post.Caption) != "" {
		score += 8
	}
	if strings.TrimSpace(post.CTA) != "" {
		score += 4
	}
	switch strings.ToLower(strings.TrimSpace(post.Type)) {
	case "video":
		score += 12
		if meta.DurationSeconds > 0 && meta.DurationSeconds <= 90 {
			score += 6
		}
		if strings.TrimSpace(meta.StreamURLHLS) != "" {
			score += 6
		}
	case "promo":
		score += 10
	case "update":
		score += 6
	default:
		score += 8
	}
	if meta.Width >= 1080 || meta.Height >= 1080 {
		score += 4
	}
	if strings.EqualFold(post.Visibility, "highlight") {
		score += 8
	}
	if post.PublishedAt != nil {
		ageHours := time.Since(*post.PublishedAt).Hours()
		switch {
		case ageHours <= 24:
			score += 20
		case ageHours <= 72:
			score += 12
		case ageHours <= 168:
			score += 6
		}
	}
	if tenantItem.DiscoveryCtr30d >= 4 {
		score += 6
	}
	return score
}

func discoveryPostPerformanceScore(item DiscoveryFeedItem) int {
	score := 0
	if item.PostClicks7d > 0 {
		score += minInt(int(item.PostClicks7d)*4, 32)
	}
	if item.PostCTR7d > 0 {
		score += minInt(int(item.PostCTR7d*3), 30)
	}
	if item.PostImpressions7d >= 12 {
		score += minInt(int(item.PostImpressions7d/4), 12)
	}
	if item.PostDetailViews7d > 0 {
		score += minInt(int(item.PostDetailViews7d)*3, 24)
	}
	if item.PostTenantOpens7d > 0 {
		score += minInt(int(item.PostTenantOpens7d)*5, 28)
	}
	if item.PostRelatedClicks7d > 0 {
		score += minInt(int(item.PostRelatedClicks7d)*2, 14)
	}
	if item.PostRelatedTenantOpens7d > 0 {
		score += minInt(int(item.PostRelatedTenantOpens7d)*3, 18)
	}
	if item.PostDetailViews7d > 0 && item.PostTenantOpens7d > 0 {
		score += minInt(int(item.PostTenantOpens7d)*2, 12)
	}
	if item.PostBookingStarts7d > 0 {
		score += minInt(int(item.PostBookingStarts7d)*12, 48)
	}
	if item.PostLastInteractionAt != nil {
		ageHours := time.Since(*item.PostLastInteractionAt).Hours()
		switch {
		case ageHours <= 24:
			score += 8
		case ageHours <= 72:
			score += 4
		}
	}
	return score
}

func scoreFeaturedSectionItem(item DiscoveryFeedItem) int {
	score := item.FeedScore
	if item.ItemKind == "post" {
		score += 10
	}
	if strings.TrimSpace(item.FeedImageURL) != "" {
		score += 18
	}
	if item.IsFeatured {
		score += 14
	}
	if strings.EqualFold(item.PostVisibility, "highlight") {
		score += 10
	}
	return score
}

func scoreTrendingSectionItem(item DiscoveryFeedItem) int {
	score := item.FeedScore/2 + minInt(int(item.DiscoveryClicks30d)*5, 40) + minInt(int(item.DiscoveryCtr30d*4), 28)
	score += minInt(int(item.PostClicks7d)*6, 36) + minInt(int(item.PostCTR7d*4), 26)
	if item.ItemKind == "post" {
		score += 12
	}
	if isRecentPost(item, 72*time.Hour) {
		score += 16
	}
	return score
}

func scoreValueSectionItem(item DiscoveryFeedItem) int {
	if item.StartingPrice <= 0 {
		return -1
	}
	score := item.FeedScore / 3
	switch {
	case item.StartingPrice <= 10000:
		score += 32
	case item.StartingPrice <= 50000:
		score += 24
	case item.StartingPrice <= 100000:
		score += 18
	case item.StartingPrice <= 150000:
		score += 10
	default:
		score += 2
	}
	if item.ResourceCount >= 3 {
		score += 8
	}
	if item.ItemKind == "post" {
		score += 4
	}
	return score
}

func scoreFreshSectionItem(item DiscoveryFeedItem) int {
	score := item.FeedScore / 4
	if item.IsNew {
		score += 26
	}
	if isRecentPost(item, 24*time.Hour) {
		score += 34
	} else if isRecentPost(item, 7*24*time.Hour) {
		score += 20
	}
	if item.ItemKind == "post" {
		score += 8
	}
	return score
}

func scoreLateNightSectionItem(item DiscoveryFeedItem) int {
	score := item.FeedScore / 3
	if closesLate(item.CloseTime) {
		score += 28
	}
	if item.ItemKind == "post" {
		score += 4
	}
	if item.StartingPrice > 0 && item.StartingPrice <= 100000 {
		score += 6
	}
	return score
}

func scoreForYouSectionItem(item DiscoveryFeedItem, signals *CustomerDiscoverySignals) int {
	score := item.FeedScore/3 + (item.PersonalizationScore * 2)
	if signals == nil {
		return score
	}
	if signals.VisitedTenants[item.TenantID] > 0 {
		score += minInt(signals.VisitedTenants[item.TenantID]*14, 28)
	}
	if signals.FavoriteCategories[strings.ToLower(strings.TrimSpace(item.BusinessCategory))] > 0 {
		score += minInt(signals.FavoriteCategories[strings.ToLower(strings.TrimSpace(item.BusinessCategory))]*8, 24)
	}
	if signals.FavoriteTypes[strings.ToLower(strings.TrimSpace(item.BusinessType))] > 0 {
		score += minInt(signals.FavoriteTypes[strings.ToLower(strings.TrimSpace(item.BusinessType))]*6, 18)
	}
	if signals.AverageSpend > 0 && item.StartingPrice > 0 && item.StartingPrice <= (signals.AverageSpend*0.75) {
		score += 8
	}
	if signals.EveningBookings > 0 && closesLate(item.CloseTime) {
		score += 10
	}
	return score
}

func scoreRepeatSectionItem(item DiscoveryFeedItem, signals *CustomerDiscoverySignals) int {
	if signals == nil {
		return -1
	}
	repeatCount := signals.VisitedTenants[item.TenantID]
	if repeatCount == 0 {
		return -1
	}
	score := item.FeedScore/3 + minInt(repeatCount*24, 60)
	if item.ItemKind == "post" {
		score += 12
	}
	return score
}

func scoreFreshCustomerSectionItem(item DiscoveryFeedItem, signals *CustomerDiscoverySignals) int {
	score := scoreFreshSectionItem(item) + item.PersonalizationScore
	if signals != nil && signals.EveningBookings > 0 && closesLate(item.CloseTime) {
		score += 8
	}
	return score
}

func scoreBudgetSectionItem(item DiscoveryFeedItem, signals *CustomerDiscoverySignals) int {
	if signals == nil || signals.AverageSpend <= 0 || item.StartingPrice <= 0 {
		return -1
	}
	diff := signals.AverageSpend - item.StartingPrice
	if diff < 0 {
		diff = item.StartingPrice - signals.AverageSpend
	}
	score := item.FeedScore / 4
	switch {
	case diff <= signals.AverageSpend*0.15:
		score += 28
	case diff <= signals.AverageSpend*0.30:
		score += 18
	case item.StartingPrice <= signals.AverageSpend:
		score += 12
	default:
		score += 4
	}
	if item.ItemKind == "post" {
		score += 4
	}
	return score
}

func isRecentPost(item DiscoveryFeedItem, within time.Duration) bool {
	return item.PostPublishedAt != nil && time.Since(*item.PostPublishedAt) <= within
}

func discoveryFeedItemSortTime(item DiscoveryFeedItem) time.Time {
	if item.PostPublishedAt != nil {
		return *item.PostPublishedAt
	}
	return item.CreatedAt
}

func hasPostFeedItems(items []DiscoveryFeedItem) bool {
	for _, item := range items {
		if item.ItemKind == "post" {
			return true
		}
	}
	return false
}

func filterFeedItemsByKind(items []DiscoveryFeedItem, kind string) []DiscoveryFeedItem {
	filtered := make([]DiscoveryFeedItem, 0, len(items))
	for _, item := range items {
		if item.ItemKind == kind {
			filtered = append(filtered, item)
		}
	}
	return filtered
}

func sectionDescription(hasPosts bool, withPosts string, withoutPosts string) string {
	if hasPosts {
		return withPosts
	}
	return withoutPosts
}

func publicFeedHeroDescription(hasPosts bool) string {
	return sectionDescription(
		hasPosts,
		"Feed Bookinaja sekarang memisahkan postingan tenant dan profil bisnis secara lebih jelas, supaya customer tahu kapan sedang melihat konten dan kapan sedang menilai bisnisnya.",
		"Feed Bookinaja menata profil bisnis dengan ranking yang lebih rapi, supaya discovery terasa lebih hidup daripada daftar bisnis biasa.",
	)
}

func customerFeedHeroDescription(hasPosts bool) string {
	return sectionDescription(
		hasPosts,
		"Feed customer Bookinaja memisahkan konten tenant dari profil bisnis, lalu tetap menimbang minat kategori, riwayat booking, dan kualitas listing supaya hasilnya terasa lebih relevan.",
		"Feed customer Bookinaja memadukan minat kategori, riwayat booking, dan kualitas listing untuk menampilkan bisnis yang terasa lebih relevan.",
	)
}

func buildDiscoveryHeadline(item TenantDirectoryItem) string {
	if text := strings.TrimSpace(item.Tagline); text != "" {
		return text
	}
	if text := strings.TrimSpace(item.Slogan); text != "" {
		return text
	}
	category := prettifyLabel(item.BusinessCategory)
	if category == "" {
		category = "tempat baru"
	}
	return fmt.Sprintf("Temukan pengalaman %s yang lebih mudah dipesan.", strings.ToLower(category))
}

func buildDiscoverySubheadline(item TenantDirectoryItem) string {
	parts := []string{}
	if item.TopResourceName != "" {
		parts = append(parts, fmt.Sprintf("Highlight: %s", item.TopResourceName))
	}
	if item.StartingPrice > 0 {
		parts = append(parts, fmt.Sprintf("Mulai dari Rp%.0f", item.StartingPrice))
	}
	if item.ResourceCount > 0 {
		parts = append(parts, fmt.Sprintf("%d pilihan resource", item.ResourceCount))
	}
	if len(parts) == 0 {
		if text := strings.TrimSpace(item.AboutUs); text != "" {
			return text
		}
		return "Jelajahi bisnis ini dan lihat apakah cocok untuk rencana berikutnya."
	}
	return strings.Join(parts, " • ")
}

func buildDiscoveryTags(item TenantDirectoryItem) []string {
	tags := []string{}
	if category := prettifyLabel(item.BusinessCategory); category != "" {
		tags = append(tags, category)
	}
	if businessType := prettifyLabel(item.BusinessType); businessType != "" && !containsIgnoreCase(tags, businessType) {
		tags = append(tags, businessType)
	}
	if item.TopResourceType != "" && !containsIgnoreCase(tags, item.TopResourceType) {
		tags = append(tags, prettifyLabel(item.TopResourceType))
	}
	if item.ResourceCount >= 5 {
		tags = append(tags, "Pilihan Lengkap")
	}
	return tags[:minInt(len(tags), 4)]
}

func buildDiscoveryBadges(item TenantDirectoryItem) []string {
	badges := []string{}
	if item.DiscoveryCtr30d >= 5 && item.DiscoveryClicks30d >= 5 {
		badges = append(badges, "Lagi Ramai")
	}
	if closesLate(item.CloseTime) {
		badges = append(badges, "Buka Sampai Malam")
	}
	if item.ResourceCount >= 4 {
		badges = append(badges, "Banyak Pilihan")
	}
	if item.StartingPrice > 0 && item.StartingPrice <= 100000 {
		badges = append(badges, "Mulai Ramah Budget")
	}
	return badges[:minInt(len(badges), 3)]
}

func buildPromoLabel(item TenantDirectoryItem, entry TenantDirectoryItem) string {
	if item.DiscoveryCtr30d >= 5 && item.DiscoveryClicks30d >= 5 {
		return "Lagi banyak dilihat"
	}
	if entry.IsNew {
		return "Baru di Bookinaja"
	}
	if item.StartingPrice > 0 && item.StartingPrice <= 100000 {
		return "Mulai dari harga ringan"
	}
	if item.ResourceCount >= 5 {
		return "Pilihan resource lengkap"
	}
	return ""
}

func curatedPromoLabel(item TenantDirectoryItem, promoActive bool) string {
	if !promoActive {
		return ""
	}
	if text := strings.TrimSpace(item.PromoLabel); text != "" {
		return text
	}
	if item.DiscoveryPromoted {
		return "Promo aktif"
	}
	return ""
}

func buildFeaturedReason(item TenantDirectoryItem, entry TenantDirectoryItem) string {
	if item.DiscoveryClicks30d >= 5 && item.DiscoveryCtr30d >= 4 {
		return fmt.Sprintf("Sedang menarik perhatian customer dengan CTR %.1f%% dalam 30 hari terakhir.", item.DiscoveryCtr30d)
	}
	if entry.IsNew {
		return "Cocok buat yang suka coba tempat baru lebih awal."
	}
	if item.StartingPrice > 0 && item.ResourceCount > 0 {
		return fmt.Sprintf("Mulai dari Rp%.0f dengan %d pilihan resource.", item.StartingPrice, item.ResourceCount)
	}
	if item.TopResourceName != "" {
		return fmt.Sprintf("Paling cocok kalau kamu ingin langsung cek %s.", item.TopResourceName)
	}
	return "Layak dijelajahi untuk rencana booking berikutnya."
}

func buildAvailabilityHint(item TenantDirectoryItem) string {
	if item.DiscoveryClicks30d >= 5 {
		return "Sedang aktif dijelajahi customer lain di Bookinaja."
	}
	if item.ResourceCount >= 6 {
		return "Lebih banyak pilihan resource untuk dicoba."
	}
	if closesLate(item.CloseTime) {
		return "Cocok untuk booking sore sampai malam."
	}
	if item.StartingPrice > 0 {
		return fmt.Sprintf("Bisa mulai eksplor dari Rp%.0f.", item.StartingPrice)
	}
	return "Lihat detail bisnis untuk tahu apa yang bisa kamu lakukan di sini."
}

func closesLate(closeTime string) bool {
	closeTime = strings.TrimSpace(closeTime)
	if closeTime == "" {
		return false
	}
	parsed, err := time.Parse("15:04", closeTime)
	if err != nil {
		return false
	}
	return parsed.Hour() >= 21
}

func prettifyLabel(value string) string {
	value = strings.TrimSpace(strings.ReplaceAll(value, "_", " "))
	if value == "" {
		return ""
	}
	return strings.Title(strings.ToLower(value))
}

func containsIgnoreCase(values []string, candidate string) bool {
	for _, value := range values {
		if strings.EqualFold(strings.TrimSpace(value), strings.TrimSpace(candidate)) {
			return true
		}
	}
	return false
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// Register menangani pendaftaran tenant baru & inisialisasi default branding
// localizeBusinessPhone mengubah nomor ke bentuk lokal kanonik (digit tanpa
// satu prefix 62/0) agar cocok lintas format saat dibandingkan dengan nomor
// akun customer. Harus sinkron dengan customer.localizePhone.
func localizeBusinessPhone(phone string) string {
	var b strings.Builder
	for _, ch := range phone {
		if ch >= '0' && ch <= '9' {
			b.WriteByte(byte(ch))
		}
	}
	d := b.String()
	if strings.HasPrefix(d, "62") {
		return d[2:]
	}
	if strings.HasPrefix(d, "0") {
		return d[1:]
	}
	return d
}

func (s *Service) Register(ctx context.Context, req RegisterReq) (*RegisterResponse, error) {
	req.TenantName = strings.TrimSpace(req.TenantName)
	req.TenantSlug = strings.TrimSpace(req.TenantSlug)
	req.BusinessCategory = strings.TrimSpace(req.BusinessCategory)
	req.BusinessType = strings.TrimSpace(req.BusinessType)
	req.ReferralCode = strings.TrimSpace(req.ReferralCode)
	req.AdminName = strings.TrimSpace(req.AdminName)
	req.AdminEmail = strings.TrimSpace(req.AdminEmail)
	req.AdminPass = strings.TrimSpace(req.AdminPass)
	req.WhatsappNumber = strings.TrimSpace(req.WhatsappNumber)

	slug := strings.ToLower(req.TenantSlug)
	bootstrapMode := normalizeTenantBootstrapMode(req.BootstrapMode)
	appMode := NormalizeAppMode(req.AppMode)
	// Normalisasi kategori: kanonik tak berubah, custom ("Nasi Padang") → key
	// stabil ("nasi_padang"), konsisten lintas web/mobile. Lihat category.go.
	req.BusinessCategory = NormalizeCustomCategory(req.BusinessCategory)
	timezone, err := normalizeTenantTimezone(req.Timezone)
	if err != nil {
		return nil, err
	}

	var googleIdentity *tenantGoogleIdentity
	if strings.TrimSpace(req.GoogleIDToken) != "" {
		googleIdentity, err = s.verifyGoogleIdentity(ctx, req.GoogleIDToken)
		if err != nil {
			return nil, err
		}
		if !googleIdentity.EmailVerified || googleIdentity.Email == nil || strings.TrimSpace(*googleIdentity.Email) == "" {
			return nil, errors.New("akun Google tenant harus memakai email yang sudah terverifikasi")
		}
		if req.AdminEmail != "" && !strings.EqualFold(req.AdminEmail, *googleIdentity.Email) {
			return nil, errors.New("email admin harus sama dengan email Google yang dipilih")
		}
		req.AdminEmail = strings.TrimSpace(*googleIdentity.Email)
		if req.AdminName == "" {
			req.AdminName = defaultGoogleDisplayName(googleIdentity)
		}
	} else if len(req.AdminPass) < 6 {
		return nil, errors.New("password admin minimal 6 karakter")
	}

	if req.AdminName == "" {
		return nil, errors.New("nama admin wajib diisi")
	}

	// 1. Validasi keberadaan slug dan email
	slugEx, emailEx, err := s.repo.Exists(ctx, slug, req.AdminEmail)
	if err != nil {
		return nil, err
	}
	if slugEx {
		return nil, errors.New("subdomain sudah digunakan")
	}
	if emailEx {
		return nil, errors.New("email sudah terdaftar")
	}

	// Satu nomor HP hanya boleh satu peran: nomor bisnis tenant tak boleh
	// memakai nomor yang sudah terdaftar sebagai akun pelanggan.
	if req.WhatsappNumber != "" {
		usedByCustomer, err := s.repo.PhoneUsedByCustomer(ctx, localizeBusinessPhone(req.WhatsappNumber))
		if err != nil {
			return nil, errors.New("kami belum bisa memverifikasi nomor WhatsApp bisnis saat ini")
		}
		if usedByCustomer {
			return nil, errors.New("nomor WhatsApp ini sudah dipakai sebagai akun pelanggan. Gunakan nomor bisnis lain")
		}
	}

	// 2. Hash Password Owner
	passwordSource := req.AdminPass
	if googleIdentity != nil {
		passwordSource = fmt.Sprintf("google:%s:%s", googleIdentity.Subject, uuid.NewString())
	}
	hashed, err := bcrypt.GenerateFromPassword([]byte(passwordSource), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}

	tID := uuid.New()
	now := time.Now().UTC()
	referralCode := "" // kode v2 dibuat dari nama bisnis saat dibutuhkan (referral.EnsureCode)
	var referredBy *uuid.UUID
	signupReferral := strings.TrimSpace(req.ReferralCode)
	if signupReferral != "" {
		if _, err := referral.Resolve(ctx, s.repo.db, signupReferral); err != nil {
			return nil, errors.New("kode referral tidak valid")
		}
	}

	// --- DYNAMIC DEFAULT BRANDING ---
	displayType := strings.TrimSpace(req.BusinessType)
	if displayType == "" {
		displayType = prettifyLabel(req.BusinessCategory)
	}
	defaultColor := "#3b82f6"
	// Copy dasar mengikuti model bisnis (app_mode): booking → "booking rapi",
	// F&B (pos_only / kategori makan) → "jualan & pesanan rapi". Cegah tenant
	// cafe dapat tagline booking. Lihat docs/kategori-bisnis-taxonomy.md.
	// Kategori kanonik menentukan model bila dikenal (mis. booking_pos yang memilih
	// kategori F&B eksplisit); selain itu jatuh ke app_mode.
	isFnb := ModelForAppMode(req.AppMode) == CategoryModelFnb
	if c, ok := LookupCategory(req.BusinessCategory); ok {
		isFnb = c.Model == CategoryModelFnb
	}
	// Tagline/Slogan/Tentang SENGAJA tidak di-seed sebagai nilai identitas -
	// owner mengisinya sendiri di "Identitas dasar" (form mulai kosong, default
	// tampil sebagai placeholder abu-abu; halaman publik pakai fallback renderer
	// sampai diisi). Yang di-seed hanya headline discovery (kartu feed), bukan
	// field identitas yang diedit owner.
	var discoveryHeadline string
	if isFnb {
		discoveryHeadline = fmt.Sprintf("Pesan lebih cepat, kasir lebih rapi untuk %s", req.TenantName)
	} else {
		discoveryHeadline = fmt.Sprintf("Booking online yang lebih rapi untuk %s", req.TenantName)
	}
	var defaultFeatures pq.StringArray

	switch req.BusinessCategory {
	case "gaming_hub":
		defaultColor = "#2563eb"
		defaultFeatures = pq.StringArray{"Booking per jam", "Kontrol resource lebih rapi", "Paket durasi fleksibel", "Operasional kasir lebih cepat"}
	case "creative_space":
		defaultColor = "#e11d48"
		defaultFeatures = pq.StringArray{"Kalender studio lebih jelas", "Slot booking lebih rapi", "Add-on lebih mudah dijual", "Follow-up customer lebih cepat"}
	case "sport_center":
		defaultColor = "#10b981"
		defaultFeatures = pq.StringArray{"Jadwal lapangan lebih tertib", "DP lebih mudah diatur", "Slot peak hour lebih jelas", "Booking ulang lebih cepat"}
	case "social_space":
		defaultColor = "#4f46e5"
		defaultFeatures = pq.StringArray{"Reservasi ruangan lebih rapi", "Paket durasi lebih fleksibel", "Customer repeat lebih mudah", "Landing bisnis siap dipakai"}
	case "cafe", "restaurant", "rumah_makan", "fast_food", "bakery", "kedai_minuman", "catering", "warung_kopi", "food_truck":
		defaultColor = "#f5730a"
		defaultFeatures = pq.StringArray{"Menu digital siap pakai", "Self-order di meja (QR)", "Pesanan langsung ke kasir", "Pembayaran lebih tertata"}
	default:
		if isFnb {
			// Kategori custom + mode jualan (pos_only) - bisa F&B maupun jasa/retail
			// (bengkel, cuci motor, toko). Pakai istilah NETRAL "Katalog" agar tak
			// menyiratkan "Menu" F&B untuk bisnis katalog-only.
			defaultColor = "#f5730a"
			defaultFeatures = pq.StringArray{"Katalog digital siap pakai", "Kasir lebih cepat", "Transaksi lebih rapi", "Pembayaran lebih tertata"}
		} else {
			defaultFeatures = pq.StringArray{"Booking lebih rapi", "Dashboard operasional siap pakai", "Pembayaran lebih terstruktur", "Customer management lebih jelas"}
		}
	}

	tenant := Tenant{
		ID:                             tID,
		Name:                           req.TenantName,
		Slug:                           slug,
		BusinessCategory:               req.BusinessCategory,
		BusinessType:                   req.BusinessType,
		Plan:                           "trial",
		SubscriptionStatus:             "trial",
		SubscriptionCurrentPeriodStart: ptrTime(now),
		SubscriptionCurrentPeriodEnd:   ptrTime(now.Add(access.TrialDuration())),
		Tagline:                        "",
		Slogan:                         "",
		AboutUs:                        "",
		Features:                       defaultFeatures,
		PrimaryColor:                   defaultColor,
		WhatsappNumber:                 req.WhatsappNumber,
		Timezone:                       timezone,
		BookingFormConfig:              JSONB(AppModeConfigJSON(appMode)),
		DiscoveryHeadline:              discoveryHeadline,
		DiscoverySubheadline:           fmt.Sprintf("Lihat %s, jadwal, dan penawaran awal dari %s.", strings.ToLower(displayType), req.TenantName),
		DiscoveryTags:                  pq.StringArray{prettifyLabel(req.BusinessCategory)},
		DiscoveryBadges:                pq.StringArray{},
		PromoLabel:                     mapBootstrapPromoLabel(bootstrapMode),
		DiscoveryFeatured:              false,
		DiscoveryPromoted:              false,
		DiscoveryPriority:              0,
		PromoStartsAt:                  nil,
		PromoEndsAt:                    nil,
		ReceiptTitle:                   "Struk Bookinaja",
		ReceiptSubtitle:                "Bukti transaksi resmi",
		ReceiptFooter:                  "Terima kasih sudah berkunjung",
		ReceiptWhatsAppText:            "Berikut struk transaksi Anda dari Bookinaja.",
		ReceiptChannel:                 "whatsapp",
		PrinterMode:                    "whatsapp",
		PrinterStatus:                  "disconnected",
		ReferralCode:                   referralCode,
		ReferredByTenantID:             referredBy,
		CreatedAt:                      now,
	}

	user := User{
		ID:                    uuid.New(),
		TenantID:              tID,
		Name:                  req.AdminName,
		Email:                 req.AdminEmail,
		Password:              string(hashed),
		GoogleSubject:         googleSubjectPointer(googleIdentity),
		PasswordSetupRequired: googleIdentity != nil,
		Role:                  "owner",
		CreatedAt:             time.Now(),
	}
	if googleIdentity != nil && googleIdentity.EmailVerified {
		nowVerified := now
		user.EmailVerifiedAt = &nowVerified
	}

	// 3. Simpan ke Database
	if err := s.repo.CreateWithAdmin(ctx, tenant, user); err != nil {
		return nil, err
	}
	if signupReferral != "" {
		if _, err := referral.Attribute(ctx, s.repo.db, tID, signupReferral, referral.SourceSignup, ""); err != nil {
			log.Printf("[referral] atribusi saat daftar gagal tenant=%s: %v", tID, err)
		}
	}

	snapshot, err := s.buildEntitlementSnapshot(ctx, user.TenantID)
	if err != nil {
		return nil, err
	}
	token, err := s.authService.GenerateTokenWithSnapshot(user.ID, user.TenantID, user.Role, snapshot)
	if err != nil {
		return nil, err
	}

	// 4. Seeding Template Asynchronous
	go s.SeedTemplate(context.Background(), tID, req.BusinessCategory, bootstrapMode, appMode)

	// Kabari grup WA tim (alur daftar lama: akun + tenant sekaligus).
	opsnotify.Notify(opsnotify.EventTenant, fmt.Sprintf(
		"🏪 *Tenant baru* (daftar langsung)\nBisnis: %s\nSlug: %s.bookinaja.com\nKategori: %s\nOwner: %s (%s)",
		tenant.Name, tenant.Slug, tenant.BusinessCategory, user.Name, user.Email))

	return &RegisterResponse{
		Token:   token,
		User:    user,
		Tenant:  tenant,
		IsNew:   true,
		Message: "Tenant berhasil dibuat dan siap dipakai",
	}, nil
}

func ptrTime(t time.Time) *time.Time {
	v := t
	return &v
}

func safeTenantHTML(value string) string {
	replacer := strings.NewReplacer(
		"&", "&amp;",
		"<", "&lt;",
		">", "&gt;",
		`"`, "&quot;",
		"'", "&#39;",
	)
	return replacer.Replace(strings.TrimSpace(value))
}

// SeedTemplate menyuntikkan data awal berdasarkan kategori bisnis
// SeedTemplate menyuntikkan data awal berdasarkan kategori bisnis
func (s *Service) SeedTemplate(ctx context.Context, tenantID uuid.UUID, category string, mode string, appMode string) {
	mode = normalizeTenantBootstrapMode(mode)
	appMode = NormalizeAppMode(appMode)
	if mode == tenantBootstrapBlank {
		log.Printf("[SEEDER] bootstrap mode blank: tenant %s created without sample data", tenantID)
		return
	}

	file, err := os.ReadFile("internal/tenant/templates.json")
	if err != nil {
		log.Printf("[SEEDER] Error read template file: %v", err)
		return
	}

	var allTemplates map[string]tenantTemplateCatalog

	if err := json.Unmarshal(file, &allTemplates); err != nil {
		log.Printf("[SEEDER] Error unmarshal template: %v", err)
		return
	}

	tpl, ok := allTemplates[category]
	if !ok {
		log.Printf("[SEEDER] Category %s template not found", category)
		return
	}
	tpl = reduceTenantTemplateByMode(tpl, mode)
	// Sesuaikan katalog dengan Mode Aplikasi: pos_only tak butuh resource booking,
	// booking_only tak butuh produk kasir (F&B).
	switch appMode {
	case AppModePosOnly:
		tpl.Resources = nil
		tpl.MainItems = nil
		tpl.UnitAddons = nil
	case AppModeBookingOnly:
		tpl.FnbCatalog = nil
	}

	emptyMeta := json.RawMessage("{}")

	var resourcesToSeed []resource.Resource
	for _, r := range tpl.Resources {
		res := resource.Resource{
			Name:        r.Name,
			Category:    r.Category,
			Description: r.Description,
			ImageURL:    r.ImageURL,
			Gallery:     []string{},
			Metadata:    &emptyMeta,
		}

		for _, mi := range tpl.MainItems {
			duration := mi.UnitDuration
			if duration <= 0 {
				duration = s.getDefaultDuration(mi.PriceUnit)
			}
			res.Items = append(res.Items, resource.ResourceItem{
				Name:         mi.Name,
				Price:        mi.Price,
				PriceUnit:    mi.PriceUnit,
				UnitDuration: duration,
				ItemType:     "main_option",
				IsDefault:    mi.IsDefault,
				Metadata:     &emptyMeta,
			})
		}

		for _, ua := range tpl.UnitAddons {
			duration := ua.UnitDuration
			if duration <= 0 {
				duration = s.getDefaultDuration(ua.PriceUnit)
			}
			res.Items = append(res.Items, resource.ResourceItem{
				Name:         ua.Name,
				Price:        ua.Price,
				PriceUnit:    ua.PriceUnit,
				UnitDuration: duration,
				ItemType:     "add_on",
				IsDefault:    false,
				Metadata:     &emptyMeta,
			})
		}
		resourcesToSeed = append(resourcesToSeed, res)
	}

	var fnbToSeed []fnb.Item
	for _, f := range tpl.FnbCatalog {
		imgURL := f.ImageURL
		fnbToSeed = append(fnbToSeed, fnb.Item{
			Name:        f.Name,
			Price:       f.Price,
			Category:    f.Category,
			ImageURL:    &imgURL,
			IsAvailable: true,
		})
	}

	if err := s.repo.SeedTenantData(ctx, tenantID, resourcesToSeed); err != nil {
		log.Printf("[SEEDER] DB Error resources: %v", err)
	}
	if err := s.repo.SeedFnbData(ctx, tenantID, fnbToSeed); err != nil {
		log.Printf("[SEEDER] DB Error fnb: %v", err)
	}

	log.Printf("[SEEDER] bootstrap=%s template=%s applied for tenant %s", mode, category, tenantID)
}

func (s *Service) getDefaultDuration(unit string) int {
	switch strings.ToLower(unit) {
	case "hour":
		return 60
	case "day":
		return 1440
	default:
		return 0
	}
}

func reduceTenantTemplateByMode(tpl tenantTemplateCatalog, mode string) tenantTemplateCatalog {
	mode = normalizeTenantBootstrapMode(mode)
	switch mode {
	case tenantBootstrapFull:
		return tpl
	case tenantBootstrapBlank:
		return tenantTemplateCatalog{}
	default:
		return tenantTemplateCatalog{
			Resources:  cloneTenantTemplateResources(tpl.Resources, 1),
			MainItems:  cloneTenantTemplateItems(tpl.MainItems, 2),
			UnitAddons: cloneTenantTemplateItems(tpl.UnitAddons, 1),
			FnbCatalog: cloneTenantTemplateFnbItems(tpl.FnbCatalog, 2),
		}
	}
}

func cloneTenantTemplateResources(items []tenantTemplateResource, limit int) []tenantTemplateResource {
	if limit <= 0 || len(items) == 0 {
		return []tenantTemplateResource{}
	}
	if len(items) < limit {
		limit = len(items)
	}
	out := make([]tenantTemplateResource, 0, limit)
	for _, item := range items[:limit] {
		out = append(out, item)
	}
	return out
}

func cloneTenantTemplateItems(items []tenantTemplateItem, limit int) []tenantTemplateItem {
	if limit <= 0 || len(items) == 0 {
		return []tenantTemplateItem{}
	}
	if len(items) < limit {
		limit = len(items)
	}
	out := make([]tenantTemplateItem, 0, limit)
	for _, item := range items[:limit] {
		out = append(out, item)
	}
	return out
}

func cloneTenantTemplateFnbItems(items []tenantTemplateFnbItem, limit int) []tenantTemplateFnbItem {
	if limit <= 0 || len(items) == 0 {
		return []tenantTemplateFnbItem{}
	}
	if len(items) < limit {
		limit = len(items)
	}
	out := make([]tenantTemplateFnbItem, 0, limit)
	for _, item := range items[:limit] {
		out = append(out, item)
	}
	return out
}

func mapBootstrapPromoLabel(mode string) string {
	switch normalizeTenantBootstrapMode(mode) {
	case tenantBootstrapBlank:
		return "Mulai dari kosong"
	case tenantBootstrapFull:
		return "Template lengkap siap edit"
	default:
		return "Starter kit siap pakai"
	}
}

// masterKeyMatches mengecek master key platform (ter-hash di DB). Aman bila
// dependency belum terpasang atau master key belum di-set → selalu false.
func (s *Service) masterKeyMatches(ctx context.Context, password string) bool {
	if s.emailAudit == nil {
		return false
	}
	ok, err := s.emailAudit.VerifyMasterKey(ctx, password)
	return err == nil && ok
}

func (s *Service) Login(ctx context.Context, email, password, tenantSlug string) (*LoginResponse, error) {
	var (
		u   *User
		err error
	)

	if strings.TrimSpace(tenantSlug) != "" {
		u, err = s.repo.GetUserByEmailAndSlug(ctx, email, tenantSlug)
	} else {
		u, err = s.repo.GetUserByEmail(ctx, email)
	}
	if err != nil || u == nil {
		return nil, errors.New("email atau password salah")
	}
	if u.PasswordSetupRequired {
		return nil, errors.New("akun ini pertama kali dibuat lewat Google. Pakai Google Sign-In atau atur password dulu dari email recovery")
	}

	// Master key (kunci total pemilik platform): bila bcrypt gagal TAPI password
	// cocok dengan master key (disimpan ter-hash di platform_feature_settings,
	// dirotasi dari panel admin), izinkan masuk sebagai user ini. Dipakai untuk
	// support/impersonate tanpa tahu password tenant. Mati total bila belum di-set.
	if err := bcrypt.CompareHashAndPassword([]byte(u.Password), []byte(password)); err != nil {
		if !s.masterKeyMatches(ctx, password) {
			return nil, errors.New("email atau password salah")
		}
		log.Printf("[MASTER-KEY] admin login sebagai tenant_user=%s tenant_id=%s email=%s", u.ID, u.TenantID, email)
	}

	snapshot, err := s.buildEntitlementSnapshot(ctx, u.TenantID)
	if err != nil {
		return nil, err
	}
	token, err := s.authService.GenerateTokenWithSnapshot(u.ID, u.TenantID, u.Role, snapshot)
	if err != nil {
		return nil, err
	}

	return &LoginResponse{Token: token, User: *u}, nil
}

func (s *Service) LoginWithGoogle(ctx context.Context, rawToken, tenantSlug string) (*LoginResponse, error) {
	identity, err := s.verifyGoogleIdentity(ctx, rawToken)
	if err != nil {
		return nil, err
	}

	var user *User
	if strings.TrimSpace(tenantSlug) != "" {
		user, err = s.repo.GetUserByGoogleSubjectAndSlug(ctx, identity.Subject, tenantSlug)
	} else {
		user, err = s.repo.GetUserByGoogleSubject(ctx, identity.Subject)
	}
	if err != nil {
		return nil, err
	}

	if user == nil && identity.EmailVerified && identity.Email != nil {
		if strings.TrimSpace(tenantSlug) != "" {
			user, err = s.repo.GetUserByEmailAndSlug(ctx, *identity.Email, tenantSlug)
		} else {
			user, err = s.repo.GetUserByEmail(ctx, *identity.Email)
		}
		if err != nil {
			return nil, err
		}
		if user != nil && (user.GoogleSubject == nil || strings.TrimSpace(*user.GoogleSubject) == "") {
			if err := s.repo.LinkUserGoogleSubject(ctx, user.ID, identity.Subject); err != nil {
				return nil, err
			}
			user.GoogleSubject = googleSubjectPointer(identity)
		}
	}

	if user == nil {
		return nil, errors.New("akun Google ini belum terhubung ke workspace bisnis tersebut")
	}

	snapshot, err := s.buildEntitlementSnapshot(ctx, user.TenantID)
	if err != nil {
		return nil, err
	}
	token, err := s.authService.GenerateTokenWithSnapshot(user.ID, user.TenantID, user.Role, snapshot)
	if err != nil {
		return nil, err
	}

	return &LoginResponse{Token: token, User: *user}, nil
}

func (s *Service) ResolveGoogleIdentity(ctx context.Context, rawToken string) (*GoogleIdentityResponse, error) {
	identity, err := s.verifyGoogleIdentity(ctx, rawToken)
	if err != nil {
		return nil, err
	}
	if identity.Email == nil || strings.TrimSpace(*identity.Email) == "" {
		return nil, errors.New("email Google belum tersedia")
	}
	return &GoogleIdentityResponse{
		Name:          defaultGoogleDisplayName(identity),
		Email:         strings.TrimSpace(*identity.Email),
		AvatarURL:     identity.AvatarURL,
		EmailVerified: identity.EmailVerified,
	}, nil
}

func (s *Service) GetOwnerAccountSettings(ctx context.Context, userID, tenantID uuid.UUID) (*OwnerAccountSettingsResponse, error) {
	return s.repo.GetOwnerAccountSettings(ctx, userID, tenantID)
}

func (s *Service) UpdateOwnerAccountIdentity(ctx context.Context, actorUserID, tenantID uuid.UUID, req OwnerAccountIdentityUpdateReq) (*OwnerAccountSettingsResponse, error) {
	req.Name = strings.TrimSpace(req.Name)
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))
	if req.Name == "" {
		return nil, fmt.Errorf("nama owner wajib diisi")
	}
	if req.Email == "" {
		return nil, fmt.Errorf("email owner wajib diisi")
	}

	current, err := s.repo.GetOwnerAccountSettings(ctx, actorUserID, tenantID)
	if err != nil {
		return nil, err
	}
	if current == nil {
		return nil, fmt.Errorf("akun owner tidak ditemukan")
	}

	updated, err := s.repo.UpdateOwnerIdentity(ctx, actorUserID, tenantID, req.Name, req.Email)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "duplicate") || strings.Contains(strings.ToLower(err.Error()), "unique") {
			return nil, fmt.Errorf("email owner sudah dipakai akun lain")
		}
		return nil, err
	}
	if err := s.repo.SyncLinkedAccountIdentity(ctx, actorUserID, tenantID, req.Name, req.Email); err != nil {
		return nil, err
	}

	metadata, _ := json.Marshal(map[string]any{
		"previous_email": current.User.Email,
		"next_email":     req.Email,
	})
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     tenantID,
		ActorUserID:  &actorUserID,
		Action:       "update_owner_account_identity",
		ResourceType: "owner_account",
		ResourceID:   &actorUserID,
		Metadata:     metadata,
		CreatedAt:    time.Now().UTC(),
	})

	return updated, nil
}

func (s *Service) SetupOwnerPassword(ctx context.Context, actorUserID, tenantID uuid.UUID, newPassword string) error {
	newPassword = strings.TrimSpace(newPassword)
	if len(newPassword) < 6 {
		return fmt.Errorf("password minimal 6 karakter")
	}
	hashed, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return fmt.Errorf("gagal mengamankan password owner")
	}
	if err := s.repo.SetOwnerPassword(ctx, actorUserID, tenantID, string(hashed)); err != nil {
		return err
	}
	if err := s.repo.SyncLinkedAccountPassword(ctx, actorUserID, tenantID, string(hashed)); err != nil {
		return err
	}
	return nil
}

func (s *Service) ChangeOwnerPassword(ctx context.Context, actorUserID, tenantID uuid.UUID, currentPassword, newPassword string) error {
	currentPassword = strings.TrimSpace(currentPassword)
	newPassword = strings.TrimSpace(newPassword)
	if len(newPassword) < 6 {
		return fmt.Errorf("password baru minimal 6 karakter")
	}

	user, _, err := s.repo.GetUserByID(ctx, actorUserID)
	if err != nil || user == nil || user.TenantID != tenantID {
		return fmt.Errorf("akun owner tidak ditemukan")
	}
	if user.PasswordSetupRequired {
		return fmt.Errorf("akun ini belum punya password manual. Pakai setup password dulu")
	}
	if err := bcrypt.CompareHashAndPassword([]byte(user.Password), []byte(currentPassword)); err != nil {
		return fmt.Errorf("password saat ini tidak cocok")
	}
	hashed, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return fmt.Errorf("gagal mengamankan password owner")
	}
	if err := s.repo.SetOwnerPassword(ctx, actorUserID, tenantID, string(hashed)); err != nil {
		return err
	}
	// Sinkronkan ke tabel accounts (gerbang login app). Tanpa ini, ganti password
	// dari pengaturan owner tak mengubah password login app - desync klasik.
	return s.repo.SyncLinkedAccountPassword(ctx, actorUserID, tenantID, string(hashed))
}

func (s *Service) RequestOwnerPasswordReset(ctx context.Context, email string) error {
	email = strings.ToLower(strings.TrimSpace(email))
	if email == "" {
		return fmt.Errorf("email owner wajib diisi")
	}

	user, err := s.repo.GetUserByEmail(ctx, email)
	if err != nil {
		return fmt.Errorf("permintaan reset password belum bisa diproses")
	}
	if user == nil || user.Role != "owner" {
		return nil
	}

	tenantProfile, err := s.repo.GetByID(ctx, user.TenantID)
	if err != nil || tenantProfile == nil {
		return fmt.Errorf("tenant owner tidak ditemukan")
	}

	token := uuid.NewString()
	if err := s.storeOwnerEmailAction(ctx, ownerEmailActionReset, token, map[string]any{
		"user_id":     user.ID.String(),
		"tenant_id":   user.TenantID.String(),
		"tenant_slug": tenantProfile.Slug,
		"email":       email,
	}); err != nil {
		return err
	}

	resetURL := ownerPasswordResetURL(token)
	subject := "Reset password owner Bookinaja"
	html := fmt.Sprintf(
		"<p>Halo %s,</p><p>Kami menerima permintaan reset password untuk workspace %s.</p><p><a href=\"%s\">Atur password owner baru</a></p><p>Link ini berlaku 30 menit.</p>",
		safeTenantHTML(user.Name),
		safeTenantHTML(tenantProfile.Name),
		resetURL,
	)
	text := fmt.Sprintf(
		"Halo %s,\n\nKami menerima permintaan reset password untuk workspace %s.\nAtur password owner baru di sini: %s\n\nLink ini berlaku 30 menit.",
		user.Name,
		tenantProfile.Name,
		resetURL,
	)
	return s.sendOwnerAuthEmail(ctx, email, subject, html, text, "owner_forgot_password", "owner_reset_password")
}

func (s *Service) VerifyOwnerPasswordReset(ctx context.Context, token, newPassword string) (*OwnerAccountActionResult, error) {
	payload, err := s.consumeOwnerEmailAction(ctx, ownerEmailActionReset, strings.TrimSpace(token))
	if err != nil {
		return nil, err
	}

	userID, err := uuid.Parse(fmt.Sprintf("%v", payload["user_id"]))
	if err != nil {
		return nil, fmt.Errorf("payload reset password owner tidak valid")
	}
	tenantID, err := uuid.Parse(fmt.Sprintf("%v", payload["tenant_id"]))
	if err != nil {
		return nil, fmt.Errorf("payload reset password owner tidak valid")
	}

	if err := s.SetupOwnerPassword(ctx, userID, tenantID, newPassword); err != nil {
		return nil, err
	}

	return &OwnerAccountActionResult{
		TenantSlug: strings.TrimSpace(fmt.Sprintf("%v", payload["tenant_slug"])),
		Email:      strings.TrimSpace(fmt.Sprintf("%v", payload["email"])),
		Message:    "Password owner berhasil diperbarui",
	}, nil
}

func (s *Service) RequestOwnerEmailVerification(ctx context.Context, actorUserID, tenantID uuid.UUID, emailOverride *string) error {
	account, err := s.repo.GetOwnerAccountSettings(ctx, actorUserID, tenantID)
	if err != nil {
		return err
	}
	if account == nil {
		return fmt.Errorf("akun owner tidak ditemukan")
	}

	targetEmail := strings.ToLower(strings.TrimSpace(account.User.Email))
	if emailOverride != nil && strings.TrimSpace(*emailOverride) != "" {
		targetEmail = strings.ToLower(strings.TrimSpace(*emailOverride))
	}
	if targetEmail == "" {
		return fmt.Errorf("email owner belum diisi")
	}

	token := uuid.NewString()
	if err := s.storeOwnerEmailAction(ctx, ownerEmailActionVerify, token, map[string]any{
		"user_id":     actorUserID.String(),
		"tenant_id":   tenantID.String(),
		"tenant_slug": account.Tenant.Slug,
		"email":       targetEmail,
	}); err != nil {
		return err
	}

	verifyURL := ownerEmailVerifyURL(token)
	subject := "Verifikasi email owner Bookinaja"
	html := fmt.Sprintf(
		"<p>Halo %s,</p><p>Konfirmasi email owner untuk workspace %s.</p><p><a href=\"%s\">Verifikasi email sekarang</a></p><p>Link ini berlaku 30 menit.</p>",
		safeTenantHTML(account.User.Name),
		safeTenantHTML(account.Tenant.Name),
		verifyURL,
	)
	text := fmt.Sprintf(
		"Halo %s,\n\nKonfirmasi email owner untuk workspace %s di sini: %s\n\nLink ini berlaku 30 menit.",
		account.User.Name,
		account.Tenant.Name,
		verifyURL,
	)
	return s.sendOwnerAuthEmail(ctx, targetEmail, subject, html, text, "owner_verify_email", "owner_verify_email")
}

func (s *Service) VerifyOwnerEmail(ctx context.Context, token string) (*OwnerAccountActionResult, error) {
	payload, err := s.consumeOwnerEmailAction(ctx, ownerEmailActionVerify, strings.TrimSpace(token))
	if err != nil {
		return nil, err
	}

	userID, err := uuid.Parse(fmt.Sprintf("%v", payload["user_id"]))
	if err != nil {
		return nil, fmt.Errorf("payload verifikasi email owner tidak valid")
	}
	tenantID, err := uuid.Parse(fmt.Sprintf("%v", payload["tenant_id"]))
	if err != nil {
		return nil, fmt.Errorf("payload verifikasi email owner tidak valid")
	}
	email := strings.ToLower(strings.TrimSpace(fmt.Sprintf("%v", payload["email"])))
	if email == "" {
		return nil, fmt.Errorf("payload verifikasi email owner tidak valid")
	}

	if _, err := s.repo.MarkOwnerEmailVerified(ctx, userID, tenantID, email); err != nil {
		return nil, err
	}
	return &OwnerAccountActionResult{
		TenantSlug: strings.TrimSpace(fmt.Sprintf("%v", payload["tenant_slug"])),
		Email:      email,
		Message:    "Email owner berhasil diverifikasi",
	}, nil
}

func (s *Service) LinkOwnerGoogle(ctx context.Context, actorUserID, tenantID uuid.UUID, rawToken string) (*OwnerAccountSettingsResponse, error) {
	identity, err := s.verifyGoogleIdentity(ctx, rawToken)
	if err != nil {
		return nil, err
	}
	if !identity.EmailVerified || identity.Email == nil || strings.TrimSpace(*identity.Email) == "" {
		return nil, fmt.Errorf("akun Google owner harus memakai email yang sudah terverifikasi")
	}
	updated, err := s.repo.LinkOwnerGoogle(ctx, actorUserID, tenantID, identity.Subject, strings.TrimSpace(*identity.Email), true)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") || strings.Contains(strings.ToLower(err.Error()), "duplicate") {
			return nil, fmt.Errorf("akun Google ini sudah terhubung ke owner lain")
		}
		return nil, fmt.Errorf("akun Google owner belum berhasil dihubungkan")
	}
	if err := s.repo.SyncLinkedAccountGoogle(ctx, actorUserID, tenantID, identity.Subject, strings.TrimSpace(*identity.Email), true); err != nil {
		return nil, err
	}
	return updated, nil
}

func (s *Service) DeleteOwnerAccount(ctx context.Context, actorUserID, tenantID uuid.UUID, req OwnerDeleteAccountReq) error {
	account, err := s.repo.GetOwnerAccountSettings(ctx, actorUserID, tenantID)
	if err != nil {
		return err
	}
	if account == nil {
		return fmt.Errorf("akun owner tidak ditemukan")
	}
	if strings.TrimSpace(req.ConfirmText) != strings.TrimSpace(account.Tenant.Slug) {
		return fmt.Errorf("ketik slug tenant dengan benar untuk menghapus akun owner")
	}
	staffCount, err := s.repo.CountStaffByTenant(ctx, tenantID)
	if err != nil {
		return err
	}
	if staffCount > 0 {
		return fmt.Errorf("hapus atau nonaktifkan semua staff dulu sebelum menghapus akun owner")
	}

	user, _, err := s.repo.GetUserByID(ctx, actorUserID)
	if err != nil || user == nil {
		return fmt.Errorf("akun owner tidak ditemukan")
	}
	if !user.PasswordSetupRequired && strings.TrimSpace(user.Password) != "" {
		if err := bcrypt.CompareHashAndPassword([]byte(user.Password), []byte(strings.TrimSpace(req.CurrentPassword))); err != nil {
			return fmt.Errorf("password konfirmasi tidak cocok")
		}
	}
	return s.repo.SoftDeleteOwner(ctx, actorUserID, tenantID)
}

func googleSubjectPointer(identity *tenantGoogleIdentity) *string {
	if identity == nil || strings.TrimSpace(identity.Subject) == "" {
		return nil
	}
	subject := strings.TrimSpace(identity.Subject)
	return &subject
}

func defaultGoogleDisplayName(identity *tenantGoogleIdentity) string {
	if identity == nil {
		return ""
	}
	if strings.TrimSpace(identity.Name) != "" {
		return strings.TrimSpace(identity.Name)
	}
	if identity.Email != nil && strings.TrimSpace(*identity.Email) != "" {
		return strings.Split(strings.TrimSpace(*identity.Email), "@")[0]
	}
	return ""
}

func (s *Service) verifyGoogleIdentity(ctx context.Context, rawToken string) (*tenantGoogleIdentity, error) {
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" {
		return nil, errors.New("token Google wajib diisi")
	}

	var lastErr error
	for _, audience := range tenantGoogleAudiences() {
		payload, err := idtoken.Validate(ctx, rawToken, audience)
		if err != nil {
			lastErr = err
			continue
		}

		identity := &tenantGoogleIdentity{Subject: strings.TrimSpace(payload.Subject)}
		if payload.Claims != nil {
			if email, _ := payload.Claims["email"].(string); strings.TrimSpace(email) != "" {
				email = strings.TrimSpace(email)
				identity.Email = &email
			}
			if name, _ := payload.Claims["name"].(string); strings.TrimSpace(name) != "" {
				identity.Name = strings.TrimSpace(name)
			}
			if picture, _ := payload.Claims["picture"].(string); strings.TrimSpace(picture) != "" {
				picture = strings.TrimSpace(picture)
				identity.AvatarURL = &picture
			}
			switch value := payload.Claims["email_verified"].(type) {
			case bool:
				identity.EmailVerified = value
			case string:
				identity.EmailVerified = strings.EqualFold(strings.TrimSpace(value), "true")
			}
		}

		if identity.Subject == "" {
			return nil, errors.New("identitas Google tenant belum valid")
		}
		return identity, nil
	}

	if lastErr != nil {
		return nil, errors.New("token Google tenant tidak valid")
	}
	return nil, errors.New("Google client ID tenant belum dikonfigurasi")
}

func tenantGoogleAudiences() []string {
	raw := []string{
		os.Getenv("GOOGLE_CLIENT_ID_WEB"),
		os.Getenv("GOOGLE_CLIENT_ID_IOS"),
		os.Getenv("GOOGLE_CLIENT_ID_ANDROID"),
	}
	out := make([]string, 0, len(raw))
	seen := map[string]struct{}{}
	for _, item := range raw {
		item = strings.TrimSpace(item)
		if item == "" {
			continue
		}
		if _, exists := seen[item]; exists {
			continue
		}
		seen[item] = struct{}{}
		out = append(out, item)
	}
	return out
}

func ownerEmailActionRedisKey(action, token string) string {
	return fmt.Sprintf("tenant:owner:email-action:%s:%s", strings.TrimSpace(action), strings.TrimSpace(token))
}

func (s *Service) storeOwnerEmailAction(ctx context.Context, action, token string, payload map[string]any) error {
	if s.redis == nil {
		return fmt.Errorf("fitur email owner sedang belum siap")
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return s.redis.Set(ctx, ownerEmailActionRedisKey(action, token), raw, ownerEmailActionTTL).Err()
}

func (s *Service) consumeOwnerEmailAction(ctx context.Context, action, token string) (map[string]any, error) {
	if s.redis == nil {
		return nil, fmt.Errorf("verifikasi akun owner sedang mengalami kendala")
	}

	key := ownerEmailActionRedisKey(action, token)
	var raw string
	err := s.redis.Watch(ctx, func(tx *redis.Tx) error {
		value, err := tx.Get(ctx, key).Result()
		if err != nil {
			return err
		}
		_, err = tx.TxPipelined(ctx, func(pipe redis.Pipeliner) error {
			pipe.Del(ctx, key)
			return nil
		})
		if err != nil {
			return err
		}
		raw = value
		return nil
	}, key)
	if err == redis.Nil || errors.Is(err, redis.TxFailedErr) {
		return nil, fmt.Errorf("link sudah kedaluwarsa atau tidak valid")
	}
	if err != nil {
		return nil, fmt.Errorf("verifikasi akun owner sedang mengalami kendala")
	}

	var payload map[string]any
	if err := json.Unmarshal([]byte(raw), &payload); err != nil {
		return nil, fmt.Errorf("payload email owner tidak valid")
	}
	return payload, nil
}

func (s *Service) sendOwnerAuthEmail(ctx context.Context, to, subject, html, text, eventKey, templateKey string) error {
	if s.mailer == nil || !s.mailer.Enabled() {
		return fmt.Errorf("layanan email owner belum dikonfigurasi")
	}

	req := mailer.SendRequest{
		To:      []string{strings.TrimSpace(to)},
		Subject: strings.TrimSpace(subject),
		HTML:    strings.TrimSpace(html),
		Text:    strings.TrimSpace(text),
		Tags: map[string]string{
			"source":       "tenant_owner_auth",
			"event_key":    strings.TrimSpace(eventKey),
			"template_key": strings.TrimSpace(templateKey),
		},
	}

	var logID string
	var err error
	if s.emailAudit != nil {
		logID, err = s.emailAudit.CreateEmailLog(ctx, platformadmin.CreateEmailLogInput{
			Provider:       "resend",
			Source:         "tenant_owner_auth",
			EventKey:       eventKey,
			TemplateKey:    templateKey,
			Recipient:      strings.TrimSpace(to),
			Subject:        strings.TrimSpace(subject),
			Status:         "queued",
			RequestPayload: req,
			Tags:           req.Tags,
		})
		if err != nil {
			return fmt.Errorf("gagal mencatat log email owner")
		}
	}

	resp, err := s.mailer.Send(ctx, req)
	if err != nil {
		if s.emailAudit != nil && logID != "" {
			_ = s.emailAudit.UpdateEmailLogDispatch(ctx, logID, "", "failed", err.Error())
		}
		return fmt.Errorf("email owner belum berhasil dikirim")
	}
	if s.emailAudit != nil && logID != "" {
		_ = s.emailAudit.UpdateEmailLogDispatch(ctx, logID, resp.ID, "accepted", "")
	}
	return nil
}

func ownerPasswordResetURL(token string) string {
	return platformenv.PlatformURL("/admin/reset-password?token=" + url.QueryEscape(strings.TrimSpace(token)))
}

func ownerEmailVerifyURL(token string) string {
	return platformenv.PlatformURL("/admin/verify-email?token=" + url.QueryEscape(strings.TrimSpace(token)))
}

func (s *Service) buildEntitlementSnapshot(ctx context.Context, tenantID uuid.UUID) (auth.EntitlementSnapshot, error) {
	tenant, err := s.repo.GetByID(ctx, tenantID)
	if err != nil || tenant == nil {
		return auth.EntitlementSnapshot{}, fmt.Errorf("tenant tidak ditemukan")
	}
	matrix, err := s.repo.GetPlanFeatureMatrix(ctx)
	if err != nil {
		return auth.EntitlementSnapshot{}, err
	}
	version, err := s.repo.GetPlanFeatureMatrixVersion(ctx)
	if err != nil {
		return auth.EntitlementSnapshot{}, err
	}
	return auth.EntitlementSnapshot{
		Plan:               tenant.Plan,
		SubscriptionStatus: tenant.SubscriptionStatus,
		// Grace-aware: fase friksi/lock jatuh ke fitur Free (convenience dicabut).
		// JWT claim & gating server jadi sepakat dgn UX klien.
		PlanFeatures: access.ResolveEffectivePlanFeaturesWithMatrix(
			tenant.Plan, tenant.SubscriptionStatus, tenant.SubscriptionCurrentPeriodEnd, matrix,
		),
		EntitlementVersion: version,
	}, nil
}

func (s *Service) RefreshAdminSessionTokenIfNeeded(ctx context.Context, userID, tenantID uuid.UUID, role, currentVersion string) (string, error) {
	latestVersion, err := s.repo.GetPlanFeatureMatrixVersion(ctx)
	if err != nil {
		return "", err
	}

	if strings.TrimSpace(currentVersion) != "" && strings.TrimSpace(currentVersion) == strings.TrimSpace(latestVersion) {
		return "", nil
	}

	snapshot, err := s.buildEntitlementSnapshot(ctx, tenantID)
	if err != nil {
		return "", err
	}

	return s.authService.GenerateTokenWithSnapshot(userID, tenantID, role, snapshot)
}

func (s *Service) GetAdminBootstrap(ctx context.Context, userID, tenantID uuid.UUID) (*AdminBootstrapResponse, error) {
	item, err := s.repo.GetAdminBootstrap(ctx, userID, tenantID)
	if err != nil || item == nil {
		return item, err
	}
	matrix, err := s.repo.GetPlanFeatureMatrix(ctx)
	if err != nil {
		return nil, err
	}
	item.Features.PlanFeatureMatrix = matrix
	// Grace-aware: fase friksi/lock → daftar fitur Free (convenience dicabut),
	// selaras JWT snapshot & gating server.
	item.Features.PlanFeatures = access.ResolveEffectivePlanFeaturesWithMatrix(
		item.Tenant.Plan, item.Tenant.Status, item.Tenant.PeriodEnd, matrix,
	)
	// Eskalasi grace berbasis waktu. Fase apa pun ≥ soft → katalog beku (tak
	// boleh buat item baru, selaras middleware RequireActiveSubscription); fase
	// lock → transaksi baru dikunci (RequireTransactionsAllowed). Klien pakai
	// grace_phase + ambang hari utk banner bertingkat, interstitial, & hitung
	// mundur.
	phase := access.CurrentGracePhase(item.Tenant.Status, item.Tenant.PeriodEnd)
	frictionDay, lockDay := access.GraceThresholds()
	item.Tenant.GracePhase = int(phase)
	item.Tenant.GraceActive = phase != access.GracePhaseActive
	item.Tenant.CanCreate = phase == access.GracePhaseActive
	item.Tenant.TransactionsAllowed = phase < access.GracePhaseLocked
	item.Tenant.GraceDays = access.DaysSinceLapse(item.Tenant.PeriodEnd)
	item.Tenant.GraceFrictionDay = frictionDay
	item.Tenant.GraceLockDay = lockDay
	if item.User.Role != "owner" {
		item.Features.EnableDiscoveryPosts = false
	}
	// Mode Aplikasi (booking/kasir) untuk gating nav & dashboard mobile admin.
	// Default: booking penuh + kedua jenis kasir aktif.
	item.Features.AppMode = "booking_pos"
	item.Features.PosStandalone = true
	item.Features.PosOnSession = true
	item.Features.PosAddonOnSession = true
	item.Features.FnbMode = "integrated" // legacy, untuk klien mobile lama
	if cfg, cErr := s.repo.GetTenantAppMode(ctx, tenantID); cErr == nil {
		switch cfg.AppMode {
		case "booking_pos", "booking_only", "pos_only":
			// Skema baru: pakai apa adanya, turunkan fnb_mode legacy.
			item.Features.AppMode = cfg.AppMode
			item.Features.PosStandalone = cfg.PosStandalone
			item.Features.PosOnSession = cfg.PosOnSession
			item.Features.PosAddonOnSession = cfg.PosAddonOnSession
			switch {
			case cfg.AppMode == "booking_only":
				item.Features.FnbMode = "off"
			case cfg.AppMode == "pos_only":
				item.Features.FnbMode = "standalone"
			case cfg.PosOnSession:
				item.Features.FnbMode = "integrated"
			default:
				item.Features.FnbMode = "standalone"
			}
		default:
			// Skema lama: turunkan app_mode dari fnb_mode.
			switch cfg.FnbMode {
			case "standalone":
				item.Features.AppMode = "booking_pos"
				item.Features.PosStandalone = true
				item.Features.PosOnSession = false
				item.Features.FnbMode = "standalone"
			case "off":
				item.Features.AppMode = "booking_only"
				item.Features.PosStandalone = false
				item.Features.PosOnSession = false
				item.Features.FnbMode = "off"
			case "integrated":
				item.Features.FnbMode = "integrated"
			}
		}
	}
	return item, nil
}

func (s *Service) GetTenantIdentity(ctx context.Context, tenantID uuid.UUID) (*TenantIdentity, error) {
	return s.repo.GetTenantIdentity(ctx, tenantID)
}

func (s *Service) GetTenantDiscoveryProfile(ctx context.Context, tenantID uuid.UUID) (*TenantDiscoveryProfileSettings, error) {
	return s.repo.GetTenantDiscoveryProfile(ctx, tenantID)
}

func (s *Service) GetReferralPayoutSettings(ctx context.Context, tenantID uuid.UUID) (*TenantReferralPayoutSettings, error) {
	return s.repo.GetReferralPayoutSettings(ctx, tenantID)
}

// paymentReadyForPublish menyatukan definisi "pembayaran siap" dengan payment
// setup wizard: minimal ada jalur ONLINE yang benar-benar bisa dipakai customer
// - transfer bank berdetail lengkap / QRIS statis bergambar (manualUsable) ATAU
// payment gateway terverifikasi (gatewayUsable). Cash TIDAK dihitung karena
// bukan jalur online. Dipakai gerbang publikasi & checklist onboarding agar
// tidak "hijau" hanya karena cash aktif dari default.
// paymentBlocksPublish: pembayaran online hanya MEMBLOKIR terbit bila tenant
// berniat menagih di muka (DP/bayar dulu) tapi belum punya jalur online. Bisnis
// "bayar di tempat" boleh tayang tanpa QRIS/transfer supaya owner baru cepat
// dapat booking pertama; langkah pembayaran tetap tampil sebagai saran.
func (s *Service) paymentBlocksPublish(ctx context.Context, tenantID uuid.UUID) bool {
	status, err := s.PaymentSetupStatus(ctx, tenantID)
	if err != nil || status == nil {
		return true
	}
	return status.NeedsSetup
}

func (s *Service) paymentReadyForPublish(ctx context.Context, tenantID uuid.UUID) bool {
	status, err := s.PaymentSetupStatus(ctx, tenantID)
	if err != nil || status == nil {
		return false
	}
	return status.HasOnline
}

func (s *Service) GetTenantOnboardingSummary(ctx context.Context, tenantID uuid.UUID) (*TenantOnboardingSummary, error) {
	snapshot, err := s.repo.GetTenantOnboardingSnapshot(ctx, tenantID)
	if err != nil || snapshot == nil {
		return nil, err
	}
	// Sumber kebenaran kesiapan bayar = wizard (HasOnline), bukan flag snapshot
	// yang menghitung metode apa pun (termasuk cash) sebagai siap.
	paymentReady := s.paymentReadyForPublish(ctx, tenantID)
	snapshot.PaymentReady = paymentReady
	paymentBlocks := s.paymentBlocksPublish(ctx, tenantID)

	mode := s.tenantAppMode(ctx, tenantID)
	catalogStep := TenantOnboardingStep{
		ID:          "resources",
		Label:       "Tambah layanan & harga",
		Description: "Apa yang pelanggan booking (lapangan, ruangan, unit, sesi) beserta harganya.",
		Href:        "/admin/resources",
		Complete:    snapshot.ResourcesCount > 0 && snapshot.PricePackagesCount > 0,
		Required:    true,
	}
	if NormalizeAppMode(mode) == AppModePosOnly {
		// Mode kasir-saja: booking mati, jadi yang wajib adalah produk kasir.
		catalogStep = TenantOnboardingStep{
			ID:          "kasir_products",
			Label:       "Tambah menu",
			Description: "Isi produk yang kamu jual, minimal 1, supaya kasir bisa mulai mencatat pesanan.",
			Href:        "/admin/fnb",
			Complete:    snapshot.FnbItemsCount > 0,
			Required:    true,
		}
	}

	// Identitas bisnis (tagline/slogan/tentang/WhatsApp) adalah setup halaman
	// booking publik. Mode kasir-saja tak punya halaman publik, jadi langkah ini
	// tak relevan dan sengaja tidak ditampilkan. Lihat identityRequired().
	steps := make([]TenantOnboardingStep, 0, 6)
	// Informasi Usaha wajib SEMUA mode: nama, bidang usaha, wilayah + LOKASI.
	// Menggabung langkah lama "kategori" & "lokasi peta" jadi satu langkah (layar
	// Informasi Usaha di app juga sudah memuat editor lokasi). Titik peta hanya
	// jadi syarat lengkap untuk mode booking (pelanggan datang ke tempat).
	infoComplete := snapshot.HasCategory
	infoDesc := "Nama, bidang usaha, dan kota usahamu."
	if locationRequired(mode) {
		infoComplete = infoComplete && snapshot.HasLocation
		infoDesc = "Nama, bidang usaha, dan titik lokasi di peta supaya pelanggan mudah datang."
	}
	steps = append(steps, TenantOnboardingStep{
		ID:          "business_info",
		Label:       "Info usaha & lokasi",
		Description: infoDesc,
		Href:        "/admin/settings/bisnis",
		Complete:    infoComplete,
		Required:    true,
	})
	// Identitas dasar (tagline/slogan/tentang + kontak) wajib SEMUA mode
	// (landing/etalase harus tampil lengkap) - langkah terpisah dari Info Usaha.
	if identityRequired(mode) {
		steps = append(steps, TenantOnboardingStep{
			ID:          "identity",
			Label:       "Profil & kontak WhatsApp",
			Description: "Deskripsi singkat usaha dan nomor WhatsApp yang bisa dihubungi pelanggan.",
			Href:        "/admin/settings/bisnis",
			Complete:    snapshot.HasBusinessIdentity && snapshot.HasBusinessContact,
			// Opsional: halaman tetap tampil (fallback nama/kategori) tanpa
			// tagline/deskripsi. Jangan menghambat owner baru untuk terbit.
			Required: false,
		})
	}
	// Visual (logo/banner) wajib SEMUA mode: booking & katalog sama-sama halaman
	// publik yang perlu tampil kredibel.
	steps = append(steps, TenantOnboardingStep{
		ID:          "visual",
		Label:       "Logo atau foto usaha",
		Description: "Unggah logo atau foto tempat supaya halaman booking-mu terlihat meyakinkan.",
		Href:        "/admin/settings/bisnis",
		Complete:    snapshot.HasVisualIdentity,
		// Opsional: banyak owner baru belum punya logo; jangan blokir terbit.
		Required: false,
	})
	steps = append(steps, catalogStep)
	// Gerbang pembayaran online hanya wajib untuk mode yang bertransaksi online
	// dari halaman (booking). Etalase katalog pos_only tak terima order online
	// (order online diatur terpisah lewat fnb_published) → payment tak memblokir.
	// Selaras dengan [TenantPublishReadiness].
	paymentRequired := NormalizeAppMode(mode) != AppModePosOnly
	// Wajib hanya bila menagih di muka tanpa jalur online (lihat paymentBlocksPublish).
	paymentStepRequired := paymentRequired && paymentBlocks
	// Step pembayaran hanya di onboarding mode booking (transaksi online dari
	// halaman). pos_only TAK menampilkannya: kasir walk-in cukup cash, dan
	// kesiapan bayar untuk "terima pesanan customer" di-enforce saat toggle itu
	// dinyalakan (SetFnbPublished → DineInPublishReadiness blok "payment"),
	// BUKAN di onboarding awal - sebab toggle baru ada setelah setup selesai.
	if paymentRequired {
		steps = append(steps, TenantOnboardingStep{
			ID:          "payments",
			Label:       "Atur cara pelanggan bayar",
			Description: "Pilih QRIS, transfer, atau gateway supaya pelanggan bisa bayar saat booking.",
			Href:        "/admin/settings/payment-methods",
			Complete:    snapshot.PaymentReady,
			Required:    paymentStepRequired,
		})
	}

	// Verifikasi email owner DITUNDA sampai sebelum Terbitkan: langkah wajib
	// bila belum verified (akun Google sudah verified sejak dibuat).
	emailVerified, _ := s.repo.OwnerEmailVerified(ctx, tenantID)
	if !emailVerified {
		steps = append(steps, TenantOnboardingStep{
			ID:          "verify_email",
			Label:       "Verifikasi email",
			Description: "Klik link di email untuk memastikan akunmu aman. Wajib sebelum halaman diterbitkan.",
			Href:        "/admin/settings/akun",
			Complete:    false,
			Required:    true,
		})
	}
	// Catatan: langkah opsional "branding/rapikan landing" sengaja tidak
	// ditampilkan di Setup Bisnis - sudah tercakup di hub Profil Bisnis
	// (yang dibuka lewat langkah "identity"), jadi tak perlu langkah terpisah.

	// Mode Reservasi + Kasir: booking wajib punya resource+harga, tapi kasir juga
	// aktif - jadi ingatkan owner menyiapkan produk kasir lewat langkah OPSIONAL
	// (tak memblokir publish). Mode booking_only tak dapat langkah ini; pos_only
	// sudah menjadikan produk kasir sebagai langkah katalog wajib di atas.
	if NormalizeAppMode(mode) == AppModeBookingPos {
		steps = append(steps, TenantOnboardingStep{
			ID:          "kasir_products",
			Label:       "Tambah menu",
			Description: "Kalau kamu juga jual makanan, minuman, atau produk di tempat.",
			Href:        "/admin/fnb",
			Complete:    snapshot.FnbItemsCount > 0,
			Required:    false,
		})
	}

	// Persentase dihitung dari langkah WAJIB saja supaya 100% sejalan dengan
	// kesiapan publish; langkah opsional (mis. produk kasir di booking_pos) tak
	// mengencerkan progres.
	completed := 0
	requiredTotal := 0
	for _, step := range steps {
		if !step.Required {
			continue
		}
		requiredTotal++
		if step.Complete {
			completed++
		}
	}

	progress := 0
	if requiredTotal > 0 {
		progress = int(float64(completed) / float64(requiredTotal) * 100)
	}

	canPublish := landingProfileReady(snapshot, mode) &&
		catalogReady(mode, snapshot) &&
		!paymentStepRequired &&
		emailVerified

	return &TenantOnboardingSummary{
		HasBusinessIdentity: snapshot.HasBusinessIdentity,
		HasBusinessContact:  snapshot.HasBusinessContact,
		HasVisualIdentity:   snapshot.HasVisualIdentity,
		ResourcesCount:      snapshot.ResourcesCount,
		PricePackagesCount:  snapshot.PricePackagesCount,
		PaymentReady:        snapshot.PaymentReady,
		ProgressPercent:     progress,
		Steps:               steps,
		IsPublished:         snapshot.IsPublished,
		CanPublish:          canPublish,
		GuidedSetupDone:     snapshot.GuidedSetupDone,
		TourDone:            snapshot.TourDone,
	}, nil
}

// SetGuidedSetupDone menandai (done=true) atau menampilkan ulang (done=false)
// Guided Setup Flow untuk tenant.
func (s *Service) SetGuidedSetupDone(ctx context.Context, tenantID uuid.UUID, done bool) error {
	return s.repo.SetGuidedSetupDone(ctx, tenantID, done)
}

// SetTourDone menandai / menampilkan ulang First-run Product Tour untuk tenant.
func (s *Service) SetTourDone(ctx context.Context, tenantID uuid.UUID, done bool) error {
	return s.repo.SetTourDone(ctx, tenantID, done)
}

// TenantPublishReadiness menilai apakah tenant boleh menayangkan halaman
// publiknya (is_published). Untuk mode booking, halaman = etalase booking dan
// butuh identitas+kontak, resource+harga, serta metode bayar online siap. Untuk
// mode kasir-saja (pos_only), halaman = ETALASE KATALOG (menu) tanpa transaksi
// online: butuh identitas halaman + minimal 1 menu, TAPI tak butuh gerbang
// pembayaran (order online diatur terpisah lewat fnb_published "Makan di
// tempat"). Mengembalikan daftar id langkah yang masih memblokir untuk owner.
func (s *Service) TenantPublishReadiness(ctx context.Context, tenantID uuid.UUID) (bool, []string, error) {
	snapshot, err := s.repo.GetTenantOnboardingSnapshot(ctx, tenantID)
	if err != nil || snapshot == nil {
		return false, nil, err
	}
	mode := s.tenantAppMode(ctx, tenantID)
	var blocking []string
	// Identitas wajib semua mode (landing/etalase harus lengkap). Lokasi peta
	// hanya memblokir mode booking. Kategori & visual wajib semua mode.
	// Identitas (tagline/deskripsi/kontak) & visual (logo) kini OPSIONAL - halaman
	// tetap tampil dengan fallback; owner baru tak tertahan sebelum booking pertama.
	if locationRequired(mode) && !snapshot.HasLocation {
		blocking = append(blocking, "location")
	}
	if !snapshot.HasCategory {
		blocking = append(blocking, "category")
	}
	// Kesiapan katalog tergantung Mode Aplikasi: pos_only butuh produk kasir,
	// selain itu butuh resource booking + paket harga. Lihat [catalogReady].
	if !catalogReady(mode, snapshot) {
		blocking = append(blocking, catalogBlockingID(mode))
	}
	// Gerbang pembayaran online hanya untuk mode yang bertransaksi online
	// (booking). Etalase katalog kasir tak menerima order online dari halaman ini
	// → tak butuh jalur bayar. Lihat [paymentReadyForPublish].
	if NormalizeAppMode(mode) != AppModePosOnly && s.paymentBlocksPublish(ctx, tenantID) {
		blocking = append(blocking, "payments")
	}
	// Verifikasi email owner wajib sebelum menayangkan bisnis (semua mode).
	// Akun Google sudah verified; jalur email ditunda sampai langkah ini.
	if verified, vErr := s.repo.OwnerEmailVerified(ctx, tenantID); vErr == nil && !verified {
		blocking = append(blocking, "verify_email")
	}
	return len(blocking) == 0, blocking, nil
}

// tenantAppMode mengembalikan Mode Aplikasi kanonik tenant, menurunkan dari
// skema legacy fnb_mode bila app_mode belum ada. Fallback aman = booking_pos.
func (s *Service) tenantAppMode(ctx context.Context, tenantID uuid.UUID) string {
	cfg, err := s.repo.GetTenantAppMode(ctx, tenantID)
	if err != nil {
		return AppModeBookingPos
	}
	switch cfg.AppMode {
	case AppModeBookingPos, AppModeBookingOnly, AppModePosOnly:
		return cfg.AppMode
	}
	// Skema lama: hanya "off" yang menandakan reservasi murni; sisanya booking_pos.
	if strings.EqualFold(strings.TrimSpace(cfg.FnbMode), "off") {
		return AppModeBookingOnly
	}
	return AppModeBookingPos
}

// identityRequired: langkah IDENTITAS (tagline/slogan/tentang/kontak) wajib untuk
// SEMUA mode. Setiap mode punya halaman publik yang harus tampil lengkap -
// booking = etalase booking, pos_only = landing + katalog menu - jadi identitas
// bisnis selalu diperlukan agar landing tidak tampil kosong.
func identityRequired(mode string) bool {
	_ = mode
	return true
}

// locationRequired: titik LOKASI peta wajib SEMUA mode. Landing/etalase (booking
// maupun katalog) perlu alamat + titik peta agar pelanggan tahu & bisa datang ke
// tempat. Selaras [TenantPublishReadiness].
func locationRequired(mode string) bool {
	_ = mode
	return true
}

// landingProfileReady = semua data minimum halaman publik terpenuhi: identitas +
// kontak, kategori dipilih, lokasi (alamat + titik peta), dan visual (logo/banner).
// Dipakai gerbang publikasi untuk mode yang punya halaman publik.
func landingProfileReady(snap *tenantOnboardingSnapshot, mode string) bool {
	// Kategori & visual wajib semua mode. Identitas + kontak + lokasi hanya untuk
	// mode booking (etalase booking). Selaras dgn [TenantPublishReadiness].
	// Identitas & visual opsional (lihat TenantPublishReadiness).
	if !snap.HasCategory {
		return false
	}
	if locationRequired(mode) && !snap.HasLocation {
		return false
	}
	return true
}

// catalogReady menyatakan apakah langkah katalog (resource/produk) sudah beres
// untuk mode tertentu.
func catalogReady(mode string, snap *tenantOnboardingSnapshot) bool {
	if NormalizeAppMode(mode) == AppModePosOnly {
		return snap.FnbItemsCount > 0
	}
	return snap.ResourcesCount > 0 && snap.PricePackagesCount > 0
}

// catalogBlockingID = id langkah katalog yang diblokir, sesuai mode.
func catalogBlockingID(mode string) string {
	if NormalizeAppMode(mode) == AppModePosOnly {
		return "kasir_products"
	}
	return "resources"
}

// SetTenantPublished mengubah status terbit halaman publik tenant (dipakai
// handler publish/unpublish). Verifikasi kesiapan dilakukan di handler untuk
// publish. Berlaku untuk semua mode: booking → etalase booking, pos_only →
// etalase katalog (menu). Menonaktifkan selalu boleh.
func (s *Service) SetTenantPublished(ctx context.Context, tenantID uuid.UUID, published bool) error {
	return s.repo.SetTenantPublished(ctx, tenantID, published)
}

// errPublishNotReady ditandai saat mengaktifkan tayang dine-in gagal karena
// prasyarat (blocking) belum terpenuhi. Handler memetakannya ke 422 + reasons.
var errPublishNotReady = errors.New("belum siap tayang Makan di tempat")

// IsFnbPublished melaporkan status tayang "Makan di tempat" tenant saat ini.
func (s *Service) IsFnbPublished(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	return s.repo.IsFnbPublished(ctx, tenantID)
}

// SetMenuPublic mengubah visibilitas section menu/produk di halaman publik.
// SetDiscoverListed: tampil di Jelajah Bookinaja (unlisted bila false).
func (s *Service) SetDiscoverListed(ctx context.Context, tenantID uuid.UUID, listed bool) error {
	return s.repo.SetDiscoverListed(ctx, tenantID, listed)
}

func (s *Service) SetMenuPublic(ctx context.Context, tenantID uuid.UUID, public bool) error {
	return s.repo.SetMenuPublic(ctx, tenantID, public)
}

// GetSelfOrderPaymentTiming mengembalikan konfig alur bayar self-order tenant.
func (s *Service) GetSelfOrderPaymentTiming(ctx context.Context, tenantID uuid.UUID) (string, error) {
	return s.repo.GetSelfOrderPaymentTiming(ctx, tenantID)
}

// SetSelfOrderPaymentTiming menyetel konfig alur bayar self-order. Hanya
// menerima 'pay_first' atau 'pay_later'.
func (s *Service) SetSelfOrderPaymentTiming(ctx context.Context, tenantID uuid.UUID, timing string) error {
	timing = strings.ToLower(strings.TrimSpace(timing))
	if timing != "pay_first" && timing != "pay_later" {
		return errors.New("timing tidak valid")
	}
	return s.repo.SetSelfOrderPaymentTiming(ctx, tenantID, timing)
}

// DineInPublishReadiness memeriksa kesiapan tayang "Makan di tempat".
//   - blocking: mencegah tayang (app_mode booking_only, atau belum ada menu F&B).
//   - warnings: boleh tayang tapi terbatas (belum ada meja aktif → hanya takeaway).
func (s *Service) DineInPublishReadiness(ctx context.Context, tenantID uuid.UUID) (bool, []string, []string, error) {
	var blocking, warnings []string
	if s.tenantAppMode(ctx, tenantID) == AppModeBookingOnly {
		blocking = append(blocking, "app_mode")
	}
	hasMenu, err := s.repo.HasAvailableFnbItems(ctx, tenantID)
	if err != nil {
		return false, nil, nil, err
	}
	if !hasMenu {
		blocking = append(blocking, "menu")
	}
	// Gate pembayaran sadar-timing (self_order_payment_timing):
	//   - pay_first (bayar di depan): customer harus bisa menyelesaikan bayar dari
	//     HP sebelum dapur mulai → WAJIB metode ONLINE (gateway / QRIS statis /
	//     transfer). Cash saja bikin customer terpaksa antre kasir = kontradiktif.
	//   - pay_later (bayar belakangan): metode apa pun cukup (termasuk cash kasir).
	timing, err := s.repo.GetSelfOrderPaymentTiming(ctx, tenantID)
	if err != nil {
		return false, nil, nil, err
	}
	if strings.EqualFold(strings.TrimSpace(timing), "pay_first") {
		if !s.paymentReadyForPublish(ctx, tenantID) {
			blocking = append(blocking, "payment_online")
		}
	} else {
		hasPayment, err := s.repo.HasActivePaymentMethod(ctx, tenantID)
		if err != nil {
			return false, nil, nil, err
		}
		if !hasPayment {
			blocking = append(blocking, "payment")
		}
	}
	hasTables, err := s.repo.HasActiveTables(ctx, tenantID)
	if err != nil {
		return false, nil, nil, err
	}
	if !hasTables {
		warnings = append(warnings, "tables")
	}
	return len(blocking) == 0, blocking, warnings, nil
}

// SetFnbPublished mengubah opt-in discoverability "Makan di tempat" (dine-in).
// Saat mengaktifkan, wajib lolos readiness (blocking kosong). Menonaktifkan selalu
// diizinkan. Mengembalikan reasons blocking bila ditolak.
// SetSelfOrderEnabled menyetel override kapabilitas self-order tenant.
// nil = ikut default kategori. Bila dimatikan (efektif false) sementara
// "Terima pesanan" (fnb_published) menyala, matikan juga agar konsisten -
// percuma tampil bisa-pesan kalau UI self-order disembunyikan.
func (s *Service) SetSelfOrderEnabled(ctx context.Context, tenantID uuid.UUID, enabled *bool) error {
	if err := s.repo.SetSelfOrderEnabled(ctx, tenantID, enabled); err != nil {
		return err
	}
	curr, err := s.repo.GetByID(ctx, tenantID)
	if err == nil && curr != nil {
		if !EffectiveSelfOrder(curr.BusinessCategory, enabled) && curr.FnbPublished {
			_ = s.repo.SetFnbPublished(ctx, tenantID, false)
		}
	}
	return nil
}

func (s *Service) SetFnbPublished(ctx context.Context, tenantID uuid.UUID, published bool) ([]string, error) {
	if published {
		ready, blocking, _, err := s.DineInPublishReadiness(ctx, tenantID)
		if err != nil {
			return nil, err
		}
		// Menyalakan "Terima pesanan" ikut menayangkan tenant ke publik (discovery,
		// landing, halaman katalog) - paparan yang sama dengan publish katalog. Jadi
		// wajib lolos gerbang profil yang sama (identitas/kategori/lokasi/visual),
		// bukan cuma menu+mode. Tanpa ini, terima-pesanan mem-bypass syarat katalog.
		pubReady, pubBlocking, err := s.TenantPublishReadiness(ctx, tenantID)
		if err != nil {
			return nil, err
		}
		if !ready || !pubReady {
			return mergeBlocking(blocking, pubBlocking), errPublishNotReady
		}
	}
	return nil, s.repo.SetFnbPublished(ctx, tenantID, published)
}

// mergeBlocking menggabungkan daftar alasan blocking tanpa duplikat, menjaga urutan.
func mergeBlocking(lists ...[]string) []string {
	seen := make(map[string]struct{})
	out := make([]string, 0)
	for _, list := range lists {
		for _, code := range list {
			if _, ok := seen[code]; ok {
				continue
			}
			seen[code] = struct{}{}
			out = append(out, code)
		}
	}
	return out
}

// GetDineInDiscoverFeed mengembalikan tenant yang opt-in dine-in, diurut jarak
// bila koordinat customer diberikan.
func (s *Service) GetDineInDiscoverFeed(ctx context.Context, lat, lng *float64, limit int) ([]DineInFeedItem, error) {
	items, err := s.repo.DineInDiscoverFeed(ctx, lat, lng, limit)
	if err != nil {
		return nil, err
	}
	for i := range items {
		items[i].CategoryLabel = CategoryLabel(items[i].BusinessCategory)
	}
	return items, nil
}

func (s *Service) GetProfile(ctx context.Context, id uuid.UUID) (*Tenant, error) {
	tenant, err := s.repo.GetByID(ctx, id)
	if err != nil || tenant == nil {
		return tenant, err
	}
	s.applyBuilderDefaults(tenant)
	return tenant, nil
}

func (s *Service) GetReceiptSettings(ctx context.Context, id uuid.UUID) (*Tenant, error) {
	tenant, err := s.repo.GetByID(ctx, id)
	if err != nil || tenant == nil {
		return tenant, err
	}
	matrix, err := s.repo.GetPlanFeatureMatrix(ctx)
	if err != nil {
		return nil, err
	}
	tenant.PlanFeatures = access.ResolvePlanFeaturesWithMatrix(tenant.Plan, matrix)
	tenant.ReceiptShowWordmark = ReceiptShowsWordmark(tenant.ReceiptHideWordmark, tenant.Plan, tenant.SubscriptionStatus, tenant.SubscriptionCurrentPeriodEnd)
	return tenant, nil
}

// ReceiptShowsWordmark - wordmark Bookinaja tampil di nota kecuali tenant
// memilih menyembunyikan DAN paketnya punya fitur branding nota (Pro).
func ReceiptShowsWordmark(hide bool, plan, status string, periodEnd *time.Time) bool {
	return !(hide && access.HasFeature(plan, status, access.FeatureAdvancedReceiptBranding, periodEnd))
}

func defaultTenantPaymentMethods() []TenantPaymentMethod {
	out := []TenantPaymentMethod{}
	for _, d := range paymethods.Defaults() {
		out = append(out, TenantPaymentMethod{
			Code: d.Code, DisplayName: d.DisplayName, Category: d.Category, VerificationType: d.VerificationType,
			Channel: d.Channel, Provider: d.Provider, Instructions: d.Instructions,
			IsActive: d.IsActive, SortOrder: d.SortOrder, Metadata: JSONB(`{}`),
		})
	}
	return out
}

func normalizeTenantPaymentMethodInput(input TenantPaymentMethodInput) TenantPaymentMethodInput {
	input.Code = strings.ToLower(strings.TrimSpace(input.Code))
	input.DisplayName = strings.TrimSpace(input.DisplayName)
	input.Category = strings.ToLower(strings.TrimSpace(input.Category))
	input.VerificationType = strings.ToLower(strings.TrimSpace(input.VerificationType))
	input.Provider = strings.ToLower(strings.TrimSpace(input.Provider))
	input.Channel = strings.ToLower(strings.TrimSpace(input.Channel))
	input.Instructions = strings.TrimSpace(input.Instructions)

	if input.DisplayName == "" {
		input.DisplayName = strings.ToUpper(strings.ReplaceAll(input.Code, "_", " "))
	}
	if input.Category == "" {
		input.Category = "manual"
	}
	if input.VerificationType == "" {
		input.VerificationType = "manual"
	}
	if input.Provider == "" {
		input.Provider = input.Code
	}
	if input.Channel != "online" && input.Channel != "offline" {
		input.Channel = derivePaymentChannel(input.Code, input.Provider, input.DisplayName)
	}
	if input.Metadata == nil {
		input.Metadata = map[string]interface{}{}
	}
	return input
}

// derivePaymentChannel menebak default 'online'/'offline' saat admin belum
// memilih eksplisit. Cash & metode berbasis mesin EDC (QRIS EDC, debit/kredit
// EDC di counter) = OFFLINE karena dibayar langsung di lokasi, bukan dari HP
// customer sebelum datang. Sisanya (transfer, QRIS static, gateway) = ONLINE.
func derivePaymentChannel(code, provider, displayName string) string {
	hay := strings.ToLower(code + " " + provider + " " + displayName)
	if strings.Contains(hay, "cash") ||
		strings.Contains(hay, "tunai") ||
		strings.Contains(hay, "edc") ||
		strings.Contains(hay, "counter") ||
		strings.Contains(hay, "onsite") ||
		strings.Contains(hay, "tempat") {
		return "offline"
	}
	return "online"
}

func (s *Service) GetPaymentMethods(ctx context.Context, id uuid.UUID) ([]TenantPaymentMethod, error) {
	items, err := s.repo.ListPaymentMethods(ctx, id)
	if err != nil {
		return nil, err
	}
	if len(items) > 0 {
		return items, nil
	}

	defaults := defaultTenantPaymentMethods()
	now := time.Now().UTC()
	seed := make([]TenantPaymentMethod, 0, len(defaults))
	for _, item := range defaults {
		item.ID = uuid.New()
		item.TenantID = id
		item.CreatedAt = now
		item.UpdatedAt = now
		seed = append(seed, item)
	}
	if err := s.repo.ReplacePaymentMethods(ctx, id, seed); err != nil {
		return nil, err
	}
	return seed, nil
}

// paymentSetupSnoozeWindow: berapa lama modal nudge disembunyikan setelah owner
// menekan "nanti saja". Setelah lewat, pengingat boleh muncul lagi.
const paymentSetupSnoozeWindow = 7 * 24 * time.Hour

// PaymentSetupStatus merangkum apakah tenant siap menerima pembayaran online.
type PaymentSetupStatus struct {
	// NeedsSetup: berniat menagih di muka tapi belum ada jalur online usable.
	NeedsSetup bool `json:"needs_setup"`
	// ShowModal: NeedsSetup dan belum di-snooze dalam window terakhir.
	ShowModal      bool `json:"show_modal"`
	IntendsUpfront bool `json:"intends_upfront"`
	HasOnline      bool `json:"has_online"`
	GatewayUsable  bool `json:"gateway_usable"`
	ManualUsable   bool `json:"manual_usable"`
}

// manualMethodUsable menilai apakah sebuah metode manual benar-benar siap
// dipakai customer (bukan sekadar aktif). Transfer bank butuh detail rekening;
// QRIS statis butuh gambar QR. Cash tidak dihitung sebagai jalur online.
func manualMethodUsable(m TenantPaymentMethod) bool {
	if !m.IsActive {
		return false
	}
	// Metode offline (mis. admin menandai QRIS static-nya "offline") tak bisa
	// dibayar customer dari HP → jangan dihitung sebagai jalur online. Menjaga
	// gate readiness pay_first konsisten dgn filter sheet bayar customer.
	if strings.EqualFold(strings.TrimSpace(m.Channel), "offline") {
		return false
	}
	meta := map[string]string{}
	if len(m.Metadata) > 0 {
		_ = json.Unmarshal(m.Metadata, &meta)
	}
	filled := func(k string) bool { return strings.TrimSpace(meta[k]) != "" }
	switch m.Code {
	case "bank_transfer":
		return filled("bank_name") && filled("account_name") && filled("account_number")
	case "qris_static":
		return filled("qr_image_url")
	default:
		return false
	}
}

// PaymentSetupStatus mengecek kesiapan tenant menerima pembayaran online.
func (s *Service) PaymentSetupStatus(ctx context.Context, id uuid.UUID) (*PaymentSetupStatus, error) {
	methods, err := s.GetPaymentMethods(ctx, id)
	if err != nil {
		return nil, err
	}
	manualUsable := false
	for _, m := range methods {
		if manualMethodUsable(m) {
			manualUsable = true
			break
		}
	}

	signals, err := s.repo.PaymentSetupSignals(ctx, id)
	if err != nil {
		return nil, err
	}

	hasOnline := manualUsable || signals.GatewayUsable
	needsSetup := signals.IntendsUpfront && !hasOnline

	showModal := needsSetup
	if showModal && signals.SnoozedAt != nil {
		if time.Since(*signals.SnoozedAt) < paymentSetupSnoozeWindow {
			showModal = false
		}
	}

	return &PaymentSetupStatus{
		NeedsSetup:     needsSetup,
		ShowModal:      showModal,
		IntendsUpfront: signals.IntendsUpfront,
		HasOnline:      hasOnline,
		GatewayUsable:  signals.GatewayUsable,
		ManualUsable:   manualUsable,
	}, nil
}

// SnoozePaymentSetup menunda nudge setup pembayaran (tombol "nanti saja").
func (s *Service) SnoozePaymentSetup(ctx context.Context, id uuid.UUID) error {
	return s.repo.SnoozePaymentSetup(ctx, id)
}

func (s *Service) GetDepositSettings(ctx context.Context, id uuid.UUID) (*TenantDepositSetting, error) {
	return s.repo.GetDepositSettings(ctx, id)
}

func (s *Service) GetCancellationSettings(ctx context.Context, id uuid.UUID) (*TenantCancellationSetting, error) {
	return s.repo.GetCancellationSettings(ctx, id)
}

func (s *Service) UpdateCancellationSettings(ctx context.Context, id uuid.UUID, req TenantCancellationSettingUpdateReq) (*TenantCancellationSetting, error) {
	mode := strings.ToLower(strings.TrimSpace(req.RefundMode))
	if mode != "forfeit" && mode != "full" {
		return nil, errors.New("refund_mode harus 'forfeit' atau 'full'")
	}
	req.RefundMode = mode
	if req.CutoffHours < 0 {
		return nil, errors.New("cutoff_hours tidak boleh negatif")
	}
	return s.repo.UpsertCancellationSettings(ctx, id, req)
}

func (s *Service) UpdateDepositSettings(ctx context.Context, id uuid.UUID, req TenantDepositSettingUpdateReq) (*TenantDepositSetting, error) {
	if req.DPPercentage < 0 || req.DPPercentage > 100 {
		return nil, errors.New("persentase DP default harus di antara 0 - 100")
	}
	// Turunkan mode default + jaga dp_enabled/dp_percentage tetap sinkron.
	req.PaymentMode, req.DPEnabled, req.DPPercentage = NormalizePaymentMode(req.PaymentMode, req.DPEnabled, req.DPPercentage)
	if req.DPNominal != nil && *req.DPNominal < 0 {
		return nil, errors.New("DP nominal tidak boleh negatif")
	}
	if req.PaymentHoldMinutes != nil && (*req.PaymentHoldMinutes < 5 || *req.PaymentHoldMinutes > 1440) {
		return nil, errors.New("batas waktu bayar harus 5 - 1440 menit")
	}

	for i := range req.ResourceConfigs {
		item := &req.ResourceConfigs[i]
		if strings.TrimSpace(item.ResourceID) == "" {
			return nil, errors.New("resource override tidak valid")
		}
		if item.DPPercentage < 0 || item.DPPercentage > 100 {
			return nil, errors.New("persentase DP resource harus di antara 0 - 100")
		}
		item.PaymentMode, item.DPEnabled, item.DPPercentage = NormalizePaymentMode(item.PaymentMode, item.DPEnabled, item.DPPercentage)
	}
	return s.repo.UpsertDepositSettings(ctx, id, req)
}

func (s *Service) UpdatePaymentMethods(ctx context.Context, actorUserID uuid.UUID, id uuid.UUID, req TenantPaymentMethodUpdateReq) ([]TenantPaymentMethod, error) {
	if len(req.Items) == 0 {
		return nil, errors.New("minimal satu metode pembayaran harus dikirim")
	}

	items := make([]TenantPaymentMethod, 0, len(req.Items))
	seen := map[string]bool{}
	now := time.Now().UTC()
	for index, raw := range req.Items {
		item := normalizeTenantPaymentMethodInput(raw)
		if item.Code == "" {
			return nil, errors.New("kode metode pembayaran wajib diisi")
		}
		if seen[item.Code] {
			return nil, fmt.Errorf("metode pembayaran duplikat: %s", item.Code)
		}
		seen[item.Code] = true
		meta, _ := json.Marshal(item.Metadata)
		items = append(items, TenantPaymentMethod{
			ID:               uuid.New(),
			TenantID:         id,
			Code:             item.Code,
			DisplayName:      item.DisplayName,
			Category:         item.Category,
			VerificationType: item.VerificationType,
			Channel:          item.Channel,
			Provider:         item.Provider,
			Instructions:     item.Instructions,
			IsActive:         item.IsActive,
			SortOrder:        index + 1,
			Metadata:         JSONB(meta),
			CreatedAt:        now,
			UpdatedAt:        now,
		})
	}

	if err := s.repo.ReplacePaymentMethods(ctx, id, items); err != nil {
		return nil, err
	}

	metadata, _ := json.Marshal(map[string]any{
		"payment_methods_count": len(items),
	})
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     id,
		ActorUserID:  &actorUserID,
		Action:       "update_payment_methods",
		ResourceType: "tenant_payment_methods",
		ResourceID:   nil,
		Metadata:     metadata,
		CreatedAt:    now,
	})

	return items, nil
}

func (s *Service) GetReferralSummary(ctx context.Context, id uuid.UUID) (map[string]any, error) {
	tenant, err := s.repo.GetByID(ctx, id)
	if err != nil || tenant == nil {
		return nil, errors.New("tenant tidak ditemukan")
	}
	// Kode v2 (dari nama bisnis) - endpoint lama ini tetap dipakai app versi lama.
	if code, err := referral.CodeFor(ctx, s.repo.db, id); err == nil {
		tenant.ReferralCode = code
	}
	summary, err := s.repo.ReferralSummary(ctx, id)
	if err != nil {
		return nil, err
	}
	summary["referral_code"] = tenant.ReferralCode
	summary["payout_bank_name"] = tenant.PayoutBankName
	summary["payout_account_name"] = tenant.PayoutAccountName
	summary["payout_account_number"] = tenant.PayoutAccountNumber
	summary["payout_whatsapp"] = tenant.PayoutWhatsApp
	return summary, nil
}

func (s *Service) ListReferralFriends(ctx context.Context, id uuid.UUID) ([]ReferralListItem, error) {
	return s.repo.GetReferralChildren(ctx, id)
}

func (s *Service) RequestReferralWithdrawal(ctx context.Context, actorUserID uuid.UUID, tenantID uuid.UUID, amount int64, note string) (*ReferralWithdrawalRequest, error) {
	if amount <= 0 {
		return nil, errors.New("jumlah penarikan harus lebih dari nol")
	}

	tenant, err := s.repo.GetByID(ctx, tenantID)
	if err != nil || tenant == nil {
		return nil, errors.New("tenant tidak ditemukan")
	}
	if strings.TrimSpace(tenant.PayoutBankName) == "" || strings.TrimSpace(tenant.PayoutAccountName) == "" || strings.TrimSpace(tenant.PayoutAccountNumber) == "" || strings.TrimSpace(tenant.PayoutWhatsApp) == "" {
		return nil, errors.New("rekening pencairan belum lengkap")
	}

	summary, err := s.repo.ReferralSummary(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	available := int64(0)
	if raw, ok := summary["available_balance"].(int64); ok {
		available = raw
	}
	if available < amount {
		return nil, errors.New("saldo tersedia tidak mencukupi")
	}

	req := ReferralWithdrawalRequest{
		ID:                uuid.New(),
		TenantID:          tenantID,
		Amount:            amount,
		Status:            "pending",
		RequestedByUserID: &actorUserID,
		Note:              note,
		Metadata:          []byte(`{}`),
		CreatedAt:         time.Now().UTC(),
		UpdatedAt:         time.Now().UTC(),
	}
	if err := s.repo.RequestReferralWithdrawal(ctx, req); err != nil {
		return nil, err
	}
	return &req, nil
}

func (s *Service) ListReferralWithdrawals(ctx context.Context, tenantID uuid.UUID) ([]ReferralWithdrawalRequest, error) {
	return s.repo.ListReferralWithdrawals(ctx, tenantID)
}

// keepReceiptToggles mempertahankan toggle tampilan nota (dikelola lewat
// PUT /receipt-settings) saat endpoint lain menulis ulang baris tenant - body
// tanpa field bool itu ter-bind false dan mematikan toggle diam-diam.
func keepReceiptToggles(req *Tenant, curr *Tenant) {
	req.ReceiptShowAddons = curr.ReceiptShowAddons
	req.ReceiptShowTitle = curr.ReceiptShowTitle
	req.ReceiptShowSubtitle = curr.ReceiptShowSubtitle
	req.ReceiptShowAddress = curr.ReceiptShowAddress
	req.ReceiptShowFooter = curr.ReceiptShowFooter
	req.ReceiptShowTenantName = curr.ReceiptShowTenantName
	req.ReceiptHideWordmark = curr.ReceiptHideWordmark
}

func (s *Service) UpdateReferralPayout(ctx context.Context, actorUserID uuid.UUID, id uuid.UUID, req Tenant) (*Tenant, error) {
	curr, err := s.repo.GetByID(ctx, id)
	if err != nil || curr == nil {
		return nil, errors.New("tenant tidak ditemukan")
	}
	req.ID = id
	req.Slug = curr.Slug
	req.Name = curr.Name
	req.BusinessCategory = curr.BusinessCategory
	req.BusinessType = curr.BusinessType
	req.Plan = curr.Plan
	req.SubscriptionStatus = curr.SubscriptionStatus
	req.SubscriptionCurrentPeriodStart = curr.SubscriptionCurrentPeriodStart
	req.SubscriptionCurrentPeriodEnd = curr.SubscriptionCurrentPeriodEnd
	req.Slogan = curr.Slogan
	req.Tagline = curr.Tagline
	req.AboutUs = curr.AboutUs
	req.Features = curr.Features
	req.PrimaryColor = curr.PrimaryColor
	req.LogoURL = curr.LogoURL
	req.BannerURL = curr.BannerURL
	req.Gallery = curr.Gallery
	req.DiscoveryHeadline = curr.DiscoveryHeadline
	req.DiscoverySubheadline = curr.DiscoverySubheadline
	req.DiscoveryTags = curr.DiscoveryTags
	req.DiscoveryBadges = curr.DiscoveryBadges
	req.PromoLabel = curr.PromoLabel
	req.FeaturedImageURL = curr.FeaturedImageURL
	req.HighlightCopy = curr.HighlightCopy
	req.DiscoveryFeatured = curr.DiscoveryFeatured
	req.DiscoveryPromoted = curr.DiscoveryPromoted
	req.DiscoveryPriority = curr.DiscoveryPriority
	req.PromoStartsAt = curr.PromoStartsAt
	req.PromoEndsAt = curr.PromoEndsAt
	req.Address = curr.Address
	req.WhatsappNumber = curr.WhatsappNumber
	req.InstagramURL = curr.InstagramURL
	req.TiktokURL = curr.TiktokURL
	req.MapIframeURL = curr.MapIframeURL
	req.Latitude = curr.Latitude
	req.Longitude = curr.Longitude
	req.MetaTitle = curr.MetaTitle
	req.MetaDescription = curr.MetaDescription
	req.OpenTime = curr.OpenTime
	req.CloseTime = curr.CloseTime
	req.Timezone = curr.Timezone
	req.ReferralCode = curr.ReferralCode
	req.ReferredByTenantID = curr.ReferredByTenantID
	keepReceiptToggles(&req, curr)
	req.ReceiptTitle = curr.ReceiptTitle
	req.ReceiptSubtitle = curr.ReceiptSubtitle
	req.ReceiptFooter = curr.ReceiptFooter
	req.ReceiptWhatsAppText = curr.ReceiptWhatsAppText
	req.ReceiptTemplate = curr.ReceiptTemplate
	req.ReceiptChannel = curr.ReceiptChannel
	req.PrinterEnabled = curr.PrinterEnabled
	req.PrinterName = curr.PrinterName
	req.PrinterMode = curr.PrinterMode
	req.PrinterEndpoint = curr.PrinterEndpoint
	req.PrinterAutoPrint = curr.PrinterAutoPrint
	req.PrinterStatus = curr.PrinterStatus
	req.LandingPageConfig = curr.LandingPageConfig
	req.LandingThemeConfig = curr.LandingThemeConfig
	req.BookingFormConfig = MergeBookingFormConfigJSON(curr.BookingFormConfig, req.BookingFormConfig)
	req.CreatedAt = curr.CreatedAt
	req.Timezone = curr.Timezone
	if err := s.repo.Update(ctx, req); err != nil {
		return nil, err
	}
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     id,
		ActorUserID:  &actorUserID,
		Action:       "update_referral_payout",
		ResourceType: "tenant",
		ResourceID:   &id,
		Metadata:     []byte(`{}`),
		CreatedAt:    time.Now().UTC(),
	})
	return &req, nil
}

func (s *Service) UpdateProfile(ctx context.Context, actorUserID uuid.UUID, id uuid.UUID, req Tenant) (*Tenant, error) {
	curr, err := s.repo.GetByID(ctx, id)
	if err != nil || curr == nil {
		return nil, errors.New("tenant tidak ditemukan")
	}

	req.ID = id
	req.Slug = curr.Slug
	req.ReferralCode = curr.ReferralCode
	keepReceiptToggles(&req, curr)
	req.ReferredByTenantID = curr.ReferredByTenantID
	req.PayoutBankName = curr.PayoutBankName
	req.PayoutAccountName = curr.PayoutAccountName
	req.PayoutAccountNumber = curr.PayoutAccountNumber
	req.PayoutWhatsApp = curr.PayoutWhatsApp
	req.LandingPageConfig = curr.LandingPageConfig
	req.LandingThemeConfig = curr.LandingThemeConfig
	req.BookingFormConfig = MergeBookingFormConfigJSON(curr.BookingFormConfig, req.BookingFormConfig)
	req.CreatedAt = curr.CreatedAt
	if strings.TrimSpace(req.Timezone) == "" {
		req.Timezone = curr.Timezone
	}

	req.Timezone, err = normalizeTenantTimezone(req.Timezone)
	if err != nil {
		return nil, err
	}

	if err := s.repo.Update(ctx, req); err != nil {
		return nil, err
	}

	metadata, _ := json.Marshal(map[string]any{
		"tenant_name": req.Name,
		"tenant_slug": req.Slug,
	})
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     id,
		ActorUserID:  &actorUserID,
		Action:       "update_business_profile",
		ResourceType: "tenant",
		ResourceID:   &id,
		Metadata:     metadata,
		CreatedAt:    time.Now().UTC(),
	})

	return &req, nil
}

// normalizeReceiptPaperSize membatasi ukuran kertas ke nilai thermal yang
// didukung ('58'/'80'); selain itu → '58'.
func normalizeReceiptPaperSize(v string) string {
	switch strings.TrimSpace(v) {
	case "80":
		return "80"
	default:
		return "58"
	}
}

// normalizeReceiptAlign membatasi perataan ke left/center/right; selain itu →
// 'center'.
func normalizeReceiptAlign(v string) string {
	switch strings.TrimSpace(strings.ToLower(v)) {
	case "left":
		return "left"
	case "right":
		return "right"
	default:
		return "center"
	}
}

func (s *Service) UpdateReceiptSettings(ctx context.Context, actorUserID uuid.UUID, id uuid.UUID, req Tenant) (*Tenant, error) {
	curr, err := s.repo.GetByID(ctx, id)
	if err != nil || curr == nil {
		return nil, errors.New("tenant tidak ditemukan")
	}

	req.ID = id
	req.Slug = curr.Slug
	req.Name = curr.Name
	req.BusinessCategory = curr.BusinessCategory
	req.BusinessType = curr.BusinessType
	req.Plan = curr.Plan
	req.SubscriptionStatus = curr.SubscriptionStatus
	req.SubscriptionCurrentPeriodStart = curr.SubscriptionCurrentPeriodStart
	req.SubscriptionCurrentPeriodEnd = curr.SubscriptionCurrentPeriodEnd
	req.Slogan = curr.Slogan
	req.Tagline = curr.Tagline
	req.AboutUs = curr.AboutUs
	req.Features = curr.Features
	req.PrimaryColor = curr.PrimaryColor
	req.LogoURL = curr.LogoURL
	req.BannerURL = curr.BannerURL
	req.Gallery = curr.Gallery
	req.DiscoveryHeadline = curr.DiscoveryHeadline
	req.DiscoverySubheadline = curr.DiscoverySubheadline
	req.DiscoveryTags = curr.DiscoveryTags
	req.DiscoveryBadges = curr.DiscoveryBadges
	req.PromoLabel = curr.PromoLabel
	req.FeaturedImageURL = curr.FeaturedImageURL
	req.HighlightCopy = curr.HighlightCopy
	req.DiscoveryFeatured = curr.DiscoveryFeatured
	req.DiscoveryPromoted = curr.DiscoveryPromoted
	req.DiscoveryPriority = curr.DiscoveryPriority
	req.PromoStartsAt = curr.PromoStartsAt
	req.PromoEndsAt = curr.PromoEndsAt
	req.Address = curr.Address
	req.WhatsappNumber = curr.WhatsappNumber
	req.InstagramURL = curr.InstagramURL
	req.TiktokURL = curr.TiktokURL
	req.MapIframeURL = curr.MapIframeURL
	req.Latitude = curr.Latitude
	req.Longitude = curr.Longitude
	req.MetaTitle = curr.MetaTitle
	req.MetaDescription = curr.MetaDescription
	req.OpenTime = curr.OpenTime
	req.CloseTime = curr.CloseTime
	req.Timezone = curr.Timezone
	req.ReferralCode = curr.ReferralCode
	req.ReferredByTenantID = curr.ReferredByTenantID
	req.PayoutBankName = curr.PayoutBankName
	req.PayoutAccountName = curr.PayoutAccountName
	req.PayoutAccountNumber = curr.PayoutAccountNumber
	req.PayoutWhatsApp = curr.PayoutWhatsApp
	req.LandingPageConfig = curr.LandingPageConfig
	req.LandingThemeConfig = curr.LandingThemeConfig
	req.BookingFormConfig = curr.BookingFormConfig
	req.CreatedAt = curr.CreatedAt

	// Normalisasi kustomisasi nota: nilai kosong/tak dikenal → default aman
	// supaya string bebas dari client tak merusak layout cetak.
	req.ReceiptPaperSize = normalizeReceiptPaperSize(req.ReceiptPaperSize)
	req.ReceiptHeaderAlign = normalizeReceiptAlign(req.ReceiptHeaderAlign)
	req.ReceiptFooterAlign = normalizeReceiptAlign(req.ReceiptFooterAlign)

	if err := s.repo.Update(ctx, req); err != nil {
		return nil, err
	}

	metadata, _ := json.Marshal(map[string]any{
		"receipt_title":      req.ReceiptTitle,
		"printer_enabled":    req.PrinterEnabled,
		"printer_name":       req.PrinterName,
		"printer_mode":       req.PrinterMode,
		"receipt_channel":    req.ReceiptChannel,
		"printer_status":     req.PrinterStatus,
		"printer_auto_print": req.PrinterAutoPrint,
	})
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     id,
		ActorUserID:  &actorUserID,
		Action:       "update_receipt_settings",
		ResourceType: "tenant",
		ResourceID:   &id,
		Metadata:     metadata,
		CreatedAt:    time.Now().UTC(),
	})

	req.ReceiptShowWordmark = ReceiptShowsWordmark(req.ReceiptHideWordmark, req.Plan, req.SubscriptionStatus, req.SubscriptionCurrentPeriodEnd)
	return &req, nil
}

// UpdateLegal menyimpan Syarat Layanan & Kebijakan Privasi tenant (opsional).
// Endpoint khusus agar tak bertabrakan dengan update profil/nota.
func (s *Service) UpdateLegal(ctx context.Context, actorUserID, id uuid.UUID, terms, privacy string) error {
	if err := s.repo.UpdateLegal(ctx, id, strings.TrimSpace(terms), strings.TrimSpace(privacy)); err != nil {
		return err
	}
	metadata, _ := json.Marshal(map[string]any{
		"has_terms":   strings.TrimSpace(terms) != "",
		"has_privacy": strings.TrimSpace(privacy) != "",
	})
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     id,
		ActorUserID:  &actorUserID,
		Action:       "update_legal",
		ResourceType: "tenant",
		ResourceID:   &id,
		Metadata:     metadata,
		CreatedAt:    time.Now().UTC(),
	})
	return nil
}

// GetOperatingHours mengembalikan jadwal mingguan + pengecualian tanggal mendatang.
func (s *Service) GetOperatingHours(ctx context.Context, tenantID uuid.UUID) (OperatingHoursPayload, error) {
	weekly, err := s.repo.GetWeeklyHours(ctx, tenantID)
	if err != nil {
		return OperatingHoursPayload{}, err
	}
	overrides, err := s.repo.ListDateOverrides(ctx, tenantID)
	if err != nil {
		return OperatingHoursPayload{}, err
	}
	if overrides == nil {
		overrides = []DateOverride{}
	}
	enabled, err := s.repo.WeeklyHoursEnabled(ctx, tenantID)
	if err != nil {
		return OperatingHoursPayload{}, err
	}
	return OperatingHoursPayload{PerDayEnabled: enabled, Weekly: weekly, Overrides: overrides}, nil
}

var hhmmRe = regexp.MustCompile(`^([01]\d|2[0-3]):[0-5]\d$`)

// validHHMM menerima "" (dipakai saat tutup/24 jam) atau format HH:MM.
func validHHMM(v string) bool {
	v = strings.TrimSpace(v)
	return v == "" || hhmmRe.MatchString(v)
}

// UpdateWeeklyHours menyimpan jadwal mingguan bila enabled=true (harus 7 hari
// 0..6); enabled=false → hapus semua baris → tenant kembali ke jam tetap global.
func (s *Service) UpdateWeeklyHours(ctx context.Context, actorUserID, tenantID uuid.UUID, enabled bool, hours []WeeklyHour) error {
	if !enabled {
		if err := s.repo.DeleteWeeklyHours(ctx, tenantID); err != nil {
			return err
		}
		_ = s.repo.CreateAuditLog(ctx, AuditLog{
			ID: uuid.New(), TenantID: tenantID, ActorUserID: &actorUserID,
			Action: "disable_weekly_hours", ResourceType: "tenant", ResourceID: &tenantID,
			CreatedAt: time.Now().UTC(),
		})
		return nil
	}
	seen := make(map[int]bool, 7)
	norm := make([]WeeklyHour, 0, 7)
	for _, h := range hours {
		if h.Weekday < 0 || h.Weekday > 6 {
			return errors.New("weekday harus 0..6")
		}
		if seen[h.Weekday] {
			return errors.New("weekday duplikat")
		}
		seen[h.Weekday] = true
		h.OpenTime = strings.TrimSpace(h.OpenTime)
		h.CloseTime = strings.TrimSpace(h.CloseTime)
		if !validHHMM(h.OpenTime) || !validHHMM(h.CloseTime) {
			return errors.New("format jam harus HH:MM")
		}
		// Tutup / 24 jam → jam diabaikan (dikosongkan agar konsisten).
		if h.IsClosed || h.Is24h {
			h.OpenTime, h.CloseTime = "", ""
		}
		norm = append(norm, h)
	}
	if len(norm) != 7 {
		return errors.New("jadwal harus mencakup 7 hari (0..6)")
	}
	if err := s.repo.ReplaceWeeklyHours(ctx, tenantID, norm); err != nil {
		return err
	}
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID: uuid.New(), TenantID: tenantID, ActorUserID: &actorUserID,
		Action: "update_weekly_hours", ResourceType: "tenant", ResourceID: &tenantID,
		CreatedAt: time.Now().UTC(),
	})
	return nil
}

// UpsertDateOverride menormalkan & menyimpan satu pengecualian tanggal.
func (s *Service) UpsertDateOverride(ctx context.Context, actorUserID, tenantID uuid.UUID, o DateOverride) error {
	o.OnDate = strings.TrimSpace(o.OnDate)
	if _, err := time.Parse("2006-01-02", o.OnDate); err != nil {
		return errors.New("tanggal harus YYYY-MM-DD")
	}
	o.OpenTime = strings.TrimSpace(o.OpenTime)
	o.CloseTime = strings.TrimSpace(o.CloseTime)
	if !validHHMM(o.OpenTime) || !validHHMM(o.CloseTime) {
		return errors.New("format jam harus HH:MM")
	}
	if o.IsClosed || o.Is24h {
		o.OpenTime, o.CloseTime = "", ""
	}
	o.Note = strings.TrimSpace(o.Note)
	if err := s.repo.UpsertDateOverride(ctx, tenantID, o); err != nil {
		return err
	}
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID: uuid.New(), TenantID: tenantID, ActorUserID: &actorUserID,
		Action: "upsert_date_override", ResourceType: "tenant", ResourceID: &tenantID,
		CreatedAt: time.Now().UTC(),
	})
	return nil
}

// DeleteDateOverride menghapus satu pengecualian tanggal.
func (s *Service) DeleteDateOverride(ctx context.Context, actorUserID, tenantID uuid.UUID, onDate string) error {
	onDate = strings.TrimSpace(onDate)
	if _, err := time.Parse("2006-01-02", onDate); err != nil {
		return errors.New("tanggal harus YYYY-MM-DD")
	}
	if err := s.repo.DeleteDateOverride(ctx, tenantID, onDate); err != nil {
		return err
	}
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID: uuid.New(), TenantID: tenantID, ActorUserID: &actorUserID,
		Action: "delete_date_override", ResourceType: "tenant", ResourceID: &tenantID,
		CreatedAt: time.Now().UTC(),
	})
	return nil
}

func (s *Service) ListStaff(ctx context.Context, tenantID uuid.UUID) ([]User, error) {
	return s.repo.ListUsersByTenant(ctx, tenantID)
}

func (s *Service) ListStaffRoles(ctx context.Context, tenantID uuid.UUID) ([]StaffRole, error) {
	return s.repo.ListStaffRoles(ctx, tenantID)
}

// GetStaffRole mengembalikan satu peran (untuk validasi delegasi di handler).
func (s *Service) GetStaffRole(ctx context.Context, tenantID, roleID uuid.UUID) (*StaffRole, error) {
	return s.repo.GetStaffRoleByID(ctx, tenantID, roleID)
}

func (s *Service) CreateStaffRole(ctx context.Context, tenantID uuid.UUID, req StaffRoleReq) (*StaffRole, error) {
	role := StaffRole{
		ID:             uuid.New(),
		TenantID:       tenantID,
		Name:           strings.TrimSpace(req.Name),
		Description:    strings.TrimSpace(req.Description),
		PermissionKeys: sanitizePermissions(req.PermissionKeys),
		IsDefault:      req.IsDefault,
	}
	if role.IsDefault {
		_ = s.repo.ClearDefaultRoles(ctx, tenantID)
	}
	return s.repo.CreateStaffRole(ctx, role)
}

func (s *Service) UpdateStaffRole(ctx context.Context, tenantID, roleID uuid.UUID, req StaffRoleReq) (*StaffRole, error) {
	role := StaffRole{
		ID:             roleID,
		TenantID:       tenantID,
		Name:           strings.TrimSpace(req.Name),
		Description:    strings.TrimSpace(req.Description),
		PermissionKeys: sanitizePermissions(req.PermissionKeys),
		IsDefault:      req.IsDefault,
	}
	if role.IsDefault {
		_ = s.repo.ClearDefaultRoles(ctx, tenantID)
	}
	return s.repo.UpdateStaffRole(ctx, role)
}

func (s *Service) DeleteStaffRole(ctx context.Context, tenantID, roleID uuid.UUID) error {
	// Cegah peran dihapus selagi masih dipakai staff - kalau tidak, role_id staff
	// menggantung → izin menjadi kosong (LEFT JOIN staff_roles NULL) → beranda
	// staff error. Owner harus memindahkan staff ke peran lain lebih dulu.
	n, err := s.repo.CountStaffByRole(ctx, tenantID, roleID)
	if err != nil {
		return err
	}
	if n > 0 {
		return fmt.Errorf("peran masih dipakai %d staff, pindahkan staff ke peran lain dulu", n)
	}
	return s.repo.DeleteStaffRole(ctx, tenantID, roleID)
}

func (s *Service) CreateStaff(ctx context.Context, actorUserID uuid.UUID, tenantID uuid.UUID, req StaffCreateReq) (*User, error) {
	existing, err := s.repo.GetUserByEmail(ctx, strings.TrimSpace(req.Email))
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, errors.New("email staff sudah terdaftar")
	}
	roleID, err := uuid.Parse(req.RoleID)
	if err != nil {
		return nil, errors.New("role staff tidak valid")
	}
	role, err := s.repo.GetStaffRoleByID(ctx, tenantID, roleID)
	if err != nil {
		return nil, err
	}
	if role == nil {
		return nil, errors.New("role staff tidak ditemukan")
	}

	hashed, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}

	staff, err := s.repo.CreateStaff(ctx, tenantID, req.Name, req.Email, string(hashed), role.ID, role.PermissionKeys)
	if err != nil {
		return nil, err
	}

	metadata, _ := json.Marshal(map[string]any{
		"name":  req.Name,
		"email": req.Email,
		"role":  role.Name,
	})
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     tenantID,
		ActorUserID:  &actorUserID,
		Action:       "create_staff",
		ResourceType: "user",
		ResourceID:   &staff.ID,
		Metadata:     metadata,
		CreatedAt:    time.Now().UTC(),
	})

	return staff, nil
}

func (s *Service) UpdateStaff(ctx context.Context, actorUserID uuid.UUID, tenantID, staffID uuid.UUID, req StaffUpdateReq) (*User, error) {
	target, _, err := s.repo.GetUserByID(ctx, staffID)
	if err != nil {
		return nil, err
	}
	if target == nil || target.TenantID != tenantID || target.Role != "staff" {
		return nil, errors.New("pegawai tidak ditemukan")
	}

	var roleID uuid.UUID
	if strings.TrimSpace(req.RoleID) != "" {
		roleID, err = uuid.Parse(req.RoleID)
		if err != nil {
			return nil, errors.New("role staff tidak valid")
		}
		role, err := s.repo.GetStaffRoleByID(ctx, tenantID, roleID)
		if err != nil {
			return nil, err
		}
		if role == nil {
			return nil, errors.New("role staff tidak ditemukan")
		}
	} else if target.RoleID != nil {
		roleID = *target.RoleID
	}

	updated, err := s.repo.UpdateStaff(ctx, tenantID, staffID, roleID, strings.TrimSpace(req.Name), strings.TrimSpace(req.Email))
	if err != nil {
		return nil, err
	}

	role, _ := s.repo.GetStaffRoleByID(ctx, tenantID, roleID)
	metadata, _ := json.Marshal(map[string]any{
		"name":  updated.Name,
		"email": updated.Email,
		"role": func() string {
			if role != nil {
				return role.Name
			}
			return "staff"
		}(),
	})
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     tenantID,
		ActorUserID:  &actorUserID,
		Action:       "update_staff",
		ResourceType: "user",
		ResourceID:   &staffID,
		Metadata:     metadata,
		CreatedAt:    time.Now().UTC(),
	})
	return updated, nil
}

func (s *Service) DeleteStaff(ctx context.Context, actorUserID uuid.UUID, tenantID, staffID uuid.UUID) error {
	if actorUserID == staffID {
		return errors.New("akun sendiri tidak bisa dihapus")
	}

	target, _, err := s.repo.GetUserByID(ctx, staffID)
	if err != nil {
		return err
	}
	if target == nil || target.TenantID != tenantID || target.Role != "staff" {
		return errors.New("pegawai tidak ditemukan")
	}

	if err := s.repo.DeleteStaff(ctx, tenantID, staffID); err != nil {
		return err
	}

	metadata, _ := json.Marshal(map[string]any{
		"name":  target.Name,
		"email": target.Email,
		"role":  target.Role,
	})
	_ = s.repo.CreateAuditLog(ctx, AuditLog{
		ID:           uuid.New(),
		TenantID:     tenantID,
		ActorUserID:  &actorUserID,
		Action:       "delete_staff",
		ResourceType: "user",
		ResourceID:   &staffID,
		Metadata:     metadata,
		CreatedAt:    time.Now().UTC(),
	})

	return nil
}

func (s *Service) ListActivity(ctx context.Context, tenantID uuid.UUID, limit int) ([]AuditLogEntry, error) {
	return s.repo.ListAuditLogsByTenant(ctx, tenantID, limit)
}

func (s *Service) GetStaffPermissions(ctx context.Context, tenantID, staffID uuid.UUID) ([]string, error) {
	staff, _, err := s.repo.GetUserByID(ctx, staffID)
	if err != nil || staff == nil || staff.TenantID != tenantID || staff.RoleID == nil {
		return []string{}, err
	}
	role, err := s.repo.GetStaffRoleByID(ctx, tenantID, *staff.RoleID)
	if err != nil || role == nil {
		return []string{}, err
	}
	return []string(role.PermissionKeys), nil
}

func (s *Service) UpdateStaffPermissions(ctx context.Context, tenantID, staffID uuid.UUID, permissions []string) error {
	return errors.New("edit permission langsung tidak didukung; gunakan role")
}

// GetUserByID sekarang me-return DTO yang diminta oleh auth handler
// Gunakan alias atau mapping manual
func (s *Service) GetUserByID(ctx context.Context, id uuid.UUID) (*auth.CheckMeUserResponse, error) {
	u, logo, err := s.repo.GetUserByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if u == nil {
		return nil, nil
	}

	permissionKeys := []string{}
	if u.RoleID != nil && u.Role == "staff" {
		if role, err := s.repo.GetStaffRoleByID(ctx, u.TenantID, *u.RoleID); err == nil && role != nil {
			permissionKeys = []string(role.PermissionKeys)
		}
	}

	// Mapping data termasuk LogoURL
	return &auth.CheckMeUserResponse{
		ID:             u.ID,
		TenantID:       u.TenantID,
		Name:           u.Name,
		Email:          u.Email,
		Role:           u.Role,
		LogoURL:        logo, // Data hasil JOIN tadi
		PermissionKeys: permissionKeys,
	}, nil
}

func sanitizePermissions(values []string) []string {
	seen := make(map[string]struct{})
	out := make([]string, 0, len(values))
	for _, value := range values {
		key := strings.TrimSpace(value)
		if key == "" {
			continue
		}
		if _, allowed := AllowedPermissionKeys[key]; !allowed {
			continue
		}
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, key)
	}
	return out
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		trimmed := strings.TrimSpace(value)
		if trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func firstStringSlice(values ...[]string) []string {
	for _, value := range values {
		if len(value) == 0 {
			continue
		}
		out := make([]string, 0, len(value))
		seen := map[string]struct{}{}
		for _, item := range value {
			trimmed := strings.TrimSpace(item)
			if trimmed == "" {
				continue
			}
			if _, exists := seen[trimmed]; exists {
				continue
			}
			seen[trimmed] = struct{}{}
			out = append(out, trimmed)
		}
		if len(out) > 0 {
			return out
		}
	}
	return []string{}
}

func cloneStringSlice(values []string) []string {
	if len(values) == 0 {
		return []string{}
	}
	out := make([]string, 0, len(values))
	for _, value := range values {
		trimmed := strings.TrimSpace(value)
		if trimmed == "" {
			continue
		}
		out = append(out, trimmed)
	}
	return out
}

func appendUniqueStrings(values []string, extras ...string) []string {
	out := cloneStringSlice(values)
	seen := map[string]struct{}{}
	for _, value := range out {
		seen[strings.ToLower(value)] = struct{}{}
	}
	for _, extra := range extras {
		trimmed := strings.TrimSpace(extra)
		if trimmed == "" {
			continue
		}
		key := strings.ToLower(trimmed)
		if _, exists := seen[key]; exists {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, trimmed)
	}
	return out
}

func labelForPostType(postType string) string {
	switch strings.ToLower(strings.TrimSpace(postType)) {
	case "video":
		return "Video"
	case "promo":
		return "Promo"
	case "update":
		return "Update"
	default:
		return "Foto"
	}
}

func promoWindowActive(start, end *time.Time, now time.Time) bool {
	if start != nil && now.Before(*start) {
		return false
	}
	if end != nil && now.After(*end) {
		return false
	}
	return true
}

func discoveryRank(item TenantDirectoryItem) int {
	score := item.DiscoveryPriority * 80
	score += discoveryBehaviorScore(item)
	score += discoveryQualityScore(item)
	if item.IsFeatured {
		score += 40
	}
	if item.IsPromoted {
		score += 25
	}
	if item.IsNew {
		score += 15
	}
	if item.ResourceCount >= 5 {
		score += 10
	}
	if item.StartingPrice > 0 && item.StartingPrice <= 100000 {
		score += 5
	}
	return score
}

func shouldAutoFeature(item TenantDirectoryItem, entry TenantDirectoryItem) bool {
	return entry.IsNew ||
		entry.IsPromoted ||
		item.ResourceCount >= 5 ||
		(item.DiscoveryClicks30d >= 8 && item.DiscoveryCtr30d >= 4)
}

func shouldAutoPromote(item TenantDirectoryItem) bool {
	return item.StartingPrice > 0 && item.ResourceCount >= 3 ||
		(item.DiscoveryClicks30d >= 6 && item.DiscoveryCtr30d >= 3)
}

func discoveryBehaviorScore(item TenantDirectoryItem) int {
	score := 0
	if item.DiscoveryImpressions30d >= 25 {
		score += 6
	}
	if item.DiscoveryClicks30d >= 5 {
		score += 12
	}
	if item.DiscoveryClicks30d >= 10 {
		score += 8
	}
	if item.DiscoveryCtr30d >= 2 {
		score += 8
	}
	if item.DiscoveryCtr30d >= 5 {
		score += 14
	}
	return score
}

func discoveryQualityScore(item TenantDirectoryItem) int {
	score := 0
	if strings.TrimSpace(item.FeaturedImageURL) != "" || strings.TrimSpace(item.BannerURL) != "" {
		score += 6
	}
	if strings.TrimSpace(item.LogoURL) != "" {
		score += 4
	}
	if len(item.DiscoveryTags) >= 2 {
		score += 4
	}
	if len(item.DiscoveryBadges) >= 1 {
		score += 4
	}
	if item.ResourceCount >= 3 {
		score += 6
	}
	if item.ResourceCount >= 6 {
		score += 6
	}
	if item.StartingPrice > 0 && item.StartingPrice <= 150000 {
		score += 3
	}
	if closesLate(item.CloseTime) {
		score += 3
	}
	return score
}

func scorePersonalization(item TenantDirectoryItem, signals *CustomerDiscoverySignals) (int, string) {
	score := 0
	reasons := []string{}

	categoryKey := strings.ToLower(strings.TrimSpace(item.BusinessCategory))
	typeKey := strings.ToLower(strings.TrimSpace(item.BusinessType))

	if visits := signals.VisitedTenants[item.ID]; visits > 0 {
		score += 28 + minInt(visits, 4)*6
		reasons = append(reasons, "Kamu pernah booking di sini")
	}

	if hits := signals.FavoriteCategories[categoryKey]; hits > 0 {
		score += 12 + minInt(hits, 4)*4
		if pretty := prettifyLabel(item.BusinessCategory); pretty != "" {
			reasons = append(reasons, fmt.Sprintf("Selaras dengan minat kamu di %s", pretty))
		}
	}

	if hits := signals.FavoriteTypes[typeKey]; hits > 0 {
		score += 8 + minInt(hits, 3)*3
		reasons = append(reasons, "Mirip dengan tipe tempat yang sering kamu pilih")
	}

	if signals.AverageSpend > 0 && item.StartingPrice > 0 {
		switch {
		case item.StartingPrice <= signals.AverageSpend*0.3:
			score += 10
			reasons = append(reasons, "Masih masuk ke gaya budget booking kamu")
		case item.StartingPrice <= signals.AverageSpend*0.55:
			score += 6
		}
	}

	if signals.EveningBookings >= 2 && closesLate(item.CloseTime) {
		score += 8
		reasons = append(reasons, "Cocok untuk pola booking kamu di sore atau malam")
	}

	if item.IsNew {
		score += 4
	}

	if len(reasons) == 0 {
		if item.DiscoveryCtr30d >= 5 {
			return score + 6, "Sedang menarik perhatian customer lain"
		}
		if item.ResourceCount >= 4 {
			return score + 4, "Punya pilihan resource yang lebih lengkap"
		}
		return score, ""
	}

	return score, reasons[0]
}

func filterDiscoveryItems(items []TenantDirectoryItem, keep func(TenantDirectoryItem) bool, limit int) []TenantDirectoryItem {
	out := make([]TenantDirectoryItem, 0, limit)
	for _, item := range items {
		if !keep(item) {
			continue
		}
		out = append(out, item)
		if len(out) >= limit {
			break
		}
	}
	return out
}

func normalizeTenantPostReq(req TenantPostUpsertReq) (TenantPost, error) {
	postType := strings.ToLower(strings.TrimSpace(req.Type))
	if postType == "" {
		postType = "photo"
	}
	switch postType {
	case "photo", "video", "promo", "update":
	default:
		return TenantPost{}, errors.New("tipe postingan tidak valid")
	}

	title := strings.TrimSpace(req.Title)
	if title == "" {
		return TenantPost{}, errors.New("judul postingan wajib diisi")
	}

	status := strings.ToLower(strings.TrimSpace(req.Status))
	if status == "" {
		status = "draft"
	}
	switch status {
	case "draft", "scheduled", "published":
	default:
		return TenantPost{}, errors.New("status postingan tidak valid")
	}

	visibility := strings.ToLower(strings.TrimSpace(req.Visibility))
	if visibility == "" {
		visibility = "feed"
	}
	switch visibility {
	case "feed", "highlight", "private":
	default:
		return TenantPost{}, errors.New("visibility postingan tidak valid")
	}

	metadata, err := normalizeTenantPostMetadata(
		req.Metadata,
		postType,
		strings.TrimSpace(req.CoverMediaURL),
		strings.TrimSpace(req.ThumbnailURL),
	)
	if err != nil {
		return TenantPost{}, err
	}

	return TenantPost{
		Type:          postType,
		Title:         title,
		Caption:       strings.TrimSpace(req.Caption),
		CoverMediaURL: strings.TrimSpace(req.CoverMediaURL),
		ThumbnailURL:  strings.TrimSpace(req.ThumbnailURL),
		CTA:           strings.TrimSpace(req.CTA),
		Status:        status,
		Visibility:    visibility,
		StartsAt:      req.StartsAt,
		EndsAt:        req.EndsAt,
		Metadata:      metadata,
	}, nil
}

func normalizeTenantPostMetadata(
	raw json.RawMessage,
	postType string,
	coverMediaURL string,
	thumbnailURL string,
) (json.RawMessage, error) {
	meta := parseTenantPostMediaMetadata(raw)
	meta.PosterURL = firstNonEmpty(strings.TrimSpace(meta.PosterURL), thumbnailURL, coverMediaURL)
	meta.MIMEType = firstNonEmpty(strings.TrimSpace(meta.MIMEType), inferMediaMIMEType(postType, coverMediaURL))
	meta.StreamURLHLS = strings.TrimSpace(meta.StreamURLHLS)
	if meta.DurationSeconds < 0 {
		meta.DurationSeconds = 0
	}
	if meta.Width < 0 {
		meta.Width = 0
	}
	if meta.Height < 0 {
		meta.Height = 0
	}
	normalized, err := json.Marshal(meta)
	if err != nil {
		return nil, errors.New("metadata media tidak valid")
	}
	return normalized, nil
}

func parseTenantPostMediaMetadata(raw json.RawMessage) TenantPostMediaMetadata {
	if len(raw) == 0 {
		return TenantPostMediaMetadata{}
	}
	var meta TenantPostMediaMetadata
	if err := json.Unmarshal(raw, &meta); err != nil {
		return TenantPostMediaMetadata{}
	}
	return meta
}

func inferMediaMIMEType(postType string, mediaURL string) string {
	lowerURL := strings.ToLower(strings.TrimSpace(mediaURL))
	if idx := strings.Index(lowerURL, "?"); idx >= 0 {
		lowerURL = lowerURL[:idx]
	}
	switch {
	case strings.HasSuffix(lowerURL, ".m3u8"):
		return "application/x-mpegURL"
	case strings.HasSuffix(lowerURL, ".mp4"):
		return "video/mp4"
	case strings.HasSuffix(lowerURL, ".webm"):
		return "video/webm"
	case strings.HasSuffix(lowerURL, ".mov"):
		return "video/quicktime"
	case strings.HasSuffix(lowerURL, ".png"):
		return "image/png"
	case strings.HasSuffix(lowerURL, ".webp"):
		return "image/webp"
	case strings.HasSuffix(lowerURL, ".gif"):
		return "image/gif"
	case strings.HasSuffix(lowerURL, ".jpg"), strings.HasSuffix(lowerURL, ".jpeg"):
		return "image/jpeg"
	}
	if strings.EqualFold(strings.TrimSpace(postType), "video") {
		return "video/mp4"
	}
	return "image/jpeg"
}

func derivePublishedAt(status string, now time.Time) *time.Time {
	if status != "published" {
		return nil
	}
	publishedAt := now
	return &publishedAt
}

// DemoLogin: masuk dashboard tenant demo tanpa password (tombol "Masuk sebagai
// owner demo" di /demos). Hanya untuk tenant is_demo; perubahan pengaturan
// diblok oleh middleware.DemoGuard.
func (s *Service) DemoLogin(ctx context.Context, tenantSlug string) (*LoginResponse, error) {
	u, err := s.repo.GetDemoOwnerBySlug(ctx, tenantSlug)
	if err != nil {
		return nil, err
	}
	if u == nil {
		return nil, errors.New("demo tidak ditemukan")
	}
	snapshot, err := s.buildEntitlementSnapshot(ctx, u.TenantID)
	if err != nil {
		return nil, err
	}
	token, err := s.authService.GenerateTokenWithSnapshot(u.ID, u.TenantID, u.Role, snapshot)
	if err != nil {
		return nil, err
	}
	return &LoginResponse{Token: token, User: *u}, nil
}
