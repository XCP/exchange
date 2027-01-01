import { expect, it } from 'vitest'
import { trend } from '@/lib/trend'

const daily = (count: number, odd = -1) => Array.from({ length: count }, (_, day) => ({ time: day * 86_400, value: day === odd ? 9_000 : 10 }))

it('passes one odd sale by', () => {
  for (const point of trend(daily(20, 5))) expect(point.value).toBeCloseTo(10)
})

it('counts twenty at once as one day', () => {
  const burst = Array.from({ length: 20 }, () => ({ time: 5 * 86_400, value: 500 }))
  for (const point of trend([...daily(5), ...burst, ...daily(20).slice(6)])) expect(point.value).toBeCloseTo(10)
})

it('follows a change that lasts', () => {
  const points = trend(daily(30).map((p, i) => ({ ...p, value: i < 15 ? 10 : 40 })))
  expect(points[0].value).toBeCloseTo(10)
  expect(points.at(-1)!.value).toBeCloseTo(40)
})

it('draws nothing from a handful of days', () => {
  expect(trend(daily(14))).toEqual([])
})
