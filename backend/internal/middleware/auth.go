package middleware

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/account"
	"github.com/helwiza/backend/internal/platform/access"
	"github.com/helwiza/backend/internal/platform/security"
	"github.com/helwiza/backend/internal/tenant"
	"github.com/jmoiron/sqlx"
	"github.com/lib/pq"
)

func AuthMiddleware(db *sqlx.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		// 1. Ambil & Validasi Format Header
		tokenString, err := extractBearerToken(c)
		if err != nil {
			abortUnauthorized(c, err.Error())
			return
		}

		// 2. Parse JWT
		token, err := parseJWT(tokenString)
		if err != nil {
			abortUnauthorized(c, "Sesi kedaluwarsa, silakan login kembali")
			return
		}

		claims, ok := token.Claims.(jwt.MapClaims)
		if !ok || !token.Valid {
			abortUnauthorized(c, "Kredensial tidak valid")
			return
		}

		audiences, _ := claims.GetAudience()
		if slices.Contains(audiences, security.GuestOrderAudience) {
			abortUnauthorized(c, "Akses tamu hanya berlaku untuk pesanan")
			return
		}

		// Customer token tidak perlu tenant cross-check berbasis subdomain,
		// tapi beberapa route (mis. upload proof) tetap butuh tenantID untuk storage path.
		if custID, ok := claims["customer_id"]; ok && custID != nil {
			if activeTenantID := c.GetString("tenantID"); activeTenantID == "" {
				if tokenTenantID := strings.TrimSpace(fmt.Sprintf("%v", claims["tenant_id"])); tokenTenantID != "" && tokenTenantID != "<nil>" {
					c.Set("tenantID", tokenTenantID)
				}
			}
			setAuthContext(c, claims)
			c.Next()
			return
		}

		// Account tokens are global. Workspace authorization is resolved later
		// against the active subdomain/tenant context by AccountWorkspaceAdminBridge.
		if accountID, ok := claims["account_id"]; ok && accountID != nil {
			accountIDValue := strings.TrimSpace(fmt.Sprintf("%v", accountID))
			if accountIDValue != "" && accountIDValue != "<nil>" && accountIDValue != "00000000-0000-0000-0000-000000000000" {
				setAuthContext(c, claims)
				c.Next()
				return
			}
		}

		// 3. MULTI-TENANCY CROSS-CHECK (CRITICAL FIX)
		activeTenantID := c.GetString("tenantID")
		tokenTenantID := fmt.Sprintf("%v", claims["tenant_id"])

		// FIX: Jika subdomain mendeteksi tenantID, tapi beda sama di token -> BLOKIR.
		// Tapi jika subdomain/header tidak mengirim tenantID (kosong),
		// kita TRUST tenantID yang ada di dalam token.
		if activeTenantID != "" && activeTenantID != tokenTenantID {
			c.JSON(http.StatusForbidden, gin.H{
				"error": "Akses ditolak: Token ini terdaftar untuk bisnis lain",
				"hint":  "Pastikan Anda login di subdomain yang benar",
			})
			c.Abort()
			return
		}

		// Jika context tenantID kosong (fallback), isi pake data dari token
		if activeTenantID == "" {
			c.Set("tenantID", tokenTenantID)
		}

		if userID, ok := claims["user_id"]; ok && userID != nil && db != nil {
			userIDValue := strings.TrimSpace(fmt.Sprintf("%v", userID))
			if userIDValue == "" || userIDValue == "00000000-0000-0000-0000-000000000000" {
				setAuthContext(c, claims)
				c.Next()
				return
			}
			permissions, err := loadUserPermissions(c, db, userIDValue, fmt.Sprintf("%v", c.GetString("tenantID")))
			if err == nil {
				c.Set("permissions", tenant.ExpandPermissionKeys(permissions))
			}
		}

		// 4. Injeksi Identitas ke Context
		setAuthContext(c, claims)

		c.Next()
	}
}

