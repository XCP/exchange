
/**
 * What KIND of thing an asset is, so the page can stop treating a 1-of-1 card
 * and a currency as the same object.
 *
 * Every kind here is a fact about the asset's FORM, not about how much it has
 * traded. That is a deliberate correction. The previous ladder ended in
 * `token` (3+ trades) and `thin` (fewer), which meant the column answered two
 * unrelated questions at once and the answer to the second one was already in
 * the Trades column beside it. Worse, it made `token` an activity bucket
 * wearing a form name: MEGACORN is indivisible with a supply in the tens of
 * thousands and was labelled a Token purely for having traded.
 *
 * Measured against production (22,493 assets): 92% of Counterparty is
 * indivisible, so a single Collectible kind covered 89% of the network and
 * filtered almost nothing. Splitting on supply is what makes it useful — a
 * 1-of-1 and a run of 300 are different things to want.
 *
 * `currency` is the one ROLE in the list and it outranks form, because being
 * what other markets are priced in is the more important fact about an asset
 * that is both. XCP is divisible and would otherwise read as a Token.
 */
export type AssetKind = 'currency' | 'token' | 'edition' | 'one_of_one'
