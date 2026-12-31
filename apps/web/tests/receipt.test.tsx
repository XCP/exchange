// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useContext } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { Receipts } from '@/components/receipt'
import { ShowReceipt } from '@/lib/wallet/show-receipt'

vi.mock('@/components/home/card-art', () => ({ CardArt: () => null }))
vi.mock('@/components/home/live-table', () => ({ LiveDot: () => null, Digits: ({ children }: { children: string }) => children }))
vi.mock('@/lib/hooks/useReceipt', () => ({ useReceipt: () => ({ state: 'waiting', block: null }) }))
afterEach(cleanup)

function Form({ name }: { name: string }) {
  const show = useContext(ShowReceipt)
  const send = () => show?.({ txid: 'tx', at: 1, trade: { kind: 'buy', through: 'dispenser', asset: 'CARD', label: 'CARD', amount: 1, money: { amount: 0.001, label: 'BTC' } } })
  return <button onClick={send}>{name}</button>
}
const page = (form: string, about = 1) => <Receipts about={about}><Form key={form} name={form} /></Receipts>
const receipt = () => screen.queryByRole('region', { name: 'Receipt' })

it('keeps the receipt when the form under it is replaced, as when the seller sells out', () => {
  const { rerender } = render(page('dispenser'))
  fireEvent.click(screen.getByText('dispenser'))
  expect(receipt()?.textContent).toContain('Buying 1 CARD')
  rerender(page('order'))
  expect(receipt()).toBeTruthy()
  // A second press must not be able to pay twice.
  expect(screen.getByText('order').closest('[inert]')).toBeTruthy()
})

it('puts the receipt away for a new trade, or when something else is picked', () => {
  const { rerender } = render(page('form'))
  fireEvent.click(screen.getByText('form'))
  fireEvent.click(screen.getByRole('button', { name: 'New trade' }))
  expect(receipt()).toBeNull()
  expect(screen.getByText('form').closest('[inert]')).toBeNull()
  fireEvent.click(screen.getByText('form'))
  rerender(page('form', 2))
  expect(receipt()).toBeNull()
})
