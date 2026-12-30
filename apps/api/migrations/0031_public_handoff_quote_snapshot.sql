-- Existing ordinary/legacy quotes remain NULL; never infer their public origin.
ALTER TABLE central_pay_orders ADD COLUMN public_handoff_id TEXT CHECK(public_handoff_id IS NULL OR length(public_handoff_id)=36);
CREATE TRIGGER store_public_handoff_snapshot_immutable
BEFORE UPDATE OF public_handoff_id ON central_pay_orders
WHEN OLD.public_handoff_id IS NOT NEW.public_handoff_id
BEGIN SELECT RAISE(ABORT,'immutable public handoff snapshot'); END;
