import { describe, expect, it } from 'vitest'
import { isNodelyAuthEnabled, isNodelyAuthHost } from '.'

describe('nodely auth', () => {
  it('is off without a sitekey', () => {
    expect(isNodelyAuthEnabled()).toBe(false)
  })
  it('matches nodely edge hosts only', () => {
    expect(isNodelyAuthHost('https://mainnet-api.4160.nodely.io')).toBe(true)
    expect(isNodelyAuthHost('https://mainnet-idx.4160.nodely.io:443')).toBe(true)
    expect(isNodelyAuthHost('https://mainnet-api.algonode.cloud/')).toBe(true)
    expect(isNodelyAuthHost('https://testnet-idx.4160.nodely.dev')).toBe(true)
    expect(isNodelyAuthHost('https://evilnodely.io')).toBe(false)
    expect(isNodelyAuthHost('https://portal.nodely.io')).toBe(false)
    expect(isNodelyAuthHost('http://localhost:4001')).toBe(false)
    expect(isNodelyAuthHost('not a url')).toBe(false)
  })
})
