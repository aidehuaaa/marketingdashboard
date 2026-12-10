import { useEffect, useMemo, useState } from "react";
import { Activity, BarChart3, CalendarDays, Loader2, Sparkles, X } from "lucide-react";
import { api, type FinanceMain, type KlineBar, type MinuteData, type NewsItem, type Quote, type StockBoards, type StockFlow } from "@/lib/api";
import { fmtPct, fmtPrice, fmtYuan } from "@/lib/format";

type DetailTab = "minute" | "day" | "week";

function EmptyChart({ label }: { label: string }) {
  return <div className="flex h-[300px] items-center justify-center rounded border border-db-border/40 bg-db-subtle/15 text-body text-db-faint">{label}</div>;
}

function ChartGrid() {
  return <>{[24, 79, 134, 189, 244].map((y) => <line key={y} x1="44" y1={y} x2="744" y2={y} stroke="rgba(148,163,184,.12)" />)}<line x1="44" y1="24" x2="44" y2="244" stroke="rgba(148,163,184,.25)" /><line x1="44" y1="244" x2="744" y2="244" stroke="rgba(148,163,184,.25)" /></>;
}

export function LegacyMinuteChart({ data }: { data: MinuteData | null }) {
  const points = data?.points || [];
  if (points.length < 2) return <EmptyChart label={data?.degraded ? "分时数据暂不可用，未伪造曲线" : "暂无分时数据"} />;
  const values = points.map((item) => item.p).filter(Number.isFinite);
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const coords = points.map((item, index) => `${44 + (index / Math.max(points.length - 1, 1)) * 700},${24 + ((max - item.p) / span) * 220}`).join(" ");
  return <div className="rounded border border-db-border/40 bg-db-subtle/15 p-2"><svg viewBox="0 0 760 280" className="h-[300px] w-full" role="img" aria-label="分时图"><ChartGrid /><polygon points={`44,244 ${coords} 744,244`} fill="rgba(34,211,238,.08)" /><polyline fill="none" stroke="#22d3ee" strokeWidth="2" points={coords} /><text x="50" y="18" fill="rgba(148,163,184,.8)" fontSize="11">{fmtPrice(max)}</text><text x="50" y="260" fill="rgba(148,163,184,.8)" fontSize="11">{fmtPrice(min)}</text><text x="44" y="272" fill="rgba(148,163,184,.55)" fontSize="10">开盘</text><text x="710" y="272" fill="rgba(148,163,184,.55)" fontSize="10">收盘</text></svg></div>;
}

