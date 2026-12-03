import { AlgoHttpClientWithRetry } from '@algorandfoundation/algokit-utils/types/algo-http-client-with-retry'
import type { BaseHTTPClientResponse, Query } from 'algosdk/client'
import { awaitNodelyAuthToken, getNodelyAuthToken, renewNodelyAuthToken, waitForFirstNodelyAuthToken } from '.'

export const algodTokenHeader = 'X-Algo-API-Token'
export const indexerTokenHeader = 'X-Indexer-API-Token'

// The edge marks token rejections with an X-Nodely-*-Error header (final name pending in B063)
const isTokenRejection = (error: unknown) => {
  const response = (error as { response?: { status?: number; headers?: Record<string, string> } })?.response
  // algosdk's formatFetchResponseHeaders swaps names and values, so look at both
  const names = Object.entries(response?.headers ?? {}).flat()
  return response?.status === 401 && names.some((h) => /^x-nodely-[a-z-]*error$/i.test(h))
}

// Sends the current Nodely API JWT as the SDK token (read per request, so clients never need rebuilding
// on renewal); no token header at all when there is none. On an edge 401 for the token it retries once: with a
// renewed token if one was sent, else with the first token once the check finishes (a call that outran the first
// mint in required mode).
export class NodelyAuthHttpClient extends AlgoHttpClientWithRetry {
  constructor(
    private readonly tokenHeaderName: string,
    baseServer: string,
    port?: string | number
  ) {
    super({}, baseServer, port)
  }

  private withToken(requestHeaders?: Record<string, string>) {
    const jwt = getNodelyAuthToken()
    return jwt ? { ...(requestHeaders ?? {}), [this.tokenHeaderName]: jwt } : requestHeaders
  }

  private async send(call: (headers?: Record<string, string>) => Promise<BaseHTTPClientResponse>, requestHeaders?: Record<string, string>) {
    await waitForFirstNodelyAuthToken()
    const sentToken = getNodelyAuthToken()
    try {
      return await call(this.withToken(requestHeaders))
    } catch (error) {
      if (!isTokenRejection(error)) throw error
      const retry = sentToken ? await renewNodelyAuthToken() : await awaitNodelyAuthToken()
      if (!retry) throw error
      return call(this.withToken(requestHeaders))
    }
  }

  get(relativePath: string, query?: Query<string>, requestHeaders?: Record<string, string>) {
    return this.send((h) => super.get(relativePath, query, h), requestHeaders)
  }

  post(relativePath: string, data: Uint8Array, query?: Query<string>, requestHeaders?: Record<string, string>) {
    return this.send((h) => super.post(relativePath, data, query, h), requestHeaders)
  }

  delete(relativePath: string, data: Uint8Array, query?: Query<string>, requestHeaders?: Record<string, string>) {
    return this.send((h) => super.delete(relativePath, data, query, h), requestHeaders)
  }
}
