import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SWRConfig } from 'swr'
import { DisplayPreferencesProvider } from '@/lib/display-preferences'
import { writeRaw } from '@/lib/preferences'
import SettingsPage from '@/app/settings/page'
import { LimitWidget } from '@/components/limit-widget'
import { SwapWidget } from '@/components/swap-widget'
import { PoolManagePanel } from '@/components/pool/pool-manage-panel'
import { TradeForm } from '@/components/trade-form'
import { DispenseWidget } from '@/components/dispense-widget'
import { PortfolioAttached } from '@/components/portfolio/portfolio-attached'
import type { Dispenser } from '@/types/trading'
import type { PoolSummary, PoolAddressPosition } from '@/lib/hooks/usePools'

const mocks = vi.hoisted(() => ({
  compose: vi.fn(), describe: vi.fn(), fetcher: vi.fn(), divisible: true as boolean | undefined,
  balance: '1000000000', output: '100', quoteFailure: false, closing: new Set<string>(),
  asks: [] as unknown[], bids: [] as unknown[],
}));
vi.mock('@/lib/wallet/useCompose', () => ({ useCompose: () => ({ status: 'idle', describe: mocks.describe, composeOrder: mocks.compose, composePoolDeposit: mocks.compose, composePoolWithdraw: mocks.compose, composeDispense: mocks.compose, composeDispenser: mocks.compose, composeAttach: mocks.compose, composeDetach: mocks.compose, reset: vi.fn() }) }))
vi.mock('@/lib/wallet/wallet-context', () => ({ useWallet: () => ({ address: 'wallet', status: 'connected' }) }))
vi.mock('@/lib/wallet/useConnectFlow', () => ({ useConnectFlow: () => ({ start: vi.fn(), connecting: false }) }))
vi.mock('@/components/connect-cta', () => ({ ConnectCTA: (props: ComponentProps<'button'>) => <button {...props} /> }))
vi.mock('@/components/asset-select', () => ({ AssetSelect: ({ open, source, onSelect }: { open: boolean; source?: string; onSelect: (asset: string, longname: null) => void }) => open && source === 'holdings' ? <button onClick={() => onSelect('ASSET', null)}>Pick ASSET</button> : null }))
vi.mock('@/components/order-book-ladder', () => ({ OrderBookLadder: () => null }))
vi.mock('@/lib/hooks/useAssetInfo', () => ({ useAssetInfo: (asset: string) => ({ info: asset ? { divisible: asset === 'XCP' ? true : mocks.divisible } : null }) }))
vi.mock('@/lib/hooks/useBalance', () => ({ useBalance: () => ({ balance: Number(mocks.balance), balanceNormalized: mocks.balance }) }))
vi.mock('@/lib/hooks/usePairStats', () => ({ usePairStats: () => ({}) }))
vi.mock('@/lib/hooks/useOrderBook', () => ({ useOrderBook: () => ({ bids: [], asks: [], rawBids: mocks.bids, rawAsks: mocks.asks }) }))
vi.mock('@/lib/hooks/useNetworkInfo', () => ({ useXcpPrice: () => ({ xcpUsd: null }), useBtcPrice: () => null, useFeeRate: () => 1.56 }))
vi.mock('@/lib/hooks/useMempool', () => ({ useMempool: () => ({ entries: [] }), useDispensersInFlight: () => ({ buying: new Set(), closing: mocks.closing }) }))
vi.mock('@/lib/hooks/useBtcBalance', () => ({ useBtcBalance: () => ({ sats: 100000000 }) }))
vi.mock('@/lib/hooks/useAssetDispensers', () => ({ useAddressDispensers: () => ({ dispensers: [] }) }))
vi.mock('@/lib/hooks/useUtxoBalances', () => ({ useUtxoBalances: () => ({ balances: [], isLoading: false, mutate: vi.fn() }) }))
vi.mock('@/lib/sats-context', () => ({ useSatsMode: () => ({ satsMode: false }) }))
vi.mock('@/lib/api/client', () => ({
  fetcher: mocks.fetcher,
  counterpartyUrl: (path: string) => `https://fixture.invalid${path}`,
  dexUrl: (path: string) => `https://fixture.invalid/dex${path}`,
}))
vi.mock('@/lib/hooks/usePools', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/hooks/usePools')>(),
  usePoolByPair: () => ({ pool: null, isLoading: false }),
}))

