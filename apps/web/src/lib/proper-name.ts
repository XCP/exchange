/**
 * The name an asset really goes by, given one typed in any capitals. A plain
 * name is always in capitals; a subasset's own are whatever `info`, the node's
 * answer about it, says. Never any other asset's name.
 */
export function properName(typed: string, info: string | null): string {
  if (!typed.includes('.')) return typed.toUpperCase()
  try {
    const real: unknown = JSON.parse(info ?? 'null')?.result?.asset_longname
    return typeof real === 'string' && real.toLowerCase() === typed.toLowerCase() ? real : typed
  } catch {
    return typed
  }
}
