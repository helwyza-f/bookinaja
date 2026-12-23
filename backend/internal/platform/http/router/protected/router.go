package protected

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/helwiza/backend/internal/cash"
	"github.com/helwiza/backend/internal/middleware"
	"github.com/helwiza/backend/internal/platform/access"
	"github.com/helwiza/backend/internal/platform/http/routecfg"
	"github.com/helwiza/backend/internal/platform/http/upload"
	"github.com/helwiza/backend/internal/tenant"
)

func Register(r *gin.RouterGroup, cfg routecfg.Config) {
	protected := r.Group("/")
	protected.Use(middleware.AuthMiddleware(cfg.DB))
	{
		if cfg.AccountHandler != nil {
			protected.GET("/auth/account/me", middleware.AccountOnly(), cfg.AccountHandler.Me)
			appArea := protected.Group("/app")
			appArea.Use(middleware.AccountOnly())
			{
				appArea.POST("/account/password", cfg.AccountHandler.ChangePassword)
				appArea.POST("/account/password/setup", cfg.AccountHandler.SetupPassword)
				appArea.POST("/account/phone", cfg.AccountHandler.UpdatePhone)
				appArea.DELETE("/account", cfg.AccountHandler.DeleteAccount)
				appArea.GET("/workspaces", cfg.AccountHandler.ListWorkspaces)
				// Di luar prefix /workspaces/ agar tak bentrok wildcard :workspaceId.
				appArea.GET("/slug-check", cfg.AccountHandler.CheckSlug)
				appArea.POST("/workspaces", cfg.AccountHandler.CreateWorkspace)
				appArea.GET("/workspaces/:workspaceId/onboarding", cfg.AccountHandler.GetOnboarding)
				appArea.PUT("/workspaces/:workspaceId/onboarding/:step", cfg.AccountHandler.UpdateOnboardingStep)
				appArea.POST("/workspaces/:workspaceId/upload", cfg.AccountHandler.UploadWorkspaceAsset)
				appArea.POST("/workspaces/:workspaceId/archive", cfg.AccountHandler.ArchiveWorkspace)
			}
		}

		// Registrasi token perangkat (FCM) - semua peran (account/admin/customer).
		if cfg.PushHandler != nil {
			protected.POST("/devices", cfg.PushHandler.Register)
			protected.DELETE("/devices", cfg.PushHandler.Unregister)
			protected.GET("/devices/web-config", cfg.PushHandler.WebConfig)
		}

		platformProtected := protected.Group("/platform")
		platformProtected.Use(middleware.PlatformOnly())
		{
			platformProtected.GET("/me", cfg.PlatformHandler.Me)
			platformProtected.POST("/devices", cfg.PushHandler.RegisterPlatform)
			platformProtected.DELETE("/devices", cfg.PushHandler.Unregister)
			platformProtected.GET("/devices/web-config", cfg.PushHandler.WebConfig)
			platformProtected.GET("/summary", cfg.PlatformHandler.Summary)
			platformProtected.POST("/emails/send", cfg.PlatformHandler.SendEmail)
			platformProtected.GET("/emails/logs", cfg.PlatformHandler.ListEmailLogs)
			platformProtected.GET("/emails/logs/:id", cfg.PlatformHandler.GetEmailLog)
			platformProtected.GET("/emails/sent", cfg.PlatformHandler.ListSentEmails)
			platformProtected.GET("/emails/sent/:id", cfg.PlatformHandler.GetSentEmail)
			platformProtected.GET("/emails/received", cfg.PlatformHandler.ListReceivedEmails)
			platformProtected.GET("/emails/received/:id", cfg.PlatformHandler.GetReceivedEmail)
			platformProtected.GET("/discovery/analytics", cfg.PlatformHandler.DiscoveryAnalytics)
			platformProtected.GET("/discovery-feed/settings", cfg.PlatformHandler.GetDiscoveryFeedSetting)
			platformProtected.PATCH("/discovery-feed/settings", cfg.PlatformHandler.UpdateDiscoveryFeedSetting)
			platformProtected.GET("/payment-gateway", cfg.PlatformHandler.GetPaymentGatewaySetting)
			platformProtected.PATCH("/payment-gateway", cfg.PlatformHandler.UpdatePaymentGatewaySetting)
			if h := cfg.BookinajaPayHandler; h != nil {
				platformProtected.GET("/bookinaja-pay/config", h.AdminGetConfig)
				platformProtected.PUT("/bookinaja-pay/config", h.AdminUpdateConfig)
				platformProtected.GET("/bookinaja-pay/accounts", h.AdminList)
				platformProtected.GET("/bookinaja-pay/accounts/:tenant_id", h.AdminGet)
				platformProtected.GET("/bookinaja-pay/accounts/:tenant_id/audit", h.AdminAudit)
				platformProtected.POST("/bookinaja-pay/accounts/:tenant_id/:action", h.AdminAction)
				platformProtected.GET("/bookinaja-pay/summary", h.AdminSummary)
				platformProtected.GET("/bookinaja-pay/reconcile", h.AdminLastReconcile)
				platformProtected.POST("/bookinaja-pay/reconcile", h.AdminReconcile)
				platformProtected.POST("/bookinaja-pay/proof", h.AdminUploadProof)
				platformProtected.GET("/bookinaja-pay/withdrawals", h.AdminListWithdrawals)
				platformProtected.POST("/bookinaja-pay/withdrawals/:id/:action", h.AdminProcessWithdrawal)
				platformProtected.GET("/bookinaja-pay/position", h.AdminPosition)
				platformProtected.GET("/bookinaja-pay/payouts/due", h.AdminPayoutsDue)
				platformProtected.POST("/bookinaja-pay/payouts/:tenant_id/paid", h.AdminMarkPayout)
				platformProtected.POST("/bookinaja-pay/payouts/:tenant_id/undo/:id", h.AdminUndoPayout)
				platformProtected.GET("/bookinaja-pay/payout-items/:id", h.AdminPayoutTransactions)
				platformProtected.GET("/bookinaja-pay/cashbook", h.AdminCashbook)
				if mh := cfg.MidtransHandler; mh != nil {
					platformProtected.GET("/bookinaja-pay/qris-claims", mh.AdminListQrisClaims)
					platformProtected.POST("/bookinaja-pay/qris-claims/:id/:action", mh.AdminReviewQrisClaim)
				}
			}
			platformProtected.GET("/payment-gateway/midtrans", cfg.PlatformHandler.GetPlatformMidtrans)
			platformProtected.PUT("/payment-gateway/midtrans", cfg.PlatformHandler.UpdatePlatformMidtrans)
			platformProtected.POST("/payment-gateway/midtrans/test", cfg.PlatformHandler.TestPlatformMidtrans)
			platformProtected.GET("/plan-features", cfg.PlatformHandler.GetPlanFeatureSettings)
			platformProtected.PATCH("/plan-features", cfg.PlatformHandler.UpdatePlanFeatureSettings)
			platformProtected.GET("/plan-pricing", cfg.PlatformHandler.GetPlanPricing)
			platformProtected.PATCH("/plan-pricing", cfg.PlatformHandler.UpdatePlanPricing)
			platformProtected.GET("/billing-lifecycle", cfg.PlatformHandler.GetBillingLifecycle)
			platformProtected.PATCH("/billing-lifecycle", cfg.PlatformHandler.UpdateBillingLifecycle)
			platformProtected.GET("/otp-logs", cfg.PlatformHandler.ListOtpLogs)
			platformProtected.POST("/notifications/broadcast", cfg.PlatformHandler.Broadcast)
			platformProtected.GET("/app-version", cfg.PlatformHandler.GetAppVersion)
			platformProtected.PATCH("/app-version", cfg.PlatformHandler.UpdateAppVersion)
			platformProtected.GET("/revenue", cfg.PlatformHandler.Revenue)
			platformProtected.GET("/revenue/breakdown", cfg.PlatformHandler.RevenueBreakdown)
			platformProtected.GET("/revenue/timeseries", cfg.PlatformHandler.RevenueTimeseries)
			platformProtected.GET("/revenue/export", cfg.PlatformHandler.RevenueCSV)
			platformProtected.GET("/tenants", cfg.PlatformHandler.Tenants)
			platformProtected.GET("/tenants/health", cfg.PlatformHandler.TenantHealth)
			if cfg.ActivationHandler != nil {
				platformProtected.GET("/activation", cfg.ActivationHandler.List)
				platformProtected.GET("/activation/preview", cfg.ActivationHandler.Preview)
				platformProtected.PUT("/activation/settings", cfg.ActivationHandler.SaveSettings)
			}
			platformProtected.PATCH("/tenants/:tenant_id/discovery", cfg.PlatformHandler.UpdateTenantDiscoveryEditorial)
			platformProtected.GET("/tenants/:tenant_id", cfg.PlatformHandler.TenantDetail)
			platformProtected.PATCH("/tenants/:tenant_id/subscription", cfg.PlatformHandler.SetTenantPlan)
			platformProtected.PATCH("/tenants/:tenant_id/subscription/period", cfg.PlatformHandler.SetTenantPeriodEnd)
			platformProtected.GET("/tenants/:tenant_id/subscriptions", cfg.PlatformHandler.TenantSubscriptionHistory)
			platformProtected.POST("/tenants/:tenant_id/unarchive", cfg.PlatformHandler.UnarchiveTenant)
			platformProtected.DELETE("/tenants/:tenant_id", cfg.PlatformHandler.DeleteTenant)
			platformProtected.GET("/tenants/:tenant_id/staff", cfg.PlatformHandler.TenantStaff)
			platformProtected.GET("/owners", cfg.PlatformHandler.OwnerAccounts)
			platformProtected.GET("/owners/:account_id", cfg.PlatformHandler.OwnerAccountDetail)
			platformProtected.DELETE("/owners/:account_id", cfg.PlatformHandler.DeleteOwnerAccount)
			platformProtected.GET("/tenants/:tenant_id/customers", cfg.PlatformHandler.TenantCustomers)
			platformProtected.GET("/tenants/:tenant_id/activity/daily", cfg.PlatformHandler.TenantDailyActivity)
			platformProtected.GET("/tenants/:tenant_id/insight", cfg.PlatformHandler.TenantInsight)
			platformProtected.GET("/tenants/:tenant_id/transactions", cfg.PlatformHandler.TenantTransactions)
			platformProtected.GET("/tenants/:tenant_id/balance", cfg.PlatformHandler.TenantBalanceDetail)
			platformProtected.GET("/tenants/:tenant_id/notif-history", cfg.PlatformHandler.TenantMidtransNotifications)
			platformProtected.GET("/customers", cfg.PlatformHandler.Customers)
			platformProtected.GET("/customers/:customer_id", cfg.PlatformHandler.CustomerDetail)
			platformProtected.GET("/transactions", cfg.PlatformHandler.Transactions)
			platformProtected.GET("/subscription-payment-config", cfg.PlatformHandler.GetSubscriptionPaymentConfig)
			platformProtected.PUT("/subscription-payment-config", cfg.PlatformHandler.UpdateSubscriptionPaymentConfig)
			platformProtected.GET("/support-settings", cfg.PlatformHandler.GetSupportSetting)
			platformProtected.PUT("/support-settings", cfg.PlatformHandler.UpdateSupportSetting)
			platformProtected.GET("/ops-notify", cfg.PlatformHandler.GetOpsNotify)
			platformProtected.PUT("/ops-notify", cfg.PlatformHandler.UpdateOpsNotify)
			platformProtected.POST("/ops-notify/test", cfg.PlatformHandler.TestOpsNotify)
			if cfg.ServerMonitorHandler != nil {
				platformProtected.GET("/server-monitor", cfg.ServerMonitorHandler.Overview)
				platformProtected.PUT("/server-monitor/settings", cfg.ServerMonitorHandler.UpdateSettings)
			}
			if cfg.ReferralHandler != nil {
				platformProtected.GET("/referrals", cfg.ReferralHandler.PlatformList)
				platformProtected.POST("/referrals/assign", cfg.ReferralHandler.PlatformAssign)
				platformProtected.PUT("/referrals/settings", cfg.ReferralHandler.PlatformUpdateSettings)
			}
			platformProtected.GET("/master-key", cfg.PlatformHandler.GetMasterKey)
			platformProtected.PUT("/master-key", cfg.PlatformHandler.SetMasterKey)
			platformProtected.DELETE("/master-key", cfg.PlatformHandler.DisableMasterKey)
			platformProtected.POST("/upload", func(c *gin.Context) {
				upload.HandleSingleUpload(c, "platform")
			})
			platformProtected.GET("/midtrans-notifications", cfg.PlatformHandler.MidtransNotifications)
			platformProtected.GET("/referral-withdrawals", cfg.PlatformHandler.ReferralWithdrawals)
			platformProtected.PATCH("/referral-withdrawals/:id", cfg.PlatformHandler.UpdateReferralWithdrawalStatus)

			// WhatsApp CRM: konfigurasi WABA + inbox (admin.bookinaja.com).
			if cfg.WhatsAppAdminHandler != nil {
				platformProtected.GET("/wa/accounts", cfg.WhatsAppAdminHandler.ListAccounts)
				platformProtected.POST("/wa/accounts", cfg.WhatsAppAdminHandler.SaveAccount)
				platformProtected.GET("/wa/threads/:contactId/call-permission", cfg.WhatsAppAdminHandler.GetCallPermission)
				platformProtected.POST("/wa/threads/:contactId/call-permission", cfg.WhatsAppAdminHandler.RequestCallPermission)
				platformProtected.POST("/wa/threads/:contactId/calls", cfg.WhatsAppAdminHandler.StartCall)
				platformProtected.POST("/wa/calls/:callId/action", cfg.WhatsAppAdminHandler.CallAction)
				platformProtected.GET("/wa/bot-settings", cfg.WhatsAppAdminHandler.GetBotSettings)
				platformProtected.PUT("/wa/bot-settings", cfg.WhatsAppAdminHandler.SaveBotSettings)
				platformProtected.GET("/wa/templates", cfg.WhatsAppAdminHandler.ListTemplates)
				platformProtected.POST("/wa/templates", cfg.WhatsAppAdminHandler.CreateTemplate)
				platformProtected.POST("/wa/threads/open", cfg.WhatsAppAdminHandler.OpenThread)
				platformProtected.GET("/wa/threads", cfg.WhatsAppAdminHandler.ListThreads)
				platformProtected.GET("/wa/threads/:contactId", cfg.WhatsAppAdminHandler.GetThread)
				platformProtected.POST("/wa/threads/:contactId/reply", cfg.WhatsAppAdminHandler.Reply)
				platformProtected.PATCH("/wa/threads/:contactId", cfg.WhatsAppAdminHandler.PatchContact)
				platformProtected.POST("/wa/threads/:contactId/read", cfg.WhatsAppAdminHandler.MarkRead)
				platformProtected.POST("/wa/threads/:contactId/notes", cfg.WhatsAppAdminHandler.AddNote)
				platformProtected.GET("/wa/media/:mediaId", cfg.WhatsAppAdminHandler.GetMedia)
				platformProtected.POST("/wa/threads/:contactId/opt-out", cfg.WhatsAppAdminHandler.SetOptOut)
				// Broadcast (kirim template ke banyak kontak).
				platformProtected.GET("/wa/audience-count", cfg.WhatsAppAdminHandler.AudienceCount)
				platformProtected.GET("/wa/broadcasts", cfg.WhatsAppAdminHandler.ListBroadcasts)
				platformProtected.POST("/wa/broadcasts", cfg.WhatsAppAdminHandler.CreateBroadcast)
				platformProtected.GET("/wa/broadcasts/:id", cfg.WhatsAppAdminHandler.GetBroadcast)
				platformProtected.POST("/wa/broadcasts/:id/cancel", cfg.WhatsAppAdminHandler.CancelBroadcast)
			}
		}

		// Modul CRM/leads: dapat diakses platform admin (owner) ATAU anggota PIC
		// yang login (role=crm_pic), dengan izin per-rute. Rute platform lain tetap
		// owner-only karena berada di grup PlatformOnly di atas.
		if cfg.LeadsHandler != nil {
			crmArea := protected.Group("/platform")
			crmArea.Use(middleware.CRMAccess(cfg.DB))
			{
				crmArea.GET("/crm/me", cfg.LeadsHandler.MeCRM)
				crmArea.GET("/leads", middleware.RequireCRMPermission("leads.assign"), cfg.LeadsHandler.List)
				crmArea.GET("/leads/stats", middleware.RequireCRMPermission("leads.assign"), cfg.LeadsHandler.Stats)
				crmArea.GET("/leads/today", middleware.RequireCRMPermission("leads.assign"), cfg.LeadsHandler.Today)
				// Outreach: satu-satunya bagian lead yang terbuka untuk anggota terbatas.
				crmArea.GET("/leads/outreach", middleware.RequireCRMPermission("leads.read"), cfg.LeadsHandler.Worklist)
				crmArea.GET("/leads/outreach-template", middleware.RequireCRMPermission("leads.read"), cfg.LeadsHandler.GetTemplate)
				crmArea.PUT("/leads/outreach-template", middleware.RequireCRMPermission("team.manage"), cfg.LeadsHandler.PutTemplate)
				crmArea.GET("/leads/outreach-summary", middleware.RequireCRMPermission("reports.read"), cfg.LeadsHandler.Summary)
				crmArea.POST("/leads/:id/phone", middleware.RequireCRMPermission("leads.update"), cfg.LeadsHandler.SetPhone)
				crmArea.GET("/leads/links", middleware.RequireCRMPermission("leads.assign"), cfg.LeadsHandler.Links)
				crmArea.POST("/leads", middleware.RequireCRMPermission("leads.assign"), cfg.LeadsHandler.Create)
				crmArea.POST("/leads/import", middleware.RequireCRMPermission("leads.assign"), cfg.LeadsHandler.Import)
				crmArea.PATCH("/leads/:id", middleware.RequireCRMPermission("leads.assign"), cfg.LeadsHandler.Patch)
				crmArea.POST("/leads/:id/outreach", middleware.RequireCRMPermission("leads.update"), cfg.LeadsHandler.RecordOutreach)
				crmArea.POST("/leads/:id/convert", middleware.RequireCRMPermission("leads.assign"), cfg.LeadsHandler.Convert)
				crmArea.GET("/leads/:id/activities", middleware.RequireCRMPermission("leads.read"), cfg.LeadsHandler.ListActivities)
				crmArea.GET("/crm/pic-members", middleware.RequireCRMPermission("leads.assign"), cfg.LeadsHandler.ListPICMembers)
				crmArea.POST("/crm/pic-members", middleware.RequireCRMPermission("team.manage"), cfg.LeadsHandler.CreatePICMember)
				crmArea.PUT("/crm/pic-members/:id", middleware.RequireCRMPermission("team.manage"), cfg.LeadsHandler.UpdatePICMember)
				crmArea.DELETE("/crm/pic-members/:id", middleware.RequireCRMPermission("team.manage"), cfg.LeadsHandler.ArchivePICMember)
				crmArea.GET("/crm/pic-dashboard", middleware.RequireCRMPermission("reports.read"), cfg.LeadsHandler.PICDashboard)
				crmArea.POST("/crm/auto-assign", middleware.RequireCRMPermission("leads.assign"), cfg.LeadsHandler.AutoAssign)
				crmArea.PUT("/crm/pic-settings", middleware.RequireCRMPermission("team.manage"), cfg.LeadsHandler.UpdatePICSettings)
			}
		}

		me := protected.Group("/me")
		{
			me.GET("", cfg.CustomerHandler.GetMe)
			me.GET("/bookings/:id", cfg.ReservationHandler.GetMyDetail)
		}

		user := protected.Group("/user")
		{
			user.GET("/me", cfg.CustomerHandler.GetMe)
			user.GET("/me/summary", cfg.CustomerHandler.GetSummary)
			user.GET("/me/has-business", cfg.CustomerHandler.HasBusiness)
			user.GET("/me/places", cfg.CustomerHandler.MyPlaces)
			user.GET("/me/active", cfg.CustomerHandler.GetActive)
			user.GET("/me/history", cfg.CustomerHandler.GetPortalHistory)
			user.GET("/me/settings", cfg.CustomerHandler.GetSettings)
			user.GET("/me/discover/feed", cfg.TenantHandler.CustomerDiscoverFeed)
			user.PUT("/me", cfg.CustomerHandler.UpdateMe)
			user.DELETE("/me", cfg.CustomerHandler.DeleteMe)
			user.POST("/me/google/link", cfg.CustomerHandler.LinkMyGoogle)
			user.POST("/me/email/verify/request", cfg.CustomerHandler.RequestMyEmailVerification)
			user.POST("/me/avatar", cfg.CustomerHandler.UploadMyAvatar)
			user.POST("/me/password", cfg.CustomerHandler.UpdateMyPassword)
			user.POST("/me/phone/request-change", cfg.CustomerHandler.RequestMyPhoneChange)
			user.POST("/me/phone/verify-change", cfg.CustomerHandler.VerifyMyPhoneChange)
			user.GET("/me/bookings/:id", cfg.ReservationHandler.GetMyDetail)
			user.GET("/me/orders/:id", cfg.SalesHandler.GetMyDetail)
			user.GET("/me/bookings/:id/context", cfg.ReservationHandler.GetCustomerLiveSnapshot)
			user.GET("/me/bookings/:id/availability", cfg.ReservationHandler.CustomerBookingAvailability)
			user.POST("/me/bookings/:id/activate", cfg.ReservationHandler.CustomerActivate)
			user.POST("/me/bookings/:id/cancel", cfg.ReservationHandler.CustomerCancel)
			user.PUT("/me/bookings/:id/note", cfg.ReservationHandler.CustomerUpdateNote)
			user.POST("/me/bookings/:id/complete", cfg.ReservationHandler.CustomerCompleteSession)
			user.POST("/me/bookings/:id/upload-proof", func(c *gin.Context) {
				upload.HandleSingleUpload(c, "payments/proofs")
			})
			user.POST("/me/bookings/:id/manual-payment", cfg.BillingHandler.SubmitManualBookingPayment)
			if mh := cfg.MidtransHandler; mh != nil {
				user.POST("/me/bookings/:id/qris-claim", mh.CustomerClaimBookingQris)
			}
			user.POST("/me/orders/:id/upload-proof", func(c *gin.Context) {
				upload.HandleSingleUpload(c, "payments/proofs")
			})
			user.POST("/me/orders/:id/cancel", cfg.SalesHandler.CustomerCancelDineInOrder)
			user.POST("/me/orders/:id/payment-checkout", cfg.SalesHandler.CustomerCheckoutPayment)
			user.POST("/me/orders/:id/manual-payment", cfg.SalesHandler.CustomerSubmitManualPayment)
			user.POST("/me/orders/:id/cancel-payment", cfg.SalesHandler.CustomerWithdrawManualPayment)
			if mh := cfg.MidtransHandler; mh != nil {
				user.POST("/me/orders/:id/qris-report", mh.CustomerReportQris)
			}
			user.POST("/me/bookings/:id/extend", cfg.ReservationHandler.CustomerExtendSession)
			user.POST("/me/bookings/:id/orders", cfg.ReservationHandler.CustomerAddOrder)
			user.POST("/me/bookings/:id/addons", cfg.ReservationHandler.CustomerAddAddonItem)

			// Favorit tenant.
			if cfg.FavoriteHandler != nil {
				user.GET("/me/favorites", cfg.FavoriteHandler.List)
				user.GET("/me/favorite-ids", cfg.FavoriteHandler.IDs)
				user.GET("/me/favorites/:tenantId/status", cfg.FavoriteHandler.Status)
				user.POST("/me/favorites/:tenantId", cfg.FavoriteHandler.Add)
				user.DELETE("/me/favorites/:tenantId", cfg.FavoriteHandler.Remove)
			}

			// Inbox notifikasi.
			if cfg.NotificationHandler != nil {
				user.GET("/me/notifications", cfg.NotificationHandler.List)
				user.GET("/me/notifications/unread-count", cfg.NotificationHandler.UnreadCount)
				user.POST("/me/notifications/read-all", cfg.NotificationHandler.MarkAllRead)
				user.POST("/me/notifications/read", cfg.NotificationHandler.MarkRead)
			}

			// Ulasan customer.
			if cfg.ReviewHandler != nil {
				user.POST("/me/reviews", cfg.ReviewHandler.Create)
				user.GET("/me/reviews", cfg.ReviewHandler.ListMine)
				user.GET("/me/reviews/pending", cfg.ReviewHandler.ListPending)
				user.GET("/me/bookings/:id/review", cfg.ReviewHandler.GetForBooking)
			}

			// Riwayat poin loyalti (lintas-tenant).
			user.GET("/me/points", cfg.CustomerHandler.GetMyPoints)
			// Kartu stempel/membership pelanggan lintas tenant (Fase 2).
			if cfg.MembershipHandler != nil {
				user.GET("/me/memberships", cfg.MembershipHandler.MyMemberships)
				user.GET("/me/memberships/:id/history", cfg.MembershipHandler.MyMembershipHistory)
			}
			// Program Loyalti terpadu - kartu pelanggan lintas tenant.
			if cfg.LoyaltyHandler != nil {
				user.GET("/me/loyalty/cards", cfg.LoyaltyHandler.MyCards)
				user.GET("/me/loyalty/card", cfg.LoyaltyHandler.MyCardAtTenant)
				user.GET("/me/loyalty/ledger", cfg.LoyaltyHandler.MyLedger)
			}
			// Ubah jadwal booking oleh customer.
			user.POST("/me/bookings/:id/reschedule", cfg.ReservationHandler.CustomerReschedule)
			// Pasang / lepas hadiah stempel dari detail transaksi.
			user.POST("/me/bookings/:id/loyalty-reward", cfg.ReservationHandler.CustomerLoyaltyReward)
			user.DELETE("/me/bookings/:id/loyalty-reward", cfg.ReservationHandler.CustomerLoyaltyReward)
		}

		customerArea := protected.Group("/customer")
		{
			customerArea.GET("/resources", cfg.ReservationHandler.GetCustomerResources)
			customerArea.GET("/fnb", cfg.ReservationHandler.GetCustomerFnb)
			customerArea.GET("/bookings/:id", cfg.ReservationHandler.GetMyDetail)
			customerArea.GET("/orders/:id", cfg.SalesHandler.GetMyDetail)
			// Ops-lock (langganan nunggak hari-15+) di-enforce di dalam service via
			// tenant_id dari body - request customer tak menyetel tenant di context,
			// jadi middleware RequireTransactionsAllowed tak bisa dipakai di sini.
			customerArea.POST("/orders", cfg.SalesHandler.CustomerCreateDineInOrder)
			customerArea.GET("/bookings/:id/context", cfg.ReservationHandler.GetCustomerLiveSnapshot)
			customerArea.GET("/bookings/:id/availability", cfg.ReservationHandler.CustomerBookingAvailability)
			customerArea.POST("/bookings/:id/activate", cfg.ReservationHandler.CustomerActivate)
			customerArea.POST("/bookings/:id/complete", cfg.ReservationHandler.CustomerCompleteSession)
			customerArea.POST("/bookings/:id/upload-proof", func(c *gin.Context) {
				upload.HandleSingleUpload(c, "payments/proofs")
			})
			customerArea.POST("/bookings/:id/manual-payment", cfg.BillingHandler.SubmitManualBookingPayment)
			if mh := cfg.MidtransHandler; mh != nil {
				customerArea.POST("/bookings/:id/qris-claim", mh.CustomerClaimBookingQris)
			}
			customerArea.POST("/orders/:id/upload-proof", func(c *gin.Context) {
				upload.HandleSingleUpload(c, "payments/proofs")
			})
			customerArea.POST("/orders/:id/payment-checkout", cfg.SalesHandler.CustomerCheckoutPayment)
			customerArea.POST("/orders/:id/manual-payment", cfg.SalesHandler.CustomerSubmitManualPayment)
			customerArea.POST("/orders/:id/cancel-payment", cfg.SalesHandler.CustomerWithdrawManualPayment)
			customerArea.POST("/bookings/:id/extend", cfg.ReservationHandler.CustomerExtendSession)
			customerArea.POST("/bookings/:id/orders", cfg.ReservationHandler.CustomerAddOrder)
			customerArea.POST("/bookings/:id/addons", cfg.ReservationHandler.CustomerAddAddonItem)
			customerArea.POST("/bookings/:id/cancel", cfg.ReservationHandler.CustomerCancel)
			customerArea.POST("/bookings/:id/reschedule", cfg.ReservationHandler.CustomerReschedule)
		}

		adminArea := protected.Group("/")
		adminArea.Use(middleware.AccountWorkspaceAdminBridge(cfg.DB))
		adminArea.Use(middleware.AdminOnly())
		adminArea.Use(middleware.DemoGuard(cfg.DB)) // tenant demo: hanya transaksi yg boleh diubah
		{
			adminArea.GET("/auth/me", cfg.AuthHandler.CheckMe)
			adminArea.GET("/admin/me/bootstrap", cfg.TenantHandler.GetAdminBootstrap)

			// Beranda: ringkasan omzet/biaya (summary saja) - dapat didelegasikan
			// via `dashboard.read`, terpisah dari modul Laporan (`reports.read`).
			adminArea.GET("/admin/dashboard/summary", middleware.RequirePermission(tenant.PermissionDashboardRead), cfg.BillingHandler.TenantDashboardSummary)

			// Modul yang bisa didelegasikan ke staff (bukan owner-only) - gating
			// per-izin granular. Owner tetap lolos otomatis (RequirePermission bypass).
			{
				delegSettings := adminArea.Group("/admin/settings")
				{
					// Promo
					delegSettings.GET("/promos", middleware.RequirePermission(tenant.PermissionPromosRead), cfg.PromoHandler.List)
					delegSettings.POST("/promos", middleware.RequireActiveSubscription(cfg.DB), middleware.RequirePermission(tenant.PermissionPromosCreate), cfg.PromoHandler.Create)
					delegSettings.GET("/promos/:id", middleware.RequirePermission(tenant.PermissionPromosRead), cfg.PromoHandler.GetByID)
					delegSettings.GET("/promos/:id/redemptions", middleware.RequirePermission(tenant.PermissionPromosRead), cfg.PromoHandler.ListRedemptions)
					delegSettings.PUT("/promos/:id", middleware.RequirePermission(tenant.PermissionPromosUpdate), cfg.PromoHandler.Update)
					delegSettings.PATCH("/promos/:id/status", middleware.RequirePermission(tenant.PermissionPromosStatus), cfg.PromoHandler.UpdateStatus)
					delegSettings.DELETE("/promos/:id", middleware.RequirePermission(tenant.PermissionPromosDelete), cfg.PromoHandler.Delete)

					// Kelola tim: peran & staff (safeguard anti-eskalasi di handler)
					delegSettings.GET("/roles", middleware.RequirePermission(tenant.PermissionStaffManage), middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureRolePermissions, access.FeatureStaffAccounts), cfg.TenantHandler.ListStaffRoles)
					delegSettings.POST("/roles", middleware.RequirePermission(tenant.PermissionStaffManage), middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureRolePermissions, access.FeatureStaffAccounts), cfg.TenantHandler.CreateStaffRole)
					delegSettings.PUT("/roles/:id", middleware.RequirePermission(tenant.PermissionStaffManage), middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureRolePermissions, access.FeatureStaffAccounts), cfg.TenantHandler.UpdateStaffRole)
					delegSettings.DELETE("/roles/:id", middleware.RequirePermission(tenant.PermissionStaffManage), middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureRolePermissions, access.FeatureStaffAccounts), cfg.TenantHandler.DeleteStaffRole)
					delegSettings.GET("/staff", middleware.RequirePermission(tenant.PermissionStaffManage), middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureStaffAccounts, access.FeatureRolePermissions), cfg.TenantHandler.ListStaff)
					delegSettings.POST("/staff", middleware.RequirePermission(tenant.PermissionStaffManage), middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureStaffAccounts, access.FeatureRolePermissions), cfg.TenantHandler.CreateStaff)
					delegSettings.PUT("/staff/:id", middleware.RequirePermission(tenant.PermissionStaffManage), middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureStaffAccounts, access.FeatureRolePermissions), cfg.TenantHandler.UpdateStaff)
					delegSettings.DELETE("/staff/:id", middleware.RequirePermission(tenant.PermissionStaffManage), middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureStaffAccounts, access.FeatureRolePermissions), cfg.TenantHandler.DeleteStaff)
					delegSettings.GET("/activity", middleware.RequirePermission(tenant.PermissionStaffManage), cfg.TenantHandler.ListActivity)

					// Broadcast / blast pengumuman
					delegSettings.POST("/customers/blast", middleware.RequirePermission(tenant.PermissionBroadcastSend), middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureWhatsAppBroadcast), cfg.CustomerHandler.BlastAnnouncement)
				}

				delegAdmin := adminArea.Group("/admin")
				{
					// Analitik website publik (funnel kunjungan → booking).
					if cfg.SiteAnalyticsHandler != nil {
						delegAdmin.GET("/site-analytics", middleware.RequirePermission(tenant.PermissionAnalyticsRead), cfg.SiteAnalyticsHandler.Summary)
					}
					// Bookinaja Pay (QRIS dinamis akun platform): pendaftaran & saldo.
					if h := cfg.BookinajaPayHandler; h != nil {
						delegAdmin.GET("/bookinaja-pay", middleware.RequirePermission(tenant.PermissionSettingsPayments), h.Overview)
						delegAdmin.PUT("/bookinaja-pay/account", middleware.RequirePermission(tenant.PermissionSettingsPayments), h.SaveAccount)
						delegAdmin.PUT("/bookinaja-pay/channels", middleware.RequirePermission(tenant.PermissionSettingsPayments), h.SetChannels)
						delegAdmin.POST("/bookinaja-pay/terms/accept", middleware.RequirePermission(tenant.PermissionSettingsPayments), h.AcceptTerms)
						delegAdmin.GET("/bookinaja-pay/ledger", middleware.RequirePermission(tenant.PermissionSettingsPayments), h.Ledger)
						delegAdmin.GET("/bookinaja-pay/ledger.csv", middleware.RequirePermission(tenant.PermissionSettingsPayments), h.LedgerCSV)
						delegAdmin.GET("/bookinaja-pay/withdrawals", middleware.RequirePermission(tenant.PermissionSettingsPayments), h.ListWithdrawals)
						delegAdmin.GET("/bookinaja-pay/payouts/:id/transactions", middleware.RequirePermission(tenant.PermissionSettingsPayments), h.PayoutTransactions)
						delegAdmin.POST("/bookinaja-pay/withdrawals", middleware.RequirePermission(tenant.PermissionSettingsPayments), cfg.CashHandler.RequireManagerPin(cash.ManagerActionBpayPayout, nil), h.RequestWithdrawal)
						delegAdmin.POST("/bookinaja-pay/withdrawals/:id/cancel", middleware.RequirePermission(tenant.PermissionSettingsPayments), h.CancelWithdrawal)
						delegAdmin.POST("/bookinaja-pay/refunds", middleware.RequirePermission(tenant.PermissionSettingsPayments), cfg.CashHandler.RequireManagerPin(cash.ManagerActionBpayPayout, nil), h.Refund)
					}
					// Setelan pembayaran
					delegAdmin.GET("/payment-methods", middleware.RequirePermission(tenant.PermissionSettingsPayments), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePaymentMethodManagement, access.FeatureManualPaymentVerification), cfg.TenantHandler.GetPaymentMethods)
					delegAdmin.PUT("/payment-methods", middleware.RequirePermission(tenant.PermissionSettingsPayments), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePaymentMethodManagement, access.FeatureManualPaymentVerification), cfg.TenantHandler.UpdatePaymentMethods)
					delegAdmin.GET("/deposit-settings", middleware.RequirePermission(tenant.PermissionSettingsPayments), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePaymentMethodManagement, access.FeatureManualPaymentVerification), cfg.TenantHandler.GetDepositSettings)
					delegAdmin.PUT("/deposit-settings", middleware.RequirePermission(tenant.PermissionSettingsPayments), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePaymentMethodManagement, access.FeatureManualPaymentVerification), cfg.TenantHandler.UpdateDepositSettings)
					delegAdmin.GET("/cancellation-settings", middleware.RequirePermission(tenant.PermissionSettingsPayments), cfg.TenantHandler.GetCancellationSettings)
					delegAdmin.PUT("/cancellation-settings", middleware.RequirePermission(tenant.PermissionSettingsPayments), cfg.TenantHandler.UpdateCancellationSettings)

					// Aturan harga fleksibel (fitur Pro: pricing_rules_flexible).
					pricingRules := delegAdmin.Group("/pricing-rules", middleware.RequirePermission(tenant.PermissionSettingsContent), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePricingRulesFlexible))
					{
						pricingRules.GET("", cfg.ReservationHandler.ListPricingRules)
						pricingRules.POST("", cfg.ReservationHandler.CreatePricingRule)
						pricingRules.PUT("/:id", cfg.ReservationHandler.UpdatePricingRule)
						pricingRules.DELETE("/:id", cfg.ReservationHandler.DeletePricingRule)
					}

					// Penanda member per-tenant (untuk aturan harga ber-audience 'member').
					members := delegAdmin.Group("/members", middleware.RequirePermission(tenant.PermissionSettingsContent), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePricingRulesFlexible, access.FeatureMembershipEnabled))
					{
						members.GET("", cfg.ReservationHandler.ListMembers)
						members.POST("", cfg.CashHandler.RequireManagerPin(cash.ManagerActionMemberManage, nil), cfg.ReservationHandler.SetMember)
						members.GET("/:customerId", cfg.ReservationHandler.GetMemberStatus)
						members.DELETE("/:customerId", cfg.CashHandler.RequireManagerPin(cash.ManagerActionMemberManage, nil), cfg.ReservationHandler.UnsetMember)
					}

					// Promo BOGO (beli 1 gratis 1 lintas-booking).
					bogoPromos := delegAdmin.Group("/bogo-promos", middleware.RequirePermission(tenant.PermissionSettingsContent), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePricingRulesFlexible))
					{
						bogoPromos.GET("", cfg.ReservationHandler.ListBogoPromos)
						bogoPromos.POST("", cfg.ReservationHandler.CreateBogoPromo)
						bogoPromos.PUT("/:id", cfg.ReservationHandler.UpdateBogoPromo)
						bogoPromos.DELETE("/:id", cfg.ReservationHandler.DeleteBogoPromo)
					}
					delegAdmin.GET("/payment-setup/status", middleware.RequirePermission(tenant.PermissionSettingsPayments), cfg.TenantHandler.GetPaymentSetupStatus)
					delegAdmin.POST("/payment-setup/snooze", middleware.RequirePermission(tenant.PermissionSettingsPayments), cfg.TenantHandler.SnoozePaymentSetup)
					delegAdmin.GET("/tenant/self-order-timing", middleware.RequirePermission(tenant.PermissionSettingsPayments), cfg.TenantHandler.GetSelfOrderPaymentTiming)
					delegAdmin.PUT("/tenant/self-order-timing", middleware.RequirePermission(tenant.PermissionSettingsPayments), cfg.TenantHandler.SetSelfOrderPaymentTiming)
					delegAdmin.GET("/booking-questions", cfg.TenantHandler.GetBookingQuestions)
					delegAdmin.PUT("/booking-questions", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.SetBookingQuestions)
					delegAdmin.GET("/staff-reminders", cfg.TenantHandler.GetStaffReminders)
					delegAdmin.PUT("/staff-reminders", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.SetStaffReminders)
					if cfg.PaymentGatewayHandler != nil {
						delegAdmin.GET("/payment-gateway", middleware.RequirePermission(tenant.PermissionSettingsPayments), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePaymentMethodManagement), cfg.PaymentGatewayHandler.Get)
						delegAdmin.GET("/payment-gateway/all", middleware.RequirePermission(tenant.PermissionSettingsPayments), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePaymentMethodManagement), cfg.PaymentGatewayHandler.List)
						delegAdmin.POST("/payment-gateway/activate", middleware.RequirePermission(tenant.PermissionSettingsPayments), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePaymentMethodManagement), cfg.PaymentGatewayHandler.SetActive)
						delegAdmin.PUT("/payment-gateway", middleware.RequirePermission(tenant.PermissionSettingsPayments), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePaymentMethodManagement), cfg.PaymentGatewayHandler.Save)
						delegAdmin.POST("/payment-gateway/test", middleware.RequirePermission(tenant.PermissionSettingsPayments), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePaymentMethodManagement), cfg.PaymentGatewayHandler.Test)
						delegAdmin.DELETE("/payment-gateway", middleware.RequirePermission(tenant.PermissionSettingsPayments), middleware.RequireAnyTenantFeature(cfg.DB, access.FeaturePaymentMethodManagement), cfg.PaymentGatewayHandler.Delete)
					}

					// Setelan nota
					// Setelan nota gratis untuk semua paket; hanya "sembunyikan wordmark" yang
					// Pro (diberlakukan saat render via receipt_show_wordmark).
					// Baca setelan nota terbuka utk semua staf (dipakai saat kirim/cetak nota);
					// ubah tetap butuh izin pengaturan nota.
					delegAdmin.GET("/receipt-settings", cfg.TenantHandler.GetReceiptSettings)
					delegAdmin.PUT("/receipt-settings", middleware.RequirePermission(tenant.PermissionSettingsReceipts), cfg.TenantHandler.UpdateReceiptSettings)

					// Setelan konten & profil
					delegAdmin.GET("/profile", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.GetProfile)
					delegAdmin.PUT("/profile", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.UpdateProfile)
					// Syarat Layanan & Kebijakan Privasi tenant (endpoint khusus; profil GET sudah memuat nilainya).
					delegAdmin.PUT("/legal", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.UpdateLegal)
					// Sambungan profil Google Bisnis (opsional): cari, urai link, simpan/putus.
					delegAdmin.GET("/google-place", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.GetGooglePlace)
					delegAdmin.GET("/google-place/search", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.SearchGooglePlace)
					delegAdmin.POST("/google-place/resolve", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.ResolveGooglePlaceLink)
					delegAdmin.PUT("/google-place", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.UpdateGooglePlace)
					// Jam operasional per-hari + pengecualian tanggal (hari libur).
					delegAdmin.GET("/operating-hours", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.GetOperatingHours)
					delegAdmin.PUT("/operating-hours", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.UpdateOperatingHours)
					delegAdmin.POST("/operating-hours/overrides", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.UpsertOperatingHoursOverride)
					delegAdmin.DELETE("/operating-hours/overrides/:date", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.DeleteOperatingHoursOverride)
					delegAdmin.GET("/page-builder", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.GetPageBuilder)
					delegAdmin.PUT("/page-builder", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.UpdatePageBuilder)
					delegAdmin.GET("/tenant/identity", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.GetTenantIdentity)
					delegAdmin.GET("/tenant/discovery-profile", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.GetTenantDiscoveryProfile)
					delegAdmin.GET("/tenant/onboarding-summary", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.GetTenantOnboardingSummary)
					delegAdmin.POST("/tenant/onboarding/guided-done", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.SetGuidedSetupDone)
					delegAdmin.POST("/tenant/onboarding/tour-done", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.SetTourDone)
					delegAdmin.POST("/tenant/publish", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.PublishTenant)
					delegAdmin.POST("/tenant/unpublish", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.UnpublishTenant)
					delegAdmin.POST("/tenant/fnb-publish", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.SetFnbPublished)
					delegAdmin.PUT("/tenant/takeaway-enabled", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.SetTakeawayEnabled)
					delegAdmin.POST("/tenant/menu-public", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.SetMenuPublic)
					delegAdmin.POST("/tenant/discover-listed", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.SetDiscoverListed)
					delegAdmin.PUT("/tenant/self-order", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.SetSelfOrderEnabled)
					delegAdmin.GET("/tenant/dinein-readiness", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.DineInReadiness)
					delegAdmin.GET("/growth/settings", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.GetGrowthSettings)
					delegAdmin.GET("/growth/feed", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.OwnerDiscoverFeed)
					delegAdmin.GET("/growth/posts", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.ListTenantPosts)
					delegAdmin.POST("/growth/posts", middleware.RequirePermission(tenant.PermissionSettingsContent), middleware.RequireActiveSubscription(cfg.DB), cfg.TenantHandler.CreateTenantPost)
					delegAdmin.PUT("/growth/posts/:id", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.UpdateTenantPost)
					delegAdmin.DELETE("/growth/posts/:id", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.TenantHandler.DeleteTenantPost)
				}
			}

			ownerArea := adminArea.Group("/")
			ownerArea.Use(middleware.OwnerOnly())
			{
				ownerAdmin := ownerArea.Group("/admin")
				{
					// SHIM kompat app mobile lama: fitur "QRIS Bookinaja" (saldo &
					// payout platform-managed) sudah dihapus. Endpoint GET-nya
					// dibalas kosong/nol agar layar usang app lama tak error (bukan
					// 404). POST dibiarkan hilang; fitur memang dihentikan.
					emptyItems := func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"items": []any{}}) }
					emptyObj := func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{}) }
					ownerAdmin.GET("/bookinaja-balance", emptyObj)
					ownerAdmin.GET("/bookinaja-balance/withdrawals", emptyItems)
					ownerAdmin.GET("/bookinaja-balance/transactions", emptyItems)
					ownerAdmin.GET("/bookinaja-balance/auto-withdraw", emptyObj)
					ownerAdmin.GET("/bookinaja-payout-account", emptyObj)

					// Akun owner & payout referral tetap owner-only (tak didelegasikan).
					// Setelan profil/konten/pembayaran/nota dipindah ke grup delegasi
					// (adminArea) dengan izin granular - lihat blok delegasi di atas.
					ownerAdmin.GET("/account", cfg.TenantHandler.GetOwnerAccount)
					ownerAdmin.PUT("/account/identity", cfg.TenantHandler.UpdateOwnerAccountIdentity)
					ownerAdmin.POST("/account/password/setup", cfg.TenantHandler.SetupOwnerPassword)
					ownerAdmin.POST("/account/password/change", cfg.TenantHandler.ChangeOwnerPassword)
					ownerAdmin.POST("/account/google/link", cfg.TenantHandler.LinkOwnerGoogle)
					ownerAdmin.POST("/account/email/verify/request", cfg.TenantHandler.RequestOwnerEmailVerification)
					ownerAdmin.DELETE("/account", cfg.TenantHandler.DeleteOwnerAccount)
					ownerAdmin.GET("/referral-payout-settings", cfg.TenantHandler.GetReferralPayoutSettings)
					if cfg.ReferralHandler != nil { // referral v2 (bonus bulan langganan)
						ownerAdmin.GET("/referral", cfg.ReferralHandler.TenantSummary)
						ownerAdmin.POST("/referral/claim", cfg.ReferralHandler.Claim)
						ownerAdmin.PUT("/referral/code", cfg.ReferralHandler.UpdateCode)
						ownerAdmin.PUT("/referral/reward-tenant", cfg.ReferralHandler.UpdateRewardTenant)
					}
					ownerAdmin.POST("/upload", func(c *gin.Context) {
						upload.HandleSingleUpload(c, "tenants")
					})
					ownerAdmin.POST("/upload/direct/initiate", func(c *gin.Context) {
						upload.HandleDirectInitiate(c, "tenants")
					})
					ownerAdmin.GET("/upload/direct/:uploadID/part-url", upload.HandleDirectPartURL)
					ownerAdmin.POST("/upload/direct/:uploadID/complete", upload.HandleDirectComplete)
					ownerAdmin.POST("/upload/chunk/initiate", func(c *gin.Context) {
						upload.HandleChunkInitiate(c, "tenants")
					})
					ownerAdmin.POST("/upload/chunk/:uploadID/part", upload.HandleChunkPart)
					ownerAdmin.POST("/upload/chunk/:uploadID/complete", upload.HandleChunkComplete)
					ownerAdmin.POST("/upload-media", func(c *gin.Context) {
						upload.HandleSingleUpload(c, "tenants/media")
					})
					ownerAdmin.POST("/upload-media/direct/initiate", func(c *gin.Context) {
						upload.HandleDirectInitiate(c, "tenants/media")
					})
					ownerAdmin.GET("/upload-media/direct/:uploadID/part-url", upload.HandleDirectPartURL)
					ownerAdmin.POST("/upload-media/direct/:uploadID/complete", upload.HandleDirectComplete)
					ownerAdmin.POST("/upload-media/chunk/initiate", func(c *gin.Context) {
						upload.HandleChunkInitiate(c, "tenants/media")
					})
					ownerAdmin.POST("/upload-media/chunk/:uploadID/part", upload.HandleChunkPart)
					ownerAdmin.POST("/upload-media/chunk/:uploadID/complete", upload.HandleChunkComplete)
				}

				billingGroup := ownerArea.Group("/billing")
				{
					billingGroup.GET("/subscription", cfg.BillingHandler.GetSubscription)
					billingGroup.GET("/plans", cfg.BillingHandler.ListPlans)
					billingGroup.GET("/orders", cfg.BillingHandler.ListOrders)
					billingGroup.GET("/orders/:orderId/status", cfg.BillingHandler.OrderStatus)
					billingGroup.POST("/orders/:orderId/cancel", cfg.BillingHandler.CancelOrder)
					billingGroup.POST("/checkout", cfg.BillingHandler.Checkout)
					billingGroup.POST("/bookings/checkout", cfg.BillingHandler.BookingCheckout)
					// Shim kompat app mobile lama (langganan selalu via gateway).
					billingGroup.GET("/subscription-payment-options", cfg.BillingHandler.SubscriptionPaymentOptions)
				}

				settingsGroup := ownerArea.Group("/admin/settings")
				{
					settingsGroup.GET("/referrals/summary", cfg.TenantHandler.GetReferralSummary)
					settingsGroup.GET("/referrals", cfg.TenantHandler.ListReferrals)
					settingsGroup.GET("/referrals/withdrawals", cfg.TenantHandler.ListReferralWithdrawals)
					settingsGroup.POST("/referrals/withdrawals", cfg.TenantHandler.RequestReferralWithdrawal)
					settingsGroup.PUT("/referrals/payout", cfg.TenantHandler.UpdateReferralPayout)
					// Promo, kelola tim (roles/staff/activity), dan blast dipindah ke
					// grup delegasi (adminArea) dengan izin granular - lihat blok di atas.
					settingsGroup.GET("/customers/legacy", middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureCrmBasic, access.FeatureCustomerImport), cfg.CustomerHandler.ListLegacyContacts)
					settingsGroup.POST("/customers/import", middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureCustomerImport), cfg.CustomerHandler.ImportCustomers)
				}
			}

			resources := adminArea.Group("/resources-all")
			{
				resources.GET("", middleware.RequirePermission(tenant.PermissionResourcesRead), cfg.ResourceHandler.List)
				resources.GET("/:id", middleware.RequirePermission(tenant.PermissionResourcesRead), cfg.ResourceHandler.GetByID)
				resources.POST("", middleware.RequireActiveSubscription(cfg.DB), middleware.RequirePermission(tenant.PermissionResourcesCreate), cfg.ResourceHandler.Create)
				resources.PUT("/reorder", middleware.RequirePermission(tenant.PermissionResourcesUpdate), cfg.ResourceHandler.Reorder)
				resources.PUT("/:id", middleware.RequirePermission(tenant.PermissionResourcesUpdate), cfg.ResourceHandler.Update)
				resources.DELETE("/:id", middleware.RequirePermission(tenant.PermissionResourcesDelete), cfg.ResourceHandler.Delete)
				resources.GET("/:id/items", middleware.RequirePermission(tenant.PermissionResourcesRead), cfg.ResourceHandler.ListItems)
				resources.POST("/:id/items", middleware.RequireActiveSubscription(cfg.DB), middleware.RequirePermission(tenant.PermissionResourcesUpdate), cfg.ResourceHandler.AddItem)
				resources.PUT("/:id/items/reorder", middleware.RequirePermission(tenant.PermissionResourcesUpdate), cfg.ResourceHandler.ReorderItems)
				resources.PUT("/items/:id", middleware.RequirePermission(tenant.PermissionResourcesUpdate), cfg.ResourceHandler.UpdateItem)
				resources.DELETE("/items/:id", middleware.RequirePermission(tenant.PermissionResourcesDelete), cfg.ResourceHandler.DeleteItem)
				resources.POST("/upload-cover", middleware.RequirePermission(tenant.PermissionResourcesUpdate), func(c *gin.Context) {
					upload.HandleSingleUpload(c, "resources/covers")
				})
				resources.POST("/upload-cover/direct/initiate", middleware.RequirePermission(tenant.PermissionResourcesUpdate), func(c *gin.Context) {
					upload.HandleDirectInitiate(c, "resources/covers")
				})
				resources.GET("/upload-cover/direct/:uploadID/part-url", middleware.RequirePermission(tenant.PermissionResourcesUpdate), upload.HandleDirectPartURL)
				resources.POST("/upload-cover/direct/:uploadID/complete", middleware.RequirePermission(tenant.PermissionResourcesUpdate), upload.HandleDirectComplete)
				resources.POST("/upload-cover/chunk/initiate", middleware.RequirePermission(tenant.PermissionResourcesUpdate), func(c *gin.Context) {
					upload.HandleChunkInitiate(c, "resources/covers")
				})
				resources.POST("/upload-cover/chunk/:uploadID/part", middleware.RequirePermission(tenant.PermissionResourcesUpdate), upload.HandleChunkPart)
				resources.POST("/upload-cover/chunk/:uploadID/complete", middleware.RequirePermission(tenant.PermissionResourcesUpdate), upload.HandleChunkComplete)
				resources.POST("/upload-gallery", middleware.RequirePermission(tenant.PermissionResourcesUpdate), func(c *gin.Context) {
					upload.HandleBulkUpload(c, "resources/gallery")
				})
			}

			adminResources := adminArea.Group("/admin/resources")
			{
				adminResources.GET("/summary", middleware.RequirePermission(tenant.PermissionResourcesRead), cfg.ResourceHandler.ListSummary)
				adminResources.GET("/list", middleware.RequirePermission(tenant.PermissionResourcesRead), cfg.ResourceHandler.ListAdminCatalog)
				adminResources.GET("/pricing-catalog", middleware.RequirePermission(tenant.PermissionResourcesRead), cfg.ResourceHandler.ListPricingCatalog)
				adminResources.GET("/addons-catalog", middleware.RequirePermission(tenant.PermissionResourcesRead), cfg.ResourceHandler.ListAddonCatalog)
				adminResources.GET("/device-map", middleware.RequirePermission(tenant.PermissionDevicesRead), cfg.ResourceHandler.ListDeviceMap)
				adminResources.GET("/:id", middleware.RequirePermission(tenant.PermissionResourcesRead), cfg.ResourceHandler.GetByID)
			}

			devices := adminArea.Group("/devices", middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureSmartDevice))
			{
				devices.GET("/overview", middleware.RequirePermission(tenant.PermissionDevicesRead), cfg.SmartDeviceHandler.Overview)
				devices.GET("", middleware.RequirePermission(tenant.PermissionDevicesRead), cfg.SmartDeviceHandler.List)
				devices.POST("/claim", middleware.RequirePermission(tenant.PermissionDevicesClaim), cfg.SmartDeviceHandler.Claim)
				devices.GET("/:id", middleware.RequirePermission(tenant.PermissionDevicesRead), cfg.SmartDeviceHandler.GetDetail)
				devices.POST("/:id/assign", middleware.RequirePermission(tenant.PermissionDevicesAssign), cfg.SmartDeviceHandler.Assign)
				devices.POST("/:id/unassign", middleware.RequirePermission(tenant.PermissionDevicesAssign), cfg.SmartDeviceHandler.Unassign)
				devices.POST("/:id/enable", middleware.RequirePermission(tenant.PermissionDevicesControl), cfg.SmartDeviceHandler.Enable)
				devices.POST("/:id/disable", middleware.RequirePermission(tenant.PermissionDevicesControl), cfg.SmartDeviceHandler.Disable)
				devices.POST("/:id/test", middleware.RequirePermission(tenant.PermissionDevicesControl), cfg.SmartDeviceHandler.Test)
			}

			expenses := adminArea.Group("/expenses")
			{
				expenses.GET("", middleware.RequirePermission(tenant.PermissionExpensesRead), cfg.ExpenseHandler.List)
				expenses.GET("/summary", middleware.RequirePermission(tenant.PermissionExpensesRead), cfg.ExpenseHandler.Summary)
				expenses.GET("/:id", middleware.RequirePermission(tenant.PermissionExpensesRead), cfg.ExpenseHandler.GetByID)
				expenses.POST("", middleware.RequirePermission(tenant.PermissionExpensesCreate), cfg.ExpenseHandler.Create)
				expenses.PUT("/:id", middleware.RequirePermission(tenant.PermissionExpensesUpdate), cfg.ExpenseHandler.Update)
				expenses.DELETE("/:id", middleware.RequirePermission(tenant.PermissionExpensesDelete), cfg.ExpenseHandler.Delete)
				expenses.POST("/upload-receipt", middleware.RequirePermission(tenant.PermissionExpensesUpdate), func(c *gin.Context) {
					upload.HandleSingleUpload(c, "expenses/receipts")
				})
			}

			salesOrders := adminArea.Group("/sales-orders")
			{
				salesOrders.GET("", middleware.RequirePermission(tenant.PermissionPosRead), cfg.SalesHandler.List)
				salesOrders.GET("/open", middleware.RequirePermission(tenant.PermissionPosRead), cfg.SalesHandler.ListOpen)
				salesOrders.GET("/payment-methods", middleware.RequirePermission(tenant.PermissionPosRead), cfg.SalesHandler.ListPaymentMethods)
				// Pilihan promo di kasir (tanpa ketik kode): promo aktif + syarat terpenuhi.
				salesOrders.GET("/available-promos", middleware.RequirePermission(tenant.PermissionPosRead), cfg.PromoHandler.POSAvailable)
				salesOrders.GET("/:id", middleware.RequirePermission(tenant.PermissionPosRead), cfg.SalesHandler.GetByID)
				salesOrders.POST("/pricing-preview", middleware.RequirePermission(tenant.PermissionPosRead), cfg.SalesHandler.PreviewPricingForStaff)
				salesOrders.POST("/menu", middleware.RequireTransactionsAllowed(cfg.DB), middleware.RequirePermission(tenant.PermissionPosOrderAdd), cfg.SalesHandler.CreateMenuOrder)
				salesOrders.POST("/:id/items", middleware.RequirePermission(tenant.PermissionPosOrderAdd), cfg.SalesHandler.AddItem)
				salesOrders.PUT("/:id/items/:item_id", middleware.RequirePermission(tenant.PermissionOrdersEdit), cfg.CashHandler.RequireManagerPin(cash.ManagerActionOrderCancel, cfg.SalesHandler.ItemEditNeedsManagerPin), cfg.SalesHandler.UpdateItem)
				salesOrders.DELETE("/:id/items/:item_id", middleware.RequirePermission(tenant.PermissionOrdersEdit), cfg.CashHandler.RequireManagerPin(cash.ManagerActionOrderCancel, cfg.SalesHandler.ItemEditNeedsManagerPin), cfg.SalesHandler.DeleteItem)
				salesOrders.POST("/:id/checkout", middleware.RequirePermission(tenant.PermissionPosCheckout), cfg.SalesHandler.Checkout)
				salesOrders.POST("/:id/payment-checkout", middleware.RequirePermission(tenant.PermissionPosCheckout), cfg.SalesHandler.CheckoutPayment)
				salesOrders.POST("/:id/manual-payment", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.SalesHandler.SubmitManualPayment)
				if mh := cfg.MidtransHandler; mh != nil {
					salesOrders.POST("/:id/qris-claim", middleware.RequirePermission(tenant.PermissionPosCheckout), mh.ClaimQris)
				}
				salesOrders.POST("/payment-attempts/:attempt_id/verify", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.CashHandler.RequireManagerPin(cash.ManagerActionPayVerify, nil), cfg.SalesHandler.VerifyManualPayment)
				salesOrders.POST("/payment-attempts/:attempt_id/reject", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.SalesHandler.RejectManualPayment)
				// Apply promo di kasir = paritas dgn promo Create (butuh langganan aktif).
				// Lepas promo selalu boleh (undo tak di-gate) agar tak mengunci koreksi.
				salesOrders.POST("/:id/apply-promo", middleware.RequireActiveSubscription(cfg.DB), middleware.RequirePermission(tenant.PermissionPosCheckout), cfg.SalesHandler.ApplyPromo)
				salesOrders.DELETE("/:id/promo", middleware.RequirePermission(tenant.PermissionPosCheckout), cfg.SalesHandler.RemovePromo)
				// Tebus hadiah stempel jadi diskon = gate fitur loyalti (sama dgn program
				// loyalti unified, bukan flag reward legacy); lepas selalu boleh.
				salesOrders.POST("/:id/apply-reward", middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureMembershipEnabled), middleware.RequirePermission(tenant.PermissionPosCheckout), cfg.SalesHandler.ApplyReward)
				salesOrders.DELETE("/:id/reward", middleware.RequirePermission(tenant.PermissionPosCheckout), cfg.SalesHandler.RemoveReward)
				// Tukar poin loyalti jadi diskon (Fase 1b) = gate fitur loyalti.
				salesOrders.POST("/:id/apply-points", middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureMembershipEnabled), middleware.RequirePermission(tenant.PermissionPosCheckout), cfg.SalesHandler.ApplyPoints)
				salesOrders.DELETE("/:id/points", middleware.RequirePermission(tenant.PermissionPosCheckout), cfg.SalesHandler.RemovePoints)
				salesOrders.POST("/:id/settle-cash", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.SalesHandler.SettleCash)
				salesOrders.POST("/:id/close", middleware.RequirePermission(tenant.PermissionPosCheckout), cfg.SalesHandler.Close)
				salesOrders.POST("/:id/refund", middleware.RequirePermission(tenant.PermissionOrdersCancel), cfg.CashHandler.RequireManagerPin(cash.ManagerActionOrderRefund, nil), cfg.SalesHandler.Refund)
				salesOrders.POST("/:id/cancel", middleware.RequirePermission(tenant.PermissionOrdersCancel), cfg.CashHandler.RequireManagerPin(cash.ManagerActionOrderCancel, cfg.SalesHandler.CancelNeedsManagerPin), cfg.SalesHandler.Cancel)
				// Hapus (soft-delete) order dari laporan/daftar - owner-only default.
				salesOrders.DELETE("/:id", middleware.RequirePermission(tenant.PermissionOrdersDelete), cfg.CashHandler.RequireManagerPin(cash.ManagerActionOrderDelete, nil), cfg.SalesHandler.SoftDelete)
				// Progres penyiapan self-order (Diterima/Disiapkan/Siap) - dapur/kasir.
				salesOrders.POST("/:id/fulfillment", middleware.RequirePermission(tenant.PermissionPosOrderAdd), cfg.SalesHandler.SetFulfillment)
			}

			pos := adminArea.Group("/pos")
			{
				pos.GET("/action-feed", middleware.RequirePermission(tenant.PermissionPosRead), cfg.SalesHandler.ActionFeed)
			}

			// Integrasi Google Calendar (sinkron booking → kalender owner).
			if cfg.GCalHandler != nil {
				gcal := adminArea.Group("/admin/integrations/google-calendar")
				gcal.GET("", middleware.RequirePermission(tenant.PermissionBookingsRead), cfg.GCalHandler.Status)
				gcal.POST("/connect", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.GCalHandler.Connect)
				gcal.POST("/disconnect", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.GCalHandler.Disconnect)
				gcal.POST("/sync", middleware.RequirePermission(tenant.PermissionBookingsRead), cfg.GCalHandler.SyncNow)
			}

			// Nomor WhatsApp pengirim per tenant (notif booking dari nomor bisnis).
			if cfg.WASenderHandler != nil {
				ws := adminArea.Group("/admin/wa-sender")
				ws.GET("", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.WASenderHandler.Status)
				ws.GET("/templates", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.WASenderHandler.Templates)
				ws.PUT("/enabled", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.WASenderHandler.SetEnabled)
				ws.POST("/test", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.WASenderHandler.Test)
				ws.POST("/disconnect", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.WASenderHandler.Disconnect)
				ws.POST("/waba", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.WASenderHandler.ConnectWABA)
				ws.POST("/waba/ticket", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.WASenderHandler.SignupTicket)
				ws.PUT("/customer-notif", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.WASenderHandler.SetCustomerNotif)
			}

			// PIN Manajer - PIN global per tenant utk aksi krusial (hash = PIN laci).
			managerPin := adminArea.Group("/admin/manager-pin")
			{
				managerPin.GET("", middleware.RequirePermission(tenant.PermissionPosRead), cfg.CashHandler.GetManagerPin)
				managerPin.PUT("", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.CashHandler.SetDrawerPin)
				managerPin.POST("/verify", middleware.RequirePermission(tenant.PermissionPosRead), cfg.CashHandler.VerifyDrawerPin)
				managerPin.POST("/forgot", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.CashHandler.ForgotDrawerPin)
				managerPin.PUT("/actions", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.CashHandler.SetManagerPinActions)
			}

			// Cash drawer & sesi kas (opt-in; setelan MATI by default).
			cashGroup := adminArea.Group("/admin/cash")
			{
				cashGroup.GET("/settings", middleware.RequirePermission(tenant.PermissionPosRead), cfg.CashHandler.GetSettings)
				cashGroup.PUT("/settings", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.CashHandler.UpdateSettings)
				cashGroup.PUT("/drawer/pin", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.CashHandler.SetDrawerPin)
				cashGroup.POST("/drawer/pin/verify", middleware.RequirePermission(tenant.PermissionPosRead), cfg.CashHandler.VerifyDrawerPin)
				cashGroup.POST("/drawer/pin/forgot", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.CashHandler.ForgotDrawerPin)
				cashGroup.GET("/session/current", middleware.RequirePermission(tenant.PermissionPosRead), cfg.CashHandler.CurrentSession)
				cashGroup.GET("/session/open-bills", middleware.RequirePermission(tenant.PermissionPosRead), cfg.CashHandler.OpenBills)
				cashGroup.POST("/session/open", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.CashHandler.OpenSession)
				cashGroup.POST("/session/close", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.CashHandler.CloseSession)
				// Koreksi hitung fisik shift yang sudah ditutup (owner salah ketik saat closing).
				cashGroup.POST("/session/:id/adjust-count", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.CashHandler.RequireManagerPin(cash.ManagerActionShiftAdjust, nil), cfg.CashHandler.AdjustCount)
				cashGroup.GET("/session/:id/report", middleware.RequirePermission(tenant.PermissionPosRead), cfg.CashHandler.SessionReport)
				cashGroup.GET("/sessions", middleware.RequirePermission(tenant.PermissionPosRead), cfg.CashHandler.ListSessions)
				// Laporan harian mandiri (tutup buku per hari, tak butuh sesi kas aktif).
				cashGroup.GET("/daily-report", middleware.RequirePermission(tenant.PermissionPosRead), cfg.CashHandler.DailyReport)
				cashGroup.POST("/movement", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.CashHandler.RequireManagerPin(cash.ManagerActionCashOut, cash.MovementNeedsManagerPin), cfg.CashHandler.RecordMovement)
			}

			// Membership / kartu stempel (Loyalty Fase 2). Di-gate fitur plan Pro+
			// (FeatureMembershipEnabled). Program settings & daftar member.
			if cfg.MembershipHandler != nil {
				mem := adminArea.Group("/admin")
				mem.Use(middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureMembershipEnabled))
				{
					mem.GET("/membership/program", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.MembershipHandler.GetProgram)
					mem.PUT("/membership/program", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.MembershipHandler.UpsertProgram)
					mem.GET("/membership/members", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.MembershipHandler.ListMembers)
					mem.GET("/membership/members/:id", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.MembershipHandler.MemberDetail)
					mem.GET("/membership/customer/:customerId", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.MembershipHandler.CustomerSummary)
				}
			}

			// Program Loyalti terpadu (greenfield, menggantikan kartu stempel).
			// Di-gate fitur plan Pro+ (FeatureMembershipEnabled).
			if cfg.LoyaltyHandler != nil {
				loy := adminArea.Group("/admin/loyalty")
				loy.Use(middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureMembershipEnabled))
				{
					loy.GET("/dashboard", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.LoyaltyHandler.Dashboard)
					loy.GET("/program", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.LoyaltyHandler.GetProgram)
					loy.PUT("/program", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.LoyaltyHandler.UpsertProgram)
					loy.GET("/card", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.LoyaltyHandler.LookupCard)
					loy.GET("/cards", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.LoyaltyHandler.ListCards)
					loy.GET("/cards/:id/ledger", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.LoyaltyHandler.CardLedger)
					loy.GET("/customer", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.LoyaltyHandler.CustomerCard)
					loy.GET("/customer/history", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.LoyaltyHandler.CustomerHistory)
					loy.POST("/cards/set", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.CashHandler.RequireManagerPin(cash.ManagerActionMemberManage, nil), cfg.LoyaltyHandler.SetStamps)
					loy.POST("/scan", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.LoyaltyHandler.Scan)
					loy.GET("/points", middleware.RequirePermission(tenant.PermissionCustomersRead), cfg.LoyaltyHandler.PointsBalance)
				}
			}

			// Inventory & stock opname (Fase 1). Modul opt-in per tenant;
			// endpoint mengembalikan 409 bila modul mati (dicek di service).
			if cfg.InventoryHandler != nil {
				invGroup := adminArea.Group("/admin/inventory")
				{
					// Setelan (opt-in) tersedia di SEMUA plan - mirip cash drawer.
					// Toggle boleh dinyalakan; efek operasional baru berlaku di plan
					// yang mendukung (gate di rute operasional + hook checkout).
					invGroup.GET("/settings", middleware.RequirePermission(tenant.PermissionInventoryRead), cfg.InventoryHandler.GetSettings)
					invGroup.PUT("/settings", middleware.RequirePermission(tenant.PermissionSettingsContent), cfg.InventoryHandler.UpdateSettings)

					// Operasional: di-gate fitur plan (Pro+). Plan bawah → 403 saat
					// dipakai (paywall di klien), meski toggle setelan menyala.
					op := invGroup.Group("")
					op.Use(middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureInventory))
					{
						op.GET("/items", middleware.RequirePermission(tenant.PermissionInventoryRead), cfg.InventoryHandler.ListItems)
						op.POST("/movements", middleware.RequirePermission(tenant.PermissionInventoryAdjust), cfg.InventoryHandler.Adjust)
						op.GET("/items/:id/movements", middleware.RequirePermission(tenant.PermissionInventoryRead), cfg.InventoryHandler.ItemMovements)
						op.PUT("/items/:id/track", middleware.RequirePermission(tenant.PermissionInventoryAdjust), cfg.InventoryHandler.SetTracking)
						op.GET("/opname/current", middleware.RequirePermission(tenant.PermissionInventoryRead), cfg.InventoryHandler.CurrentOpname)
						op.GET("/opname/history", middleware.RequirePermission(tenant.PermissionInventoryRead), cfg.InventoryHandler.OpnameHistory)
						op.POST("/opname/open", middleware.RequirePermission(tenant.PermissionInventoryOpname), cfg.InventoryHandler.OpenOpname)
						op.PUT("/opname/line", middleware.RequirePermission(tenant.PermissionInventoryOpname), cfg.InventoryHandler.UpsertOpnameLine)
						op.POST("/opname/close", middleware.RequirePermission(tenant.PermissionInventoryOpname), cfg.InventoryHandler.CloseOpname)
						op.POST("/opname/cancel", middleware.RequirePermission(tenant.PermissionInventoryOpname), cfg.InventoryHandler.CancelOpname)

						// Resep / bahan baku (BOM, Fase 2).
						op.GET("/items/:id/recipe", middleware.RequirePermission(tenant.PermissionInventoryRead), cfg.InventoryHandler.GetRecipe)
						op.PUT("/items/:id/recipe", middleware.RequirePermission(tenant.PermissionInventoryAdjust), cfg.InventoryHandler.UpsertRecipe)
						op.DELETE("/items/:id/recipe", middleware.RequirePermission(tenant.PermissionInventoryAdjust), cfg.InventoryHandler.DeleteRecipe)
						op.GET("/recipe-menus", middleware.RequirePermission(tenant.PermissionInventoryRead), cfg.InventoryHandler.ListRecipeMenus)
						op.GET("/ingredients", middleware.RequirePermission(tenant.PermissionInventoryRead), cfg.InventoryHandler.ListIngredients)
						op.POST("/ingredients", middleware.RequirePermission(tenant.PermissionInventoryAdjust), cfg.InventoryHandler.CreateIngredient)
						op.PUT("/ingredients/:id", middleware.RequirePermission(tenant.PermissionInventoryAdjust), cfg.InventoryHandler.UpdateIngredient)
						op.DELETE("/ingredients/:id", middleware.RequirePermission(tenant.PermissionInventoryAdjust), cfg.InventoryHandler.DeleteIngredient)
					}
				}
			}

			reports := adminArea.Group("/reports")
			// Grup = laporan penjualan per kanal (reports.cashier / reports.booking;
			// kanal dikunci di billing.lockedReportSource). reports.finance (dan
			// alias lama reports.read) mengembang ke keduanya. Laporan keuangan &
			// operasional dikunci lagi ke reports.finance per route (fullReports).
			reports.Use(middleware.RequirePermission(tenant.PermissionReportsCashier, tenant.PermissionReportsBooking))
			fullReports := middleware.RequirePermission(tenant.PermissionReportsFinance)
			{
				reports.GET("/revenue", cfg.BillingHandler.ListTenantRevenueReport)
				reports.GET("/expenses", fullReports, cfg.BillingHandler.ListTenantExpenseReport)
				reports.GET("/transactions", cfg.BillingHandler.ListTenantTransactionReport)
				reports.GET("/cash-in", cfg.BillingHandler.ListTenantCashInReport)
				reports.GET("/monthly-recap", fullReports, cfg.BillingHandler.GetMonthlyRecap)
				reports.GET("/customers", fullReports, cfg.BillingHandler.ListTenantCustomerReport)
				reports.GET("/ledger", fullReports, cfg.BillingHandler.ListTenantLedgerEntries)
				reports.GET("/midtrans-notifications", fullReports, cfg.BillingHandler.ListTenantMidtransNotifications)
				reports.GET("/timeseries", cfg.BillingHandler.GetTenantRevenueTimeseries)
				reports.GET("/payment-breakdown", cfg.BillingHandler.GetTenantPaymentBreakdown)
				reports.GET("/product-mix", cfg.BillingHandler.GetTenantProductMix)
				// Pemakaian promo per kode (total potongan, jumlah transaksi) - rekonsiliasi diskon.
				reports.GET("/promo-usage", cfg.BillingHandler.GetTenantPromoUsage)
				// Pilihan filter dinamis (kasir & metode yang dipakai) untuk daftar transaksi.
				reports.GET("/transaction-filters", cfg.BillingHandler.GetTenantTransactionFilters)
				// Laba-Rugi: omzet − diskon − HPP (ledger stok) − biaya − susut + tren 6 bulan.
				reports.GET("/profit-loss", fullReports, cfg.BillingHandler.GetTenantProfitLoss)
				// Piutang per pelanggan (+ nomor WA untuk tagih).
				reports.GET("/receivables-customers", fullReports, cfg.BillingHandler.GetTenantReceivablesByCustomer)
				// Drill-down: nota belum lunas satu pelanggan (?customer_id=).
				reports.GET("/receivables-customer", fullReports, cfg.BillingHandler.GetTenantReceivablesForCustomer)
				// Ringkasan alasan batal & pelanggan no-show.
				reports.GET("/cancellation-insight", fullReports, cfg.BillingHandler.GetTenantCancellationInsight)
				// Layanan/resource terlaris (sisi booking) - padanan product-mix.
				reports.GET("/resource-mix", cfg.BillingHandler.GetTenantResourceMix)
				// Gabungan ketiganya (1 round-trip) untuk section Penjualan mobile.
				reports.GET("/sales-insight", cfg.BillingHandler.GetTenantSalesInsight)
				// Breakdown dimensi (kanal/kasir/jam) untuk drill-down Penjualan.
				reports.GET("/sales-breakdown", cfg.BillingHandler.GetTenantSalesBreakdown)
				// Umur piutang (aging) seluruh tenant untuk laporan Piutang.
				reports.GET("/aging", fullReports, cfg.BillingHandler.GetTenantAgingSummary)
				// Nota batal / no-show / perlu-refund (laporan Pembatalan, Fase 3).
				reports.GET("/cancellations", fullReports, cfg.BillingHandler.GetTenantCancellationReport)
				// Okupansi resource (booking) & meja (POS dine-in) - laporan Okupansi.
				reports.GET("/utilization", fullReports, cfg.BillingHandler.GetTenantUtilization)
				// Laporan Booking: ringkasan/funnel, okupansi % (vs jam buka), heatmap jam main.
				reports.GET("/booking-insight", fullReports, cfg.BillingHandler.GetTenantBookingInsight)
				// Transaksi dihapus (soft-delete) - audit owner: siapa/kapan/alasan.
				// Gate ke izin hapus (bukan sekadar reports.read) agar hanya yang
				// dipercaya menghapus bisa meninjau jejaknya.
				reports.GET("/deleted", fullReports, middleware.RequirePermission(tenant.PermissionBookingsDelete, tenant.PermissionOrdersDelete), cfg.BillingHandler.GetTenantDeletedTransactions)
				reports.GET("/deleted-by-staff", fullReports, middleware.RequirePermission(tenant.PermissionBookingsDelete, tenant.PermissionOrdersDelete), cfg.BillingHandler.GetTenantDeletedByStaff)
			}

			// Inbox notifikasi tenant (admin/staff) - feed bersama per-tenant.
			if cfg.NotificationHandler != nil {
				adminNotif := adminArea.Group("/notifications")
				{
					adminNotif.GET("", cfg.NotificationHandler.TenantList)
					adminNotif.GET("/unread-count", cfg.NotificationHandler.TenantUnreadCount)
					adminNotif.POST("/read-all", cfg.NotificationHandler.TenantMarkAllRead)
					adminNotif.POST("/read", cfg.NotificationHandler.TenantMarkRead)
				}
			}

			bookings := adminArea.Group("/bookings")
			{
				bookings.GET("", middleware.RequirePermission(tenant.PermissionBookingsRead), cfg.ReservationHandler.ListAll)
				// Ringkasan analitik booking (beranda + halaman analitik): analytics.read,
				// atau dashboard.read bila staf tak terkunci ke kanal kasir saja.
				bookings.GET("/analytics-summary", middleware.RequireBookingInsight(), cfg.ReservationHandler.GetAnalyticsSummary)
				// Analitik lanjutan = benefit Pro (fitur advanced_analytics): jam
				// sibuk, hari sibuk, retensi. Di-gate plan + izin.
				bookings.GET("/analytics-advanced", middleware.RequirePermission(tenant.PermissionAnalyticsRead), middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureAdvancedAnalytics), cfg.ReservationHandler.GetAdvancedAnalytics)
				bookings.GET("/:id", middleware.RequirePermission(tenant.PermissionBookingsRead), cfg.ReservationHandler.GetDetail)
				bookings.GET("/:id/payment-attempts", middleware.RequirePermission(tenant.PermissionBookingsRead), cfg.BillingHandler.ListBookingPaymentAttempts)
				bookings.DELETE("/:id", middleware.RequirePermission(tenant.PermissionBookingsDelete), cfg.CashHandler.RequireManagerPin(cash.ManagerActionOrderDelete, nil), cfg.ReservationHandler.Delete)
				bookings.PUT("/:id/status", middleware.RequireBookingStatusPermission(), cfg.ReservationHandler.UpdateStatus)
				bookings.PUT("/:id/reschedule", middleware.RequirePermission(tenant.PermissionBookingsUpdate), cfg.ReservationHandler.Reschedule)
				bookings.PUT("/:id/note", middleware.RequirePermission(tenant.PermissionBookingsUpdate), cfg.ReservationHandler.UpdateNote)
				bookings.PUT("/:id/form-answers", middleware.RequirePermission(tenant.PermissionBookingsUpdate), cfg.ReservationHandler.UpdateFormAnswers)
				bookings.POST("/:id/record-deposit", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.ReservationHandler.RecordDeposit)
				bookings.POST("/:id/override-deposit", middleware.RequirePermission(tenant.PermissionSessionsStart), cfg.ReservationHandler.OverrideDeposit)
				bookings.POST("/:id/settle-cash", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.ReservationHandler.SettleCash)
				bookings.POST("/:id/refunded", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.ReservationHandler.MarkRefunded)
				bookings.POST("/:id/manual-payment", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.BillingHandler.SubmitManualBookingPayment)
				if mh := cfg.MidtransHandler; mh != nil {
					bookings.POST("/:id/qris-claim", middleware.RequirePermission(tenant.PermissionPosCashSettle), mh.ClaimBookingQris)
				}
				bookings.POST("/:id/upload-proof", middleware.RequirePermission(tenant.PermissionPosCashSettle), func(c *gin.Context) {
					upload.HandleSingleUpload(c, "payments/proofs")
				})
				bookings.POST("/payment-attempts/:attempt_id/verify", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.CashHandler.RequireManagerPin(cash.ManagerActionPayVerify, nil), cfg.BillingHandler.VerifyManualBookingPayment)
				bookings.POST("/payment-attempts/:attempt_id/reject", middleware.RequirePermission(tenant.PermissionPosCashSettle), cfg.BillingHandler.RejectManualBookingPayment)
				bookings.POST("/:id/receipt/send", middleware.RequirePermission(tenant.PermissionReceiptsSend), cfg.ReservationHandler.SendReceiptWhatsApp)
				bookings.POST("/manual", middleware.RequireTransactionsAllowed(cfg.DB), middleware.RequirePermission(tenant.PermissionBookingsCreate), cfg.ReservationHandler.Create)
				bookings.GET("/pos/active", middleware.RequirePermission(tenant.PermissionPosRead), cfg.ReservationHandler.GetActiveSessions)
				bookings.POST("/pos/order/:id", middleware.RequirePermission(tenant.PermissionPosOrderAdd), cfg.ReservationHandler.AddOrder)
				bookings.POST("/:id/extend", middleware.RequirePermission(tenant.PermissionSessionsExtend), cfg.ReservationHandler.ExtendSession)
				bookings.POST("/:id/addons", middleware.RequirePermission(tenant.PermissionPosOrderAdd), cfg.ReservationHandler.AddAddonItem)
				bookings.POST("/:id/loyalty-reward", middleware.RequirePermission(tenant.PermissionPosOrderAdd), cfg.ReservationHandler.AttachLoyaltyReward)
				bookings.DELETE("/:id/loyalty-reward", middleware.RequirePermission(tenant.PermissionPosOrderAdd), cfg.ReservationHandler.DetachLoyaltyReward)
				bookings.POST("/:id/items", middleware.RequirePermission(tenant.PermissionPosOrderAdd), cfg.ReservationHandler.AddBookingItem)
				bookings.PUT("/:id/package-swap/:item_id", middleware.RequirePermission(tenant.PermissionPosOrderAdd), cfg.CashHandler.RequireManagerPin(cash.ManagerActionOrderDelete, nil), cfg.ReservationHandler.SwapBookingPackage)
				bookings.DELETE("/:id/items/:kind/:item_id", middleware.RequirePermission(tenant.PermissionPosOrderAdd), cfg.CashHandler.RequireManagerPin(cash.ManagerActionOrderDelete, nil), cfg.ReservationHandler.ReduceBookingItem)
			}

			fnbGroup := adminArea.Group("/fnb")
			{
				fnbGroup.GET("", middleware.RequirePermission(tenant.PermissionFnbRead), cfg.FnbHandler.GetMenu)
				fnbGroup.POST("", middleware.RequireActiveSubscription(cfg.DB), middleware.RequirePermission(tenant.PermissionFnbCreate), cfg.FnbHandler.CreateItem)
				fnbGroup.GET("/orders", middleware.RequirePermission(tenant.PermissionFnbRead), cfg.FnbHandler.ListOrders)
				fnbGroup.POST("/orders", middleware.RequirePermission(tenant.PermissionPosOrderAdd), cfg.FnbHandler.CreateOrder)
				fnbGroup.GET("/orders/summary", middleware.RequirePermission(tenant.PermissionFnbRead), cfg.FnbHandler.OrderSummary)
				// Opsi bersama menu (Wadah, gula, extra…) - varian hibrida Fase 1.
				fnbGroup.GET("/option-groups", middleware.RequirePermission(tenant.PermissionFnbRead), cfg.FnbHandler.ListOptionGroups)
				fnbGroup.POST("/option-groups", middleware.RequirePermission(tenant.PermissionFnbUpdate), cfg.FnbHandler.CreateOptionGroup)
				fnbGroup.PUT("/option-groups/:gid", middleware.RequirePermission(tenant.PermissionFnbUpdate), cfg.FnbHandler.UpdateOptionGroup)
				fnbGroup.DELETE("/option-groups/:gid", middleware.RequirePermission(tenant.PermissionFnbUpdate), cfg.FnbHandler.DeleteOptionGroup)
				fnbGroup.PUT("/:id/options", middleware.RequirePermission(tenant.PermissionFnbUpdate), cfg.FnbHandler.SetItemOptionGroups)
				fnbGroup.PUT("/:id/variants", middleware.RequirePermission(tenant.PermissionFnbUpdate), cfg.FnbHandler.SaveVariants)
				fnbGroup.PUT("/:id", middleware.RequirePermission(tenant.PermissionFnbUpdate), cfg.FnbHandler.UpdateItem)
				fnbGroup.DELETE("/:id", middleware.RequirePermission(tenant.PermissionFnbDelete), cfg.FnbHandler.DeleteItem)
				fnbGroup.POST("/upload", middleware.RequirePermission(tenant.PermissionFnbUpdate), func(c *gin.Context) {
					upload.HandleSingleUpload(c, "fnb")
				})
			}

			// Meja untuk "Pesan di Meja" (self-order dine-in): kelola meja + QR token.
			tablesGroup := adminArea.Group("/tables")
			{
				tablesGroup.GET("", middleware.RequirePermission(tenant.PermissionFnbRead), cfg.TablesHandler.List)
				tablesGroup.POST("", middleware.RequireActiveSubscription(cfg.DB), middleware.RequirePermission(tenant.PermissionFnbCreate), cfg.TablesHandler.Create)
				tablesGroup.PUT("/:id", middleware.RequirePermission(tenant.PermissionFnbUpdate), cfg.TablesHandler.Update)
				tablesGroup.POST("/:id/rotate", middleware.RequirePermission(tenant.PermissionFnbUpdate), cfg.TablesHandler.RotateToken)
				tablesGroup.DELETE("/:id", middleware.RequirePermission(tenant.PermissionFnbDelete), cfg.TablesHandler.Delete)
			}

			// CRM segmentasi RFM (Loyalty Fase 3) - insight retensi, gate Pro+.
			crm := adminArea.Group("/admin/crm")
			crm.Use(middleware.RequirePermission(tenant.PermissionCustomersRead))
			crm.Use(middleware.RequireAnyTenantFeature(cfg.DB, access.FeatureAdvancedAnalytics))
			{
				crm.GET("/segments", cfg.CustomerHandler.CrmSegments)
			}

			customers := adminArea.Group("/customers")
			customers.Use(middleware.RequirePermission(tenant.PermissionCustomersRead))
			{
				customers.GET("/count", cfg.CustomerHandler.Count)
				customers.GET("", cfg.CustomerHandler.List)
				customers.GET("/search", cfg.CustomerHandler.SearchByPhone)
				customers.GET("/:id/history", cfg.CustomerHandler.GetHistory)
				customers.GET("/:id/points", cfg.CustomerHandler.GetPoints)
				customers.GET("/:id", cfg.CustomerHandler.GetByID)
				// Tambah/edit customer manual (CRM) - izin tulis granular.
				customers.POST("", middleware.RequirePermission(tenant.PermissionCustomersCreate), cfg.CustomerHandler.CreateByTenant)
				customers.PUT("/:id", middleware.RequirePermission(tenant.PermissionCustomersUpdate), cfg.CustomerHandler.UpdateByTenant)
			}
		}
	}
}
