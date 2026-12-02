import { AlgoHttpClientWithRetry } from '@algorandfoundation/algokit-utils/types/algo-http-client-with-retry'
import type { Query } from 'algosdk/client'
import { getNodelyTurnstileToken, nodelyTurnstileHeader } from '.'

// Adds the current Nodely Turnstile token to every request, so clients never need rebuilding on renewal
export class NodelyTurnstileHttpClient extends AlgoHttpClientWithRetry {
  private withToken(requestHeaders?: Record<string, string>) {
    const jwt = getNodelyTurnstileToken()
    return jwt ? { ...(requestHeaders ?? {}), [nodelyTurnstileHeader]: jwt } : requestHeaders
  }

  get(relativePath: string, query?: Query<string>, requestHeaders?: Record<string, string>) {
    return super.get(relativePath, query, this.withToken(requestHeaders))
  }

  post(relativePath: string, data: Uint8Array, query?: Query<string>, requestHeaders?: Record<string, string>) {
    return super.post(relativePath, data, query, this.withToken(requestHeaders))
  }

  delete(relativePath: string, data: Uint8Array, query?: Query<string>, requestHeaders?: Record<string, string>) {
    return super.delete(relativePath, data, query, this.withToken(requestHeaders))
  }
}
