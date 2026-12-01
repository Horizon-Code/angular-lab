-- Illustrative demo data. Names, prices and rates are invented.

INSERT INTO instrument (symbol, name, price, currency, tick_size, display_order) VALUES
    ('VWCE', 'Global equity ETF (EUR)',                      128.40, 'EUR', 0.02, 1),
    ('ACME', 'Acme Corp (USD)',                              212.35, 'USD', 0.01, 2),
    ('BRIT', 'British Utilities (London, quoted in pence)', 1245,   'GBp', 0.5,  3);

INSERT INTO fx_rate (base_currency, quote_currency, rate) VALUES
    ('USD', 'EUR', 0.92),
    ('GBP', 'EUR', 1.17);

INSERT INTO cash_account (id, client_id, name, currency, available, is_default) VALUES
    ('cash-eur-1', 'demo-client', 'Everyday account (EUR)', 'EUR', 5000.00, TRUE);

INSERT INTO position (client_id, symbol, quantity) VALUES
    ('demo-client', 'VWCE', 12),
    ('demo-client', 'BRIT', 40);
