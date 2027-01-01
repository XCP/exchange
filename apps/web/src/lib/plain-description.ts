/**
 * What an issuer wrote about an asset, when it is something to read. Most
 * descriptions are a link to a file, usually a dead one, or the asset's own
 * name again. Anything holding a link is left out altogether: it is a
 * stranger's text on our page, and should never point anyone anywhere.
 */
export function plainDescription(text: string | null | undefined, asset: string): string | null {
  const said = text?.replace(/\s+/g, ' ').trim()
  if (!said || said.length < 3 || said.toLowerCase() === asset.toLowerCase()) return null
  if (/:\/\/|^(stamp|data|ipfs|ord|ar|imgur|arweave)\b[:/]|^[{<[]|[{}<>]|=>|\(\)/i.test(said)) return null
  if (/[a-z0-9-]\.[a-z]{2,}(?![a-z])/i.test(said)) return null
  // One unbroken run is an id or a hash, not a sentence.
  return !said.includes(' ') && said.length > 24 ? null : said
}
