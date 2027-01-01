import 'server-only'
import { ImageResponse } from 'next/og'

export const SHARE_SIZE = { width: 1200, height: 630 }
const CDN = 'https://cdn.xcp.io'

/** A card's picture in a form the renderer can read, or null. A share without art is still a share. */
async function art(asset: string): Promise<string | null> {
  try {
    const res = await fetch(`${CDN}/cdn-cgi/image/format=jpeg,width=1040,height=1040,fit=scale-down,background=%2318181b/${CDN}/img/card/${encodeURIComponent(asset)}`, { signal: AbortSignal.timeout(5_000) })
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || !/^image\/(jpeg|png)/.test(type)) {
      await res.body?.cancel()
      return null
    }
    return `data:${type.split(';')[0]};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`
  } catch {
    return null
  }
}

/** The site's own typeface. Google sends one the renderer can read to anything that is not a browser. */
async function geist(weight: 500 | 700) {
  try {
    const css = await (await fetch(`https://fonts.googleapis.com/css2?family=Geist:wght@${weight}`, { signal: AbortSignal.timeout(4_000) })).text()
    const url = /src: url\((.+?)\) format\('(?:truetype|opentype)'\)/.exec(css)?.[1]
    if (!url) return []
    const res = await fetch(url, { signal: AbortSignal.timeout(4_000) })
    if (res.ok) return [{ name: 'Geist', data: await res.arrayBuffer(), weight }]
    await res.body?.cancel()
    return []
  } catch {
    return []
  }
}

interface Share { name: string; /** One picture, or the two of a pool. */ assets: string[]; label?: string; figure?: string | null; note?: string | null }

/** How wide a letter of the bold face is, against its height. */
const wide = (c: string) => (/[WM@]/.test(c) ? 0.92 : /[I.,/ '1]/.test(c) ? 0.38 : /[OQGDNHUCw m]/.test(c) ? 0.76 : 0.66)

/** As large as a name can be and stay on one line, down to where two lines read better. */
export function nameSize(name: string, room: number): number {
  const ems = [...name].reduce((n, c) => n + wide(c), 0)
  // Each letter also gives 2px back to its neighbour.
  return Math.max(name.length > 26 ? 34 : 40, Math.min(72, Math.floor((room + name.length * 2) / ems)))
}

/** What a link to the site looks like in a chat: the picture, the name and the number that matters. */
export async function shareImage({ name, assets, label, figure, note }: Share) {
  const [regular, bold, pictures] = await Promise.all([geist(500), geist(700), Promise.all(assets.map(art))])
  const fonts = [...regular, ...bold]
  const shown = pictures.filter((p) => p != null)
  const size = shown.length > 1 ? 230 : 486
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', background: '#09090b', color: '#fafafa', fontFamily: 'Geist', padding: 48, gap: 56 }}>
      {shown.length > 0 && (
        <div style={{ width: 534, height: 534, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, background: '#18181b', borderRadius: 40 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {shown.map((src, i) => <img key={i} alt="" src={src} style={{ maxWidth: size, maxHeight: size, objectFit: 'contain', borderRadius: 16 }} />)}
        </div>
      )}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '20px 0 12px' }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ fontSize: nameSize(name, shown.length > 0 ? 514 : 1104), fontWeight: 700, lineHeight: 1.05, letterSpacing: -2, wordBreak: 'break-all' }}>{name}</div>
          {figure && label && <div style={{ marginTop: 44, fontSize: 30, fontWeight: 500, color: '#a1a1aa' }}>{label}</div>}
          {figure && <div style={{ marginTop: 6, fontSize: figure.length > 14 ? 46 : 58, fontWeight: 700, letterSpacing: -1 }}>{figure}</div>}
          {note && <div style={{ marginTop: 10, fontSize: 34, fontWeight: 500, color: '#a1a1aa' }}>{note}</div>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 34, fontWeight: 700 }}>
          <svg width="44" height="44" viewBox="0 0 24 24" fill="#22c55e"><path d="M3 3H21C21.5523 3 22 3.44772 22 4V20C22 20.5523 21.5523 21 21 21H3C2.44772 21 2 20.5523 2 20V4C2 3.44772 2.44772 3 3 3ZM4 5V19H20V5H4ZM12 15H18V17H12V15ZM8.66685 12L5.83842 9.17157L7.25264 7.75736L11.4953 12L7.25264 16.2426L5.83842 14.8284L8.66685 12Z" /></svg>
          XCP DEX
        </div>
      </div>
    </div>,
    { ...SHARE_SIZE, ...(fonts.length ? { fonts } : {}) },
  )
}