function MinuteChart({ data }: { data: MinuteData | null }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const points = data?.points || [];
  if (points.length < 2) return <EmptyChart label={data?.degraded ? "分时数据暂不可用，未伪造曲线" : "暂无分时数据"} />;
  const values = points.map((item) => item.p).filter(Number.isFinite);
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const xAt = (index: number) => 44 + (index / Math.max(points.length - 1, 1)) * 700;
  const yAt = (value: number) => 24 + ((max - value) / span) * 220;
  const coords = points.map((item, index) => `${xAt(index)},${yAt(item.p)}`).join(" ");
  const selected = hovered === null ? null : points[hovered];
  const previous = data?.prec || points[0]?.p || 0;
  const change = selected && previous ? ((selected.p - previous) / previous) * 100 : null;
  return <div className="relative rounded border border-db-border/40 bg-db-subtle/15 p-2">
    <svg viewBox="0 0 760 280" className="h-[300px] w-full" role="img" aria-label="分时图" onMouseLeave={() => setHovered(null)}>
      <ChartGrid /><polygon points={`44,244 ${coords} 744,244`} fill="rgba(34,211,238,.08)" /><polyline fill="none" stroke="#22d3ee" strokeWidth="2" points={coords} />
      {hovered !== null && <line x1={xAt(hovered)} x2={xAt(hovered)} y1="24" y2="258" stroke="rgba(226,232,240,.55)" strokeDasharray="3 3" />}
      {points.map((item, index) => <rect key={`minute-hit-${item.t}-${index}`} x={Math.max(44, xAt(index) - 350 / Math.max(points.length - 1, 1))} y="24" width={Math.max(8, 700 / Math.max(points.length - 1, 1))} height="234" fill="transparent" className="cursor-crosshair" onMouseEnter={() => setHovered(index)} />)}
      <text x="50" y="18" fill="rgba(148,163,184,.85)" fontSize="12">{fmtPrice(max)}</text><text x="50" y="260" fill="rgba(148,163,184,.85)" fontSize="12">{fmtPrice(min)}</text><text x="44" y="272" fill="rgba(148,163,184,.65)" fontSize="12">开盘</text><text x="710" y="272" fill="rgba(148,163,184,.65)" fontSize="12">收盘</text>
    </svg>
    {selected && <div data-minute-tooltip="true" className="pointer-events-none absolute right-4 top-4 min-w-[190px] rounded border border-cyan-400/35 bg-db-panel/95 px-3 py-2.5 text-body text-db-secondary shadow-lg"><div className="mb-1.5 text-body font-semibold text-db-primary">{selected.t}</div><div className="grid grid-cols-2 gap-x-4 gap-y-1"><span>价格 <b className="text-cyan-200">{fmtPrice(selected.p)}</b></span><span>昨收 <b className="text-db-primary">{fmtPrice(previous)}</b></span><span>涨跌 <b className={change !== null && change >= 0 ? "text-rose-200" : "text-emerald-200"}>{change === null ? "—" : `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`}</b></span><span>时间 <b className="text-db-primary">{selected.t}</b></span></div></div>}
  </div>;
}

export function LegacyKlineChart({ points }: { points: KlineBar[] }) {
  if (points.length < 2) return <EmptyChart label="暂无 K 线数据" />;
  const visible = points.slice(-100);
  const max = Math.max(...visible.map((item) => item.h)), min = Math.min(...visible.map((item) => item.l)), span = max - min || 1;
  const chartY = (value: number) => 24 + ((max - value) / span) * 190;
  const volumeMax = Math.max(...visible.map((item) => item.v), 1), step = 700 / Math.max(visible.length - 1, 1);
  const ma = (index: number, size: number) => index + 1 < size ? null : visible.slice(index + 1 - size, index + 1).reduce((sum, item) => sum + item.c, 0) / size;
  const maLine = (size: number) => visible.map((_, index) => { const value = ma(index, size); return value === null ? null : `${44 + index * step},${chartY(value)}`; }).filter(Boolean).join(" ");
  return <div className="rounded border border-db-border/40 bg-db-subtle/15 p-2"><svg viewBox="0 0 760 300" className="h-[300px] w-full" role="img" aria-label="K线图"><ChartGrid />{visible.map((item, index) => { const x = 44 + index * step, rising = item.c >= item.o, color = rising ? "#fb7185" : "#34d399", top = Math.min(chartY(item.o), chartY(item.c)), height = Math.max(2, Math.abs(chartY(item.o) - chartY(item.c))), volumeHeight = (item.v / volumeMax) * 30; return <g key={`${item.t}-${index}`}><line x1={x} x2={x} y1={chartY(item.h)} y2={chartY(item.l)} stroke={color} /><rect x={x - 2.5} y={top} width="5" height={height} fill={color} /><rect x={x - 2.5} y={252 - volumeHeight} width="5" height={volumeHeight} fill={color} opacity=".45" /></g>; })}<polyline fill="none" stroke="#facc15" strokeWidth="1.2" points={maLine(5)} /><polyline fill="none" stroke="#fb923c" strokeWidth="1.2" points={maLine(20)} /><polyline fill="none" stroke="#a78bfa" strokeWidth="1.2" points={maLine(60)} /><text x="50" y="18" fill="rgba(148,163,184,.8)" fontSize="11">{fmtPrice(max)}</text><text x="50" y="242" fill="rgba(148,163,184,.8)" fontSize="11">{fmtPrice(min)}</text><text x="54" y="292" fill="#facc15" fontSize="10">MA5</text><text x="92" y="292" fill="#fb923c" fontSize="10">MA20</text><text x="140" y="292" fill="#a78bfa" fontSize="10">MA60</text><text x="680" y="292" fill="rgba(148,163,184,.55)" fontSize="10">成交量</text></svg></div>;
}

