package main

import (
	"context"
	"github.com/helwiza/backend/internal/bookinajapay"
	"log"

	"github.com/google/uuid"
	stdhttp "net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jmoiron/sqlx"

	"github.com/helwiza/backend/internal/account"
	"github.com/helwiza/backend/internal/activation"
	"github.com/helwiza/backend/internal/auth"
	"github.com/helwiza/backend/internal/billing"
	"github.com/helwiza/backend/internal/cash"
	"github.com/helwiza/backend/internal/customer"
	"github.com/helwiza/backend/internal/demoreset"
	"github.com/helwiza/backend/internal/expense"
	"github.com/helwiza/backend/internal/favorite"
	"github.com/helwiza/backend/internal/fnb"
	"github.com/helwiza/backend/internal/gcalendar"
	"github.com/helwiza/backend/internal/inventory"
	"github.com/helwiza/backend/internal/leads"
	"github.com/helwiza/backend/internal/loyalty"
	"github.com/helwiza/backend/internal/membership"
	"github.com/helwiza/backend/internal/notification"
	"github.com/helwiza/backend/internal/opsnotify"
	"github.com/helwiza/backend/internal/paymentgateway"
	"github.com/helwiza/backend/internal/platform/database"
	"github.com/helwiza/backend/internal/platform/http"
	"github.com/helwiza/backend/internal/platform/http/routecfg"
	"github.com/helwiza/backend/internal/platform/mailer"
	midtranssvc "github.com/helwiza/backend/internal/platform/midtrans"
	platformmqtt "github.com/helwiza/backend/internal/platform/mqtt"
	platformrealtime "github.com/helwiza/backend/internal/platform/realtime"
	"github.com/helwiza/backend/internal/platform/whatsapp"
	"github.com/helwiza/backend/internal/platformadmin"
	"github.com/helwiza/backend/internal/promo"
	"github.com/helwiza/backend/internal/push"
	"github.com/helwiza/backend/internal/referral"
	"github.com/helwiza/backend/internal/reservation"
	"github.com/helwiza/backend/internal/resource"
	"github.com/helwiza/backend/internal/review"
	"github.com/helwiza/backend/internal/sales"
	"github.com/helwiza/backend/internal/servermon"
	"github.com/helwiza/backend/internal/siteanalytics"
	"github.com/helwiza/backend/internal/smartdevice"
	"github.com/helwiza/backend/internal/tables"
	"github.com/helwiza/backend/internal/tenant"
	"github.com/helwiza/backend/internal/wasender"
	"github.com/joho/godotenv"
)