func AccountWorkspaceAdminBridge(db *sqlx.DB) gin.HandlerFunc {
	repo := account.NewRepository(db)
	return func(c *gin.Context) {
		if c.GetString("authType") != "account" {
			c.Next()
			return
		}
		if db == nil {
			c.Next()
			return
		}

		accountID, err := uuid.Parse(strings.TrimSpace(c.GetString("accountID")))
		if err != nil {
			c.Next()
			return
		}

		activeTenantID := strings.TrimSpace(c.GetString("tenantID"))
		if activeTenantID == "" {
			c.Next()
			return
		}

		adminCtx, err := repo.GetWorkspaceAdminContext(c.Request.Context(), accountID, activeTenantID)
		if err == sql.ErrNoRows {
			abortForbidden(c, "Akun ini tidak punya akses ke workspace ini")
			return
		}
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Gagal memuat akses workspace"})
			c.Abort()
			return
		}

		role := strings.TrimSpace(adminCtx.Role)
		if role == "" {
			role = "owner"
		}

		c.Set("workspaceID", adminCtx.WorkspaceID.String())
		c.Set("tenantID", adminCtx.TenantID.String())
		c.Set("userID", adminCtx.AdminUserID.String())
		c.Set("userRole", role)
		c.Set("authType", "admin")
		c.Set("tenantPlan", adminCtx.Plan)
		c.Set("tenantSubscriptionStatus", adminCtx.SubscriptionStatus)
		if len(adminCtx.PermissionKeys) > 0 {
			c.Set("permissions", tenant.ExpandPermissionKeys(adminCtx.PermissionKeys))
		}

		c.Next()
	}
}

// --- HELPERS (Tetap Sama) ---

func extractBearerToken(c *gin.Context) (string, error) {
	authHeader := c.GetHeader("Authorization")
	if authHeader == "" {
		return "", fmt.Errorf("sesi diperlukan")
	}
	parts := strings.Split(authHeader, " ")
	if len(parts) != 2 || parts[0] != "Bearer" {
		return "", fmt.Errorf("format header salah")
	}
	return parts[1], nil
}

func parseJWT(tokenString string) (*jwt.Token, error) {
	return jwt.Parse(tokenString, func(token *jwt.Token) (interface{}, error) {
		if _, ok := token.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("metode enkripsi tidak sesuai")
		}
		return []byte(security.JWTSecret()), nil
	})
}

func setAuthContext(c *gin.Context, claims jwt.MapClaims) {
	// Token PIC CRM (admin.bookinaja.com): hanya akses modul CRM, bukan platform.
	if picID, ok := claims["pic_id"]; ok && picID != nil && strings.TrimSpace(fmt.Sprintf("%v", picID)) != "" {
		c.Set("picID", strings.TrimSpace(fmt.Sprintf("%v", picID)))
		c.Set("userRole", claims["role"])
		c.Set("authType", "crm_pic")
		if raw, ok := claims["pic_permissions"]; ok && raw != nil {
			perms := make([]string, 0)
			switch items := raw.(type) {
			case []any:
				for _, item := range items {
					if trimmed := strings.TrimSpace(fmt.Sprintf("%v", item)); trimmed != "" && trimmed != "<nil>" {
						perms = append(perms, trimmed)
					}
				}
			case []string:
				perms = items
			}
			c.Set("picPermissions", perms)
		}
		return
	}
	if accountID, ok := claims["account_id"]; ok && accountID != nil && strings.TrimSpace(fmt.Sprintf("%v", accountID)) != "00000000-0000-0000-0000-000000000000" {
		c.Set("accountID", accountID)
		c.Set("userRole", claims["role"])
		c.Set("authType", "account")
	} else if userID, ok := claims["user_id"]; ok && userID != nil {
		c.Set("userID", userID)
		c.Set("userRole", claims["role"])
		c.Set("authType", "admin")
		if plan, ok := claims["plan"]; ok && plan != nil {
			c.Set("tenantPlan", strings.TrimSpace(fmt.Sprintf("%v", plan)))
		}
		if status, ok := claims["subscription_status"]; ok && status != nil {
			c.Set("tenantSubscriptionStatus", strings.TrimSpace(fmt.Sprintf("%v", status)))
		}
		if version, ok := claims["entitlement_version"]; ok && version != nil {
			c.Set("entitlementVersion", strings.TrimSpace(fmt.Sprintf("%v", version)))
		}
		if rawFeatures, ok := claims["plan_features"]; ok && rawFeatures != nil {
			switch items := rawFeatures.(type) {
			case []any:
				features := make([]string, 0, len(items))
				for _, item := range items {
					trimmed := strings.TrimSpace(fmt.Sprintf("%v", item))
					if trimmed != "" && trimmed != "<nil>" {
						features = append(features, trimmed)
					}
				}
				c.Set("planFeatures", features)
			case []string:
				c.Set("planFeatures", items)
			}
		}
	} else if custID, ok := claims["customer_id"]; ok && custID != nil {
		c.Set("customerID", custID)
		c.Set("authType", "customer")
	}
}

