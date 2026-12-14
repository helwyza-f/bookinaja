package sales

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/helwiza/backend/internal/customer"
)

type closedTakeawayValidator struct {
	TableValidator
	err error
}

func (v closedTakeawayValidator) ValidateTakeaway(context.Context, uuid.UUID) error {
	return v.err
}

func TestGuestTakeawayRejectedBeforeCustomerCreation(t *testing.T) {
	denied := errors.New("takeaway disabled")
	svc := Service{
		tables: closedTakeawayValidator{err: denied},
		// A zero service can't use a repository. The disabled check must run first.
		customerSvc: &customer.Service{},
	}
	order, token, err := svc.CreateGuestDineInOrder(
		context.Background(), uuid.New(), "QA", "00000000000", nil,
		[]MenuOrderItemInput{{FnbItemID: uuid.NewString(), Quantity: 1}}, "",
	)
	if order != nil || token != "" || !errors.Is(err, denied) {
		t.Fatalf("disabled takeaway: order created=%t, token issued=%t, err=%v", order != nil, token != "", err)
	}
}
