interface CacheEntry { data: any; expiresAt: number }
const store = new Map<string, CacheEntry>()

export function cacheGet(key: string): any | null {
  const e = store.get(key)
  if (!e) return null
  if (Date.now() > e.expiresAt) { store.delete(key); return null }
  return e.data
}
export function cacheGetStale(key: string): any | null {
  return store.get(key)?.data ?? null
}
export function cacheSet(key: string, data: any, ttlSeconds: number) {
  store.set(key, { data, expiresAt: Date.now() + ttlSeconds * 1000 })
}