func main() {
	if err := godotenv.Load(); err != nil {
		log.Println("info: .env file not found, using system environment variables")
	}

	mqttConfig, mqttErr := platformmqtt.LoadConfig()
	if mqttErr != nil {
		log.Fatalf("mqtt config error: %v", mqttErr)
	}
	if mqttConfig.Enabled() {
		if _, tlsErr := mqttConfig.TLSConfig(); tlsErr != nil {
			log.Fatalf("mqtt tls config error: %v", tlsErr)
		}
		log.Printf("mqtt config loaded: broker=%s tls=%t ws=%s", mqttConfig.BrokerAddress(), mqttConfig.UseTLS, mqttConfig.WebSocketAddress())
	}

	var mqttClient *platformmqtt.Client
	if mqttConfig.Enabled() {
		mqttClient, mqttErr = platformmqtt.NewClient(mqttConfig)
		if mqttErr != nil {
			log.Fatalf("mqtt client init error: %v", mqttErr)
		}
		if mqttConfig.ConnectOnBoot {
			connectCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()

			if connectErr := mqttClient.Connect(connectCtx); connectErr != nil {
				log.Fatalf("mqtt connect error: %v", connectErr)
			}
			defer mqttClient.Disconnect(250)
		} else {
			log.Printf("mqtt connect on boot disabled: client_id=%s broker=%s", mqttConfig.ClientID, mqttConfig.BrokerAddress())
		}
	}

	dbHost := os.Getenv("DB_HOST")
	dbPort := os.Getenv("DB_PORT")

	var db *sqlx.DB
	var err error
	for i := 0; i < 5; i++ {
		db, err = database.NewPostgres(
			dbHost,
			dbPort,
			os.Getenv("DB_USER"),
			os.Getenv("DB_PASSWORD"),
			os.Getenv("DB_NAME"),
		)
		if err == nil {
			break
		}
		log.Printf("database not ready at %s:%s, retrying in 2s (%d/5)", dbHost, dbPort, i+1)
		time.Sleep(2 * time.Second)
	}
	if err != nil {
		log.Fatalf("database connection error: %v", err)
	}
	defer db.Close()

	rdb, err := database.NewRedisClient()
	if err != nil {
		log.Fatalf("redis connection error: %v", err)
	}
	defer rdb.Close()

	if err := database.EnsureCoreSchema(db.DB); err != nil {
		log.Fatalf("migration failed: %v", err)
	}

	tenantRepo := tenant.NewRepository(db, rdb)
	accountRepo := account.NewRepository(db, rdb)
	customerRepo := customer.NewRepository(db, rdb)
	expenseRepo := expense.NewRepository(db)
	cashRepo := cash.NewRepository(db)
	inventoryRepo := inventory.NewRepository(db, rdb)
	resourceRepo := resource.NewRepository(db, rdb)
	salesRepo := sales.NewRepository(db)
	salesRepo.SetStockHook(inventoryRepo)  // potong/kembali stok saat lunas/hapus
	salesRepo.SetLoyaltyHook(customerRepo) // accrue/reverse CRM stats pelanggan (Fase 1 loyalty)
	membershipRepo := membership.NewRepository(db)
	// Program Loyalti terpadu (greenfield) menggantikan kartu stempel lama sebagai
	// penerima hook earn booking/sale. No-op bila tenant belum punya loyalty_program
	// aktif, jadi aman dipasang walau tenant lama belum dikonfigurasi.
	loyaltyRepo := loyalty.NewRepository(db)
	salesRepo.SetMembershipHook(loyaltyRepo)   // accrue/reverse kartu loyalti saat lunas/batal
	salesRepo.SetPointsRedeemHook(loyaltyRepo) // tukar poin → diskon di kasir (Fase 1b)
	tablesRepo := tables.NewRepository(db)
	reservationRepo := reservation.NewRepository(db, rdb)
	reservationRepo.SetStockHook(inventoryRepo)      // potong/kembali stok F&B booking
	reservationRepo.SetMembershipHook(loyaltyRepo)   // accrue/reverse kartu loyalti dari booking
	reservationRepo.SetPointsRedeemHook(loyaltyRepo) // tukar poin → diskon booking (Fase 1b)
	fnbRepo := fnb.NewRepository(db, rdb)
	promoRepo := promo.NewRepository(db)
	billingRepo := billing.NewRepository(db, rdb)
	opsnotify.Init(db)  // notif grup WA tim (setelan di panel platform)
	servermon.Start(db) // pantau RAM/CPU/disk VPS tiap 5 menit → panel platform + grup ops
	platformRepo := platformadmin.NewRepository(db, rdb)
	midtransRepo := midtranssvc.NewRepository(db, rdb)
	smartDeviceRepo := smartdevice.NewRepository(db)
	resendMailer := mailer.NewResendFromEnv()

	authSvc := auth.NewService()
	// Refresh token: menerbitkan & merotasi sesi durable untuk account (staff)
	// & customer. Minter mencetak ulang access token dari fungsi murni (secret),
	// tanpa mengikat paket auth ke service account/customer.
	refreshSvc := auth.NewRefreshService(db, map[auth.SubjectType]auth.AccessMinter{
		auth.SubjectAccount: func(_ context.Context, sub auth.RefreshSubject) (string, error) {
			return authSvc.GenerateAccountToken(sub.SubjectID)
		},
		auth.SubjectCustomer: func(_ context.Context, sub auth.RefreshSubject) (string, error) {
			return customer.GenerateAuthToken(sub.SubjectID.String(), sub.TenantIDString(), sub.TenantSlug, 72*time.Hour)
		},
	})
	accountSvc := account.NewService(
		accountRepo,
		authSvc,
		account.WithRedisClient(rdb),
		account.WithMailer(resendMailer),
		account.WithEmailAudit(platformRepo),
	)
	realtimeHub := platformrealtime.NewHub()
	tenantSvc := tenant.NewService(
		tenantRepo,
		authSvc,
		tenant.WithRedisClient(rdb),
		tenant.WithMailer(resendMailer),
		tenant.WithEmailAudit(platformRepo),
		tenant.WithRealtime(realtimeHub),
	)
	customerSvc := customer.NewService(
		customerRepo,
		rdb,
		customer.WithMailer(resendMailer),
		customer.WithEmailAudit(platformRepo),
	)
	expenseSvc := expense.NewService(expenseRepo)
	cashSvc := cash.NewService(cashRepo)
	inventorySvc := inventory.NewService(inventoryRepo)
	resourceSvc := resource.NewService(resourceRepo)
	salesSvc := sales.NewService(salesRepo, resourceRepo, billingRepo, customerSvc, db, realtimeHub)
	tablesSvc := tables.NewService(tablesRepo)
	salesSvc.SetTableValidator(tablesSvc) // guard meja untuk order dine-in
	fnbSvc := fnb.NewService(fnbRepo, realtimeHub)
	promoSvc := promo.NewService(promoRepo)
	salesSvc.SetPromoService(promoSvc) // apply promo di kasir POS (Fase 1 loyalty)
	smartDeviceSvc := smartdevice.NewService(smartDeviceRepo, mqttClient, realtimeHub)
	reservationSvc := reservation.NewService(reservationRepo, resourceRepo, customerSvc, fnbSvc, promoSvc, smartDeviceSvc, realtimeHub)
	scheduler := reservation.NewScheduler(db, reservationRepo, smartDeviceSvc)
	scheduler.SetRealtime(realtimeHub) // overtime → bus realtime (auto-refresh admin)
	billingSvc := billing.NewService(db, billingRepo, realtimeHub)
	platformSvc := platformadmin.NewService(resendMailer, platformRepo)
	if _, err := platformSvc.LoadPlanFeatureSettings(context.Background()); err != nil {
		log.Printf("platform plan features bootstrap skipped: %v", err)
	}
	if _, err := platformSvc.LoadBillingLifecycle(context.Background()); err != nil {
		log.Printf("platform billing lifecycle bootstrap skipped: %v", err)
	}
	dispatcher := smartdevice.NewDispatcher(smartDeviceRepo, mqttClient)
	subscriber := smartdevice.NewSubscriber(smartDeviceSvc, mqttClient)
	reconciler := smartdevice.NewReconciler(smartDeviceSvc, 90*time.Second)

	authHdl := auth.NewHandler(authSvc, tenantSvc)
	refreshHdl := auth.NewRefreshHandler(refreshSvc)
	accountHdl := account.NewHandler(accountSvc)
	accountHdl.SetRefreshIssuer(refreshSvc)
	customerHdl := customer.NewHandler(customerSvc)
	customerHdl.SetRefreshIssuer(refreshSvc)
	expenseHdl := expense.NewHandler(expenseSvc)
	cashHdl := cash.NewHandler(cashSvc)
	inventoryHdl := inventory.NewHandler(inventorySvc)
	tenantHdl := tenant.NewHandler(tenantSvc)
	resourceHdl := resource.NewHandler(resourceSvc)
	salesHdl := sales.NewHandler(salesSvc)
	reservationHdl := reservation.NewHandler(reservationSvc, tenantSvc)
	fnbHdl := fnb.NewHandler(fnbSvc)
	tablesHdl := tables.NewHandler(tablesSvc)
	promoHdl := promo.NewHandler(promoSvc)
	membershipHdl := membership.NewHandler(membership.NewService(membershipRepo, db))
	loyaltySvc := loyalty.NewService(loyaltyRepo)
	loyaltyHdl := loyalty.NewHandler(loyaltySvc)
	billingHdl := billing.NewHandler(billingSvc)
	platformHdl := platformadmin.NewHandler(platformSvc, platformRepo)
	platformHdl.SetRealtime(realtimeHub)
	midtransSvc := midtranssvc.NewService(db, midtransRepo, realtimeHub, customerSvc)
	midtransHdl := midtranssvc.NewHandler(midtransSvc)
	smartDeviceHdl := smartdevice.NewHandler(smartDeviceSvc)

	// Push notification (FCM). Sender nil bila belum dikonfigurasi → best-effort.
	pushRepo := push.NewRepository(db)
	pushSvc := push.NewService(pushRepo, push.NewSenderFromEnv())
	pushHdl := push.NewHandler(pushSvc)

	// Fitur customer: favorit, notifikasi inbox, ulasan.
	favoriteHdl := favorite.NewHandler(favorite.NewService(favorite.NewRepository(db)))
	notificationSvc := notification.NewService(notification.NewRepository(db), pushSvc)
	notificationSvc.SetRealtime(realtimeHub)
	// Notifikasi staff kini lewat notificationSvc: tersimpan ke inbox tenant +
	// push. push.Service jadi transport push staff.
	notificationSvc.SetStaffPusher(pushSvc)
	notificationHdl := notification.NewHandler(notificationSvc)
	// Platform admin broadcast → inbox + push (tenant staff / customer).
	platformHdl.SetNotifier(notificationSvc)
	reviewSvc := review.NewService(review.NewRepository(db))
	reviewSvc.SetStaffNotifier(notificationSvc)
	reviewHdl := review.NewHandler(reviewSvc)
	// Hubungkan notifier "pesanan masuk" → inbox tenant + push staff.
	salesSvc.SetStaffNotifier(notificationSvc)
	salesSvc.SetCustomerNotifier(notificationSvc)
	// Awareness loyalti (earn/redeem → inbox + push customer).
	loyaltySvc.SetNotifier(notificationSvc)
	reservationSvc.SetLoyaltyFlusher(loyaltySvc)
	salesSvc.SetLoyaltyFlusher(loyaltySvc)
	midtransSvc.SetStaffNotifier(notificationSvc)
	// Inbox customer di-notify saat pembayaran diterima / booking berubah status.
	midtransSvc.SetCustomerNotifier(notificationSvc)
	reservationSvc.SetCustomerNotifier(notificationSvc)
	billingSvc.SetCustomerNotifier(notificationSvc)
	// Notifier staff untuk event baru (perlu verifikasi, booking baru, ulasan).
	billingSvc.SetStaffNotifier(notificationSvc)
	// Accrual loyalti booking (earn + tukar poin) dipicu dari SEMUA jalur settle:
	// reservation (cash/status), billing (verifikasi/checkout manual), gateway
	// (midtrans). Idempoten & self-gating di reservation → aman dipanggil berkali2.
	billingSvc.SetBookingAccrualHook(reservationRepo.AccrueBookingRewards)
	midtransSvc.SetBookingAccrualHook(reservationRepo.AccrueBookingRewards)
	// Order POS/self-order lunas via gateway (midtrans/xendit) → earn + tukar poin.
	midtransSvc.SetOrderAccrualHook(salesRepo.AccrueOrderRewards)
	reservationSvc.SetStaffNotifier(notificationSvc)
	// Google Calendar: sinkron booking → kalender owner (real-time + worker 2 mnt).
	gcalSvc := gcalendar.NewService(db)
	reservationSvc.SetCalendarKicker(gcalSvc)
	gcalSvc.StartWorker(2 * time.Minute)
	// Nomor WA pengirim per tenant - memasang resolver token di paket fonnte.
	waSenderSvc := wasender.NewService(db)
	// Scheduler: pengingat sesi (customer), overtime & tutup-buku (staff),
	// booking kedaluwarsa (dua sisi).
	scheduler.SetNotifiers(notificationSvc, notificationSvc)
	realtimeHdl := platformrealtime.NewHandler(realtimeHub, accountRepo)
	paymentGatewayHdl := paymentgateway.NewHandler(paymentgateway.NewService(paymentgateway.NewRepository(db)))
	bookinajaPaySvc := bookinajapay.NewService(db)
	bookinajaPaySvc.SetNotificationHandler(midtransSvc.HandleNotification)
	bookinajaPaySvc.SetQiosPayHandler(midtransSvc.HandleQiosPayNotification)
	bookinajaPaySvc.SetStaffNotifier(notificationSvc)
	bookinajaPaySvc.StartPayoutReminder()
	bookinajaPayHdl := bookinajapay.NewHandler(bookinajaPaySvc)

	// WhatsApp CRM + Leads: engine multi-tenant (Fase 1 Model A). Webhook inbound
	// diproses ke DB via service; kontak baru auto-jadi lead.
	waRepo := whatsapp.NewRepository(db)
	waSvc := whatsapp.NewService(waRepo)
	waSvc.SetBotDB(db) // sapaan otomatis utk chat masuk (setelan di panel)
	leadsRepo := leads.NewRepository(db)
	waSvc.SetNewContactHook(leadsRepo.ContactHook())
	// Jawaban lead atas pertanyaan sapaan bot → catatan lead.
	waSvc.SetGreetingAnswerHook(func(ctx context.Context, contactID uuid.UUID, text string) {
		if err := leadsRepo.AppendGreetingAnswer(ctx, contactID, text); err != nil {
			log.Printf("[leads] gagal simpan jawaban sapaan: %v", err)
		}
	})
	// Realtime: pesan WA masuk → broadcast ke platform admin (auto-refresh inbox
	// + notif pesan baru). Klien admin berlangganan channel "platform:wa:inbox".
	waSvc.SetInboundHook(func(ctx context.Context, c *whatsapp.Contact, m *whatsapp.Message) {
		preview := m.Body
		if preview == "" && m.MediaID != "" {
			preview = "[media]"
		}
		ev := platformrealtime.NewEvent("wa.message.in")
		ev.EntityType = "wa_contact"
		ev.EntityID = c.ID.String()
		ev.Summary = map[string]any{
			"contact_id":   c.ID.String(),
			"profile_name": c.ProfileName,
			"wa_phone":     c.WAPhone,
			"preview":      preview,
			"unread_in":    c.UnreadIn,
		}
		_ = realtimeHub.Publish(platformrealtime.PlatformWAInboxChannel(), ev)
		// Notif ke grup WA tim (Fonnte), dibatasi per kontak.
		opsnotify.NotifyWABAInbound(c.ID.String(), c.ProfileName, c.WAPhone, preview)
	})
	// Telepon WhatsApp: event panggilan (SDP offer/answer, status) → admin.
	waSvc.SetCallHook(func(ctx context.Context, e whatsapp.CallEvent) {
		ev := platformrealtime.NewEvent(e.Type)
		ev.EntityType = "wa_call"
		ev.EntityID = e.CallID
		sum := map[string]any{
			"call_id":   e.CallID,
			"direction": e.Direction,
			"status":    e.Status,
			"sdp":       e.SDP,
			"duration":  e.Duration,
		}
		if e.Contact != nil {
			sum["contact_id"] = e.Contact.ID.String()
			sum["profile_name"] = e.Contact.ProfileName
			sum["wa_phone"] = e.Contact.WAPhone
		}
		ev.Summary = sum
		_ = realtimeHub.Publish(platformrealtime.PlatformWAInboxChannel(), ev)
		if e.Type == "wa.call.incoming" && e.Contact != nil {
			opsnotify.NotifyWABAInbound(e.Contact.ID.String(), e.Contact.ProfileName, e.Contact.WAPhone, "📞 Panggilan WhatsApp masuk")
			// Push ke perangkat admin (browser/PWA) walau panel tak terbuka.
			name := e.Contact.ProfileName
			if name == "" {
				name = "+" + e.Contact.WAPhone
			}
			go pushSvc.PushToPlatform(context.Background(), "📞 Panggilan WhatsApp masuk", name+" menelepon - ketuk untuk mengangkat", map[string]string{
				"type":       "wa_call",
				"call_id":    e.CallID,
				"contact_id": e.Contact.ID.String(),
			})
		}
	})
	waSvc.SeedFromEnv(context.Background()) // seed akun platform dari env bila ada
	// OTP: WABA jadi jalur utama (kredibilitas), dibatasi cap harian; di atas cap
	// atau bila WABA gagal, customer.sendOTP otomatis fallback ke Fonnte.
	customerSvc.SetOTPWhatsApp(waSvc, whatsapp.OTPDailyCap())
	waAdminHdl := whatsapp.NewAdminHandler(waRepo, waSvc)
	waBroadcastSender := whatsapp.NewBroadcastSender(waRepo, waSvc)
	leadsHdl := leads.NewHandler(leadsRepo)
	activationSvc := activation.NewService(db, activation.Deps{
		Mailer:    resendMailer,
		Emails:    platformRepo,
		LoginLink: accountSvc.CreateLoginLink,
		Push:      pushSvc.PushToAccount,
		Allowed:   account.ReminderRecipientAllowed,
	})

	routerConfig := routecfg.Config{
		DB:                    db,
		AccountHandler:        accountHdl,
		TenantHandler:         tenantHdl,
		ResourceHandler:       resourceHdl,
		ReservationHandler:    reservationHdl,
		CustomerHandler:       customerHdl,
		AuthHandler:           authHdl,
		RefreshHandler:        refreshHdl,
		FnbHandler:            fnbHdl,
		PromoHandler:          promoHdl,
		MembershipHandler:     membershipHdl,
		LoyaltyHandler:        loyaltyHdl,
		ExpenseHandler:        expenseHdl,
		CashHandler:           cashHdl,
		GCalHandler:           gcalendar.NewHandler(gcalSvc),
		WASenderHandler:       wasender.NewHandler(waSenderSvc),
		InventoryHandler:      inventoryHdl,
		SalesHandler:          salesHdl,
		BillingHandler:        billingHdl,
		PlatformHandler:       platformHdl,
		MidtransHandler:       midtransHdl,
		WhatsAppHandler:       whatsapp.NewWithService(waSvc),
		WhatsAppAdminHandler:  waAdminHdl,
		LeadsHandler:          leadsHdl,
		SmartDeviceHandler:    smartDeviceHdl,
		TablesHandler:         tablesHdl,
		PushHandler:           pushHdl,
		RealtimeHandler:       realtimeHdl,
		PaymentGatewayHandler: paymentGatewayHdl,
		BookinajaPayHandler:   bookinajaPayHdl,
		FavoriteHandler:       favoriteHdl,
		NotificationHandler:   notificationHdl,
		ReviewHandler:         reviewHdl,
		SiteAnalyticsHandler:  siteanalytics.NewHandler(db),
		ServerMonitorHandler:  servermon.NewHandler(db),
		ReferralHandler:       referral.NewHandler(db),
		ActivationHandler:     activation.NewHandler(activationSvc),
	}

	r := http.NewRouter(routerConfig, db, rdb)
	server := &stdhttp.Server{
		Addr:              ":" + resolvePort(),
		Handler:           r,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	if subscriber != nil {
		startCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		if err := subscriber.Start(startCtx); err != nil {
			cancel()
			log.Fatalf("mqtt subscriber init error: %v", err)
		}
		cancel()
	}
	if err := smartDeviceSvc.BootstrapMissingCommands(context.Background()); err != nil {
		log.Printf("smart device bootstrap skipped: %v", err)
	}
	dispatcher.Start()
	reconciler.Start()
	bookinajaPaySvc.StartAutoReconcile(30 * time.Minute)
	scheduler.Start()
	accountSvc.StartSubscriptionReminders(context.Background())
	accountSvc.StartOrphanAccountCleanup(context.Background())
	leadsRepo.StartTenantLinker(context.Background())
	waSvc.StartWelcome(context.Background())
	activationSvc.Start(context.Background())
	waBroadcastSender.Start()
	demoreset.Start(context.Background(), db) // reset harian tenant demo /demos (03:00 WIB)

	port := resolvePort()

	log.Println("--------------------------------------------------")
	log.Printf("bookinaja engine starting on port %s", port)
	log.Printf("domain=%s", os.Getenv("APP_DOMAIN"))
	log.Printf("storage=cloudflare-r2")
	log.Println("--------------------------------------------------")

	go func() {
		if err := server.ListenAndServe(); err != nil && err != stdhttp.ErrServerClosed {
			log.Fatalf("failed to run server: %v", err)
		}
	}()

	stopSignal := make(chan os.Signal, 1)
	signal.Notify(stopSignal, syscall.SIGINT, syscall.SIGTERM)
	<-stopSignal

	log.Println("shutdown signal received, draining server...")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	scheduler.Stop()
	waBroadcastSender.Stop()
	dispatcher.Stop()
	reconciler.Stop()
	if mqttClient != nil {
		mqttClient.Disconnect(250)
	}
	if err := server.Shutdown(shutdownCtx); err != nil {
		log.Printf("graceful shutdown failed: %v", err)
	}
}

func resolvePort() string {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	return port
}
