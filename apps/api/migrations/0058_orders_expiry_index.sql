-- The expired orders page lists the latest to expire first. Without this it sorts
-- every expired order (~190k) to show 25.
CREATE INDEX IF NOT EXISTS idx_orders_status_expire
  ON orders(status, expire_index DESC);
