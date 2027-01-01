/** A Bitcoin address, as far as its letters can tell. */
export const isAddress = (text: string) => /^(?:[13][a-km-zA-HJ-NP-Z1-9]{25,34}|bc1[ac-hj-np-z02-9]{11,71})$/.test(text)

/** An address as typed or pasted: newer ones may be written in capitals. */
export const readAddress = (text: string) => {
  const clean = text.trim().replace(/^bitcoin:/i, '').replace(/\?.*$/, '')
  return /^bc1/i.test(clean) ? clean.toLowerCase() : clean
}
