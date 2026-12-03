import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NodelyAuth } from '.'

const server = 'https://mainnet-api.4160.nodely.io'

// Loads fresh copies of the modules with the sitekey set and a fake snippet that issues `token`
const load = async (sitekey: string | undefined, token: string | null, renewed?: string) => {
  vi.stubEnv('VITE_NODELY_AUTH_SITEKEY', sitekey ?? '')
  vi.resetModules()
  const auth = await import('.')
  window.nodelyAuth = {
    ready: () => Promise.resolve(),
    token: () => token,
    onToken: (fn) => {
      fn(token)
      return () => {}
    },
    ...(renewed ? { renew: () => Promise.resolve(renewed) } : {}),
  } as NodelyAuth
  auth.initNodelyAuth()
  const script = document.head.querySelector<HTMLScriptElement>('script[data-sitekey]')
  script?.onload?.(new Event('load'))
  const { NodelyAuthHttpClient } = await import('./http-client')
  const { usesNodelyAuth } = await import('@/features/common/data/algo-client')
  return { NodelyAuthHttpClient, usesNodelyAuth, script }
}

// Loads the modules with a snippet whose first token comes later (or never), driven by the test
const loadPending = async (scriptEvent: 'load' | 'error' = 'load') => {
  vi.stubEnv('VITE_NODELY_AUTH_SITEKEY', 'site-key')
  vi.resetModules()
  const auth = await import('.')
  let deliver: (t: string | null) => void = () => {}
  window.nodelyAuth = {
    ready: () => new Promise<void>(() => {}),
    token: () => null,
    onToken: (fn: (t: string | null) => void) => {
      deliver = fn
      return () => {}
    },
  } as unknown as NodelyAuth
  // Keep the script out of the DOM so happy-dom's own load error can't settle the wait
  const append = vi.spyOn(document.head, 'appendChild').mockImplementation((n) => n)
  auth.initNodelyAuth()
  const script = append.mock.calls[0]?.[0] as HTMLScriptElement | undefined
  append.mockRestore()
  if (scriptEvent === 'load') script?.onload?.(new Event('load'))
  else script?.onerror?.(new Event('error'))
  const { NodelyAuthHttpClient } = await import('./http-client')
  return { client: new NodelyAuthHttpClient('X-Algo-API-Token', server, 443), deliver: (t: string | null) => deliver(t), auth }
}

describe('nodely auth first token wait', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  const headersOf = (i: number) => fetchMock.mock.calls[i][1].headers as Record<string, string>

  beforeEach(() => {
    fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response('{}', { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    document.head.querySelectorAll('script[data-sitekey]').forEach((s) => s.remove())
    delete window.nodelyAuth
  })

  it('holds the first calls until the first token arrives', async () => {
    const { client, deliver } = await loadPending()
    const pending = client.get('/v2/status')
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchMock).not.toHaveBeenCalled()
    deliver('jwt-late')
    await pending
    expect(headersOf(0)['X-Algo-API-Token']).toBe('jwt-late')
  })

  it('gives up after the cap once, then never waits again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { client, auth } = await loadPending()
    const first = client.get('/v2/status')
    await vi.advanceTimersByTimeAsync(auth.firstTokenWaitMs - 1)
    expect(fetchMock).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await first
    expect(headersOf(0)['X-Algo-API-Token']).toBeUndefined()
    await client.get('/v2/status')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('retries a call that outran the first mint once the token arrives', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fetchMock
      .mockResolvedValueOnce(new Response('{}', { status: 401, headers: { 'X-Nodely-Token-Error': 'missing' } }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    const { client, deliver, auth } = await loadPending()
    let late: string | null = null
    window.nodelyAuth!.ready = () =>
      new Promise<void>((resolve) =>
        setTimeout(() => {
          late = 'jwt-late'
          deliver(late)
          resolve()
        }, 500)
      )
    window.nodelyAuth!.token = () => late
    const call = client.get('/v2/status')
    await vi.advanceTimersByTimeAsync(auth.firstTokenWaitMs)
    await vi.advanceTimersByTimeAsync(500)
    await call
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(headersOf(0)['X-Algo-API-Token']).toBeUndefined()
    expect(headersOf(1)['X-Algo-API-Token']).toBe('jwt-late')
  })

  it('does not wait when the snippet fails to load', async () => {
    const { client } = await loadPending('error')
    await client.get('/v2/status')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(headersOf(0)['X-Algo-API-Token']).toBeUndefined()
  })
})

describe('nodely auth wiring', () => {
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
    delete window.nodelyAuth
  })

  it('loads the snippet with the sitekey and sends the token on every request', async () => {
    const { NodelyAuthHttpClient, script } = await load('site-key', 'jwt-1')
    expect(script?.dataset.sitekey).toBe('site-key')
    await new NodelyAuthHttpClient('X-Algo-API-Token', server, 443).get('/v2/status')
    expect(sentHeaders()['X-Algo-API-Token']).toBe('jwt-1')
    expect(sentHeaders()['X-AND-Token']).toBeUndefined()
  })

  it('uses the indexer token header for indexer clients', async () => {
    const { NodelyAuthHttpClient } = await load('site-key', 'jwt-1')
    await new NodelyAuthHttpClient('X-Indexer-API-Token', 'https://mainnet-idx.4160.nodely.io', 443).get('/health')
    expect(sentHeaders()['X-Indexer-API-Token']).toBe('jwt-1')
  })

  it('renews once and retries on an edge 401 for the token', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('{}', { status: 401, headers: { 'X-Nodely-Token-Error': 'expired' } }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    const { NodelyAuthHttpClient } = await load('site-key', 'jwt-old', 'jwt-new')
    await new NodelyAuthHttpClient('X-Algo-API-Token', server, 443).get('/v2/status')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect((fetchMock.mock.calls[1][1].headers as Record<string, string>)['X-Algo-API-Token']).toBe('jwt-new')
  })

  it('does not retry a plain 401', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 401 }))
    const { NodelyAuthHttpClient } = await load('site-key', 'jwt-old', 'jwt-new')
    await expect(new NodelyAuthHttpClient('X-Algo-API-Token', server, 443).get('/v2/status')).rejects.toThrow()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sends no header without a token', async () => {
    const { NodelyAuthHttpClient } = await load('site-key', null)
    await new NodelyAuthHttpClient('X-Algo-API-Token', server, 443).get('/v2/status')
    expect(Object.keys(sentHeaders()).filter((h) => /token/i.test(h))).toEqual([])
  })

  it('applies only to nodely hosts without an API token', async () => {
    const { usesNodelyAuth } = await load('site-key', 'jwt-1')
    expect(usesNodelyAuth({ server })).toBe(true)
    expect(usesNodelyAuth({ server, token: '' })).toBe(true)
    expect(usesNodelyAuth({ server, token: 'secret' })).toBe(false)
    expect(usesNodelyAuth({ server, token: { 'X-Algo-API-Token': 'x' } })).toBe(false)
    expect(usesNodelyAuth({ server: 'https://mainnet-api.algonode.cloud' })).toBe(true)
    expect(usesNodelyAuth({ server: 'https://node-rpc.poc.arxnetwork.com/' })).toBe(false)
  })

  it('is off and loads nothing when the sitekey is unset', async () => {
    const { usesNodelyAuth, script } = await load(undefined, 'jwt-1')
    expect(script).toBeNull()
    expect(usesNodelyAuth({ server })).toBe(false)
  })
})
