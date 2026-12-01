-- finance-bff schema. Money and quantities are NUMERIC: exact decimals, never floating point.

CREATE TABLE instrument (
    symbol             VARCHAR(12)    PRIMARY KEY,
    name               VARCHAR(120)   NOT NULL,
    price              NUMERIC(19, 6) NOT NULL CHECK (price > 0),
    currency           VARCHAR(3)     NOT NULL,
    tick_size          NUMERIC(19, 6) NOT NULL CHECK (tick_size > 0),
    display_order      INT            NOT NULL
);

CREATE TABLE fx_rate (
    base_currency      VARCHAR(3)     NOT NULL,
    quote_currency     VARCHAR(3)     NOT NULL,
    rate               NUMERIC(19, 8) NOT NULL CHECK (rate > 0),
    PRIMARY KEY (base_currency, quote_currency)
);

-- A client is whoever owns the session; until authentication lands (phase 5) there is one demo client.
CREATE TABLE cash_account (
    id                 VARCHAR(40)    PRIMARY KEY,
    client_id          VARCHAR(80)    NOT NULL,
    name               VARCHAR(120)   NOT NULL,
    currency           VARCHAR(3)     NOT NULL,
    available          NUMERIC(19, 2) NOT NULL,
    is_default         BOOLEAN        NOT NULL DEFAULT FALSE
);
CREATE UNIQUE INDEX cash_account_one_default ON cash_account (client_id) WHERE is_default;

CREATE TABLE position (
    client_id          VARCHAR(80)    NOT NULL,
    symbol             VARCHAR(12)    NOT NULL REFERENCES instrument (symbol),
    quantity           NUMERIC(19, 6) NOT NULL CHECK (quantity >= 0),
    PRIMARY KEY (client_id, symbol)
);

-- What the client asked the bank to check. Never shown in the order list.
CREATE TABLE order_preview (
    id                 VARCHAR(40)    PRIMARY KEY,
    client_id          VARCHAR(80)    NOT NULL,
    symbol             VARCHAR(12)    NOT NULL REFERENCES instrument (symbol),
    side               VARCHAR(4)     NOT NULL,
    order_type         VARCHAR(6)     NOT NULL,
    quantity           NUMERIC(19, 6) NOT NULL,
    limit_price        NUMERIC(19, 6),
    cash_account_id    VARCHAR(40)    NOT NULL REFERENCES cash_account (id),
    created_at         TIMESTAMPTZ    NOT NULL
);

-- One order per preview at most: the UNIQUE constraint is what makes a double click safe.
CREATE TABLE client_order (
    id                 VARCHAR(20)    PRIMARY KEY,
    preview_id         VARCHAR(40)    NOT NULL UNIQUE REFERENCES order_preview (id),
    client_id          VARCHAR(80)    NOT NULL,
    cash_account_id    VARCHAR(40)    NOT NULL REFERENCES cash_account (id),
    symbol             VARCHAR(12)    NOT NULL REFERENCES instrument (symbol),
    side               VARCHAR(4)     NOT NULL,
    order_type         VARCHAR(6)     NOT NULL,
    quantity           NUMERIC(19, 6) NOT NULL,
    limit_price        NUMERIC(19, 6),
    status             VARCHAR(10)    NOT NULL,
    created_at         TIMESTAMPTZ    NOT NULL
);
CREATE SEQUENCE client_order_seq;
CREATE INDEX client_order_by_client ON client_order (client_id, created_at DESC);
