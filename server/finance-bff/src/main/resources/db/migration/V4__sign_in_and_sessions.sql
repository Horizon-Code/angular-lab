-- Phase 5: who is who, and where sessions live.

-- An identity at the OIDC provider (issuer + subject) belongs to one client of the bank. The bank's
-- data never uses the provider's ids directly: changing provider (Keycloak → Entra ID) is a new row here.
CREATE TABLE client_login (
    issuer             VARCHAR(255)   NOT NULL,
    subject            VARCHAR(255)   NOT NULL,
    client_id          VARCHAR(80)    NOT NULL,
    PRIMARY KEY (issuer, subject)
);

-- The two demo users of the local/CI realm (infra/keycloak/lab-realm.json fixes their ids).
-- ${oidc_issuer} is lab.oidc.issuer. Illustrative data only.
INSERT INTO client_login (issuer, subject, client_id) VALUES
    ('${oidc_issuer}', '6a1f3c52-8d1e-4b7a-9c3d-0a5e2f4b1a01', 'demo-client'),     -- ana
    ('${oidc_issuer}', '6a1f3c52-8d1e-4b7a-9c3d-0a5e2f4b1a02', 'demo-client-2');   -- ben

INSERT INTO cash_account (id, client_id, name, currency, available, is_default) VALUES
    ('cash-eur-2', 'demo-client-2', 'Everyday account (EUR)', 'EUR', 2500.00, TRUE);

INSERT INTO position (client_id, symbol, quantity) VALUES
    ('demo-client-2', 'ACME', 5);

-- Spring Session JDBC (schema-postgresql.sql of spring-session-jdbc). Sessions in the database, not in one
-- JVM: two replicas of the server (blue/green, phase 9) serve the same user.
CREATE TABLE spring_session (
    primary_id             CHAR(36)       NOT NULL,
    session_id             CHAR(36)       NOT NULL,
    creation_time          BIGINT         NOT NULL,
    last_access_time       BIGINT         NOT NULL,
    max_inactive_interval  INT            NOT NULL,
    expiry_time            BIGINT         NOT NULL,
    principal_name         VARCHAR(100),
    CONSTRAINT spring_session_pk PRIMARY KEY (primary_id)
);
CREATE UNIQUE INDEX spring_session_ix1 ON spring_session (session_id);
CREATE INDEX spring_session_ix2 ON spring_session (expiry_time);
CREATE INDEX spring_session_ix3 ON spring_session (principal_name);

CREATE TABLE spring_session_attributes (
    session_primary_id     CHAR(36)       NOT NULL,
    attribute_name         VARCHAR(200)   NOT NULL,
    attribute_bytes        BYTEA          NOT NULL,
    CONSTRAINT spring_session_attributes_pk PRIMARY KEY (session_primary_id, attribute_name),
    CONSTRAINT spring_session_attributes_fk FOREIGN KEY (session_primary_id) REFERENCES spring_session (primary_id) ON DELETE CASCADE
);
