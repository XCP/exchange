# How numbers read

One set of rules for every number a person reads, in `lib/read-number.ts`. It does not apply to anything typed, signed or copied: those stay exact, in full, through `utils/numeric`.

A row answers three questions, in this order, and each has one unit.

| Question | Unit | Rule | Examples |
|---|---|---|---|
| What does one cost? | the currency it trades in | Four digits. Bitcoin is in sats below 1,000,000 sats, in BTC from there. Small prices are printed in full with their leading zeros in grey. | `5,650 sats`, `0.0002115 XCP`, `0.00000929 XCP`, `1 XCP` |
| How many? | the asset | Whole from 1,000, two decimals and a letter from a million, four digits below. Always rounded down. | `4`, `69.59`, `251,536`, `1.21M` |
| What is it worth? | the reader's currency | Cents below 1,000, whole from there, a letter from a million. The price of a single unit keeps two real digits below a cent. | `$2.90`, `$1,153`, `$10.4M`, `<$0.01`, `$0.0041` each |

- **Worth is the only number that compares across rows.** One trade is in XCP and the next in BTC, so that column is always money, at the latest XCP and BTC prices.
- **Never past eight decimals.** XCP and BTC stop there, so a ninth digit is arithmetic, not a price. Hovering still gives the full ratio.
- **No padding.** `1 XCP`, not `1.00000000 XCP`. Padded, every price looks alike. Forms and confirmations, where people commit, keep every decimal.
- **Money only where there is a real price.** XCP and BTC have one. Anything priced in another asset shows `–` rather than a guess chained through a thin market.
- **Never one number in two units.** `0.00005650 BTC` beside `5,650 sats` is the same fact twice.
- **Units are quiet, numbers line up.** Unit in grey after the number, digits tabular, columns right aligned.
- **No subscript zeros.** `0.0₅9293` is short, but it reads as `0.059`, and being wrong by thousands costs more than the space.
- **Colour means direction only:** green for buying or up, red for selling or down.
- **Change is one decimal with an arrow,** and none from 100%.
- **Missing is `–`.** Never `0`, `N/A` or a blank.
- **The exact figure is one hover away** wherever a number was shortened.
