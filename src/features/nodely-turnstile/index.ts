// Nodely API JWT from the edge Turnstile exchange (contract: nodely-portal B063).
// Sent as X-AND-Token, which the edges already allow in CORS.
// Off unless VITE_NODELY_TURNSTILE_SITEKEY is set. The token lives in memory only.

type NodelyTurnstile = {
  ready: () => Promise<unknown>
  onToken: (fn: (token: string | undefined | null) => void) => void
  // Not in every snippet version yet: a promise of a fresh token
  renew?: () => Promise<string | null | undefined>
}

declare global {
  interface Window {
    nodelyTurnstile?: NodelyTurnstile
  }
}

export const nodelyTurnstileHeader = 'X-AND-Token'
const snippetUrl = import.meta.env.VITE_NODELY_TURNSTILE_SNIPPET_URL || 'https://portal.nodely.io/turnstile/v1/nodely-turnstile.js'
const sitekey = import.meta.env.VITE_NODELY_TURNSTILE_SITEKEY
const hostSuffixes = (import.meta.env.VITE_NODELY_TURNSTILE_HOSTS || '.nodely.io')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean)

let currentToken: string | undefined

export const isNodelyTurnstileEnabled = () => !!sitekey

export const getNodelyTurnstileToken = () => currentToken

// Fresh token after an edge 401; false when the snippet can't renew
export const renewNodelyTurnstileToken = async () => {
  const renew = typeof window !== 'undefined' ? window.nodelyTurnstile?.renew : undefined
  if (!renew) return false
  try {
    currentToken = (await renew()) || undefined
  } catch {
    currentToken = undefined
  }
  return !!currentToken
}

export const isNodelyTurnstileHost = (server: string) => {
  try {
    const host = new URL(server).hostname.toLowerCase()
    return hostSuffixes.some((suffix) => (suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix))
  } catch {
    return false
  }
}

let started = false
export const initNodelyTurnstile = () => {
  if (!sitekey || started || typeof document === 'undefined') return
  started = true
  const script = document.createElement('script')
  script.src = snippetUrl
  script.async = true
  script.dataset.sitekey = sitekey
  script.onload = () => {
    const api = window.nodelyTurnstile
    if (!api) return
    // Called with every new token, or null when none could be had; replays a token already held
    api.onToken((token) => {
      currentToken = token || undefined
    })
    // ready() never rejects; nothing to do with its result beyond letting the snippet start
    void api.ready()
  }
  // Snippet blocked or down: keep today's referer-only behaviour
  script.onerror = () => {}
  document.head.appendChild(script)
}
