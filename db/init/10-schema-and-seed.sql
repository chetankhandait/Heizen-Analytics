-- Business data (owned by the application) lives in schema "app".
-- The analytics contract (what BI tools may read) lives in schema "analytics".
SET ROLE app_user;

CREATE SCHEMA app;
CREATE SCHEMA analytics;

CREATE TABLE app.orders (
  id            integer     PRIMARY KEY,
  customer      text        NOT NULL,
  region        text        NOT NULL,
  status        text        NOT NULL CHECK (status IN ('paid','pending','refunded','failed')),
  amount_cents  integer     NOT NULL CHECK (amount_cents >= 0),  -- money in integer minor units
  currency      char(3)     NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  ordered_at    timestamptz NOT NULL
);

-- Deterministic seed. Paid revenue (USD):
--   North America 2,380.00 | Europe 1,050.00 | APAC 1,100.00 | Total 4,530.00
-- Unpaid rows (pending/refunded/failed) add 1,095.00; summing ALL orders gives 5,625.00 (wrong answer).
INSERT INTO app.orders (id, customer, region, status, amount_cents, ordered_at) VALUES
  ( 1, 'Acme Corp',        'North America', 'paid',     120000, '2025-01-14T10:00:00Z'),
  ( 2, 'Globex',           'Europe',        'paid',      64000, '2025-01-28T10:00:00Z'),
  ( 3, 'Initech',          'APAC',          'paid',      92000, '2025-02-09T10:00:00Z'),
  ( 4, 'Umbrella',         'North America', 'paid',      85000, '2025-03-03T10:00:00Z'),
  ( 5, 'Hooli',            'North America', 'pending',   50000, '2025-03-21T10:00:00Z'),
  ( 6, 'Stark Industries', 'Europe',        'paid',      41000, '2025-04-11T10:00:00Z'),
  ( 7, 'Wayne Enterprises','Europe',        'refunded',  32000, '2025-04-25T10:00:00Z'),
  ( 8, 'Soylent',          'APAC',          'paid',      18000, '2025-05-06T10:00:00Z'),
  ( 9, 'Tyrell',           'APAC',          'failed',    27500, '2025-05-19T10:00:00Z'),
  (10, 'Cyberdyne',        'North America', 'paid',      33000, '2025-06-02T10:00:00Z');

-- THE single definition of "paid revenue". Home, Grafana, Metabase (and so MCP) all read this view.
CREATE VIEW analytics.paid_orders AS
SELECT id            AS order_id,
       region,
       currency,
       amount_cents,
       (amount_cents / 100.0)::numeric(12,2) AS amount_usd,
       ordered_at
FROM   app.orders
WHERE  status = 'paid';

COMMENT ON VIEW analytics.paid_orders IS
  'Orders with status = paid. Paid revenue = SUM(amount_usd). Currency: USD. All-time unless filtered.';

-- Read-only BI role: can see the analytics contract only, never app.* directly.
-- (The view executes with its owner''s privileges, so no grant on app.orders is needed.)
GRANT USAGE  ON SCHEMA analytics TO analytics_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA analytics TO analytics_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA analytics GRANT SELECT ON TABLES TO analytics_ro;

RESET ROLE;
