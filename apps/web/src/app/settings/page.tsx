'use client'

import { CURRENCIES, NUMBER_LOCALES, isCurrency, isNumberPreference } from '@/lib/display-format'
import { PageShell } from '@/components/browse/page-shell'
import { PANEL } from '@/components/home/live-table'
import { useDisplayPreferences } from '@/lib/display-preferences'

export default function SettingsPage() {
  const preferences = useDisplayPreferences()
  const selectClass = 'mt-2 block h-12 w-full rounded-2xl bg-zinc-800 px-4 text-zinc-100'
  return (
    <PageShell title="Settings" lead="How numbers and money are shown to you, on this device.">
      <div className={`max-w-[32rem] space-y-6 [&>*]:px-2 ${PANEL}`}>
      <div className="text-zinc-400"><label htmlFor="display-number-format">Number format</label>
        <select id="display-number-format" className={selectClass} value={preferences.numberPreference} onChange={event => { if (isNumberPreference(event.target.value)) preferences.setNumberPreference(event.target.value) }}>
          <option value="auto">As in English</option>
          {NUMBER_LOCALES.map(locale => <option key={locale} value={locale}>{locale} · {new Intl.NumberFormat(locale).format(1234.56)}</option>)}
        </select>
      </div>
      <div className="text-zinc-400"><label htmlFor="display-fiat-currency">Fiat display currency</label>
        <select id="display-fiat-currency" className={selectClass} value={preferences.currency} onChange={event => { if (isCurrency(event.target.value)) preferences.setCurrency(event.target.value) }}>
          {CURRENCIES.map(code => <option key={code}>{code}</option>)}
        </select>
      </div>
      <p className="text-zinc-400" role="status">
        {preferences.currency !== preferences.displayedCurrency
          ? `${preferences.currency} conversion is unavailable. Values are shown and labeled in USD.`
          : `Fiat values are shown in ${preferences.displayedCurrency}.${preferences.fxDate ? ` Reference rates: ${preferences.fxDate}.` : ''}`}
      </p>
      <p className="text-pretty text-zinc-400">When you type an amount or a price, always use a point for decimals and nothing between thousands, as in 1234.56.</p>
      </div>
    </PageShell>
  )
}
