-- Covering range index for analytics timeframe trader counts and time-bounded trade queries.
-- Replaces 2x full-table scans of trades (~400k rows) per /api/analytics summary call.
CREATE INDEX IF NOT EXISTS idx_trades_block_time_traders
  ON trades(block_time, pair, maker, taker);
