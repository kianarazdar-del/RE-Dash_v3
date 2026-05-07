import { NextResponse } from "next/server"
import { cacheGet, cacheSet, cacheGetStale } from "@/lib/cache"

const TTL_FRED = 6 * 3600
const TTL_NEWS = 1800

async function fredFetch(seriesId: string, apiKey: string, limit = 120): Promise<{ date: string; value: number }[]> {
  const url =
    `https://api.stlouisfed.org/fred/series/observations` +
    `?series_id=${seriesId}&api_key=${apiKey}&file_type=json&sort_order=desc&limit=${limit}`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 12000)
  try {
    const res = await fetch(url, { cache: "no-store", signal: ctrl.signal })
    if (!res.ok) throw new Error(`${seriesId} ${res.status}`)
    const json = await res.json()
    return (json?.observations ?? [])
      .filter((o: any) => o.value !== "." && o.value !== "")
      .map((o: any) => ({ date: o.date, value: parseFloat(o.value) }))
      .reverse()
  } finally {
    clearTimeout(timer)
  }
}

async function fetchNews(): Promise<any[]> {
  const cached = cacheGet("re:news")
  if (cached) return cached

  try {
    const res = await fetch("https://www.housingwire.com/feed/", {
      headers: { "User-Agent": "Mozilla/5.0", Accept: "application/rss+xml" },
      cache: "no-store",
    })
    const text = await res.text()
    const blocks = text.match(/<item[\s\S]*?<\/item>/gi) ?? []
    const items = blocks.slice(0, 10).map(b => {
      const title = b.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/)?.[1]?.trim() ?? ""
      const link  = b.match(/<link>([\s\S]*?)<\/link>/)?.[1]?.trim() ?? "#"
      const pub   = b.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1]?.trim() ?? ""
      const desc  = b.match(/<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/)?.[1]
        ?.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim().slice(0, 200) ?? ""
      return {
        title: title.replace(/&amp;/g, "&").replace(/&#8217;/g, "'"),
        url: link,
        source: "HousingWire",
        time: pub ? new Date(pub).toISOString() : "",
        desc,
      }
    }).filter(i => i.title)
    if (items.length) { cacheSet("re:news", items, TTL_NEWS); return items }
  } catch {}

  try {
    const res = await fetch(
      "https://query1.finance.yahoo.com/v1/finance/search?q=real+estate+housing+market&newsCount=10&quotesCount=0",
      { headers: { "User-Agent": "Mozilla/5.0" }, cache: "no-store" }
    )
    const json = await res.json()
    const items = (json?.news ?? []).slice(0, 10).map((n: any) => ({
      title:  n.title ?? "",
      url:    n.link ?? "#",
      source: n.publisher ?? "Yahoo Finance",
      time:   n.providerPublishTime ? new Date(n.providerPublishTime * 1000).toISOString() : "",
      desc:   "",
    })).filter((n: any) => n.title)
    if (items.length) cacheSet("re:news", items, TTL_NEWS)
    return items
  } catch { return [] }
}

async function getSeries(id: string, apiKey: string, limit: number, cacheKey: string) {
  const hit = cacheGet(cacheKey)
  if (hit) return hit
  try {
    const data = await fredFetch(id, apiKey, limit)
    if (data.length) cacheSet(cacheKey, data, TTL_FRED)
    return data
  } catch (e) {
    console.warn(`[fred] ${id} failed:`, (e as Error).message)
    return cacheGetStale(cacheKey) ?? []
  }
}

export async function GET() {
  const fredKey = process.env.FRED_API_KEY
  const news    = await fetchNews()

  if (!fredKey) {
    return NextResponse.json({
      error: "FRED_API_KEY not set — add it in Vercel → Settings → Environment Variables. Free key at fred.stlouisfed.org",
      caseShiller: null, medianPrice: null, cpi: null,
      mortgage: null, income: null, supply: null,
      starts: null, permits: null, treasury10yr: null, existingSales: null,
      news, ts: Date.now(),
    })
  }

  const [
    caseShiller, medianPrice, cpi, mortgage, income,
    supply, starts, permits, treasury10yr, existingSales,
  ] = await Promise.all([
    getSeries("CSUSHPINSA",    fredKey, 300, "fred:cs"),
    getSeries("MSPUS",         fredKey,  80, "fred:mspus"),
    getSeries("CPIAUCSL",      fredKey, 300, "fred:cpi"),
    getSeries("MORTGAGE30US",  fredKey, 200, "fred:mg"),
    getSeries("MEHOINUSA672N", fredKey,  30, "fred:income"),
    getSeries("MSACSR",        fredKey, 120, "fred:supply"),
    getSeries("HOUST",         fredKey, 120, "fred:starts"),
    getSeries("PERMIT",        fredKey, 120, "fred:permits"),
    getSeries("DGS10",         fredKey, 260, "fred:t10"),
    getSeries("EXHOSLUSM495S", fredKey, 120, "fred:sales"),
  ])

  return NextResponse.json({
    caseShiller, medianPrice, cpi, mortgage, income,
    supply, starts, permits, treasury10yr, existingSales,
    news, ts: Date.now(),
  })
}
