"use client"
import { useState, useEffect, useCallback, useRef, useMemo } from "react"
import {
  LineChart, Line, BarChart, Bar,
  XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, ReferenceLine,
} from "recharts"
import {
  RefreshCw, Home, Clock, ExternalLink,
  AlertTriangle, TrendingUp, TrendingDown, Minus,
} from "lucide-react"

// ── Types ─────────────────────────────────────────────────────────────────────
interface Pt { date: string; value: number }

// ── Pure helpers ──────────────────────────────────────────────────────────────
function pct(v: number | null, dec = 1): string {
  if (v == null || isNaN(v)) return "N/A"
  return (v >= 0 ? "+" : "") + v.toFixed(dec) + "%"
}

function ago(iso: string): string {
  if (!iso) return ""
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 3600)  return Math.floor(s / 60)  + "m ago"
  if (s < 86400) return Math.floor(s / 3600) + "h ago"
  return Math.floor(s / 86400) + "d ago"
}

function cls(...args: (string | false | null | undefined)[]): string {
  return args.filter(Boolean).join(" ")
}

function lastPt(arr: Pt[]): Pt | null {
  return arr.length ? arr[arr.length - 1] : null
}

function yoyChg(arr: Pt[]): number | null {
  if (arr.length < 13) return null
  const l = arr[arr.length - 1]
  const p = arr[arr.length - 13]
  return ((l.value - p.value) / p.value) * 100
}

function histPct(arr: Pt[], val: number): number {
  if (!arr.length) return 50
  return Math.round(arr.filter(p => p.value <= val).length / arr.length * 100)
}

function monthlyPayment(principal: number, annualRatePct: number): number {
  const r = annualRatePct / 100 / 12
  if (r === 0) return principal / 360
  return principal * (r * Math.pow(1 + r, 360)) / (Math.pow(1 + r, 360) - 1)
}

const TOOLTIP_STYLE = {
  background: "#111318",
  border: "1px solid #1e2433",
  borderRadius: 8,
  fontSize: 11,
}

// ── Market phase ──────────────────────────────────────────────────────────────
type Phase = "BUYER'S MARKET" | "BALANCED" | "SELLER'S MARKET" | "OVERHEATED" | "COOLING"

function computePhase(
  afford: number | null,
  supply: number | null,
  yoy: number | null
): { phase: Phase; rationale: string[] } {
  const notes: string[] = []
  let score = 0

  if (supply != null) {
    if (supply < 3) {
      score += 2
      notes.push(`Only ${supply.toFixed(1)} mo supply — severely undersupplied`)
    } else if (supply < 5) {
      score += 1
      notes.push(`${supply.toFixed(1)} mo supply — tight inventory`)
    } else if (supply < 7) {
      notes.push(`${supply.toFixed(1)} mo supply — near balanced`)
    } else {
      score -= 2
      notes.push(`${supply.toFixed(1)} mo supply — elevated, favors buyers`)
    }
  }

  if (yoy != null) {
    if (yoy > 8) {
      score += 2
      notes.push(`Prices +${yoy.toFixed(1)}% YoY — accelerating`)
    } else if (yoy > 3) {
      score += 1
      notes.push(`Prices +${yoy.toFixed(1)}% YoY — appreciating`)
    } else if (yoy > 0) {
      notes.push(`Prices +${yoy.toFixed(1)}% YoY — slow growth`)
    } else {
      score -= 1
      notes.push(`Prices ${yoy.toFixed(1)}% YoY — softening`)
    }
  }

  if (afford != null) {
    if (afford > 40) {
      score += 1
      notes.push(`Payment ${afford.toFixed(0)}% of gross income — severely stretched`)
    } else if (afford > 30) {
      notes.push(`Payment ${afford.toFixed(0)}% of gross income — historically stressed`)
    } else if (afford > 25) {
      notes.push(`Payment ${afford.toFixed(0)}% of gross income — elevated`)
    } else {
      score -= 1
      notes.push(`Payment ${afford.toFixed(0)}% of gross income — affordable`)
    }
  }

  let phase: Phase
  if (score >= 4)      phase = "OVERHEATED"
  else if (score >= 2) phase = "SELLER'S MARKET"
  else if (score >= 0) phase = "BALANCED"
  else if (score >= -2) phase = "COOLING"
  else                 phase = "BUYER'S MARKET"

  return { phase, rationale: notes }
}

