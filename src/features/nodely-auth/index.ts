// Nodely API JWT (contract: nodely-portal B063 v1), minted from a Turnstile check by the portal snippet.
// Sent in place of the SDK token (X-Algo-API-Token / X-Indexer-API-Token); the edges verify JWT-shaped values.
// Off unless VITE_NODELY_AUTH_SITEKEY is set. The token lives in memory only.

// window.nodelyAuth from https://portal.nodely.io/auth/v1/nodely-auth.js
export type NodelyAuth = {
  ready: () => Promise<void>
  token: () => string | null
  onToken: (fn: (jwt: string | null) => void) => () => void
  renew: () => Promise<string | null>
  headers: () => Record<string, string>
  fetch: typeof fetch
}

declare global {
  interface Window {
    nodelyAuth?: NodelyAuth
  }
}

const snippetUrl = import.meta.env.VITE_NODELY_AUTH_SNIPPET_URL || 'https://portal.nodely.io/auth/v1/nodely-auth.js'
const sitekey = import.meta.env.VITE_NODELY_AUTH_SITEKEY
const hostSuffixes = (import.meta.env.VITE_NODELY_AUTH_HOSTS || '.4160.nodely.io,.4160.nodely.dev,.algonode.cloud')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean)

let currentToken: string | undefined
let started = false

// First token attempt of the page: requests wait for it once, at most firstTokenWaitMs, so the first
// calls carry a token (required mode) without a blocked or interactive check slowing every call.
export const firstTokenWaitMs = 3000
let firstSettled = false
let settleFirst: () => void = () => {}
const firstAttempt = new Promise<void>((resolve) => {
  settleFirst = () => {
    firstSettled = true
    resolve()
  }
})

export const isNodelyAuthEnabled = () => !!sitekey

export const getNodelyAuthToken = () => currentToken

export const waitForFirstNodelyAuthToken = async () => {
  if (!started || firstSettled) return
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([firstAttempt, new Promise<void>((resolve) => (timer = setTimeout(resolve, firstTokenWaitMs)))])
  clearTimeout(timer)
  settleFirst()
}

// After an edge 401 on a call sent before any token existed: wait (bounded) for the snippet's first token
export const lateTokenWaitMs = 10000
export const awaitNodelyAuthToken = async () => {
  if (currentToken) return true
  const api = typeof window !== 'undefined' ? window.nodelyAuth : undefined
  if (!started || !api) return false
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([api.ready(), new Promise<void>((resolve) => (timer = setTimeout(resolve, lateTokenWaitMs)))])
  clearTimeout(timer)
  currentToken = api.token() || currentToken
  return !!currentToken
}

// Fresh token after an edge 401; false when the snippet can't renew
export const renewNodelyAuthToken = async () => {
  const api = typeof window !== 'undefined' ? window.nodelyAuth : undefined
  if (typeof api?.renew !== 'function') return false
  try {
    // Concurrent calls share one in-flight renewal in the snippet
    currentToken = (await api.renew()) || undefined
  } catch {
    currentToken = undefined
  }
  return !!currentToken
}

export const isNodelyAuthHost = (server: string) => {
  try {
    const host = new URL(server).hostname.toLowerCase()
    return hostSuffixes.some((suffix) => (suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix))
  } catch {
    return false
  }
}

export const initNodelyAuth = () => {
  if (!sitekey || started || typeof document === 'undefined') return
  started = true
  const script = document.createElement('script')
  script.src = snippetUrl
  script.async = true
  script.dataset.sitekey = sitekey
  script.onload = () => {
    const api = window.nodelyAuth
    if (!api) return settleFirst()
    // Called with every new token, or null when none could be had; replays a token already held
    api.onToken((token) => {
      currentToken = token || undefined
      settleFirst()
    })
    // ready() never rejects: it settles with a token or "none for now"
    void api.ready().then(settleFirst, settleFirst)
  }
  // Snippet blocked or down: keep today's referer-only behaviour
  script.onerror = () => settleFirst()
  document.head.appendChild(script)
}
