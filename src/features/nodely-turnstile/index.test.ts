import { describe, expect, it } from 'vitest'
import { isNodelyTurnstileEnabled, isNodelyTurnstileHost } from '.'

describe('nodely turnstile', () => {
  it('is off without a sitekey', () => {
    expect(isNodelyTurnstileEnabled()).toBe(false)
  })
  it('matches nodely edge hosts only', () => {
    expect(isNodelyTurnstileHost('https://mainnet-api.4160.nodely.io')).toBe(true)
    expect(isNodelyTurnstileHost('https://mainnet-idx.4160.nodely.io:443')).toBe(true)
    expect(isNodelyTurnstileHost('https://evilnodely.io')).toBe(false)
    expect(isNodelyTurnstileHost('http://localhost:4001')).toBe(false)
    expect(isNodelyTurnstileHost('not a url')).toBe(false)
  })
})
