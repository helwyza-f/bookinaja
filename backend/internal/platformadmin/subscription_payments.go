package platformadmin

import (
	"context"

	"github.com/helwiza/backend/internal/platform/subsettings"
)

func (r *Repository) GetSubscriptionPaymentConfig(ctx context.Context) (subsettings.Config, error) {
	return subsettings.Get(ctx, r.db)
}

func (r *Repository) UpdateSubscriptionPaymentConfig(ctx context.Context, cfg subsettings.Config) (subsettings.Config, error) {
	return subsettings.Update(ctx, r.db, cfg)
}
