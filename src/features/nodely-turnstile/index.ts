// Nodely edge Turnstile session token (contract: nodely-portal B063).
// Off unless VITE_NODELY_TURNSTILE_SITEKEY is set. The token lives in memory only.

type NodelyTurnstile = {
  ready: () => Promise<unknown>
  onToken: (fn: (token: string | undefined | null) => void) => void
}

declare global {
  interface Window {
    nodelyTurnstile?: NodelyTurnstile
  }
}

export const nodelyTurnstileHeader = 'X-Nodely-Turnstile'
const snippetUrl = import.meta.env.VITE_NODELY_TURNSTILE_SNIPPET_URL || 'https://portal.nodely.io/turnstile/v1/nodely-turnstile.js'
const sitekey = import.meta.env.VITE_NODELY_TURNSTILE_SITEKEY
const hostSuffixes = (import.meta.env.VITE_NODELY_TURNSTILE_HOSTS || '.nodely.io')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean)

let currentToken: string | undefined
const listeners = new Set<() => void>()

export const isNodelyTurnstileEnabled = () => !!sitekey

export const getNodelyTurnstileToken = () => currentToken

export const onNodelyTurnstileTokenChange = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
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
    api.onToken((token) => {
      const next = token || undefined
      if (next === currentToken) return
      currentToken = next
      listeners.forEach((fn) => fn())
    })
    // ready() never rejects; nothing to do with its result beyond letting the snippet start
    void api.ready()
  }
  // Snippet blocked or down: keep today's referer-only behaviour
  script.onerror = () => {}
  document.head.appendChild(script)
}
