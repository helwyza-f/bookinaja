package sales

import (
	"context"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Pelaku request (staf atau customer) dibawa lewat context supaya recordEvent
// bisa mencatat siapa yang melakukan tiap aksi di riwayat order.
type eventActor struct {
	Type       string // admin | customer
	UserID     *uuid.UUID
	CustomerID *uuid.UUID
}

type eventActorKey struct{}

func actorFrom(ctx context.Context) eventActor {
	if a, ok := ctx.Value(eventActorKey{}).(eventActor); ok {
		return a
	}
	return eventActor{Type: "system"}
}

// reqCtx: context request + pelaku (staf diutamakan bila ada userID).
func reqCtx(c *gin.Context) context.Context {
	ctx := c.Request.Context()
	if uid := userIDFromContext(c); uid != nil {
		return context.WithValue(ctx, eventActorKey{}, eventActor{Type: "admin", UserID: uid})
	}
	if cid, ok := customerIDFromContext(c); ok {
		return context.WithValue(ctx, eventActorKey{}, eventActor{Type: "customer", CustomerID: &cid})
	}
	return ctx
}