function mount(children: ReactNode) {
  return render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false }}>{children}</SWRConfig>)
}
beforeEach(() => {
  mocks.compose.mockReset()
  mocks.describe.mockReset()
  mocks.divisible = true
  mocks.balance = '1000000000'
  mocks.output = '100'
  mocks.quoteFailure = false
  mocks.asks = []
  mocks.bids = []
  mocks.fetcher.mockReset().mockImplementation(async (url: string) => {
    if (mocks.quoteFailure) throw new Error('offline')
    if (url.includes('/quote/deposit')) return { result: { first_deposit: true, asset_a: 'ASSET', asset_b: 'XCP', quantity_a_required: null, quantity_b_required: null, quantity_minted_estimate: null } }
    return { result: { estimated_output: mocks.output, pool_output: mocks.output, book_output: 0, give_remaining: 0, price_impact: 0, fee_bps: 30 } }
  })
})
afterEach(cleanup)

const limitProps = { asset: 'ASSET', assetLabel: 'ASSET', quoteAsset: 'XCP', quoteLabel: 'XCP', onAssetChange: vi.fn(), onQuoteChange: vi.fn(), side: 'sell' as const, expiration: 5000 }
const swapProps = { giveAsset: 'XCP', getAsset: 'ASSET', giveLabel: 'XCP', getLabel: 'ASSET', onSelect: vi.fn(), onFlip: vi.fn(), slippage: 1, slippageAuto: false, onAutoSlippage: vi.fn(), feeRate: 1.56, expiration: 5000 }