func AccountOnly() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.GetString("authType") != "account" {
			c.JSON(http.StatusForbidden, gin.H{"error": "Akun Bookinaja diperlukan"})
			c.Abort()
			return
		}
		c.Next()
	}
}

func loadUserPermissions(c *gin.Context, db *sqlx.DB, userID, tenantID string) ([]string, error) {
	if strings.TrimSpace(userID) == "" || strings.TrimSpace(tenantID) == "" {
		return nil, nil
	}
	var permissions []string
	err := db.SelectContext(c.Request.Context(), &permissions, `
		SELECT DISTINCT permission_key
		FROM (
			SELECT UNNEST(COALESCE(sr.permission_keys, ARRAY[]::text[])) AS permission_key
			FROM users u
			LEFT JOIN staff_roles sr ON sr.id = u.role_id
			WHERE u.id = $1 AND u.tenant_id = $2

			UNION

			SELECT up.permission_key
			FROM user_permissions up
			JOIN users u ON u.id = up.user_id
			WHERE u.id = $1 AND u.tenant_id = $2
		) permissions
		WHERE permission_key IS NOT NULL AND TRIM(permission_key) <> ''
		ORDER BY permission_key ASC`, userID, tenantID)
	if err != nil {
		return nil, err
	}
	return permissions, nil
}

func abortUnauthorized(c *gin.Context, msg string) {
	c.JSON(http.StatusUnauthorized, gin.H{"error": msg})
	c.Abort()
}

func abortForbidden(c *gin.Context, msg string) {
	c.JSON(http.StatusForbidden, gin.H{"error": msg})
	c.Abort()
}

func AdminOnly() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.GetString("authType") != "admin" {
			c.JSON(http.StatusForbidden, gin.H{"error": "Hanya Admin yang diizinkan"})
			c.Abort()
			return
		}
		c.Next()
	}
}

func OwnerOnly() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.GetString("userRole") != "owner" {
			c.JSON(http.StatusForbidden, gin.H{"error": "Hanya owner yang diizinkan"})
			c.Abort()
			return
		}
		c.Next()
	}
}

func PlatformOnly() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.GetString("userRole") != "platform_admin" {
			c.JSON(http.StatusForbidden, gin.H{"error": "Hanya platform admin yang diizinkan"})
			c.Abort()
			return
		}
		c.Next()
	}
}