const PHASE_STYLE: Record<Phase, { color: string; bg: string; border: string; icon: React.ReactNode }> = {
  "OVERHEATED":      { color: "text-red-400",    bg: "bg-red-950/30",    border: "border-red-800/50",    icon: <TrendingUp size={15} /> },
  "SELLER'S MARKET": { color: "text-orange-400", bg: "bg-orange-950/30", border: "border-orange-800/50", icon: <TrendingUp size={15} /> },
  "BALANCED":        { color: "text-blue-400",   bg: "bg-blue-950/30",   border: "border-blue-800/50",   icon: <Minus size={15} /> },
  "COOLING":         { color: "text-cyan-400",   bg: "bg-cyan-950/30",   border: "border-cyan-800/50",   icon: <TrendingDown size={15} /> },
  "BUYER'S MARKET":  { color: "text-emerald-400", bg: "bg-emerald-950/30", border: "border-emerald-800/50", icon: <TrendingDown size={15} /> },
}

// ── Small UI components ───────────────────────────────────────────────────────
function Skeleton({ className = "" }: { className?: string }) {
  return <div className={cls("skeleton", className)} />
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">
      {children}
    </p>
  )
}

function KpiCard({
  label, value, sub, up, badge, loading,
}: {
  label: string
  value: string
  sub: string
  up?: boolean | null
  badge?: string
  loading: boolean
}) {
  if (loading) {
    return (
      <div className="card p-4">
        <Skeleton className="h-3 w-24 mb-2" />
        <Skeleton className="h-8 w-20 mb-1" />
        <Skeleton className="h-3 w-16" />
      </div>
    )
  }
  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-1 mb-1">
        <p className="text-xs text-slate-500 leading-tight">{label}</p>
        {badge && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#1a1f2e] text-slate-500 font-mono shrink-0">
            {badge}
          </span>
        )}
      </div>
      <p className={cls(
        "text-2xl font-bold font-mono",
        up === true ? "up" : up === false ? "down" : "text-slate-100"
      )}>
        {value}
      </p>
      <p className="text-xs text-slate-600 mt-0.5">{sub}</p>
    </div>
  )
}

