package middleware

import (
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/golang-jwt/jwt/v5"
)

// CustomerIDFromBearer membaca customer_id dari header Authorization secara
// opsional, untuk rute publik yang tidak memakai AuthMiddleware. Kosong bila
// tidak ada token atau token tidak valid.
func CustomerIDFromBearer(c *gin.Context) string {
	tokenString, err := extractBearerToken(c)
	if err != nil || tokenString == "" {
		return ""
	}
	token, err := parseJWT(tokenString)
	if err != nil || !token.Valid {
		return ""
	}
	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok {
		return ""
	}
	id, _ := claims["customer_id"].(string)
	return strings.TrimSpace(id)
}