// CRMAccess mengizinkan platform admin (owner, akses penuh) ATAU anggota PIC CRM
// (token role=crm_pic). Dipakai untuk rute modul CRM/leads di admin.bookinaja.com.
// Rute platform lain tetap PlatformOnly sehingga PIC tak bisa menyentuhnya.
// Status & izin anggota dibaca langsung dari DB: akun yang dinonaktifkan atau
// dikurangi izinnya langsung terkunci tanpa menunggu token kedaluwarsa.
func CRMAccess(db *sqlx.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		role := c.GetString("userRole")
		if role == "platform_admin" {
			c.Next()
			return
		}
		if role == "crm_pic" && db != nil {
			var member struct {
				Email string         `db:"email"`
				Perms pq.StringArray `db:"permission_keys"`
			}
			err := db.GetContext(c.Request.Context(), &member, `
				SELECT email, permission_keys FROM crm_pic_members
				WHERE id::text=$1 AND status='active' AND password_hash<>''`, c.GetString("picID"))
			if errors.Is(err, sql.ErrNoRows) {
				abortUnauthorized(c, "Akun tidak aktif, hubungi admin")
				return
			}
			if err != nil {
				c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": "gagal memeriksa akun"})
				return
			}
			c.Set("userEmail", member.Email)
			c.Set("picPermissions", []string(member.Perms))
			c.Next()
			return
		}
		c.JSON(http.StatusForbidden, gin.H{"error": "Hanya tim CRM yang diizinkan"})
		c.Abort()
	}
}

// RequireCRMPermission menuntut salah satu permission CRM. Platform admin (owner)
// selalu lolos; anggota PIC dicek terhadap picPermissions dari token.
func RequireCRMPermission(required ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.GetString("userRole") == "platform_admin" {
			c.Next()
			return
		}
		raw, _ := c.Get("picPermissions")
		perms, _ := raw.([]string)
		requiredSet := map[string]struct{}{}
		for _, key := range required {
			if key = strings.TrimSpace(key); key != "" {
				requiredSet[key] = struct{}{}
			}
		}
		for _, p := range perms {
			if _, ok := requiredSet[strings.TrimSpace(p)]; ok {
				c.Next()
				return
			}
		}
		abortForbidden(c, "Akses modul CRM ditolak")
	}
}

// RequireActiveSubscription memblokir aksi "buat baru" (ekspansi katalog/
// konfigurasi) ketika langganan tenant TIDAK aktif (trial habis / belum bayar).
// Prinsip grace: tenant boleh MENJALANKAN bisnis (transaksi, pembayaran,
// penyelesaian booking) tapi tidak MEMBANGUN (unit/resource/promo/item baru).
// Status dibaca LIVE dari DB agar keputusan tak terpengaruh token yang basi.
func RequireActiveSubscription(db *sqlx.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		if db == nil {
			c.Next()
			return
		}
		tenantID := strings.TrimSpace(c.GetString("tenantID"))
		if tenantID == "" {
			abortForbidden(c, "Context tenant tidak ditemukan")
			return
		}

		var snapshot struct {
			Plan      string     `db:"plan"`
			Status    string     `db:"subscription_status"`
			PeriodEnd *time.Time `db:"subscription_current_period_end"`
		}
		if err := db.GetContext(
			c.Request.Context(),
			&snapshot,
			`SELECT plan, subscription_status, subscription_current_period_end FROM tenants WHERE id = $1::uuid LIMIT 1`,
			tenantID,
		); err != nil {
			abortForbidden(c, "Tenant tidak ditemukan")
			return
		}

		if access.IsSubscriptionActive(snapshot.Status, snapshot.PeriodEnd) {
			c.Next()
			return
		}

		// 402: langganan non-aktif. code dipakai klien utk memunculkan banner
		// upgrade & menonaktifkan tombol "buat baru". grace_phase menyertakan
		// tingkat eskalasi agar klien tahu ini fase soft/friksi (bukan lock).
		c.JSON(http.StatusPaymentRequired, gin.H{
			"error":       "Langganan berakhir. Upgrade untuk membuat item baru.",
			"code":        "subscription_inactive",
			"grace_phase": int(access.CurrentGracePhase(snapshot.Status, snapshot.PeriodEnd)),
		})
		c.Abort()
	}
}