function NewsItem({ item }: { item: any }) {
  return (
    <a
      href={item.url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-start gap-3 p-3 rounded-lg bg-[#0f1117] border border-[#1e2433] hover:border-[#2d3a50] transition-colors group"
    >
      <div className="flex-1 min-w-0">
        <p className="text-sm text-slate-200 group-hover:text-white leading-snug line-clamp-2">
          {item.title}
        </p>
        <p className="text-xs text-slate-500 mt-1">{item.source} · {ago(item.time)}</p>
        {item.desc && (
          <p className="text-xs text-slate-500 mt-1 line-clamp-1">{item.desc}</p>
        )}
      </div>
      <ExternalLink size={11} className="text-slate-600 group-hover:text-slate-400 mt-0.5 shrink-0" />
    </a>
  )
}

// ── Time range ────────────────────────────────────────────────────────────────
type Range = "5Y" | "10Y" | "20Y" | "ALL"

function sliceRange(arr: Pt[], r: Range): Pt[] {
  if (!arr.length || r === "ALL") return arr
  const years = r === "5Y" ? 5 : r === "10Y" ? 10 : 20
  const cutoff = new Date()
  cutoff.setFullYear(cutoff.getFullYear() - years)
  return arr.filter(p => p.date >= cutoff.toISOString().slice(0, 10))
}

function RangeBtn({
  active, onClick, label,
}: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      className={cls(
        "px-2 py-0.5 rounded text-xs font-medium transition-colors",
        active ? "bg-blue-500/20 text-blue-400" : "text-slate-600 hover:text-slate-300"
      )}
    >
      {label}
    </button>
  )
}

// ── Data hook ─────────────────────────────────────────────────────────────────
function useFred() {
  const [data,    setData]    = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)
  const [ts,      setTs]      = useState(0)
  const inFlight = useRef(false)

  const load = useCallback(async (force = false) => {
    if (inFlight.current) return
    inFlight.current = true
    if (!data || force) setLoading(true)
    setError(null)
    try {
      const json = await fetch("/api/fred").then(r => r.json())
      setData(json)
      setTs(Date.now())
    } catch (e: any) {
      setError(e?.message ?? "Failed to load")
    } finally {
      setLoading(false)
      inFlight.current = false
    }
  }, [data])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [])

  return { data, loading, error, ts, refresh: () => load(true) }
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function Page() {
  const { data, loading, error, ts, refresh } = useFred()
  const [csRange, setCsRange] = useState<Range>("20Y")
  const [mgRange, setMgRange] = useState<Range>("20Y")

  const cs       = (data?.caseShiller   ?? []) as Pt[]
  const mg       = (data?.mortgage      ?? []) as Pt[]
  const cpi      = (data?.cpi           ?? []) as Pt[]
  const income   = (data?.income        ?? []) as Pt[]
  const supply   = (data?.supply        ?? []) as Pt[]
  const starts   = (data?.starts        ?? []) as Pt[]
  const permits  = (data?.permits       ?? []) as Pt[]
  const t10      = (data?.treasury10yr  ?? []) as Pt[]
  const sales    = (data?.existingSales ?? []) as Pt[]
  const mspus    = (data?.medianPrice   ?? []) as Pt[]
  const news     = (data?.news          ?? []) as any[]

  // Real (CPI-adjusted) Case-Shiller
  const realCS = useMemo(() => {
    if (!cs.length || !cpi.length) return [] as Pt[]
    const latestCPI = cpi[cpi.length - 1].value
    return cs.map(pt => {
      const match =
        cpi.find(c => c.date.slice(0, 7) === pt.date.slice(0, 7)) ??
        cpi.reduce((a, b) =>
          Math.abs(new Date(b.date).getTime() - new Date(pt.date).getTime()) <
          Math.abs(new Date(a.date).getTime() - new Date(pt.date).getTime()) ? b : a
        )
      return { date: pt.date, value: match ? (pt.value / match.value) * latestCPI : pt.value }
    })
  }, [cs, cpi])

  const csSliced   = useMemo(() => sliceRange(cs,     csRange), [cs,     csRange])
  const realSliced = useMemo(() => sliceRange(realCS, csRange), [realCS, csRange])
  const mgSliced   = useMemo(() => sliceRange(mg,     mgRange), [mg,     mgRange])

  // Merge nominal + real into ONE array — fixes duplicate X-axis bug
  const csCombined = useMemo(() => {
    const realMap: Record<string, number> = {}
    realSliced.forEach(p => { realMap[p.date] = p.value })
    return csSliced.map(p => ({
      date:    p.date,
      nominal: p.value,
      real:    realMap[p.date] ?? null,
    }))
  }, [csSliced, realSliced])

  // Mortgage + T10 on same date key
  const mgT10 = useMemo(() => {
    const tm: Record<string, number> = {}
    t10.forEach(p => { tm[p.date.slice(0, 7)] = p.value })
    return mgSliced.map(p => ({
      date:     p.date.slice(0, 7),
      mortgage: p.value,
      t10:      tm[p.date.slice(0, 7)] ?? null,
    }))
  }, [mgSliced, t10])

  // Starts + permits merged
  const startsPermits = useMemo(() => {
    const sm: Record<string, number> = {}
    starts.forEach(p => { sm[p.date.slice(0, 7)] = p.value })
    return permits.map(p => ({
      date:    p.date.slice(0, 7),
      permits: p.value,
      starts:  sm[p.date.slice(0, 7)] ?? null,
    })).slice(-60)
  }, [starts, permits])

  // YoY momentum series
  const yoyMomentum = useMemo(() =>
    cs.slice(12).map((pt, i) => ({
      date: pt.date.slice(0, 7),
      yoy:  ((pt.value - cs[i].value) / cs[i].value) * 100,
    })).slice(-60)
  , [cs])

  // Scalars
  const rate       = lastPt(mg)?.value ?? null
  const supplyVal  = lastPt(supply)?.value ?? null
  const t10Val     = lastPt(t10)?.value ?? null
  const csYoY      = yoyChg(cs)
  const spread     = rate != null && t10Val != null ? rate - t10Val : null
  const mIncome    = lastPt(income) ? lastPt(income)!.value / 12 : null
  const medPrice   = lastPt(mspus)?.value ?? null
  const afford: number | null =
    medPrice && rate && mIncome
      ? (monthlyPayment(medPrice * 0.8, rate) / mIncome) * 100
      : null

  const ratePct = rate != null && mg.length ? histPct(mg, rate) : null

  const yoyAllVals = useMemo(() =>
    cs.length < 13
      ? []
      : cs.slice(12).map((pt, i) => ((pt.value - cs[i].value) / cs[i].value) * 100)
  , [cs])

  const yoyPct =
    csYoY != null && yoyAllVals.length
      ? Math.round(yoyAllVals.filter(v => v <= csYoY).length / yoyAllVals.length * 100)
      : null

  const { phase, rationale } = useMemo(
    () => computePhase(afford, supplyVal, csYoY),
    [afford, supplyVal, csYoY]
  )
  const ps = PHASE_STYLE[phase]

  const buyerMsg =
    afford && afford > 35
      ? `At ${afford.toFixed(0)}% of gross income, buying is severely stretched. Wait for rate relief or negotiate seller concessions aggressively.`
      : afford && afford > 28
      ? `At ${afford.toFixed(0)}% of gross income, buying is expensive. Rate buydowns and ARM products are worth evaluating.`
      : `Affordability is reasonable. Focus on location quality over market timing.`

  const sellerMsg =
    supplyVal && supplyVal < 3
      ? `Only ${supplyVal.toFixed(1)} months of supply. You have strong pricing power — price at or above comps.`
      : supplyVal && supplyVal > 6
      ? `${supplyVal.toFixed(1)} months of supply gives buyers leverage. Price accurately and expect negotiations.`
      : `Near-balanced inventory. Accurate pricing matters more than timing.`

  const investorMsg =
    spread != null
      ? `Mortgage-Treasury spread is ${spread.toFixed(2)}% — ${
          spread > 2.5
            ? "elevated, rates may compress faster than Treasuries when credit conditions ease"
            : "near normal, rate relief will track Treasury yields"
        }. ${
          csYoY != null && yoyPct != null
            ? `Price appreciation is at the ${yoyPct}th historical percentile — ${
                yoyPct > 70
                  ? "underwrite conservatively"
                  : yoyPct < 30
                  ? "below-average momentum, watch inventory for entry signal"
                  : "moderate growth, underwrite to rent coverage"
              }.`
            : ""
        }`
      : "Monitor cap rate vs. all-in debt cost. Positive leverage requires cap rate above borrowing cost."

  const isLoading = loading && !data

  return (
    <div className="min-h-screen bg-[#0a0b0f]">

      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#0a0b0f] border-b border-[#1e2433]">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center shrink-0">
              <Home size={14} className="text-white" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-100 leading-none">Real Estate Dashboard</p>
              <p className="text-xs text-slate-500 mt-0.5">FRED · Freddie Mac · U.S. Census — cached 6h</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {ts > 0 && (
              <span className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500">
                <Clock size={11} />
                {new Date(ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
              </span>
            )}
            <button
              onClick={refresh}
              disabled={loading}
              className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-[#1e2433] bg-[#111318] text-slate-400 hover:text-slate-200 hover:border-[#2d3a50] transition-all disabled:opacity-50"
            >
              <RefreshCw size={11} className={loading ? "animate-spin" : ""} />
              {loading ? "Loading…" : "Refresh"}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-8">

        {/* API key notice */}
        {data?.error && (
          <div className="card p-4 border-amber-900/40 bg-amber-950/10">
            <p className="text-sm text-amber-400 font-semibold mb-1">⚠ FRED API Key Required</p>
            <p className="text-xs text-slate-400 mb-2">{data.error}</p>
            <p className="text-xs text-slate-500">
              Free key at{" "}
              <a
                href="https://fred.stlouisfed.org/docs/api/api_key.html"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:underline"
              >
                fred.stlouisfed.org
              </a>
              {" "}— add as <code className="bg-[#1a1f2e] px-1 rounded">FRED_API_KEY</code> in Vercel Environment Variables.
            </p>
          </div>
        )}

        {error && (
          <div className="card p-4 border-red-900/40 bg-red-950/10 flex items-center gap-3">
            <AlertTriangle size={15} className="text-red-400 shrink-0" />
            <p className="text-sm text-red-300">{error}</p>
          </div>
        )}

        {/* Market Phase */}
        <section>
          <SectionLabel>Market Phase</SectionLabel>
          <div className={cls("card p-4 border", ps.border, ps.bg)}>
            <div className="flex items-center gap-3 mb-3">
              <span className={ps.color}>{ps.icon}</span>
              <span className={cls("text-lg font-bold tracking-wide", ps.color)}>{phase}</span>
              <span className="text-xs text-slate-500 ml-auto hidden sm:block">
                Composite: supply + price momentum + affordability
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {isLoading
                ? [1, 2, 3].map(i => <Skeleton key={i} className="h-6 w-48 rounded-full" />)
                : rationale.map((r, i) => (
                    <span
                      key={i}
                      className="text-xs px-3 py-1 rounded-full bg-[#0a0b0f] border border-[#1e2433] text-slate-400"
                    >
                      {r}
                    </span>
                  ))
              }
            </div>
          </div>
        </section>

        {/* KPIs */}
        <section>
          <SectionLabel>Key Metrics</SectionLabel>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard
              label="30-Yr Mortgage Rate"
              value={rate ? rate.toFixed(2) + "%" : "—"}
              sub="Freddie Mac weekly avg"
              badge={ratePct != null ? `${ratePct}th pct` : undefined}
              up={null}
              loading={isLoading}
            />
            <KpiCard
              label="Price Change YoY"
              value={csYoY != null ? pct(csYoY) : "—"}
              sub="Case-Shiller national"
              badge={yoyPct != null ? `${yoyPct}th pct` : undefined}
              up={csYoY != null ? csYoY >= 0 : null}
              loading={isLoading}
            />
            <KpiCard
              label="Months of Supply"
              value={supplyVal ? supplyVal.toFixed(1) + " mo" : "—"}
              sub={
                supplyVal
                  ? supplyVal < 4 ? "Tight — seller advantage"
                  : supplyVal > 6 ? "Elevated — buyer leverage"
                  : "Near balanced"
                  : "Existing homes"
              }
              up={supplyVal != null ? supplyVal > 5 : null}
              loading={isLoading}
            />
            <KpiCard
              label="Affordability"
              value={afford ? afford.toFixed(0) + "% income" : "—"}
              sub="Monthly P&I ÷ gross income (20% dn)"
              up={afford != null ? afford < 28 : null}
              loading={isLoading}
            />
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
            <KpiCard
              label="10-Yr Treasury"
              value={t10Val ? t10Val.toFixed(2) + "%" : "—"}
              sub="Mortgage rate driver"
              up={null}
              loading={isLoading}
            />
            <KpiCard
              label="Mortgage-T10 Spread"
              value={spread ? spread.toFixed(2) + "%" : "—"}
              sub={spread != null ? spread > 2.5 ? "Wide — may compress faster" : "Near normal" : "30yr minus 10yr"}
              up={spread != null ? spread < 2.5 : null}
              loading={isLoading}
            />
            <KpiCard
              label="Existing Home Sales"
              value={lastPt(sales) ? (lastPt(sales)!.value / 1000).toFixed(2) + "M" : "—"}
              sub="Annual rate (SAAR)"
              up={null}
              loading={isLoading}
            />
            <KpiCard
              label="Housing Starts"
              value={lastPt(starts) ? lastPt(starts)!.value.toFixed(0) + "K" : "—"}
              sub="Monthly annualized"
              up={null}
              loading={isLoading}
            />
          </div>
        </section>

        {/* Case-Shiller chart */}
        <section>
          <div className="card p-5">
            <div className="flex items-start justify-between mb-4 gap-4 flex-wrap">
              <div>
                <p className="text-base font-semibold text-slate-100">Case-Shiller Home Price Index</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Blue = nominal · Green dashed = inflation-adjusted (real) · 100 = Jan 2000
                </p>
              </div>
              <div className="flex gap-1">
                {(["5Y", "10Y", "20Y", "ALL"] as Range[]).map(r => (
                  <RangeBtn key={r} label={r} active={csRange === r} onClick={() => setCsRange(r)} />
                ))}
              </div>
            </div>

            {isLoading ? (
              <Skeleton className="h-56 w-full" />
            ) : csCombined.length > 0 ? (
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={csCombined} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#13161f" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(d: string) => d.slice(0, 7)}
                    tick={{ fill: "#4b5563", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    interval={Math.max(1, Math.floor(csCombined.length / 8))}
                  />
                  <YAxis
                    domain={["auto", "auto"]}
                    tick={{ fill: "#4b5563", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={38}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    labelFormatter={(l: string) =>
                      new Date(l).toLocaleDateString("en-US", { month: "long", year: "numeric" })
                    }
                    formatter={(v: number, name: string) => [
                      v.toFixed(1),
                      name === "nominal" ? "Nominal" : "Real (CPI-adj)",
                    ]}
                  />
                  <ReferenceLine y={100} stroke="#2d3a50" strokeDasharray="4 4" />
                  <Line
                    type="monotone"
                    dataKey="nominal"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="real"
                    stroke="#10b981"
                    strokeWidth={1.5}
                    dot={false}
                    isAnimationActive={false}
                    strokeDasharray="5 3"
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-sm text-slate-500 py-10 text-center">
                Add FRED_API_KEY to load charts.
              </p>
            )}
          </div>
        </section>

        {/* Mortgage + Treasury chart */}
        <section>
          <div className="card p-5">
            <div className="flex items-start justify-between mb-4 gap-4 flex-wrap">
              <div>
                <p className="text-base font-semibold text-slate-100">Mortgage Rate &amp; 10-Yr Treasury</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Amber = 30-yr mortgage · Blue dashed = 10-yr Treasury · Gap = mortgage spread
                </p>
              </div>
              <div className="flex gap-1">
                {(["5Y", "10Y", "20Y", "ALL"] as Range[]).map(r => (
                  <RangeBtn key={r} label={r} active={mgRange === r} onClick={() => setMgRange(r)} />
                ))}
              </div>
            </div>

            {isLoading ? (
              <Skeleton className="h-48 w-full" />
            ) : mgT10.length > 0 ? (
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={mgT10} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#13161f" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "#4b5563", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    interval={Math.max(1, Math.floor(mgT10.length / 8))}
                  />
                  <YAxis
                    domain={["auto", "auto"]}
                    tickFormatter={(v: number) => v.toFixed(1) + "%"}
                    tick={{ fill: "#4b5563", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={42}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(v: number, n: string) => [
                      v.toFixed(2) + "%",
                      n === "mortgage" ? "30-Yr Mortgage" : "10-Yr Treasury",
                    ]}
                  />
                  <Line
                    type="monotone"
                    dataKey="mortgage"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="t10"
                    stroke="#3b82f6"
                    strokeWidth={1.5}
                    dot={false}
                    isAnimationActive={false}
                    strokeDasharray="5 3"
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-sm text-slate-500 py-10 text-center">
                Add FRED_API_KEY to load charts.
              </p>
            )}
          </div>
        </section>

        {/* Supply pipeline */}
        <section>
          <div className="card p-5">
            <p className="text-base font-semibold text-slate-100 mb-1">
              Supply Pipeline — Starts &amp; Permits
            </p>
            <p className="text-xs text-slate-500 mb-4">
              Permits lead starts by 1–3 months and supply by 6–12 months.
              Falling permits = fewer homes coming. Thousands of units.
            </p>
            {isLoading ? (
              <Skeleton className="h-44 w-full" />
            ) : startsPermits.length > 0 ? (
              <ResponsiveContainer width="100%" height={180}>
                <LineChart data={startsPermits} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#13161f" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "#4b5563", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    interval={Math.max(1, Math.floor(startsPermits.length / 8))}
                  />
                  <YAxis
                    tick={{ fill: "#4b5563", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={38}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(v: number, n: string) => [
                      v.toFixed(0) + "K",
                      n === "permits" ? "Building Permits" : "Housing Starts",
                    ]}
                  />
                  <Line
                    type="monotone"
                    dataKey="permits"
                    stroke="#8b5cf6"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="starts"
                    stroke="#06b6d4"
                    strokeWidth={1.5}
                    dot={false}
                    isAnimationActive={false}
                    strokeDasharray="5 3"
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-sm text-slate-500 py-10 text-center">
                Add FRED_API_KEY to load charts.
              </p>
            )}
          </div>
        </section>

        {/* Months of supply bar chart */}
        {supply.length > 0 && (
          <section>
            <div className="card p-5">
              <p className="text-base font-semibold text-slate-100 mb-1">Months of Housing Supply</p>
              <p className="text-xs text-slate-500 mb-4">
                Under 4 months = seller&apos;s market. Over 6 months = buyer&apos;s market. 4–6 = balanced.
              </p>
              <ResponsiveContainer width="100%" height={160}>
                <BarChart data={supply.slice(-60)} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#13161f" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(d: string) => d.slice(0, 7)}
                    tick={{ fill: "#4b5563", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    interval={11}
                  />
                  <YAxis
                    tick={{ fill: "#4b5563", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={28}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(v: number) => [v.toFixed(1) + " mo", "Supply"]}
                  />
                  <ReferenceLine y={6} stroke="#ef4444" strokeDasharray="4 4" strokeWidth={1} />
                  <ReferenceLine y={4} stroke="#10b981" strokeDasharray="4 4" strokeWidth={1} />
                  <Bar dataKey="value" fill="#3b82f6" opacity={0.7} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
              <div className="flex gap-4 mt-2">
                <span className="text-[10px] text-slate-500 flex items-center gap-1.5">
                  <span className="w-4 h-px bg-emerald-500 inline-block" /> 4 mo balanced floor
                </span>
                <span className="text-[10px] text-slate-500 flex items-center gap-1.5">
                  <span className="w-4 h-px bg-red-500 inline-block" /> 6 mo buyer threshold
                </span>
              </div>
            </div>
          </section>
        )}

        {/* YoY momentum */}
        {yoyMomentum.length > 0 && (
          <section>
            <div className="card p-5">
              <p className="text-base font-semibold text-slate-100 mb-1">
                Price Appreciation — Monthly YoY Rate
              </p>
              <p className="text-xs text-slate-500 mb-4">
                Year-over-year % change each month. Crossing zero signals a market inflection point.
              </p>
              <ResponsiveContainer width="100%" height={160}>
                <LineChart data={yoyMomentum} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#13161f" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "#4b5563", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    interval={11}
                  />
                  <YAxis
                    tickFormatter={(v: number) => v.toFixed(0) + "%"}
                    tick={{ fill: "#4b5563", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    width={36}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(v: number) => [v.toFixed(1) + "%", "YoY"]}
                  />
                  <ReferenceLine y={0} stroke="#2d3a50" />
                  <Line
                    type="monotone"
                    dataKey="yoy"
                    stroke="#10b981"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>
        )}

        {/* Decision Framework */}
        <section>
          <SectionLabel>Decision Framework</SectionLabel>
          <div className="grid md:grid-cols-3 gap-3">
            {[
              { title: "🏠 Buyers",    text: buyerMsg,    border: "border-l-2 border-blue-800" },
              { title: "📋 Sellers",   text: sellerMsg,   border: "border-l-2 border-emerald-800" },
              { title: "📈 Investors", text: investorMsg, border: "border-l-2 border-purple-800" },
            ].map(({ title, text, border }) => (
              <div key={title} className={cls("card p-4", border)}>
                <p className="text-sm font-semibold text-slate-200 mb-2">{title}</p>
                {isLoading
                  ? <Skeleton className="h-16 w-full" />
                  : <p className="text-sm text-slate-400 leading-relaxed">{text}</p>
                }
              </div>
            ))}
          </div>
        </section>

        {/* News */}
        <section>
          <SectionLabel>Real Estate News</SectionLabel>
          {isLoading ? (
            <div className="grid md:grid-cols-2 gap-2">
              {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-16 rounded-lg" />)}
            </div>
          ) : news.length > 0 ? (
            <div className="grid md:grid-cols-2 gap-2">
              {news.map((n: any, i: number) => <NewsItem key={i} item={n} />)}
            </div>
          ) : (
            <p className="text-sm text-slate-500">No news available.</p>
          )}
        </section>

        {/* Footer */}
        <footer className="text-xs text-slate-600 text-center pb-4 space-y-1">
          <p>Data: FRED (Federal Reserve Bank of St. Louis) · Freddie Mac · U.S. Census Bureau · HousingWire</p>
          <p>Affordability assumes 20% down, 30-yr fixed, gross income basis. Data cached 6 hours.</p>
        </footer>

      </main>
    </div>
  )
}
