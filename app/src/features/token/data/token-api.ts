import { useQuery } from '@tanstack/react-query'

import { API_URL, getJson, NotFound } from '@/features/brief/data/brief-api'

import { parseInfo, parseMarket, parseSearch, type TokenHit, type TokenInfo, type TokenMarket } from './token-report'

const NO_BACKEND = 'This build has no backend address (EXPO_PUBLIC_API_URL), so it cannot check tokens.'

// Same rules as the backend (backend/src/proxy.ts isSolanaAddress, searchQuery), so the phone never sends what it would
// refuse. The backend checks again; this only saves a request.
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
export const looksLikeAddress = (s: string) => ADDRESS.test(s.trim())
export function searchText(raw: string): string | null {
  const t = raw.trim().replace(/\s+/g, ' ')
  if (looksLikeAddress(t)) return t
  const q = t.replace(/^\$/, '').toLowerCase()
  return /^[a-z0-9][a-z0-9 ._-]{1,31}$/.test(q) ? q : null
}

export function useTokenSearch(query: string | null) {
  return useQuery({
    enabled: !!query,
    queryFn: async (): Promise<TokenHit[]> => {
      if (!API_URL) throw new Error(NO_BACKEND)
      const { body } = await getJson(`/coingecko/search?query=${encodeURIComponent(query!)}`, 'the search')
      return parseSearch(body)
    },
    queryKey: ['token-search', query],
    retry: false,
    staleTime: 5 * 60_000,
  })
}

// The market answer is required; without it there is nothing to check. Null when CoinGecko has no such token.
export function useTokenMarket(address: string | null) {
  return useQuery({
    enabled: !!address,
    queryFn: async (): Promise<TokenMarket | null> => {
      if (!API_URL) throw new Error(NO_BACKEND)
      try {
        const { body } = await getJson(`/coingecko/token?address=${encodeURIComponent(address!)}`, 'this token')
        return parseMarket(body, address!)
      } catch (e) {
        if (e instanceof NotFound) return null
        throw e
      }
    },
    queryKey: ['token-market', address],
    retry: false,
    staleTime: 60_000,
  })
}

// Safety details come from a second answer. If only this one fails, the screen still shows the market and says which
// checks are missing.
export function useTokenInfo(address: string | null) {
  return useQuery({
    enabled: !!address,
    queryFn: async (): Promise<TokenInfo | null> => {
      if (!API_URL) throw new Error(NO_BACKEND)
      try {
        const { body } = await getJson(
          `/coingecko/tokeninfo?address=${encodeURIComponent(address!)}`,
          'the safety details',
        )
        return parseInfo(body, address!)
      } catch (e) {
        if (e instanceof NotFound) return null
        throw e
      }
    },
    queryKey: ['token-info', address],
    retry: false,
    staleTime: 15 * 60_000,
  })
}