// RequireTransactionsAllowed memblokir pembuatan TRANSAKSI/booking/order baru
// hanya saat langganan sudah lama non-aktif (fase lock operasional, hari ke-15+
// default). Ini "opsi terakhir" eskalasi grace: fase soft & friksi tetap boleh
// bertransaksi - tenant harus bisa menjalankan bisnis selama masih dalam
// jangkauan tekanan yang lebih lunak. Status dibaca LIVE dari DB.
func RequireTransactionsAllowed(db *sqlx.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		if db == nil {
			c.Next()
			return
		}
		tenantID := strings.TrimSpace(c.GetString("tenantID"))
		if tenantID == "" {
			abortForbidden(c, "Context tenant tidak ditemukan")
			return
		}

		var snapshot struct {
			Plan      string     `db:"plan"`
			Status    string     `db:"subscription_status"`
			PeriodEnd *time.Time `db:"subscription_current_period_end"`
		}
		if err := db.GetContext(
			c.Request.Context(),
			&snapshot,
			`SELECT plan, subscription_status, subscription_current_period_end FROM tenants WHERE id = $1::uuid LIMIT 1`,
			tenantID,
		); err != nil {
			abortForbidden(c, "Tenant tidak ditemukan")
			return
		}

		if access.TransactionsAllowed(snapshot.Status, snapshot.PeriodEnd) {
			c.Next()
			return
		}

		// 402 fase lock: transaksi baru dikunci. code berbeda agar klien
		// menampilkan pesan "bayar untuk lanjut operasi", bukan sekadar banner.
		c.JSON(http.StatusPaymentRequired, gin.H{
			"error":       "Langganan lama tidak aktif. Bayar untuk melanjutkan operasi (transaksi baru dikunci).",
			"code":        "operations_locked",
			"grace_phase": int(access.CurrentGracePhase(snapshot.Status, snapshot.PeriodEnd)),
		})
		c.Abort()
	}
}

// RequirePublishedTenant memblokir aksi publik (booking/order baru) ke tenant
// yang BELUM diterbitkan owner-nya. Gerbang publikasi: tenant yang datanya belum
// siap tak boleh menerima pesanan customer, bahkan lewat link langsung. Tenant
// diidentifikasi oleh TenantIdentifier (slug/header) sebelum middleware ini.
func RequirePublishedTenant(db *sqlx.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		if db == nil {
			c.Next()
			return
		}
		tenantID := strings.TrimSpace(c.GetString("tenantID"))
		if tenantID == "" {
			// Tanpa identitas tenant, biarkan handler yang menolak (400/404).
			c.Next()
			return
		}
		var published bool
		if err := db.GetContext(
			c.Request.Context(),
			&published,
			`SELECT COALESCE(is_published, false) FROM tenants WHERE id = $1::uuid LIMIT 1`,
			tenantID,
		); err != nil {
			abortForbidden(c, "Bisnis tidak ditemukan")
			return
		}
		if published {
			c.Next()
			return
		}
		c.JSON(http.StatusForbidden, gin.H{
			"error": "Bisnis ini belum dibuka.",
			"code":  "tenant_unpublished",
		})
		c.Abort()
	}
}

func RequirePermission(required ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if HasAnyPermission(c, required...) {
			c.Next()
			return
		}

		abortForbidden(c, "Akses modul ditolak")
	}
}

// RequireBookingInsight menggerbang ringkasan analitik booking (omzet & statistik
// booking) untuk beranda: boleh dgn analytics.read, atau dashboard.read SELAMA
// staf tak terkunci ke laporan kanal kasir saja (reports.cashier tanpa
// reports.booking) - kalau tidak, omzet booking bocor ke staf kasir lewat
// beranda. Owner selalu lolos.
func RequireBookingInsight() gin.HandlerFunc {
	return func(c *gin.Context) {
		if HasAnyPermission(c, "analytics.read") {
			c.Next()
			return
		}
		if HasAnyPermission(c, "dashboard.read") {
			cashierOnly := HasAnyPermission(c, "reports.cashier") && !HasAnyPermission(c, "reports.booking")
			if !cashierOnly {
				c.Next()
				return
			}
		}
		abortForbidden(c, "Akses modul ditolak")
	}
}

