-- Slice 2 of banking-review: previews are single-use, expire, have one owner and one pending per client;
-- open buy orders reserve cash.

ALTER TABLE order_preview
    ADD COLUMN status              VARCHAR(10)    NOT NULL DEFAULT 'PENDING',   -- PENDING | PLACED | REJECTED | DISCARDED | REPLACED
    ADD COLUMN expires_at          TIMESTAMPTZ    NOT NULL DEFAULT now(),
    ADD COLUMN estimated_value     NUMERIC(19, 2) NOT NULL DEFAULT 0,
    ADD COLUMN fees                NUMERIC(19, 2) NOT NULL DEFAULT 0,
    ADD COLUMN estimated_total     NUMERIC(19, 2) NOT NULL DEFAULT 0,
    ADD COLUMN total_currency      VARCHAR(3)     NOT NULL DEFAULT 'EUR',
    ADD COLUMN fx_rate             NUMERIC(19, 8),
    ADD COLUMN consent_required    BOOLEAN        NOT NULL DEFAULT FALSE,
    ADD COLUMN decided_at          TIMESTAMPTZ,
    ADD COLUMN rejection_reason    VARCHAR(30),
    ADD COLUMN order_id            VARCHAR(20);

-- One pending preview per client: a new one replaces the old (BR-7); the index makes it impossible to have two.
CREATE UNIQUE INDEX order_preview_one_pending ON order_preview (client_id) WHERE status = 'PENDING';

-- What an open buy reserves from the cash account (BR-9).
ALTER TABLE client_order
    ADD COLUMN estimated_total     NUMERIC(19, 2) NOT NULL DEFAULT 0,
    ADD COLUMN total_currency      VARCHAR(3)     NOT NULL DEFAULT 'EUR';