function KlineChart({ points }: { points: KlineBar[] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (points.length < 2) return <EmptyChart label="暂无 K 线数据" />;
  const visible = points.slice(-100);
  const max = Math.max(...visible.map((item) => item.h)), min = Math.min(...visible.map((item) => item.l)), span = max - min || 1;
  const chartY = (value: number) => 24 + ((max - value) / span) * 190;
  const volumeMax = Math.max(...visible.map((item) => item.v), 1), step = 700 / Math.max(visible.length - 1, 1);
  const ma = (index: number, size: number) => index + 1 < size ? null : visible.slice(index + 1 - size, index + 1).reduce((sum, item) => sum + item.c, 0) / size;
  const maLine = (size: number) => visible.map((_, index) => { const value = ma(index, size); return value === null ? null : `${44 + index * step},${chartY(value)}`; }).filter(Boolean).join(" ");
  const selected = hovered === null ? null : visible[hovered];
  const previous = hovered !== null ? visible[hovered - 1]?.c : undefined;
  const change = selected && previous ? ((selected.c - previous) / previous) * 100 : null;
  return <div className="relative rounded border border-db-border/40 bg-db-subtle/15 p-2">
    <svg viewBox="0 0 760 300" className="h-[300px] w-full" role="img" aria-label="K线图" onMouseLeave={() => setHovered(null)}>
      <ChartGrid />
      {visible.map((item, index) => { const x = 44 + index * step, rising = item.c >= item.o, color = rising ? "#fb7185" : "#34d399", top = Math.min(chartY(item.o), chartY(item.c)), height = Math.max(2, Math.abs(chartY(item.o) - chartY(item.c))), volumeHeight = (item.v / volumeMax) * 30; return <g key={`${item.t}-${index}`}><line x1={x} x2={x} y1={chartY(item.h)} y2={chartY(item.l)} stroke={color} /><rect x={x - 2.5} y={top} width="5" height={height} fill={color} /><rect x={x - 2.5} y={252 - volumeHeight} width="5" height={volumeHeight} fill={color} opacity=".45" /></g>; })}
      {hovered !== null && <line x1={44 + hovered * step} x2={44 + hovered * step} y1="24" y2="258" stroke="rgba(226,232,240,.55)" strokeDasharray="3 3" />}
      <polyline fill="none" stroke="#facc15" strokeWidth="1.4" points={maLine(5)} /><polyline fill="none" stroke="#fb923c" strokeWidth="1.4" points={maLine(20)} /><polyline fill="none" stroke="#a78bfa" strokeWidth="1.4" points={maLine(60)} />
      {visible.map((item, index) => <rect key={`hit-${item.t}-${index}`} x={Math.max(44, 44 + index * step - step / 2)} y="24" width={Math.max(8, step)} height="234" fill="transparent" className="cursor-crosshair" onMouseEnter={() => setHovered(index)} />)}
      <text x="50" y="18" fill="rgba(148,163,184,.85)" fontSize="12">{fmtPrice(max)}</text><text x="50" y="242" fill="rgba(148,163,184,.85)" fontSize="12">{fmtPrice(min)}</text><text x="54" y="292" fill="#facc15" fontSize="12">MA5</text><text x="92" y="292" fill="#fb923c" fontSize="12">MA20</text><text x="140" y="292" fill="#a78bfa" fontSize="12">MA60</text><text x="680" y="292" fill="rgba(148,163,184,.65)" fontSize="12">成交量</text>
    </svg>
    {selected && <div data-kline-tooltip="true" className="pointer-events-none absolute right-4 top-4 min-w-[190px] rounded border border-cyan-400/35 bg-db-panel/95 px-3 py-2.5 text-body text-db-secondary shadow-lg"><div className="mb-1.5 text-body font-semibold text-db-primary">{selected.t}</div><div className="grid grid-cols-2 gap-x-4 gap-y-1"><span>开 <b className="text-db-primary">{fmtPrice(selected.o)}</b></span><span>收 <b className="text-db-primary">{fmtPrice(selected.c)}</b></span><span>高 <b className="text-rose-200">{fmtPrice(selected.h)}</b></span><span>低 <b className="text-emerald-200">{fmtPrice(selected.l)}</b></span><span>涨跌 <b className={change !== null && change >= 0 ? "text-rose-200" : "text-emerald-200"}>{change === null ? "—" : `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`}</b></span><span>量 <b className="text-db-primary">{fmtYuan(selected.v)}</b></span></div></div>}
  </div>;
}

function Stat({ label, value, tone = "text-db-secondary" }: { label: string; value: string; tone?: string }) {
  return <div className="rounded border border-db-border/40 bg-db-subtle/20 px-3 py-2.5"><div className="text-caption text-db-faint">{label}</div><div className={`mt-1 text-lg ${tone}`}>{value}</div></div>;
}

function TechnicalSummary({ quote, points }: { quote: Quote | null; points: KlineBar[] }) {
  const visible = points.slice(-60), closes = visible.map((item) => item.c);
  const average = (size: number) => closes.length >= size ? closes.slice(-size).reduce((sum, value) => sum + value, 0) / size : null;
  const ma5 = average(5), ma20 = average(20), high20 = visible.length ? Math.max(...visible.map((item) => item.h)) : null, low20 = visible.length ? Math.min(...visible.map((item) => item.l)) : null;
  const trend = ma5 !== null && ma20 !== null ? (ma5 >= ma20 ? "短线偏强" : "短线偏弱") : "数据不足";
  return <section className="rounded border border-db-border/40 bg-db-subtle/15 p-3"><div className="mb-2.5 flex items-center justify-between"><h3 className="text-body font-semibold text-db-primary">技术概览</h3><span className={`rounded px-2 py-1 text-caption ${trend === "短线偏强" ? "bg-rose-500/15 text-rose-200" : "bg-emerald-500/15 text-emerald-200"}`}>{trend}</span></div><div className="grid grid-cols-2 gap-2"><Stat label="最新价" value={quote ? fmtPrice(quote.price) : "—"} /><Stat label="MA5" value={ma5 === null ? "—" : fmtPrice(ma5)} /><Stat label="MA20" value={ma20 === null ? "—" : fmtPrice(ma20)} /><Stat label="20日高点" value={high20 === null ? "—" : fmtPrice(high20)} /><Stat label="20日低点" value={low20 === null ? "—" : fmtPrice(low20)} /><Stat label="平均成交量" value={visible.length ? fmtYuan(visible.slice(-20).reduce((sum, item) => sum + item.v, 0) / Math.min(20, visible.length)) : "—"} /></div></section>;
}

function FlowPanel({ flow }: { flow: StockFlow | null }) {
  if (!flow) return <section className="rounded border border-db-border/40 bg-db-subtle/15 p-3"><h3 className="mb-2 text-body font-semibold text-db-primary">资金流向</h3><div className="text-body text-db-faint">暂无资金流数据</div></section>;
  const positive = flow.netIn >= 0;
  return <section className="rounded border border-db-border/40 bg-db-subtle/15 p-3"><div className="mb-2.5 flex items-center justify-between"><h3 className="text-body font-semibold text-db-primary">资金流向</h3><span className={`text-body ${positive ? "text-rose-300" : "text-emerald-300"}`}>{flow.date || "今日"}</span></div><div className="grid grid-cols-2 gap-2"><Stat label="主力净流入" value={fmtYuan(flow.netIn)} tone={positive ? "text-rose-300" : "text-emerald-300"} /><Stat label="主力净占比" value={`${flow.netRatio.toFixed(2)}%`} tone={positive ? "text-rose-300" : "text-emerald-300"} /></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-db-border/50"><div className={`h-full rounded-full ${positive ? "bg-rose-400" : "bg-emerald-400"}`} style={{ width: `${Math.min(100, Math.max(4, Math.abs(flow.netRatio) * 8))}%` }} /></div></section>;
}

function FinanceMini({ finance }: { finance: FinanceMain | null }) {
  const report = finance?.reports?.[0];
  return <section className="rounded border border-db-border/40 bg-db-subtle/15 p-3"><div className="mb-2.5 flex items-center justify-between"><h3 className="text-body font-semibold text-db-primary">基本面快照</h3><span className="text-caption text-db-faint">{report?.label || "暂无财报"}</span></div>{report ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Stat label="营业收入" value={fmtYuan(report.revenue)} /><Stat label="归母净利润" value={fmtYuan(report.netProfit)} /><Stat label="净资产收益率" value={fmtPct(report.roe)} /><Stat label="资产负债率" value={fmtPct(report.debtRatio)} /><Stat label="毛利率" value={fmtPct(report.grossMargin)} /><Stat label="净利率" value={fmtPct(report.netMargin)} /><Stat label="每股收益" value={fmtPrice(report.eps)} /><Stat label="经营现金流/股" value={fmtPrice(report.ocfPerShare)} /></div> : <div className="text-body text-db-faint">暂无财务数据</div>}</section>;
}

function BoardTags({ boards }: { boards: StockBoards | null }) {
  const tags = boards ? [boards.industry, boards.area, ...(boards.concepts || [])].filter(Boolean).slice(0, 8) : [];
  return <section className="rounded border border-db-border/40 bg-db-subtle/15 p-3"><h3 className="mb-2 text-body font-semibold text-db-primary">所属板块</h3>{tags.length ? <div className="flex flex-wrap gap-1.5">{tags.map((tag) => <span key={tag} className="rounded bg-cyan-500/10 px-2 py-1 text-caption text-cyan-200">{tag}</span>)}</div> : <div className="text-body text-db-faint">暂无板块标签</div>}</section>;
}

function NewsPanel({ news }: { news: NewsItem[] }) {
  return <section className="rounded border border-db-border/40 bg-db-subtle/15 p-3"><h3 className="mb-2 text-body font-semibold text-db-primary">最新资讯</h3>{news.length ? <div className="space-y-2.5">{news.slice(0, 6).map((item) => <div key={item.id} className="border-b border-db-border/30 pb-2 last:border-0"><div className="line-clamp-2 text-body text-db-secondary">{item.title || item.content}</div><div className="mt-1 text-caption text-db-faint">{item.time}</div></div>)}</div> : <div className="text-body text-db-faint">暂无新闻</div>}</section>;
}

export function StockDetailModal({ code, name, onClose, onAi }: { code: string; name: string; onClose: () => void; onAi: () => void }) {
  const [tab, setTab] = useState<DetailTab>("minute");
  const [quote, setQuote] = useState<Quote | null>(null), [minute, setMinute] = useState<MinuteData | null>(null), [day, setDay] = useState<KlineBar[]>([]), [week, setWeek] = useState<KlineBar[]>([]), [flow, setFlow] = useState<StockFlow | null>(null), [boards, setBoards] = useState<StockBoards | null>(null), [finance, setFinance] = useState<FinanceMain | null>(null), [news, setNews] = useState<NewsItem[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    Promise.all([api.quotes([code]).then((rows) => rows[code] || null).catch(() => null), api.minute(code).catch(() => null), api.kline(code, "day").then((result) => result.points).catch(() => []), api.kline(code, "week").then((result) => result.points).catch(() => []), api.stockFlow(code).catch(() => null), api.stockBoards(code).catch(() => null), api.financeMain(code).catch(() => null), api.news(12).catch(() => [])]).then(([nextQuote, nextMinute, nextDay, nextWeek, nextFlow, nextBoards, nextFinance, nextNews]) => { if (!alive) return; setQuote(nextQuote); setMinute(nextMinute); setDay(nextDay); setWeek(nextWeek); setFlow(nextFlow); setBoards(nextBoards); setFinance(nextFinance); setNews(nextNews); if (!nextQuote && !nextMinute && !nextDay.length && !nextWeek.length) setError("暂时没有取得该股票的详细数据"); setLoading(false); });
    return () => { alive = false; };
  }, [code]);
  const shownName = quote?.name || name || code, tone = quote && quote.pct >= 0 ? "text-rose-300" : "text-emerald-300", shownPoints = tab === "week" ? week : day;
  const chart = useMemo(() => tab === "minute" ? <MinuteChart data={minute} /> : <KlineChart points={shownPoints} />, [minute, shownPoints, tab]);
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-2 sm:p-5" role="dialog" aria-modal="true" aria-label="个股详情" onClick={onClose}><div className="flex max-h-[95vh] w-full max-w-6xl flex-col overflow-hidden rounded-lg border border-cyan-500/30 bg-db-panel shadow-2xl" onClick={(event) => event.stopPropagation()}>
    <div className="flex shrink-0 items-center justify-between border-b border-db-border/50 px-4 py-3"><div className="min-w-0"><div className="flex items-center gap-2"><span className="truncate text-xl font-semibold text-db-primary">{shownName}</span><span className="text-body text-db-muted">{code}</span></div><div className="mt-1 flex items-center gap-3 text-lg"><span className={`font-semibold ${tone}`}>{quote ? fmtPrice(quote.price) : "—"}</span><span className={tone}>{quote ? fmtPct(quote.pct) : "—"}</span><span className="text-body text-db-faint">{quote?.time || "等待数据"}</span></div></div><div className="flex items-center gap-2"><button onClick={onAi} className="inline-flex items-center gap-1.5 rounded bg-cyan-500/15 px-3 py-2 text-body text-cyan-200 hover:bg-cyan-500/25"><Sparkles size={16} />AI分析</button><button onClick={onClose} className="rounded p-1.5 text-db-muted hover:bg-db-subtle hover:text-db-primary" title="关闭"><X size={20} /></button></div></div>
    <div className="min-h-0 flex-1 overflow-y-auto p-3"><div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6"><Stat label="开盘" value={quote ? fmtPrice(quote.open) : "—"} /><Stat label="最高" value={quote ? fmtPrice(quote.high) : "—"} /><Stat label="最低" value={quote ? fmtPrice(quote.low) : "—"} /><Stat label="成交额" value={quote ? fmtYuan(quote.amount) : "—"} /><Stat label="换手率" value={quote ? fmtPct(quote.turnover) : "—"} /><Stat label="市盈率" value={quote?.pe ? fmtPrice(quote.pe) : "—"} /></div>
      <div className="mb-3 flex flex-wrap items-center gap-2">{(["minute", "day", "week"] as DetailTab[]).map((key) => { const active = tab === key, label = key === "minute" ? "分时" : key === "day" ? "日K" : "周K", icon = key === "minute" ? <Activity size={16} /> : key === "day" ? <BarChart3 size={16} /> : <CalendarDays size={16} />; return <button key={key} onClick={() => setTab(key)} className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-body ${active ? "bg-cyan-500/20 text-cyan-200" : "text-db-muted hover:bg-db-subtle hover:text-db-primary"}`}>{icon}{label}</button>; })}{loading && <span className="ml-1 inline-flex items-center gap-1 text-body text-db-faint"><Loader2 size={16} className="animate-spin" />加载中</span>}</div>
      {error && <div className="mb-3 rounded border border-amber-500/25 bg-amber-500/5 px-3 py-2.5 text-body text-amber-200">{error}</div>}<div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]"><div>{chart}</div><TechnicalSummary quote={quote} points={shownPoints} /></div><div className="mt-3 grid gap-3 lg:grid-cols-2"><FlowPanel flow={flow} /><BoardTags boards={boards} /></div><div className="mt-3"><FinanceMini finance={finance} /></div><div className="mt-3"><NewsPanel news={news} /></div><p className="mt-3 text-caption text-db-faint">数据仅供信息展示，不构成投资建议。日K/周K为复权历史数据，财务和资金字段取决于上游数据源。</p>
    </div>
  </div></div>;
}