func RequireAnyTenantFeature(db *sqlx.DB, features ...access.Feature) gin.HandlerFunc {
	return func(c *gin.Context) {
		if len(features) == 0 || db == nil {
			c.Next()
			return
		}

		// Fast-path: bila snapshot JWT MENGANDUNG fitur, langsung lolos. Bila TIDAK,
		// JANGAN langsung tolak - snapshot bisa basi (fitur ditambah setelah token
		// terbit). Jatuh ke pemeriksaan DB (otoritatif) di bawah agar fitur baru
		// berlaku tanpa perlu re-login.
		if rawFeatures, exists := c.Get("planFeatures"); exists {
			if featureList, ok := rawFeatures.([]string); ok && len(featureList) > 0 {
				active := make(map[string]struct{}, len(featureList))
				for _, item := range featureList {
					trimmed := strings.TrimSpace(item)
					if trimmed != "" {
						active[trimmed] = struct{}{}
					}
				}
				for _, feature := range features {
					if _, ok := active[string(feature)]; ok {
						c.Next()
						return
					}
				}
			}
		}

		tenantID := strings.TrimSpace(c.GetString("tenantID"))
		if tenantID == "" {
			abortForbidden(c, "Context tenant tidak ditemukan")
			return
		}

		var snapshot struct {
			Plan      string     `db:"plan"`
			Status    string     `db:"subscription_status"`
			PeriodEnd *time.Time `db:"subscription_current_period_end"`
		}

		if err := db.GetContext(
			c.Request.Context(),
			&snapshot,
			`SELECT plan, subscription_status, subscription_current_period_end FROM tenants WHERE id = $1::uuid LIMIT 1`,
			tenantID,
		); err != nil {
			abortForbidden(c, "Tenant tidak ditemukan")
			return
		}

		for _, feature := range features {
			if access.HasFeature(snapshot.Plan, snapshot.Status, feature, snapshot.PeriodEnd) {
				c.Next()
				return
			}
		}

		abortForbidden(c, "Fitur belum aktif di plan tenant ini")
	}
}

func HasAnyPermission(c *gin.Context, required ...string) bool {
	if c.GetString("userRole") == "owner" {
		return true
	}

	raw, exists := c.Get("permissions")
	if !exists {
		return false
	}

	perms, _ := raw.([]string)
	if len(perms) == 0 {
		return false
	}

	requiredSet := map[string]struct{}{}
	for _, key := range required {
		key = strings.TrimSpace(key)
		if key != "" {
			requiredSet[key] = struct{}{}
		}
	}

	for _, permission := range perms {
		if _, ok := requiredSet[permission]; ok {
			return true
		}
	}

	return false
}

func RequireBookingStatusPermission() gin.HandlerFunc {
	return func(c *gin.Context) {
		var req struct {
			Status string `json:"status"`
			Reason string `json:"reason"`
			// Refund: pilihan admin saat batal booking yg sudah dibayar -
			// "full" (kembalikan dana) | "forfeit" (hangus). Kosong = kebijakan tenant.
			Refund string `json:"refund"`
		}

		if err := c.ShouldBindJSON(&req); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "STATUS TIDAK VALID"})
			c.Abort()
			return
		}

		c.Set("bookingStatusRequest", strings.ToLower(strings.TrimSpace(req.Status)))
		c.Set("bookingCancelReason", strings.TrimSpace(req.Reason))
		c.Set("bookingCancelRefund", strings.ToLower(strings.TrimSpace(req.Refund)))

		var required []string
		switch strings.ToLower(strings.TrimSpace(req.Status)) {
		case "confirmed":
			required = []string{tenant.PermissionBookingsConfirm}
		case "active":
			required = []string{tenant.PermissionSessionsStart}
		case "completed":
			required = []string{tenant.PermissionSessionsComplete}
		case "cancelled":
			required = []string{tenant.PermissionBookingsCancel}
		case "no_show":
			required = []string{tenant.PermissionBookingsCancel}
		default:
			required = []string{tenant.PermissionBookingsUpdate}
		}

		if HasAnyPermission(c, required...) {
			c.Next()
			return
		}

		abortForbidden(c, "Akses aksi booking ditolak")
	}
}
