/* eslint-disable react-hooks/set-state-in-effect -- legacy component retained for backward compatibility */
import { useEffect, useMemo, useState } from "react";
import { Activity, BarChart3, CalendarDays, Loader2, Sparkles, X } from "lucide-react";
import { api, type KlineBar, type MinuteData, type NewsItem, type Quote, type StockFlow } from "@/lib/api";
import { fmtPct, fmtPrice, fmtYuan } from "@/lib/format";
import { StockDetailModal as ProfessionalStockDetailModal } from "./StockDetailModalPro";

type DetailTab = "minute" | "day" | "week";

function EmptyChart({ label }: { label: string }) {
  return <div className="flex h-[280px] items-center justify-center rounded border border-db-border/40 bg-db-subtle/15 text-meta text-db-faint">{label}</div>;
}

function MinuteChart({ data }: { data: MinuteData | null }) {
  const points = data?.points || [];
  if (points.length < 2) return <EmptyChart label={data?.degraded ? "分时数据暂不可用，未伪造曲线" : "暂无分时数据"} />;
  const values = points.map((item) => item.p).filter((value) => Number.isFinite(value));
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const coords = points.map((item, index) => {
    const x = 42 + (index / (points.length - 1)) * 700;
    const y = 24 + ((max - item.p) / span) * 220;
    return x.toFixed(1) + "," + y.toFixed(1);
  }).join(" ");
  return (
    <div className="rounded border border-db-border/40 bg-db-subtle/15 p-2">
      <svg viewBox="0 0 760 280" className="h-[280px] w-full" role="img" aria-label="分时图">
        <line x1="42" y1="24" x2="42" y2="244" stroke="rgba(148,163,184,.25)" />
        <line x1="42" y1="244" x2="742" y2="244" stroke="rgba(148,163,184,.25)" />
        <polyline fill="none" stroke="#22d3ee" strokeWidth="2" points={coords} />
        <text x="48" y="18" fill="rgba(148,163,184,.75)" fontSize="11">{fmtPrice(max)}</text>
        <text x="48" y="260" fill="rgba(148,163,184,.75)" fontSize="11">{fmtPrice(min)}</text>
      </svg>
    </div>
  );
}

function KlineChart({ points }: { points: KlineBar[] }) {
  if (points.length < 2) return <EmptyChart label="暂无 K 线数据" />;
  const visible = points.slice(-120);
  const highs = visible.map((item) => item.h);
  const lows = visible.map((item) => item.l);
  const max = Math.max(...highs), min = Math.min(...lows), span = max - min || 1;
  const step = 700 / Math.max(visible.length - 1, 1);
  const y = (value: number) => 24 + ((max - value) / span) * 220;
  return (
    <div className="rounded border border-db-border/40 bg-db-subtle/15 p-2">
      <svg viewBox="0 0 760 280" className="h-[280px] w-full" role="img" aria-label="K线图">
        <line x1="42" y1="24" x2="42" y2="244" stroke="rgba(148,163,184,.25)" />
        <line x1="42" y1="244" x2="742" y2="244" stroke="rgba(148,163,184,.25)" />
        {visible.map((item, index) => {
          const x = 42 + index * step;
          const rising = item.c >= item.o;
          const color = rising ? "#fb7185" : "#34d399";
          const bodyTop = Math.min(y(item.o), y(item.c));
          const bodyHeight = Math.max(2, Math.abs(y(item.o) - y(item.c)));
          return (
            <g key={item.t + "-" + index}>
              <line x1={x} x2={x} y1={y(item.h)} y2={y(item.l)} stroke={color} strokeWidth="1" />
              <rect x={x - 2.5} y={bodyTop} width="5" height={bodyHeight} fill={color} />
            </g>
          );
        })}
        <text x="48" y="18" fill="rgba(148,163,184,.75)" fontSize="11">{fmtPrice(max)}</text>
        <text x="48" y="260" fill="rgba(148,163,184,.75)" fontSize="11">{fmtPrice(min)}</text>
      </svg>
    </div>
  );
}

function Stat({ label, value, tone = "text-db-secondary" }: { label: string; value: string; tone?: string }) {
  return <div className="rounded border border-db-border/40 bg-db-subtle/20 px-2 py-1.5"><div className="text-micro text-db-faint">{label}</div><div className={"mt-0.5 text-body " + tone}>{value}</div></div>;
}

