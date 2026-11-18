DELETE FROM booking_payment_attempts WHERE metadata->>'source' = 'backfill_cash_settled';