describe('production trading forms', () => {
  it('keeps complete input drafts and serialized amounts canonical when display preferences change', async () => {
    writeRaw('numberLocale', null)
    writeRaw('fiatCurrency', null)
    mount(<DisplayPreferencesProvider><SettingsPage /><LimitWidget {...limitProps} seedPrice="1" /></DisplayPreferencesProvider>)
    const amount = screen.getByRole('textbox', { name: 'You sell' }) as HTMLInputElement
    await userEvent.type(amount, '0,5')
    await userEvent.selectOptions(screen.getByLabelText('Number format'), 'fr-FR')
    expect(amount.value).toBe('0,5')
    expect((screen.getByRole('button', { name: 'Enter an amount' }) as HTMLButtonElement).disabled).toBe(true)
    expect(mocks.compose).not.toHaveBeenCalled()
    await userEvent.clear(amount)
    await userEvent.type(amount, '100000000.00000001')
    await userEvent.selectOptions(screen.getByLabelText('Number format'), 'ja-JP')
    expect(amount.value).toBe('100000000.00000001')
    await userEvent.click(screen.getByRole('button', { name: /sell/i }))
    expect(mocks.compose).toHaveBeenCalledWith(expect.objectContaining({ give_quantity: '10000000000000001', get_quantity: '10000000000000001' }))
  })
  it('refuses invalid sequential and seeded amounts in Limit, then sends exact large digits', async () => {
    mount(<LimitWidget {...limitProps} seedPrice="1" seedAmount="1e5" />)
    const amount = screen.getByRole('textbox', { name: 'You sell' }) as HTMLInputElement
    expect(amount.value).toBe('1e5')
    const submit = screen.getByRole('button', { name: /sell/i }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    await userEvent.clear(amount)
    await userEvent.type(amount, '-5')
    await userEvent.click(submit)
    expect(mocks.compose).not.toHaveBeenCalled()
    await userEvent.clear(amount)
    await userEvent.type(amount, '100000000.00000001')
    await userEvent.click(submit)
    expect(mocks.compose).toHaveBeenCalledWith(expect.objectContaining({ give_quantity: '10000000000000001', get_quantity: '10000000000000001' }))
  })
  it('preserves indivisible hundreds in a percentage preset and refuses fractional drafts', async () => {
    mocks.divisible = false
    mocks.balance = '400'
    mount(<LimitWidget {...limitProps} seedPrice="1" />)
    await userEvent.click(screen.getByRole('button', { name: '25%' }))
    expect((screen.getByRole('textbox', { name: 'You sell' }) as HTMLInputElement).value).toBe('100')
    await userEvent.clear(screen.getByRole('textbox', { name: 'You sell' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'You sell' }), '0.5')
    expect((screen.getByRole('button', { name: /sell/i }) as HTMLButtonElement).disabled).toBe(true)
    expect(mocks.compose).not.toHaveBeenCalled()
  })
  it('does not quote malformed Swap drafts and sends exact raw digits after correction', async () => {
    mount(<SwapWidget {...swapProps} />)
    const amount = screen.getByRole('textbox', { name: 'You pay' })
    await userEvent.type(amount, '1e5')
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(mocks.fetcher).not.toHaveBeenCalled()
    expect(mocks.compose).not.toHaveBeenCalled()
    await userEvent.clear(amount)
    await userEvent.type(amount, '100000000.00000001')
    await waitFor(() => expect(mocks.fetcher).toHaveBeenCalledWith(expect.stringContaining('quantity=10000000000000001')))
    const submit = await screen.findByRole('button', { name: 'Buy ASSET' }) as HTMLButtonElement
    await waitFor(() => expect(submit.disabled).toBe(false))
    await userEvent.click(submit)
    await waitFor(() => expect(mocks.compose).toHaveBeenCalledWith(expect.objectContaining({ give_quantity: '10000000000000001', get_quantity: '99', fee_rate: 1.56 })))
  })
  it('blocks Swap when the last-moment quote cannot be confirmed', async () => {
    mount(<SwapWidget {...swapProps} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'You pay' }), '1')
    const submit = await screen.findByRole('button', { name: 'Buy ASSET' }) as HTMLButtonElement
    await waitFor(() => expect(submit.disabled).toBe(false))
    mocks.quoteFailure = true
    await userEvent.click(submit)
    await screen.findByText('Price changed')
    expect(mocks.compose).not.toHaveBeenCalled()
  })
  it('abandons a pending Swap recheck when the user changes the draft', async () => {
    mount(<SwapWidget {...swapProps} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'You pay' }), '1')
    const submit = await screen.findByRole('button', { name: 'Buy ASSET' }) as HTMLButtonElement
    await waitFor(() => expect(submit.disabled).toBe(false))
    let resolve: (result: unknown) => void = () => {}
    mocks.fetcher.mockImplementationOnce(() => new Promise((done) => { resolve = done }))
    await userEvent.click(submit)
    await userEvent.type(screen.getByRole('textbox', { name: 'You pay' }), 'e5')
    await act(async () => { resolve({ result: { estimated_output: '100', pool_output: '100', book_output: 0, give_remaining: 0, price_impact: 0 } }) })
    expect(mocks.compose).not.toHaveBeenCalled()
    expect((screen.getByRole('textbox', { name: 'You pay' }) as HTMLInputElement).value).toBe('1e5')
  })
  it('flips an indivisible quote of 100 into a draft of 100', async () => {
    mocks.divisible = false
    mount(<SwapWidget {...swapProps} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'You pay' }), '1')
    await screen.findByRole('button', { name: 'Buy ASSET' })
    await userEvent.click(screen.getByRole('button', { name: 'Flip direction' }))
    expect((screen.getByRole('textbox', { name: 'You pay' }) as HTMLInputElement).value).toBe('100')
  })
  it('works an amount wanted back to what it takes, and signs that', async () => {
    // Ten thousand of ASSET per XCP, flat.
    mocks.fetcher.mockImplementation(async (url: string) => {
      const give = BigInt(/quantity=(\d+)/.exec(url)![1])
      return { result: { estimated_output: String(give * 10_000n), pool_output: String(give * 10_000n), book_output: 0, give_remaining: 0, price_impact: 0 } }
    })
    mount(<SwapWidget {...swapProps} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'You get' }), '25000')
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'You pay' }) as HTMLInputElement).value).toBe('2.5'), { timeout: 3000 })
    const submit = await screen.findByRole('button', { name: 'Buy ASSET' }) as HTMLButtonElement
    await waitFor(() => expect(submit.disabled).toBe(false))
    await userEvent.click(submit)
    await waitFor(() => expect(mocks.compose).toHaveBeenCalledWith(expect.objectContaining({ give_quantity: '250000000', get_quantity: '2475000000000' })))
  })
  it('cannot be submitted while an amount wanted is still being worked out', async () => {
    mount(<SwapWidget {...swapProps} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'You pay' }), '1')
    await waitFor(() => expect((screen.getByRole('button', { name: 'Buy ASSET' }) as HTMLButtonElement).disabled).toBe(false))
    mocks.fetcher.mockImplementation(() => new Promise(() => {}))
    await userEvent.type(screen.getByRole('textbox', { name: 'You get' }), '5')
    await userEvent.click(screen.getByRole('button', { name: 'Getting price…' }))
    expect(mocks.compose).not.toHaveBeenCalled()
  })
  it('never asks for more than the typed total covers in Limit', async () => {
    mocks.divisible = false
    mount(<LimitWidget {...limitProps} side="buy" seedPrice="50" />)
    const pay = screen.getByRole('textbox', { name: 'You pay' }) as HTMLInputElement
    await userEvent.type(pay, '110')
    expect((screen.getByRole('textbox', { name: 'You get' }) as HTMLInputElement).value).toBe('2')
    await userEvent.click(screen.getByRole('button', { name: 'Place buy order' }))
    expect(pay.value).toBe('100')
    expect(mocks.compose).toHaveBeenCalledWith(expect.objectContaining({ give_quantity: '10000000000', get_quantity: '2' }))
  })
  it('asks for the price of a single card once, as the amount paid', async () => {
    mocks.divisible = false
    mount(<LimitWidget {...limitProps} side="buy" />)
    const get = await screen.findByRole('textbox', { name: 'You get' }) as HTMLInputElement
    expect(get.value).toBe('1')
    expect(screen.queryByRole('textbox', { name: 'Price each' })).toBeNull()
    await userEvent.type(screen.getByRole('textbox', { name: 'You pay' }), '65')
    expect(get.value).toBe('1')
    await userEvent.click(screen.getByRole('button', { name: 'Place buy order' }))
    expect(mocks.compose).toHaveBeenLastCalledWith(expect.objectContaining({ give_quantity: '6500000000', get_quantity: '1' }))
    await userEvent.clear(get)
    await userEvent.type(get, '3')
    expect((screen.getByRole('textbox', { name: 'Price each' }) as HTMLInputElement).value).toBe('65')
    await userEvent.click(screen.getByRole('button', { name: 'Place buy order' }))
    expect(mocks.compose).toHaveBeenLastCalledWith(expect.objectContaining({ give_quantity: '19500000000', get_quantity: '3' }))
    expect(mocks.describe).toHaveBeenLastCalledWith({ kind: 'buy', through: 'order', asset: 'ASSET', label: 'ASSET', amount: 3, money: { amount: 195, label: 'XCP' } })
  })
  /** Someone else's open order for whole cards. */
  const selling = (cards: number, xcp: number) => ({ status: 'open', give_asset: 'ASSET', get_asset: 'XCP', give_quantity: cards, give_remaining: cards, get_quantity: xcp * 1e8, get_remaining: xcp * 1e8, give_asset_info: { divisible: false }, get_asset_info: { divisible: true } })
  it('opens on the floor price and follows the amount to the next seller close to it', async () => {
    mocks.divisible = false
    mocks.asks = [selling(1, 50), selling(5, 260), selling(1, 5000)]
    mount(<LimitWidget {...limitProps} side="buy" seedAmount="1" />)
    expect((screen.getByRole('textbox', { name: 'You pay' }) as HTMLInputElement).value).toBe('50')
    await userEvent.click(screen.getByRole('button', { name: 'Buy ASSET' }))
    expect(mocks.compose).toHaveBeenLastCalledWith(expect.objectContaining({ give_quantity: '5000000000', get_quantity: '1' }))
    const get = screen.getByRole('textbox', { name: 'You get' })
    await userEvent.clear(get)
    await userEvent.type(get, '3')
    expect((screen.getByRole('textbox', { name: 'Price each' }) as HTMLInputElement).value).toBe('52')
    await userEvent.clear(get)
    await userEvent.type(get, '9')
    expect((screen.getByRole('textbox', { name: 'Price each' }) as HTMLInputElement).value).toBe('52')
    expect(screen.getByText(/now, rest waits/)).toBeTruthy()
  })
  it('leaves a price that was typed alone, whatever the amount', async () => {
    mocks.divisible = false
    mocks.asks = [selling(1, 50), selling(5, 260)]
    mount(<LimitWidget {...limitProps} side="buy" seedAmount="2" />)
    const each = screen.getByRole('textbox', { name: 'Price each' }) as HTMLInputElement
    await userEvent.clear(each)
    expect(each.value).toBe('')
    await userEvent.type(each, '40')
    const get = screen.getByRole('textbox', { name: 'You get' })
    await userEvent.clear(get)
    await userEvent.type(get, '6')
    expect(each.value).toBe('40')
    expect(screen.getByRole('button', { name: 'Place buy order' })).toBeTruthy()
  })
  it('opens at one with no price when nobody wants to buy', async () => {
    mocks.divisible = false
    mocks.asks = [selling(1, 50)]
    mount(<LimitWidget {...limitProps} side="sell" seedPrice="" seedAmount="1" />)
    expect((screen.getByRole('textbox', { name: 'You sell' }) as HTMLInputElement).value).toBe('1')
    expect((screen.getByRole('textbox', { name: 'You get' }) as HTMLInputElement).value).toBe('')
    expect((screen.getByRole('button', { name: 'Enter a price' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('does not call a list that failed to load an empty one', async () => {
    const retry = vi.fn()
    mount(<DispenseWidget asset="ASSET" assetLabel="ASSET" dispensers={[]} dispensersLoading={false} onRetry={retry} pinnedAddress={null} mode="buy" feeRate={1.56} />)
    expect(screen.queryAllByText('None for sale')).toHaveLength(0)
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalled()
  })
  it('keeps the price of the offer that was picked, however dear the others are', async () => {
    mocks.divisible = false
    mocks.asks = [selling(1, 15)]
    mount(<LimitWidget {...limitProps} side="buy" seedPrice="4.2" seedAmount="1" unconfirmed />)
    expect((screen.getByRole('textbox', { name: 'You pay' }) as HTMLInputElement).value).toBe('4.2')
    const get = screen.getByRole('textbox', { name: 'You get' })
    await userEvent.clear(get)
    await userEvent.type(get, '2')
    expect((screen.getByRole('textbox', { name: 'Price each' }) as HTMLInputElement).value).toBe('15')
  })
  it('prices a typed amount by the total typed after it, and never changes the amount', async () => {
    mocks.divisible = false
    mocks.asks = [selling(9, 9)]
    mount(<LimitWidget {...limitProps} side="sell" seedAmount="1" />)
    const sell = screen.getByRole('textbox', { name: 'You sell' }) as HTMLInputElement
    await userEvent.clear(sell)
    await userEvent.type(sell, '2')
    await userEvent.clear(screen.getByRole('textbox', { name: 'Price each' }))
    await userEvent.type(sell, '0')
    const get = screen.getByRole('textbox', { name: 'You get' })
    for (const [total, each] of [['30', '1.5'], ['40', '2']]) {
      await userEvent.clear(get)
      await userEvent.type(get, total)
      await userEvent.tab()
      expect(sell.value).toBe('20')
      expect((screen.getByRole('textbox', { name: 'Price each' }) as HTMLInputElement).value).toBe(each)
    }
  })
  it('takes two amounts as the price when nobody has named one', async () => {
    mocks.divisible = false
    mount(<LimitWidget {...limitProps} side="sell" seedPrice="" seedAmount="3" />)
    await userEvent.type(screen.getByRole('textbox', { name: 'You get' }), '10')
    await userEvent.tab()
    expect((screen.getByRole('textbox', { name: /price/i }) as HTMLInputElement).value).toBe('3.33333334')
    await userEvent.click(screen.getByRole('button', { name: 'Place sell order' }))
    expect(mocks.compose).toHaveBeenLastCalledWith(expect.objectContaining({ give_quantity: '3', get_quantity: '1000000002' }))
  })
  it('lists a single card in a dispenser at the amount wanted for it', async () => {
    mocks.divisible = false
    mount(<DispenseWidget asset="ASSET" assetLabel="ASSET" dispensers={[]} dispensersLoading={false} pinnedAddress={null} mode="sell" feeRate={1.56} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'You get' }), '0.0001')
    await userEvent.click(screen.getByRole('button', { name: 'Open dispenser' }))
    expect(mocks.compose).toHaveBeenLastCalledWith(expect.objectContaining({ give_quantity: '1', escrow_quantity: '1', mainchainrate: '10000' }))
    expect(mocks.describe).toHaveBeenLastCalledWith({ kind: 'sell', through: 'listing', asset: 'ASSET', label: 'ASSET', amount: 1, money: { amount: 0.0001, label: 'BTC', each: false } })
  })
  it('quotes and composes pool deposits without crossing a double or removing punctuation', async () => {
    mount(<PoolManagePanel pool={null} position={null} walletStatus="connected" address="wallet" slippagePercent={1} feeRate={1.56} legA="ASSET" legB="XCP" />)
    const first = screen.getAllByRole('textbox')[0]
    await userEvent.type(first, '0,5')
    expect(mocks.fetcher).not.toHaveBeenCalled()
    await userEvent.clear(first)
    await userEvent.type(first, '100000000.00000001')
    await waitFor(() => expect(mocks.fetcher).toHaveBeenCalledWith(expect.stringContaining('quantity=10000000000000001')))
    await waitFor(() => expect(screen.getAllByRole('textbox').length).toBe(2))
    await userEvent.type(screen.getAllByRole('textbox')[1], '0.00000001')
    const submit = screen.getByRole('button', { name: 'Create pool & deposit' }) as HTMLButtonElement
    await waitFor(() => expect(submit.disabled).toBe(false))
    await userEvent.click(submit)
    await waitFor(() => expect(mocks.compose).toHaveBeenCalledWith(expect.objectContaining({ quantity_a: '10000000000000001', quantity_b: '1', min_lp_quantity: '0', fee_rate: 1.56 })))
  })
  it('works a deposit out from either side, and from what both balances can match', async () => {
    mocks.divisible = false
    mocks.balance = '50'
    const pool = { lp_asset: 'A1', asset_a: 'ASSET', asset_b: 'XCP', reserve_a_raw: 100, reserve_b_raw: 30_000_000_000 } as unknown as PoolSummary
    mocks.fetcher.mockResolvedValue({ result: { first_deposit: false, asset_a: 'ASSET', asset_b: 'XCP', quantity_a_required: '4', quantity_b_required: '1200000000', quantity_minted_estimate: '1000' } })
    mount(<PoolManagePanel pool={pool} position={null} walletStatus="connected" address="wallet" slippagePercent={1} feeRate={1.56} legA="XCP" legB="ASSET" />)
    const [xcp, token] = screen.getAllByRole('textbox') as HTMLInputElement[]
    await userEvent.type(token, '4')
    expect(xcp.value).toBe('12')
    await userEvent.clear(token)
    await userEvent.type(token, '1.5')
    expect(xcp.value).toBe('')
    await userEvent.clear(xcp)
    await userEvent.type(xcp, '60')
    await userEvent.click(screen.getByRole('button', { name: 'Use the most' }))
    expect(xcp.value).toBe('50')
    expect(token.value).toBe('16')
  })
  it('the legacy TradeForm submit path no longer round-trips through Number', async () => {
    function Legacy() {
      const [amount, setAmount] = useState('100000000.00000001')
      const [price, setPrice] = useState('1')
      return <TradeForm baseSymbol="ASSET" quoteSymbol="XCP" baseDivisible quoteDivisible tradeTab="sell" setTradeTab={vi.fn()} amountInput={amount} setAmountInput={setAmount} priceInput={price} setPriceInput={setPrice} />
    }
    mount(<Legacy />)
    const submit = screen.getAllByRole('button', { name: /sell/i }).at(-1)!
    await userEvent.click(submit)
    expect(mocks.compose).toHaveBeenCalledWith(expect.objectContaining({ give_quantity: '10000000000000001', get_quantity: '10000000000000001' }))
  })
  it('withdraws exact LP raw units and maps each mixed-divisibility minimum by asset name', async () => {
    mocks.divisible = false
    const pool = { lp_asset: 'A123456789123456789', asset_a: 'ASSET', asset_b: 'XCP' } as PoolSummary
    const position = { pool, address: 'wallet', balance: { balance_raw: '10000000000000001', balance: 100000000 } } as unknown as PoolAddressPosition
    mocks.fetcher.mockResolvedValue({ result: { pool_exists: true, asset_a: 'ASSET', asset_b: 'XCP', quantity_a_estimate: '100', quantity_b_estimate: '200000000' } })
    mount(<PoolManagePanel pool={pool} position={position} walletStatus="connected" address="wallet" slippagePercent={1} feeRate={1.56} legA="XCP" legB="ASSET" tab="withdraw" />)
    await userEvent.click(screen.getByRole('button', { name: 'Max' }))
    await waitFor(() => expect(mocks.fetcher).toHaveBeenCalledWith(expect.stringContaining('quantity=10000000000000001')))
    await screen.findByText(/1\.98 XCP \+ 99 ASSET/)
    const submit = screen.getByRole('button', { name: 'Withdraw liquidity' }) as HTMLButtonElement
    await waitFor(() => expect(submit.disabled).toBe(false))
    await userEvent.click(submit)
    await waitFor(() => expect(mocks.compose).toHaveBeenCalledWith({ lp_asset: pool.lp_asset, quantity: '10000000000000001', min_quantity_a: '99', min_quantity_b: '198000000', fee_rate: 1.56 }))
  })
  it('requires correcting fractional indivisible dispenser purchases before paying BTC', async () => {
    mocks.divisible = false
    const dispenser = { asset: 'ASSET', source: 'seller', tx_hash: 'hash', give_quantity: 1, give_remaining: 1000, give_quantity_normalized: '1', satoshirate: 1000 } as unknown as Dispenser
    mount(<DispenseWidget asset="ASSET" assetLabel="ASSET" dispensers={[dispenser]} dispensersLoading={false} pinnedAddress={null} mode="buy" feeRate={1.56} />)
    const input = screen.getByRole('textbox', { name: 'You get' })
    await userEvent.type(input, '1.5')
    const submit = screen.getByRole('button', { name: /enter an amount|buy asset/i }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    await userEvent.clear(input)
    await userEvent.type(input, '100')
    await userEvent.click(submit)
    expect(mocks.compose).toHaveBeenCalledWith({ dispenser: 'seller', quantity: '100000', fee_rate: 1.56 })
  })
  it('spends no more bitcoin than was typed, and pays for whole ones exactly', async () => {
    mocks.divisible = false
    const dispenser = { asset: 'ASSET', source: 'seller', tx_hash: 'hash', give_quantity: 1, give_remaining: 1000, give_quantity_normalized: '1', satoshirate: 1000 } as unknown as Dispenser
    mount(<DispenseWidget asset="ASSET" assetLabel="ASSET" dispensers={[dispenser]} dispensersLoading={false} pinnedAddress={null} mode="buy" feeRate={1.56} />)
    const pay = screen.getByRole('textbox', { name: 'You pay' }) as HTMLInputElement
    await userEvent.type(pay, '0.000055')
    expect((screen.getByRole('textbox', { name: 'You get' }) as HTMLInputElement).value).toBe('5')
    await userEvent.click(screen.getByRole('button', { name: 'Buy ASSET' }))
    expect(pay.value).toBe('0.00005000')
    expect(mocks.compose).toHaveBeenCalledWith({ dispenser: 'seller', quantity: '5000', fee_rate: 1.56 })
    expect(mocks.describe).toHaveBeenLastCalledWith({ kind: 'buy', through: 'dispenser', asset: 'ASSET', label: 'ASSET', amount: 5, money: { amount: 0.00005, label: 'BTC' } })
  })
  it('says when a big amount goes past the cheapest seller to a far dearer one', async () => {
    const d = (tx_hash: string, satoshirate: number, left: number) => ({ asset: 'ASSET', source: tx_hash, tx_hash, give_quantity: 1, give_remaining: left, give_quantity_normalized: '1', satoshirate, price_normalized: String(satoshirate / 1e8) }) as unknown as Dispenser
    mount(<DispenseWidget asset="ASSET" assetLabel="ASSET" dispensers={[d('cheap', 1000, 50), d('dear', 10000, 900)]} dispensersLoading={false} pinnedAddress={null} mode="buy" feeRate={1.56} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'You get' }), '60')
    expect(screen.getByText('10x the cheapest price')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Buy 50' }))
    expect(screen.queryByText(/the cheapest price/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Buy ASSET' }))
    expect(mocks.compose).toHaveBeenCalledWith({ dispenser: 'cheap', quantity: '50000', fee_rate: 1.56 })
  })
  it('goes around a dispenser that is closing, and warns when it was chosen', async () => {
    mocks.divisible = false
    const d = (source: string, satoshirate: number) => ({ asset: 'ASSET', source, tx_hash: source, give_quantity: 1, give_remaining: 5, give_quantity_normalized: '1', satoshirate, price_normalized: String(satoshirate / 1e8) }) as unknown as Dispenser
    mocks.closing.add('cheap')
    const props = { asset: 'ASSET', assetLabel: 'ASSET', dispensers: [d('cheap', 1000), d('dear', 1050)], dispensersLoading: false, mode: 'buy' as const, feeRate: 1.56 }
    try {
      mount(<DispenseWidget {...props} pinnedAddress={null} />)
      await userEvent.type(screen.getByRole('textbox', { name: 'You get' }), '1')
      await userEvent.click(screen.getByRole('button', { name: 'Buy ASSET' }))
      expect(mocks.compose).toHaveBeenLastCalledWith(expect.objectContaining({ dispenser: 'dear', quantity: '1050' }))
      expect(screen.queryByText(/Seller is closing/)).toBeNull()
      cleanup()
      mount(<DispenseWidget {...props} pinnedAddress="cheap" />)
      await userEvent.type(screen.getByRole('textbox', { name: 'You get' }), '1')
      expect(screen.getByText(/Seller is closing/)).toBeTruthy()
    } finally {
      mocks.closing.clear()
    }
  })
  it('refuses a dispenser purchase the wallet cannot cover', async () => {
    mocks.divisible = false
    const dispenser = { asset: 'ASSET', source: 'seller', tx_hash: 'hash', give_quantity: 1, give_remaining: 1000, give_quantity_normalized: '1', satoshirate: 60000000 } as unknown as Dispenser
    mount(<DispenseWidget asset="ASSET" assetLabel="ASSET" dispensers={[dispenser]} dispensersLoading={false} pinnedAddress={null} mode="buy" feeRate={1.56} />)
    await userEvent.type(screen.getByRole('textbox', { name: 'You pay' }), '2')
    const submit = screen.getByRole('button', { name: 'Not enough BTC' }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    expect((screen.getByRole('textbox', { name: 'You get' }) as HTMLInputElement).value).toBe('3')
    await userEvent.click(screen.getByRole('button', { name: 'Buy 1' }))
    expect((screen.getByRole('textbox', { name: 'You pay' }) as HTMLInputElement).value).toBe('0.60000000')
  })
  it('retains a malformed Attach draft and sends an exact corrected quantity', async () => {
    mount(<PortfolioAttached address="wallet" mine />)
    await userEvent.click(screen.getByRole('button', { name: 'Attach a token' }))
    await userEvent.click(screen.getByRole('button', { name: /^Select\s*▾/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Pick ASSET' }))
    const input = screen.getByRole('textbox', { name: 'Amount' })
    await userEvent.type(input, '-5')
    const submit = screen.getByRole('button', { name: 'Attach' }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    await userEvent.clear(input)
    await userEvent.type(input, '100000000.00000001')
    await userEvent.click(submit)
    expect(mocks.compose).toHaveBeenCalledWith({ asset: 'ASSET', quantity: '10000000000000001' })
  })
})
