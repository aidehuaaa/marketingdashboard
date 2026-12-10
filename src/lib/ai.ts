import { api, type FinanceMain, type KlineBar, type MinuteData, type NewsItem, type Quote, type StockBoards, type StockFlow } from "@/lib/api";

export interface AiSettings {
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface AiAnalysisResult {
  summary: string;
  fundamentals: string;
  technical: string;
  capital: string;
  news: string;
  buyPoint: string;
  sellPoint: string;
  riskControl: string;
  risks: string;
  conclusion: string;
}

export interface StockAnalysisData {
  code: string;
  quote: Quote | null;
  finance: FinanceMain | null;
  flow: StockFlow | null;
  boards: StockBoards | null;
  news: NewsItem[];
  minute: MinuteData | null;
  day: KlineBar[];
  week: KlineBar[];
}

export const AI_SETTINGS_KEY = "dash:ai-settings";

export const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: "OpenAI-compatible",
  baseUrl: "https://api.openai.com/v1",
  model: "",
  apiKey: "",
};

export function loadAiSettings(): AiSettings {
  try {
    const raw = window.localStorage.getItem(AI_SETTINGS_KEY);
    if (!raw) return DEFAULT_AI_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AiSettings>;
    return { ...DEFAULT_AI_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_AI_SETTINGS;
  }
}

export function saveAiSettings(settings: AiSettings) {
  window.localStorage.setItem(AI_SETTINGS_KEY, JSON.stringify(settings));
}

export function clearAiSettings() {
  window.localStorage.removeItem(AI_SETTINGS_KEY);
}

function endpoint(baseUrl: string) {
  return `${baseUrl.trim().replace(/\/+$/, "")}/chat/completions`;
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function technicalSnapshot(points: KlineBar[]) {
  const rows = points.slice(-60);
  const closes = rows.map((item) => item.c).filter(Number.isFinite);
  const latest = rows.at(-1);
  const previous = rows.at(-2);
  const ma = (size: number) => closes.length >= size ? average(closes.slice(-size)) : null;
  const volumes = rows.map((item) => item.v).filter(Number.isFinite);
  const avgVolume20 = average(volumes.slice(-20));
  return {
    count: rows.length,
    latestDate: latest?.t || null,
    latestClose: latest?.c || null,
    previousClose: previous?.c || null,
    changePct: latest && previous && previous.c ? +(((latest.c - previous.c) / previous.c) * 100).toFixed(2) : null,
    ma5: ma(5),
    ma20: ma(20),
    ma60: ma(60),
    high20: rows.length ? Math.max(...rows.slice(-20).map((item) => item.h)) : null,
    low20: rows.length ? Math.min(...rows.slice(-20).map((item) => item.l)) : null,
    latestVolume: latest?.v || null,
    avgVolume20,
    volumeRatio: latest?.v && avgVolume20 ? +(latest.v / avgVolume20).toFixed(2) : null,
    trend: ma(5) !== null && ma(20) !== null ? (ma(5)! >= ma(20)! ? "MA5在MA20上方" : "MA5在MA20下方") : "均线数据不足",
  };
}

function compactData(data: StockAnalysisData) {
  return {
    code: data.code,
    quote: data.quote && {
      name: data.quote.name,
      price: data.quote.price,
      pct: data.quote.pct,
      amount: data.quote.amount,
      turnover: data.quote.turnover,
      time: data.quote.time,
    },
    finance: data.finance && {
      name: data.finance.name,
      industry: data.finance.industry,
      reports: data.finance.reports?.slice(0, 8),
      cash: data.finance.cash,
      balance: data.finance.balance,
      mainop: data.finance.mainop?.slice(0, 6),
    },
    flow: data.flow,
    boards: data.boards,
    intraday: data.minute && {
      source: data.minute.source,
      latest: data.minute.points.at(-1) || null,
      high: data.minute.points.length ? Math.max(...data.minute.points.map((item) => item.p)) : null,
      low: data.minute.points.length ? Math.min(...data.minute.points.map((item) => item.p)) : null,
      points: data.minute.points.slice(-240),
    },
    dailyTechnical: technicalSnapshot(data.day),
    weeklyTechnical: technicalSnapshot(data.week),
    news: data.news.slice(0, 12).map((item) => ({ title: item.title, content: item.content, time: item.time })),
  };
}

export async function collectStockAnalysisData(code: string): Promise<StockAnalysisData> {
  const [quote, finance, flow, boards, news, minute, day, week] = await Promise.all([
    api.quotes([code]).then((rows) => rows[code] ?? null).catch(() => null),
    api.financeMain(code).catch(() => null),
    api.stockFlow(code).catch(() => null),
    api.stockBoards(code).catch(() => null),
    api.news(60).catch(() => []),
    api.minute(code).catch(() => null),
    api.kline(code, "day").then((result) => result.points).catch(() => []),
    api.kline(code, "week").then((result) => result.points).catch(() => []),
  ]);
  if (!quote && !finance && !flow && !boards) throw new Error("暂时没有取得该股票的数据，请稍后重试");
  const companyName = quote?.name || finance?.name || "";
  const companyNews = news.filter((item) => {
    const text = `${item.title} ${item.content}`;
    return text.includes(code) || (!!companyName && text.includes(companyName));
  });
  return { code, quote, finance, flow, boards, news: companyNews.length ? companyNews.slice(0, 20) : news.slice(0, 20), minute, day, week };
}

export async function testAiConnection(settings: AiSettings) {
  const response = await requestAi(settings, [{ role: "user", content: "请仅回复：连接成功" }], 30);
  return response.trim();
}

export async function analyzeStock(settings: AiSettings, data: StockAnalysisData) {
  const response = await requestAi(settings, [
    {
      role: "system",
      content: "你是严谨的中国股票研究助理。只基于用户提供的数据分析，不补造缺失数据，不承诺收益。可以买卖点，但只能输出条件型参考：给出参考区间、触发条件、止盈/止损和失效条件，不得使用‘必须买入’‘必然上涨’等确定性指令。若数据不足，明确写‘数据不足’，不要猜测。请只返回合法 JSON，不要 Markdown 代码块，字段必须是 summary、fundamentals、technical、capital、news、buyPoint、sellPoint、riskControl、risks、conclusion，每个字段都是简洁中文字符串。买卖点必须说明依据和数据时效；结论必须说明不构成投资建议。",
    },
    {
      role: "user",
      content: `请分析这只股票，并按要求返回 JSON。技术面要结合日K/周K的均线、成交量、支撑阻力和趋势；买点与卖点只写条件型参考，不要给出绝对交易指令：\n${JSON.stringify(compactData(data))}`,
    },
  ], 120);
  return parseAnalysis(response);
}

async function requestAi(settings: AiSettings, messages: { role: "system" | "user"; content: string }[], timeoutSeconds: number) {
  if (!settings.apiKey.trim()) throw new Error("请先填写 AI API Key");
  if (!settings.baseUrl.trim()) throw new Error("请填写 AI Base URL");
  if (!settings.model.trim()) throw new Error("请填写模型名称");
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutSeconds * 1000);
  try {
    const response = await fetch(endpoint(settings.baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.apiKey.trim()}` },
      body: JSON.stringify({ model: settings.model.trim(), messages, temperature: 0.2 }),
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error?.message || body?.message || `AI 服务返回 HTTP ${response.status}`);
    const content = body?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) throw new Error("AI 服务没有返回有效内容");
    return content;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw new Error("AI 请求超时，请检查 Base URL、网络或模型名称");
    if (error instanceof TypeError) throw new Error("无法连接 AI 服务，可能是 Base URL 错误或服务商不允许浏览器跨域");
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

function parseAnalysis(content: string): AiAnalysisResult {
  const cleaned = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const parsed = JSON.parse(cleaned) as Partial<AiAnalysisResult>;
    return {
      summary: parsed.summary || "暂无摘要",
      fundamentals: parsed.fundamentals || "暂无基本面分析",
      technical: parsed.technical || "暂无技术面分析",
      capital: parsed.capital || "暂无资金面分析",
      news: parsed.news || "暂无新闻影响分析",
      buyPoint: parsed.buyPoint || "暂无参考买点，数据不足",
      sellPoint: parsed.sellPoint || "暂无参考卖点，数据不足",
      riskControl: parsed.riskControl || "暂无风险控制建议，数据不足",
      risks: parsed.risks || "暂无风险分析",
      conclusion: parsed.conclusion || "暂无综合结论",
    };
  } catch {
    return { summary: "AI 返回了非 JSON 文本", fundamentals: content, technical: "", capital: "", news: "", buyPoint: "", sellPoint: "", riskControl: "", risks: "", conclusion: "请结合原始数据独立判断。" };
  }
}