export function LegacyStockDetailModal({ code, name, onClose, onAi }: { code: string; name: string; onClose: () => void; onAi: () => void }) {
  const [tab, setTab] = useState<DetailTab>("minute");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [minute, setMinute] = useState<MinuteData | null>(null);
  const [day, setDay] = useState<KlineBar[]>([]);
  const [week, setWeek] = useState<KlineBar[]>([]);
  const [flow, setFlow] = useState<StockFlow | null>(null);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    Promise.all([
      api.quotes([code]).then((rows) => rows[code] || null).catch(() => null),
      api.minute(code).catch(() => null),
      api.kline(code, "day").then((result) => result.points).catch(() => []),
      api.kline(code, "week").then((result) => result.points).catch(() => []),
      api.stockFlow(code).catch(() => null),
      api.news(12).catch(() => []),
    ]).then(([nextQuote, nextMinute, nextDay, nextWeek, nextFlow, nextNews]) => {
      if (!alive) return;
      setQuote(nextQuote);
      setMinute(nextMinute);
      setDay(nextDay);
      setWeek(nextWeek);
      setFlow(nextFlow);
      setNews(nextNews);
      if (!nextQuote && !nextMinute && !nextDay.length && !nextWeek.length) setError("暂时没有取得该股票的详细数据");
      setLoading(false);
    });
    return () => { alive = false; };
  }, [code]);

  const chart = useMemo(() => {
    if (tab === "minute") return <MinuteChart data={minute} />;
    return <KlineChart points={tab === "day" ? day : week} />;
  }, [day, minute, tab, week]);

  const shownName = quote?.name || name || code;
  const shownPrice = quote ? fmtPrice(quote.price) : "—";
  const shownPct = quote ? fmtPct(quote.pct) : "—";
  const tone = quote && quote.pct >= 0 ? "text-rose-300" : "text-emerald-300";

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-2 sm:p-5" role="dialog" aria-modal="true" aria-label="个股详情" onClick={onClose}>
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-cyan-500/30 bg-db-panel shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex shrink-0 items-center justify-between border-b border-db-border/50 px-3 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2"><span className="truncate text-panel-title font-semibold text-db-primary">{shownName}</span><span className="text-meta text-db-muted">{code}</span></div>
            <div className="mt-1 flex items-center gap-3 text-body"><span className={"font-semibold " + tone}>{shownPrice}</span><span className={tone}>{shownPct}</span><span className="text-caption text-db-faint">{quote?.time || "等待数据"}</span></div>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={onAi} className="inline-flex items-center gap-1 rounded bg-cyan-500/15 px-2 py-1 text-caption text-cyan-200 hover:bg-cyan-500/25"><Sparkles size={13} />AI分析</button>
            <button onClick={onClose} className="rounded p-1 text-db-muted hover:bg-db-subtle hover:text-db-primary" title="关闭"><X size={17} /></button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="开盘" value={quote ? fmtPrice(quote.open) : "—"} />
            <Stat label="最高" value={quote ? fmtPrice(quote.high) : "—"} />
            <Stat label="最低" value={quote ? fmtPrice(quote.low) : "—"} />
            <Stat label="成交额" value={quote ? fmtYuan(quote.amount) : "—"} />
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {(["minute", "day", "week"] as DetailTab[]).map((key) => {
              const active = tab === key;
              const label = key === "minute" ? "分时" : key === "day" ? "日K" : "周K";
              const icon = key === "minute" ? <Activity size={13} /> : key === "day" ? <BarChart3 size={13} /> : <CalendarDays size={13} />;
              return <button key={key} onClick={() => setTab(key)} className={"inline-flex items-center gap-1 rounded px-2 py-1 text-caption " + (active ? "bg-cyan-500/20 text-cyan-200" : "text-db-muted hover:bg-db-subtle hover:text-db-primary")}>{icon}{label}</button>;
            })}
            {loading && <span className="ml-1 inline-flex items-center gap-1 text-caption text-db-faint"><Loader2 size={13} className="animate-spin" />加载中</span>}
          </div>
          {error && <div className="mb-3 rounded border border-amber-500/25 bg-amber-500/5 px-2.5 py-2 text-caption text-amber-200">{error}</div>}
          {chart}
          <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
            <section className="rounded border border-db-border/40 bg-db-subtle/15 p-2.5">
              <h3 className="mb-2 text-meta font-semibold text-db-primary">资金流向</h3>
              {flow ? <div className="grid grid-cols-2 gap-2"><Stat label="主力净流入" value={fmtYuan(flow.netIn)} tone={flow.netIn >= 0 ? "text-rose-300" : "text-emerald-300"} /><Stat label="主力净占比" value={flow.netRatio.toFixed(2) + "%"} tone={flow.netRatio >= 0 ? "text-rose-300" : "text-emerald-300"} /></div> : <div className="text-caption text-db-faint">暂无资金流数据</div>}
            </section>
            <section className="rounded border border-db-border/40 bg-db-subtle/15 p-2.5">
              <h3 className="mb-2 text-meta font-semibold text-db-primary">最新资讯</h3>
              {news.length ? <div className="space-y-2">{news.slice(0, 5).map((item) => <div key={item.id} className="border-b border-db-border/30 pb-1.5 last:border-0"><div className="line-clamp-2 text-caption text-db-secondary">{item.title || item.content}</div><div className="mt-0.5 text-micro text-db-faint">{item.time}</div></div>)}</div> : <div className="text-caption text-db-faint">暂无新闻</div>}
            </section>
          </div>
          <p className="mt-3 text-micro text-db-faint">数据仅供信息展示，不构成投资建议。日K/周K为复权历史数据，具体时效取决于上游行情源。</p>
        </div>
      </div>
    </div>
  );
}

export const StockDetailModal = ProfessionalStockDetailModal;

