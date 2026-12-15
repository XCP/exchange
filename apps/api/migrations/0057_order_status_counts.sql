-- Trigger-maintained order counts per status (total + hidden-pair breakdown)
-- so unfiltered GET /orders and GET /orders?status=... read 1-8 rows instead of
-- scanning 520k-1.12M joined rows on every page request.

CREATE TABLE IF NOT EXISTS order_status_counts (
  status TEXT PRIMARY KEY,
  total_count INTEGER NOT NULL DEFAULT 0,
  hidden_count INTEGER NOT NULL DEFAULT 0
);

DELETE FROM order_status_counts;

INSERT INTO order_status_counts(status, total_count, hidden_count)
SELECT o.status,
       COUNT(*) AS total_count,
       COALESCE(SUM(CASE WHEN ps.hidden = 1 THEN 1 ELSE 0 END), 0) AS hidden_count
FROM orders o
LEFT JOIN pair_stats ps ON o.pair = ps.pair
GROUP BY o.status;

CREATE TRIGGER IF NOT EXISTS trg_orders_counts_ins
AFTER INSERT ON orders
BEGIN
  INSERT INTO order_status_counts(status, total_count, hidden_count)
  VALUES (
    NEW.status,
    1,
    CASE WHEN EXISTS (SELECT 1 FROM pair_stats WHERE pair = NEW.pair AND hidden = 1) THEN 1 ELSE 0 END
  )
  ON CONFLICT(status) DO UPDATE SET
    total_count = total_count + 1,
    hidden_count = hidden_count + excluded.hidden_count;
END;

CREATE TRIGGER IF NOT EXISTS trg_orders_counts_upd
AFTER UPDATE OF status, pair ON orders
WHEN OLD.status != NEW.status OR OLD.pair != NEW.pair
BEGIN
  UPDATE order_status_counts
  SET total_count = MAX(0, total_count - 1),
      hidden_count = MAX(
        0,
        hidden_count - CASE WHEN EXISTS (SELECT 1 FROM pair_stats WHERE pair = OLD.pair AND hidden = 1) THEN 1 ELSE 0 END
      )
  WHERE status = OLD.status;

  INSERT INTO order_status_counts(status, total_count, hidden_count)
  VALUES (
    NEW.status,
    1,
    CASE WHEN EXISTS (SELECT 1 FROM pair_stats WHERE pair = NEW.pair AND hidden = 1) THEN 1 ELSE 0 END
  )
  ON CONFLICT(status) DO UPDATE SET
    total_count = total_count + 1,
    hidden_count = hidden_count + excluded.hidden_count;
END;

CREATE TRIGGER IF NOT EXISTS trg_orders_counts_del
AFTER DELETE ON orders
BEGIN
  UPDATE order_status_counts
  SET total_count = MAX(0, total_count - 1),
      hidden_count = MAX(
        0,
        hidden_count - CASE WHEN EXISTS (SELECT 1 FROM pair_stats WHERE pair = OLD.pair AND hidden = 1) THEN 1 ELSE 0 END
      )
  WHERE status = OLD.status;
END;

CREATE TRIGGER IF NOT EXISTS trg_pair_stats_hidden_ins
AFTER INSERT ON pair_stats
WHEN COALESCE(NEW.hidden, 0) = 1
BEGIN
  UPDATE order_status_counts
  SET hidden_count = hidden_count + (
    SELECT COUNT(*) FROM orders WHERE pair = NEW.pair AND status = order_status_counts.status
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_pair_stats_hidden_del
AFTER DELETE ON pair_stats
WHEN COALESCE(OLD.hidden, 0) = 1
BEGIN
  UPDATE order_status_counts
  SET hidden_count = MAX(
    0,
    hidden_count - (
      SELECT COUNT(*) FROM orders WHERE pair = OLD.pair AND status = order_status_counts.status
    )
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_pair_stats_hidden_upd
AFTER UPDATE OF hidden ON pair_stats
WHEN COALESCE(OLD.hidden, 0) != COALESCE(NEW.hidden, 0)
BEGIN
  UPDATE order_status_counts
  SET hidden_count = MAX(
    0,
    hidden_count + (CASE WHEN COALESCE(NEW.hidden, 0) = 1 THEN 1 ELSE -1 END) * (
      SELECT COUNT(*) FROM orders WHERE pair = NEW.pair AND status = order_status_counts.status
    )
  );
END;
