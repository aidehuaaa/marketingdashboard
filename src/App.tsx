import { useEffect, useMemo, useState } from "react";
import { Navigate, Routes, Route } from "react-router";
import { TickerTape, type TapeItem } from "@/components/dash/TickerTape";
import { DashboardHeader } from "@/components/dash/DashboardHeader";
import { StarHint } from "@/components/dash/StarHint";
import { DashboardLayout, type PanelRowDef } from "@/components/dash/DashboardLayout";
import { IndexPanel } from "@/components/dash/IndexPanel";
import { CommodityPanel } from "@/components/dash/CommodityPanel";
import { TreasuryPanel } from "@/components/dash/TreasuryPanel";
import { SectorPanel } from "@/components/dash/SectorPanel";
import { MoneyFlowPanel } from "@/components/dash/MoneyFlowPanel";
import { RankPanel } from "@/components/dash/RankPanel";
import { BoardFlowPanel } from "@/components/dash/BoardFlowPanel";
import { NewsPanel } from "@/components/dash/NewsPanel";
import { ChainPanel } from "@/components/dash/ChainPanel";
import { WatchlistPanel } from "@/components/dash/WatchlistPanel";
import { StockAiAnalysis } from "@/components/dash/StockAiAnalysis";
import { StockDetailModal } from "@/components/dash/StockDetailModal";
import { useSharedPolling } from "@/hooks/useSharedPolling";
import { useQuotes } from "@/lib/market";
import { useFullscreen } from "@/hooks/useFullscreen";
import { api } from "@/lib/api";
import { POLL } from "@/lib/intervals";
import { INDICES, FOREX, COMMODITIES } from "@/config/dashboard";

function Tape() {
  const codes = useMemo(() => [...INDICES.map((i) => i.code), ...FOREX.map((i) => i.code)], []);
  const futureCodes = useMemo(() => COMMODITIES.map((c) => c.code), []);
  // 指数与期货报价: 统一报价中心(与全站所有面板同帧)
  const quotes = useQuotes(codes);
  const futures = useQuotes(futureCodes);
  const { data: treasuries } = useSharedPolling("treasuries", () => api.treasuries(), POLL.TREASURY_LIVE);

  const items: TapeItem[] = useMemo(() => {
    const list: TapeItem[] = [];
    for (const d of [...INDICES, ...FOREX]) {
      const q = quotes?.[d.code];
      if (q) list.push({ key: d.code, label: d.label, price: q.price, pct: q.pct });
    }
    for (const c of COMMODITIES) {
      const q = futures?.[c.code];
      if (q) list.push({ key: c.code, label: c.label, price: q.price, pct: q.pct });
    }
    for (const sym of ["US10Y", "US2Y"]) {
      const t = treasuries?.find((x) => x.symbol === sym);
      if (t)
        list.push({
          key: sym,
          label: `美债${sym.replace("US", "")}收益率`,
          price: t.yield,
          pct: t.yield ? (t.change / t.yield) * 100 : 0, // yield 缺失(接口异常归一为 0)时不产生 Infinity%
          digits: 3,
        });
    }
    return list;
  }, [quotes, futures, treasuries]);

  if (items.length === 0) return <div className="h-7 border-b border-db-border/40 bg-db-ticker" />;
  return <TickerTape items={items} />;
}

const PANEL_ROWS: PanelRowDef[] = [
  {
    defaultH: 0.30,
    panels: [
      { id: "index", component: IndexPanel, defaultW: 0.25, mobileH: "h-[560px]" },
      { id: "sector", component: SectorPanel, defaultW: 0.4167, mobileH: "h-[560px]" },
      { id: "news", component: NewsPanel, defaultW: 0.3333, mobileH: "h-[560px]" },
    ],
  },
  {
    defaultH: 0.34,
    panels: [
      { id: "boardFlow", component: BoardFlowPanel, defaultW: 0.2, mobileH: "h-[340px]" },
      { id: "moneyFlow", component: MoneyFlowPanel, defaultW: 0.2, mobileH: "h-[340px]" },
      { id: "rank", component: RankPanel, defaultW: 0.2, mobileH: "h-[340px]" },
      { id: "commodity", component: CommodityPanel, defaultW: 0.2, mobileH: "h-[300px]" },
      { id: "treasury", component: TreasuryPanel, defaultW: 0.2, mobileH: "h-[340px]" },
    ],
  },
  {
    defaultH: 0.36,
    panels: [
      { id: "watchlist", component: WatchlistPanel, defaultW: 0.2222, mobileH: "h-[400px]" },
      { id: "chain", component: ChainPanel, defaultW: 0.7778, mobileH: "h-[560px]" },
    ],
  },
];

function StockDetailLayer() {
  const [detail, setDetail] = useState<{ code: string; name: string } | null>(null);
  const [analysis, setAnalysis] = useState<{ code: string; name: string } | null>(null);

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const next = (event as CustomEvent<{ code?: string; name?: string }>).detail;
      if (!next?.code) return;
      setDetail({ code: next.code, name: next.name || next.code });
    };
    window.addEventListener("stock-detail-open", handleOpen);
    return () => window.removeEventListener("stock-detail-open", handleOpen);
  }, []);

  return (
    <>
      {detail && (
        <StockDetailModal
          code={detail.code}
          name={detail.name}
          onClose={() => setDetail(null)}
          onAi={() => { setAnalysis(detail); setDetail(null); }}
        />
      )}
      {analysis && (
        <StockAiAnalysis
          code={analysis.code}
          name={analysis.name}
          onClose={() => setAnalysis(null)}
        />
      )}
    </>
  );
}

function Dashboard() {
  const { isFullscreen, toggle } = useFullscreen();
  return (
    <div className="flex min-h-screen flex-col bg-db-canvas text-db-primary lg:h-screen lg:overflow-hidden">
      <DashboardHeader
        title="市场研究驾驶舱"
        subtitle="MARKET RESEARCH COCKPIT"
        accent="cyan"
        tagline="沪深港美 · 大宗 · 美债 · 板块 · 资金流 · 快讯 · 产业链"
        linkTo="/"
        linkLabel=""
        links={[]}
        live
        githubUrl="https://github.com/theBigGavin/marketingdashboard"
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggle}
      />
      <Tape />
      <StarHint githubUrl="https://github.com/theBigGavin/marketingdashboard" />
      <DashboardLayout rows={PANEL_ROWS} />
      <StockDetailLayer />
    </div>
  );
}

/** 托管模式上下文: HostingGate 探测结果(enabled) 复用同一次探测, 供 Dashboard/路由消费
 *  (定义在 src/lib/hosting-context.ts, 独立模块避免 AiDashboard ↔ App 循环依赖) */

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Dashboard />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return <AppRoutes />;
}
