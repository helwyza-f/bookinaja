package public

import (
	"github.com/gin-gonic/gin"
	"github.com/helwiza/backend/internal/middleware"
	"github.com/helwiza/backend/internal/platform/http/routecfg"
	"github.com/helwiza/backend/internal/platform/http/upload"
	"github.com/helwiza/backend/internal/sales"
)

func Register(r *gin.RouterGroup, cfg routecfg.Config) {
	public := r.Group("/public")
	{
		public.GET("/app-version", cfg.PlatformHandler.PublicAppVersion)
		public.GET("/app-config", cfg.PlatformHandler.PublicAppConfig)
		if cfg.ReferralHandler != nil {
			public.GET("/referral/:code", cfg.ReferralHandler.PublicLookup)
			public.GET("/referral-by-slug/:slug", cfg.ReferralHandler.PublicCodeBySlug)
		}
		public.GET("/tenant-id", cfg.TenantHandler.GetIDBySlug)
		public.GET("/tenants", cfg.TenantHandler.ListPublicTenants)
		public.GET("/demo-tenants", cfg.TenantHandler.ListDemoTenants)
		public.GET("/business-categories", cfg.TenantHandler.PublicBusinessCategories)
		public.GET("/discover/feed", cfg.TenantHandler.PublicDiscoverFeed)
		public.GET("/discover/posts/:id", cfg.TenantHandler.PublicDiscoveryPostDetail)
		public.POST("/discover/events", cfg.TenantHandler.TrackDiscoveryEvent)
		public.GET("/site", cfg.TenantHandler.GetPublicProfile)
		public.GET("/profile", cfg.TenantHandler.GetPublicProfile)
		public.GET("/landing", cfg.TenantHandler.GetPublicLandingData)
		if cfg.SiteAnalyticsHandler != nil {
			public.POST("/site-events", cfg.SiteAnalyticsHandler.Track)
		}
		if cfg.PaymentGatewayHandler != nil {
			public.GET("/payment-gateway/:tenantId", cfg.PaymentGatewayHandler.PublicConfig)
		}
		public.GET("/resources", cfg.ResourceHandler.ListPublic)
		public.GET("/resources/:id", cfg.ResourceHandler.GetPublicDetail)
		public.GET("/booking-questions", cfg.TenantHandler.PublicBookingQuestions)
		public.GET("/fnb", cfg.FnbHandler.GetMenu)
		public.GET("/validate-phone", cfg.CustomerHandler.ValidatePhone)
		public.GET("/validate-customer", cfg.CustomerHandler.ValidateCustomer)
		if cfg.LoyaltyHandler != nil {
			public.GET("/loyalty-hint", cfg.LoyaltyHandler.PublicHint)
		}
		public.GET("/bookings/:id", cfg.ReservationHandler.GetPublicDetailByToken)
		public.POST("/bookings", middleware.RequirePublishedTenant(cfg.DB), cfg.ReservationHandler.Create)
		public.POST("/bookings/preview", middleware.RequirePublishedTenant(cfg.DB), cfg.ReservationHandler.PreviewBooking)
		public.POST("/promos/preview", cfg.PromoHandler.Preview)
		// Harga efektif aturan fleksibel utk subtotal keranjang (kasir/self-order).
		public.POST("/pricing/preview", cfg.SalesHandler.PreviewPricing)
		public.GET("/promos/active", cfg.PromoHandler.PublicListActive)
		public.GET("/bogo-promos", cfg.ReservationHandler.PublicListActiveBogo)
		if cfg.ReviewHandler != nil {
			public.GET("/tenants/:tenantId/reviews", cfg.ReviewHandler.PublicList)
			public.GET("/reviews/aggregates", cfg.ReviewHandler.PublicAggregates)
		}
		public.POST("/bookings/exchange", cfg.ReservationHandler.ExchangeAccessToken)
		public.GET("/payment-methods", cfg.BillingHandler.ListTenantPaymentMethods)
		// Katalog harga plan (override-aware, = harga checkout) untuk landing/pricing
		// publik agar harga TAMPIL selalu = harga DITAGIH. starter/pro saja; scale
		// = waitlist (tanpa harga) di sisi FE.
		public.GET("/plan-catalog", cfg.BillingHandler.ListPlans)
		public.POST("/sales-orders/exchange", cfg.SalesHandler.ExchangeAccessToken)
		// Self-order dine-in TANPA login/OTP (scan QR meja) → provisioned customer.
		public.POST("/customer/self-order", cfg.SalesHandler.PublicCreateGuestDineInOrder)
		guestOrder := public.Group("/guest-orders/:id", sales.GuestOrderOnly)
		guestOrder.GET("", cfg.SalesHandler.GetMyDetail)
		guestOrder.POST("/cancel", cfg.SalesHandler.CustomerCancelDineInOrder)
		guestOrder.POST("/payment-checkout", cfg.SalesHandler.CustomerCheckoutPayment)
		guestOrder.POST("/manual-payment", cfg.SalesHandler.CustomerSubmitManualPayment)
		guestOrder.POST("/cancel-payment", cfg.SalesHandler.CustomerWithdrawManualPayment)
		if mh := cfg.MidtransHandler; mh != nil {
			// Lapor ke kasir: sudah bayar QRIS tapi belum terdeteksi.
			guestOrder.POST("/qris-report", mh.CustomerReportQris)
		}
		guestOrder.POST("/upload-proof", func(c *gin.Context) {
			upload.HandleSingleUpload(c, "payments/proofs")
		})
		public.POST("/bookings/:id/checkout", cfg.BillingHandler.BookingCheckout)
		public.POST("/bookings/:id/manual-payment", cfg.BillingHandler.SubmitManualBookingPayment)
		public.POST("/bookings/:id/sync", cfg.ReservationHandler.SyncSession)
		public.POST("/devices/pair", cfg.SmartDeviceHandler.Pair)
		public.GET("/customer/tables/:qr_token", cfg.TablesHandler.Resolve)
		public.GET("/tenants/:tenantId/menu", cfg.FnbHandler.GetPublicMenu)
		public.GET("/tenants/:tenantId/tables", cfg.TablesHandler.PublicListTables)
		public.GET("/discover/dinein", cfg.TenantHandler.DineInDiscoverFeed)
		public.POST("/customer/identify", cfg.CustomerHandler.Identify)
		public.POST("/customer/login", cfg.CustomerHandler.RequestOTP)
		public.POST("/customer/login-email", cfg.CustomerHandler.CustomerLoginEmail)
		public.POST("/customer/google/login", cfg.CustomerHandler.CustomerGoogleLogin)
		public.POST("/customer/google/claim", cfg.CustomerHandler.CustomerGoogleClaim)
		public.POST("/customer/password/reset/request", cfg.CustomerHandler.RequestPasswordResetOTP)
		public.POST("/customer/password/reset/verify", cfg.CustomerHandler.VerifyPasswordResetOTP)
		public.POST("/customer/password/reset/request-email", cfg.CustomerHandler.RequestPasswordResetEmail)
		public.POST("/customer/password/reset/verify-email", cfg.CustomerHandler.VerifyPasswordResetEmail)
		public.POST("/customer/email/verify", cfg.CustomerHandler.VerifyEmail)
		public.POST("/customer/register", cfg.CustomerHandler.CustomerRegister)
		public.POST("/customer/register/claim", cfg.CustomerHandler.CustomerClaimAccount)
		public.POST("/customer/register/resend", cfg.CustomerHandler.ResendRegistrationOTP)
		public.POST("/customer/verify", cfg.CustomerHandler.VerifyOTP)
		public.POST("/customer/booking-otp", cfg.CustomerHandler.RequestBookingOTP)
	}
}
