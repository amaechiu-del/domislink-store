-- Preserve historical order IDs and payment records. Only quotes whose
-- checkout has never been admitted may be cancelled by the owning buyer.
ALTER TABLE central_pay_orders ADD COLUMN cancelled_at TEXT;
