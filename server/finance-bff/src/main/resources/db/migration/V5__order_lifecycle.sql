-- Phase 7: orders have a life after placement. The simulated core bank executes them (fully, partly
-- or not yet); the client can modify or cancel what is still open. Every change bumps the version,
-- so a change based on an old view of the order is refused (optimistic locking).
--
-- status: OPEN | PARTIALLY_EXECUTED | EXECUTED | CANCELLED (it changes); placement_status: OPEN | EXECUTED (it doesn't)

ALTER TABLE client_order ALTER COLUMN status TYPE VARCHAR(20);

ALTER TABLE client_order
    ADD COLUMN filled_quantity     NUMERIC(19, 6) NOT NULL DEFAULT 0,
    ADD COLUMN average_fill_price  NUMERIC(19, 6),
    ADD COLUMN fees_charged        NUMERIC(19, 2) NOT NULL DEFAULT 0,
    ADD COLUMN version             INT            NOT NULL DEFAULT 0,
    ADD COLUMN updated_at          TIMESTAMPTZ;

-- What the bank answered at placement. A replayed confirmation (409 "already placed") repeats that
-- answer, as an idempotent call should, whatever happened to the order afterwards.
ALTER TABLE client_order ADD COLUMN placement_status VARCHAR(10);
UPDATE client_order SET updated_at = created_at, placement_status = status;
ALTER TABLE client_order ALTER COLUMN placement_status SET NOT NULL;
ALTER TABLE client_order ALTER COLUMN updated_at SET NOT NULL;

ALTER TABLE client_order
    ADD CONSTRAINT client_order_filled_within_quantity CHECK (filled_quantity >= 0 AND filled_quantity <= quantity);

CREATE INDEX client_order_unsettled ON client_order (client_id) WHERE status IN ('OPEN', 'PARTIALLY_EXECUTED');
