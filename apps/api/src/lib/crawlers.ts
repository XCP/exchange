// Bulk scrapers and SEO backlink crawlers that burn D1 read quota without
// serving real users. Legitimate search engines (Googlebot, Bingbot, Applebot),
// social unfurlers (Twitterbot, Discordbot, facebookexternalhit), AI search
// bots (Claude-SearchBot, OAI-SearchBot, PerplexityBot), wallets, and market
// aggregators remain allowed.
const BLOCKED_SCRAPERS =
  /Baiduspider|meta-webindexer|Meta-ExternalAgent|Reflectionbot|SERankingBacklinksBot|Bytespider|CCBot|PetalBot|BLEXBot|DataForSeoBot|Amazonbot|loti-commoncrawl|AhrefsBot|SemrushBot|MJ12bot|DotBot/i;

export function isBlockedScraper(userAgent: string | null | undefined): boolean {
  return Boolean(userAgent && BLOCKED_SCRAPERS.test(userAgent));
}

/**
 * Reject obvious scanner/probe path segments (e.g. `.ENV.GCP`, `%2F.ENV`,
 * traversal paths, control characters, whitespace) before querying D1, while
 * preserving all valid Counterparty asset names, numeric `A...` IDs, and
 * subasset longnames (`PARENT.child`).
 */
export function isValidAssetParam(raw: string): boolean {
  if (!raw || raw.length > 250) return false;
  if (raw.startsWith(".") || raw.endsWith(".")) return false;
  if (/[\s/\\?%#"'`<>|]/.test(raw)) return false;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  return true;
}
