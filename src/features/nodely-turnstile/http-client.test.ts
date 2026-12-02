import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const server = 'https://mainnet-api.4160.nodely.io'

// Loads fresh copies of the modules with the sitekey set and a fake snippet that issues `token`
const load = async (sitekey: string | undefined, token: string | null, renewed?: string) => {
  vi.stubEnv('VITE_NODELY_TURNSTILE_SITEKEY', sitekey ?? '')
  vi.resetModules()
  const turnstile = await import('.')
  window.nodelyTurnstile = {
    ready: () => Promise.resolve(token),
    onToken: (fn) => fn(token),
    ...(renewed ? { renew: () => Promise.resolve(renewed) } : {}),
  }
  turnstile.initNodelyTurnstile()
  const script = document.head.querySelector<HTMLScriptElement>('script[data-sitekey]')
  script?.onload?.(new Event('load'))
  const { NodelyTurnstileHttpClient } = await import('./http-client')
  const { usesNodelyTurnstile } = await import('@/features/common/data/algo-client')
  return { NodelyTurnstileHttpClient, usesNodelyTurnstile, script }
}

describe('nodely turnstile wiring', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  const sentHeaders = () => fetchMock.mock.calls[0][1].headers as Record<string, string>

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    document.head.querySelectorAll('script[data-sitekey]').forEach((s) => s.remove())
    delete window.nodelyTurnstile
  })

  it('loads the snippet with the sitekey and sends the token on every request', async () => {
    const { NodelyTurnstileHttpClient, script } = await load('site-key', 'jwt-1')
    expect(script?.dataset.sitekey).toBe('site-key')
    await new NodelyTurnstileHttpClient('X-Algo-API-Token', server, 443).get('/v2/status')
    expect(sentHeaders()['X-Algo-API-Token']).toBe('jwt-1')
    expect(sentHeaders()['X-AND-Token']).toBeUndefined()
  })

  it('uses the indexer token header for indexer clients', async () => {
    const { NodelyTurnstileHttpClient } = await load('site-key', 'jwt-1')
    await new NodelyTurnstileHttpClient('X-Indexer-API-Token', 'https://mainnet-idx.4160.nodely.io', 443).get('/health')
    expect(sentHeaders()['X-Indexer-API-Token']).toBe('jwt-1')
  })

  it('renews once and retries on an edge 401 for the token', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('{}', { status: 401, headers: { 'X-Nodely-Token-Error': 'expired' } }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    const { NodelyTurnstileHttpClient } = await load('site-key', 'jwt-old', 'jwt-new')
    await new NodelyTurnstileHttpClient('X-Algo-API-Token', server, 443).get('/v2/status')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect((fetchMock.mock.calls[1][1].headers as Record<string, string>)['X-Algo-API-Token']).toBe('jwt-new')
  })

  it('does not retry a plain 401', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }))
    const { NodelyTurnstileHttpClient } = await load('site-key', 'jwt-old', 'jwt-new')
    await expect(new NodelyTurnstileHttpClient('X-Algo-API-Token', server, 443).get('/v2/status')).rejects.toThrow()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends no header without a token', async () => {
    const { NodelyTurnstileHttpClient } = await load('site-key', null)
    await new NodelyTurnstileHttpClient('X-Algo-API-Token', server, 443).get('/v2/status')
    expect(Object.keys(sentHeaders()).filter((h) => /token/i.test(h))).toEqual([])
  })

  it('applies only to nodely hosts without an API token', async () => {
    const { usesNodelyTurnstile } = await load('site-key', 'jwt-1')
    expect(usesNodelyTurnstile({ server })).toBe(true)
    expect(usesNodelyTurnstile({ server, token: '' })).toBe(true)
    expect(usesNodelyTurnstile({ server, token: 'secret' })).toBe(false)
    expect(usesNodelyTurnstile({ server, token: { 'X-Algo-API-Token': 'x' } })).toBe(false)
    expect(usesNodelyTurnstile({ server: 'https://mainnet-api.algonode.cloud' })).toBe(false)
  })

  it('is off and loads nothing when the sitekey is unset', async () => {
    const { usesNodelyTurnstile, script } = await load(undefined, 'jwt-1')
    expect(script).toBeNull()
    expect(usesNodelyTurnstile({ server })).toBe(false)
  })
})
