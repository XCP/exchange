export interface OhlcCandle {
  t: number
  o: number
  h: number
  l: number
  c: number
  v: number
  n: number // trade count (0 = gap-filled)
}
