import { describe, expect, it } from 'vitest'
import { plainDescription } from '@/lib/plain-description'

describe('plainDescription', () => {
  it('keeps something to read', () => {
    expect(plainDescription(' The Counterparty  protocol native currency ', 'XCP')).toBe('The Counterparty protocol native currency')
    expect(plainDescription('Issued in 2014. One of 100.', 'CARD')).toBe('Issued in 2014. One of 100.')
  })
  it.each(['', '  ', 'GUNSNPEPES', 'https://easyasset.art/j/od5j45/PEPER.json', 'imgur/mQkabYh.jpg;YAKUSA', 'STAMP:iVBORw0KGgo', 'Claim yours at free-xcp.com now', 'www.example.io', "(()=>{'use strict';const $=x", '{"a":1}', '6f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c'])('leaves out %j', (text) => {
    expect(plainDescription(text, 'GUNSNPEPES')).toBeNull()
  })
})
