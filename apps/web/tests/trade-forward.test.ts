import { describe, expect, it } from 'vitest'
import { forwardTrade } from '@/lib/trade-forward'
import { planFromLink, tradeHref, withoutTrade } from '@/lib/trade-link'
import type { TradePlan } from '@/lib/trade-plan'

describe('links to the old form pages', () => {
  it.each([
    ['swap', undefined, '/'],
    ['swap', ['pepecash'], '/PEPECASH?side=buy&way=swap'],
    ['swap', ['XCP', 'PEPECASH'], '/PEPECASH?side=buy&way=swap'],
    ['swap', ['PEPECASH', 'XCP'], '/PEPECASH?side=sell&way=swap'],
    ['swap', ['PEPECASH', 'BITCORN'], '/BITCORN?side=buy&way=swap&with=PEPECASH'],
    ['swap', ['BTC', 'XCP'], '/XCP?side=buy&way=btc'],
    ['limit', undefined, '/'],
    ['limit', ['RAREPEPE', 'XCP'], '/RAREPEPE?side=buy&way=limit'],
    ['buy', undefined, '/XCP?side=buy&way=btc'],
    ['sell', ['SOUNDGARDEN.Black_Hole_Sun'], '/SOUNDGARDEN.Black_Hole_Sun?side=sell&way=btc'],
  ] as const)('%s %j', (form, segments, to) => expect(forwardTrade(form, segments as string[] | undefined)).toBe(to))

  it('keep the seller and the price they named', () => {
    expect(forwardTrade('buy', ['XCP'], { address: 'bc1q' })).toBe('/XCP?side=buy&way=btc&seller=bc1q')
    expect(forwardTrade('limit', ['RAREPEPE', 'PEPECASH'], { side: 'sell', price: '5', amount: '2' })).toBe('/RAREPEPE?side=sell&way=limit&with=PEPECASH&price=5&amount=2')
  })
})

function planHref(plan: TradePlan): string {
  switch (plan.kind) {
    case 'order': return tradeHref(plan.label, { side: plan.side, way: 'limit', against: plan.quote, price: plan.price, amount: plan.amount })
    case 'dispenser': return tradeHref(plan.label, { side: 'buy', way: 'btc', seller: plan.address })
    case 'buy': return tradeHref(plan.label, { side: 'buy', way: 'btc' })
    case 'vend': return tradeHref(plan.label, { side: 'sell', way: 'btc' })
    case 'swap': return plan.get === 'XCP'
      ? tradeHref(plan.giveLabel, { side: 'sell', way: 'swap' })
      : tradeHref(plan.getLabel, { side: 'buy', way: 'swap', against: plan.give })
  }
}

describe('a trade put in a link', () => {
  const plans: TradePlan[] = [
    { kind: 'order', side: 'sell', asset: 'GUNSNPEPES', label: 'GUNSNPEPES', quote: 'XCP', quoteLabel: 'XCP', price: '50.00000001', amount: '1' },
    { kind: 'dispenser', asset: 'XCP', label: 'XCP', address: 'bc1q' },
    { kind: 'buy', asset: 'PEPECASH', label: 'PEPECASH' },
    { kind: 'vend', asset: 'PEPECASH', label: 'PEPECASH' },
    { kind: 'swap', give: 'PEPECASH', giveLabel: 'PEPECASH', get: 'BITCORN', getLabel: 'BITCORN' },
    { kind: 'swap', give: 'PEPECASH', giveLabel: 'PEPECASH', get: 'XCP', getLabel: 'XCP' },
  ]
  it.each(plans)('comes back out the same: $kind', (plan) => {
    const url = new URL(planHref(plan), 'https://x')
    const asset = decodeURIComponent(url.pathname.slice(1))
    expect(planFromLink(url.searchParams, asset, asset)).toEqual(plan)
    expect(withoutTrade(`${url.href}&as=holder#activity`)).toBe(`${url.pathname}?as=holder#activity`)
  })
  it('asks for nothing when the link is a plain one', () => {
    expect(planFromLink(new URLSearchParams(), 'PEPECASH', 'PEPECASH')).toBeNull()
    expect(tradeHref('PEPECASH')).toBe('/PEPECASH')
  })
})
