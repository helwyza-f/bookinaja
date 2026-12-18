package routecfg

import (
	"github.com/helwiza/backend/internal/account"
	"github.com/helwiza/backend/internal/activation"
	"github.com/helwiza/backend/internal/auth"
	"github.com/helwiza/backend/internal/billing"
	"github.com/helwiza/backend/internal/bookinajapay"
	"github.com/helwiza/backend/internal/cash"
	"github.com/helwiza/backend/internal/customer"
	"github.com/helwiza/backend/internal/expense"
	"github.com/helwiza/backend/internal/favorite"
	"github.com/helwiza/backend/internal/fnb"
	"github.com/helwiza/backend/internal/gcalendar"
	"github.com/helwiza/backend/internal/inventory"
	"github.com/helwiza/backend/internal/leads"
	"github.com/helwiza/backend/internal/loyalty"
	"github.com/helwiza/backend/internal/membership"
	"github.com/helwiza/backend/internal/notification"
	"github.com/helwiza/backend/internal/paymentgateway"
	midtranssvc "github.com/helwiza/backend/internal/platform/midtrans"
	"github.com/helwiza/backend/internal/platform/realtime"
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
	"github.com/jmoiron/sqlx"
)

type Config struct {
	DB                    *sqlx.DB
	AccountHandler        *account.Handler
	TenantHandler         *tenant.Handler
	ResourceHandler       *resource.Handler
	ReservationHandler    *reservation.Handler
	CustomerHandler       *customer.Handler
	AuthHandler           *auth.Handler
	RefreshHandler        *auth.RefreshHandler
	FnbHandler            *fnb.Handler
	ExpenseHandler        *expense.Handler
	CashHandler           *cash.Handler
	GCalHandler           *gcalendar.Handler
	WASenderHandler       *wasender.Handler
	InventoryHandler      *inventory.Handler
	SalesHandler          *sales.Handler
	BillingHandler        *billing.Handler
	PlatformHandler       *platformadmin.Handler
	MidtransHandler       *midtranssvc.Handler
	WhatsAppHandler       *whatsapp.Handler
	WhatsAppAdminHandler  *whatsapp.AdminHandler
	LeadsHandler          *leads.Handler
	SmartDeviceHandler    *smartdevice.Handler
	TablesHandler         *tables.Handler
	PushHandler           *push.Handler
	RealtimeHandler       *realtime.Handler
	PromoHandler          *promo.Handler
	PaymentGatewayHandler *paymentgateway.Handler
	BookinajaPayHandler   *bookinajapay.Handler
	FavoriteHandler       *favorite.Handler
	NotificationHandler   *notification.Handler
	ReviewHandler         *review.Handler
	MembershipHandler     *membership.Handler
	LoyaltyHandler        *loyalty.Handler
	SiteAnalyticsHandler  *siteanalytics.Handler
	ServerMonitorHandler  *servermon.Handler
	ReferralHandler       *referral.Handler
	ActivationHandler     *activation.Handler
}
