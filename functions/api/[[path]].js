/* Cloudflare Pages Functions: first batch of the market dashboard API.
 * Only Web Platform APIs are used here. Upstream responses are accepted only
 * after status, non-empty body, and endpoint-specific shape checks pass.
 */

const TTL = Object.freeze({
  quotes: 30,
  minute: 30,
  kline: 300,
  "batch-minute": 30,
  boards: 60,
  "board-stocks": 60,
  futures: 30,
  rank: 60,
  moneyflow: 60,
  "board-flow": 60,
  "board-moneyflow": 60,
  "stock-flow": 60,
  "stock-flows": 60,
  news: 120,
  "stock-search": 10,
  "stock-boards": 3600,
  "finance-main": 3600,
  treasuries: 300,
});
const STALE_TTL = 24 * 60 * 60;

const state = globalThis.__marketingDashboardState || (globalThis.__marketingDashboardState = {
  started: Date.now(),
  requests: 0,
  upstream: 0,
  upstreamErrors: 0,
  cacheHits: 0,
  cacheMisses: 0,
  errors: 0,
  lastRequestAt: null,
  memoryCache: new Map(),
  inflight: new Map(),
});
if (!state.inflight) state.inflight = new Map();

const MAX_BOARD_STOCK_UPSTREAM_REQUESTS = 50;

const TREASURY_SYMBOLS = ["US3M", "US6M", "US1Y", "US2Y", "US3Y", "US5Y", "US7Y", "US10Y", "US20Y", "US30Y"];
const EM_HOSTS = ["push2delay2.eastmoney.com", "push2test.eastmoney.com", "push2.eastmoney.com"];
const EM_FS = "m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23,m:0+t:81+s:2048";

const num = (value) => {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
};
const changeOf = (price, prev) => +(price - prev).toFixed(4);
const pctOf = (price, prev) => (prev ? +(((price - prev) / prev) * 100).toFixed(3) : 0);
const fmtHHMM = (date) => `${String(date.getHours()).padStart(2, "0")}${String(date.getMinutes()).padStart(2, "0")}`;
const parseCsv = (value) => String(value || "").split(",").map((s) => s.trim()).filter(Boolean);
const toMarketCode6 = (code) => {
  if (/^6/.test(code)) return `sh${code}`;
  if (/^[03]/.test(code)) return `sz${code}`;
  if (/^[489]/.test(code)) return `bj${code}`;
  return code;
};

function jsonResponse(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      ...extra,
    },
  });
}

function okResponse(data, ttl, cacheHit = false, meta = {}) {
  return jsonResponse({
    ok: true,
    data,
    ts: Date.now(),
    stale: !!meta.stale,
    asof: meta.asof ?? null,
    source: meta.source ?? null,
    ...(meta.partial ? { partial: true } : {}),
  }, 200, {
    "Cache-Control": `public, max-age=0, s-maxage=${ttl}`,
    "X-Cache": cacheHit ? "HIT" : "MISS",
    "X-Data-Stale": meta.stale ? "1" : "0",
    "X-Data-Source": meta.source || "multi-source",
  });
}

function staleCacheKey(key) {
  return `${key}${key.includes("?") ? "&" : "?"}__stale=1`;
}

async function readCachedPayload(cache, key) {
  if (!cache) return null;
  try {
    const hit = await cache.match(new Request(key, { method: "GET" }));
    if (!hit) return null;
    const payload = await hit.json();
    return payload?.ok && Object.prototype.hasOwnProperty.call(payload, "data") ? payload : null;
  } catch { return null; }
}

function failResponse(status, error = "upstream error") {
  return jsonResponse({ ok: false, error }, status, { "Cache-Control": "no-store" });
}

function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

function corsHeaders(request) {
  const origin = request.headers.get("Origin");
  return origin && sameOrigin(request) ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
}

function decodeBody(buffer, encoding = "utf-8") {
  try { return new TextDecoder(encoding).decode(buffer); } catch { return new TextDecoder("utf-8").decode(buffer); }
}

function timeoutSignal(ms) {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

async function fetchText(url, options = {}) {
  state.upstream++;
  const { timeout = 8000, encoding = "utf-8", headers = {}, validate } = options;
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: {
        Accept: "*/*",
        "User-Agent": "marketingdashboard-cloudflare/1.0",
        ...headers,
      },
      signal: timeoutSignal(timeout),
    });
    if (!response.ok) throw new Error(`upstream status ${response.status}`);
    const buffer = await response.arrayBuffer();
    if (!buffer.byteLength) throw new Error("upstream empty body");
    const text = decodeBody(buffer, encoding);
    if (!text.trim()) throw new Error("upstream empty text");
    if (validate && !validate(text)) throw new Error("upstream shape rejected");
    return text;
  } catch (error) {
    state.upstreamErrors++;
    throw error;
  }
}

async function fetchJson(url, options = {}) {
  const text = await fetchText(url, options);
  try {
    const value = JSON.parse(text);
    if (options.validateJson && !options.validateJson(value)) throw new Error("upstream JSON shape rejected");
    return value;
  } catch (error) {
    if (error?.message === "upstream JSON shape rejected") throw error;
    throw new Error("upstream invalid JSON");
  }
}

async function fetchJsonFromHosts(path, options = {}) {
  let lastError;
  for (const host of EM_HOSTS) {
    try {
      const value = await fetchJson(`https://${host}${path}`, options);
      return value;
    } catch (error) { lastError = error; }
  }
  throw lastError || new Error("upstream unavailable");
}

function cacheKey(request) { return request.url; }

async function getCachedData(request, ttl, loader, source = "multi-source") {
  const key = cacheKey(request);
  const edgeCache = globalThis.caches?.default;
  const freshPayload = await readCachedPayload(edgeCache, key);
  if (freshPayload) {
    state.cacheHits++;
    return {
      data: freshPayload.data,
      hit: true,
      stale: !!freshPayload.stale,
      asof: freshPayload.asof ?? null,
      source: freshPayload.source || source,
    };
  }
  const local = state.memoryCache.get(key);
  if (local && local.expiresAt > Date.now()) {
    state.cacheHits++;
    return { data: local.data, hit: true, stale: false, asof: local.asof, source: local.source || source };
  }
  state.cacheMisses++;
  const lastGood = async () => {
    const memoryLastGood = state.memoryCache.get(key);
    if (memoryLastGood?.data !== undefined) {
      state.cacheHits++;
      return { data: memoryLastGood.data, stale: true, asof: memoryLastGood.asof ?? null, source: "last-good", hit: true };
    }
    const edgeLastGood = await readCachedPayload(edgeCache, staleCacheKey(key));
    if (edgeLastGood) {
      state.cacheHits++;
      return { data: edgeLastGood.data, stale: true, asof: edgeLastGood.asof ?? edgeLastGood.ts ?? null, source: "last-good", hit: true };
    }
    return null;
  };
  const pending = state.inflight.get(key);
  if (pending) {
    try {
      const result = await pending;
      return { ...result, hit: false, coalesced: true };
    } catch (error) {
      const fallback = await lastGood();
      if (fallback) return fallback;
      throw error;
    }
  }

  const promise = (async () => {
    const data = await loader();
    const asof = Date.now();
    const meta = { stale: false, asof, source };
    const stored = okResponse(data, ttl, false, meta);
    if (edgeCache) {
      try {
        await edgeCache.put(new Request(key, { method: "GET" }), stored.clone());
        await edgeCache.put(new Request(staleCacheKey(key), { method: "GET" }), jsonResponse({ ok: true, data, ts: asof, ...meta }, 200, {
          "Cache-Control": `public, max-age=0, s-maxage=${STALE_TTL}`,
          "X-Data-Source": source,
        }));
      } catch { /* Cache API is best effort */ }
    }
    state.memoryCache.set(key, { data, asof, source, expiresAt: Date.now() + ttl * 1000 });
    if (state.memoryCache.size > 256) {
      const oldest = state.memoryCache.keys().next().value;
      if (oldest) state.memoryCache.delete(oldest);
    }
    return { data, stale: false, asof, source };
  })();
  state.inflight.set(key, promise);
  try {
    return { ...(await promise), hit: false };
  } catch (error) {
    const fallback = await lastGood();
    if (fallback) return fallback;
    throw error;
  } finally {
    if (state.inflight.get(key) === promise) state.inflight.delete(key);
  }
}

function validQuoteCode(code) { return /^(sh|sz|bj|hk|us|wh)[A-Za-z0-9_]{1,15}$/i.test(code); }

function parseTencentQuoteLine(line) {
  const match = line.match(/v_([A-Za-z0-9_]+)="([^"]*)"/);
  if (!match) return null;
  const symbol = match[1];
  const fields = match[2].split("~");
  if (fields.length < 40) {
    if (symbol.toLowerCase().startsWith("wh") && fields.length > 13) {
      return {
        symbol, name: fields[1], price: num(fields[3]), change: num(fields[12]), pct: num(fields[13]),
        open: num(fields[6]), high: num(fields[8]), low: num(fields[9]), prev: num(fields[3]) - num(fields[12]), time: fields[5],
      };
    }
    return null;
  }
  return {
    symbol, name: fields[1], price: num(fields[3]), prev: num(fields[4]), open: num(fields[5]), vol: num(fields[6]),
    time: fields[30], change: num(fields[31]), pct: num(fields[32]), high: num(fields[33]), low: num(fields[34]),
    amount: num(fields[37]), turnover: num(fields[38]), pe: num(fields[39]), amplitude: num(fields[43]),
  };
}

function parseSinaQuoteLine(line) {
  const match = line.match(/hq_str_([A-Za-z0-9_]+)="([^"]*)"/);
  if (!match) return null;
  const fields = match[2].split(",");
  const price = num(fields[3]);
  const prev = num(fields[2]);
  if (price <= 0 && prev <= 0) return null;
  return {
    symbol: match[1].toLowerCase(),
    name: fields[0] || match[1],
    price,
    prev,
    open: num(fields[1]),
    high: num(fields[4]),
    low: num(fields[5]),
    change: changeOf(price, prev),
    pct: pctOf(price, prev),
    amount: num(fields[9]),
    turnover: 0,
    time: `${fields[30] || ""} ${fields[31] || ""}`.trim(),
  };
}

async function loadSinaQuotes(codes) {
  const supported = codes.filter((code) => /^(sh|sz|bj)\d{6}$/i.test(code));
  if (!supported.length) return {};
  const text = await fetchText(`https://hq.sinajs.cn/list=${supported.join(",")}`, {
    encoding: "gbk",
    headers: { Referer: "https://finance.sina.com.cn/" },
  });
  const out = Object.create(null);
  for (const line of text.split(";")) {
    const item = parseSinaQuoteLine(line.trim());
    if (item) out[item.symbol] = item;
  }
  if (!Object.keys(out).length) throw new Error("sina quotes unavailable");
  return out;
}

async function loadQuotes(url) {
  const codes = parseCsv(url.searchParams.get("codes"));
  if (!codes.length) throw Object.assign(new Error("codes required"), { status: 400 });
  const valid = [...new Set(codes.filter(validQuoteCode))].slice(0, 300);
  if (!valid.length) throw Object.assign(new Error("invalid codes"), { status: 400 });
  const out = Object.create(null);
  try {
    for (let i = 0; i < valid.length; i += 60) {
      const chunk = valid.slice(i, i + 60);
      const text = await fetchText(`https://qt.gtimg.cn/q=${encodeURIComponent(chunk.join(","))}`, { encoding: "gbk" });
      for (const line of text.split(";")) {
        const item = parseTencentQuoteLine(line.trim());
        if (item) out[item.symbol.toLowerCase()] = item;
      }
    }
  } catch { /* 腾讯异常时继续新浪 */ }
  try {
    const missing = valid.filter((code) => !out[code.toLowerCase()]);
    if (missing.length) Object.assign(out, await loadSinaQuotes(missing));
  } catch { /* 两个报价源都不可用时交给最近成功快照 */ }
  if (valid.includes("usVIX")) {
    try {
      const text = await fetchText("https://hq.sinajs.cn/list=hf_VX", { headers: { Referer: "https://finance.sina.com.cn/futures/" } });
      const match = text.match(/hf_VX="([^"]*)"/);
      const fields = match?.[1]?.split(",") || [];
      const price = num(fields[0]);
      const prev = num(fields[7]);
      if (price > 0) out.usVIX = { symbol: "usVIX", name: "VIX恐慌指数期货", price, prev, change: changeOf(price, prev), pct: pctOf(price, prev), time: `${fields[12] || ""} ${fields[6] || ""}`.trim() };
    } catch { /* keep other valid quote rows; never synthesize VIX */ }
  }
  if (!Object.keys(out).length) throw new Error("quotes unavailable");
  return out;
}

function parseTencentMinute(value, code) {
  const data = value?.data?.[code];
  const rows = data?.data?.data || [];
  const points = Array.isArray(rows) ? rows.map((row) => {
    const fields = String(row).split(" ");
    return { t: fields[0], p: num(fields[1]) };
  }).filter((point) => point.t && point.p > 0) : [];
  const prec = num(data?.data?.prec || data?.qt?.[code]?.[4]);
  if (!points.length) throw new Error("minute data empty");
  return { code, prec, points };
}

async function loadEastmoneyMinute(code) {
  const market = code.startsWith("sh") ? 1 : 0;
  const secid = `${market}.${code.slice(2)}`;
  const value = await fetchJsonFromHosts(`/api/qt/stock/trends2/get?secid=${secid}&fields1=f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61,f116&iscr=0&ndays=1&forcect=1`, {
    headers: { Referer: "https://quote.eastmoney.com/" },
    validateJson: (v) => Array.isArray(v?.data?.trends) && v.data.trends.length > 0,
  });
  const points = value.data.trends.map((row) => {
    const fields = String(row).split(",");
    return { t: String(fields[0] || "").slice(11, 16).replace(":", ""), p: num(fields[1]) };
  }).filter((point) => point.t && point.p > 0);
  if (points.length < 2) throw new Error("eastmoney minute data empty");
  return { code, prec: num(value.data.prePrice), points, source: "eastmoney" };
}

async function loadMinute(code) {
  if (!validQuoteCode(code)) throw Object.assign(new Error("invalid code"), { status: 400 });
  if (code.toLowerCase().startsWith("wh")) {
    const value = await fetchJsonFromHosts("/api/qt/stock/kline/get?secid=133.USDCNH&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56&klt=1&fqt=1&beg=0&end=20500101&lmt=240", {
      headers: { Referer: "https://quote.eastmoney.com/" },
      validateJson: (v) => Array.isArray(v?.data?.klines) && v.data.klines.length > 0,
    });
    const points = (value?.data?.klines || []).map((row) => {
      const fields = String(row).split(",");
      return { t: fields[0]?.slice(11, 16).replace(":", ""), p: num(fields[2]) };
    }).filter((point) => point.t && point.p > 0);
    if (!points.length) throw new Error("minute data empty");
    return { code, prec: num(value?.data?.preKPrice), points, source: "eastmoney" };
  }
  const endpoint = code.toLowerCase().startsWith("us")
    ? `https://web.ifzq.gtimg.cn/appstock/app/usMinute/query?code=${encodeURIComponent(code)}`
    : `https://ifzq.gtimg.cn/appstock/app/minute/query?code=${encodeURIComponent(code)}`;
  try {
    return parseTencentMinute(await fetchJson(endpoint), code);
  } catch (error) {
    if (/^(sh|sz|bj)\d{6}$/.test(code)) return loadEastmoneyMinute(code);
    throw error;
  }
}

async function loadBatchMinute(url, context) {
  const codes = [...new Set(parseCsv(url.searchParams.get("codes")).filter(validQuoteCode))].slice(0, 30);
  if (!codes.length) throw Object.assign(new Error("codes required"), { status: 400 });
  const out = Object.create(null);
  const jobs = codes.map((code) => (async () => {
    const childUrl = new URL("/api/minute", url.origin);
    childUrl.searchParams.set("code", code);
    try { out[code] = (await getCachedData(new Request(childUrl), TTL.minute, () => loadMinute(code))).data; }
    catch { out[code] = null; }
  })());
  await Promise.all(jobs);
  if (!Object.values(out).some(Boolean)) throw new Error("batch minute unavailable");
  return out;
}

async function loadBoards(url) {
  const n = Math.min(Math.max(parseInt(url.searchParams.get("n") || "30", 10) || 30, 1), 100);
  const type = url.searchParams.get("type") || "01";
  const dir = url.searchParams.get("dir") || "0";
  const value = await fetchJson(`https://ifzq.gtimg.cn/appstock/app/mktHs/rank?l=${encodeURIComponent(n)}&p=1&t=${encodeURIComponent(type)}/averatio&o=${encodeURIComponent(dir)}`);
  const list = Array.isArray(value?.data) ? value.data : [];
  const rows = list.map((b) => ({ code: b.bd_code, name: b.bd_name, price: num(b.bd_zxj), change: num(b.bd_zd), pct: num(b.bd_zdf), pct5: num(b.bd_zdf5), pct20: num(b.bd_zdf20), leadCode: b.nzg_code, leadName: b.nzg_name, leadPrice: num(b.nzg_zxj), leadPct: num(b.nzg_zdf) })).filter((row) => row.code && row.name);
  if (!rows.length) throw new Error("boards unavailable");
  return rows;
}

function mapBoardStock(stock) {
  return { code: stock.code, name: stock.name, price: num(stock.zxj), pct: num(stock.zdf), turnover: num(stock.hsl), pe: num(stock.pe_ttm), speed: num(stock.speed), circ_mv: num(stock.ltsz), total_mv: num(stock.zsz), amount: num(stock.volume) * 100 * num(stock.zxj) };
}

async function loadBoardStocks(url) {
  const code = url.searchParams.get("code") || "";
  if (!code) throw Object.assign(new Error("code required"), { status: 400 });
  const want = Math.min(Math.max(parseInt(url.searchParams.get("n") || "10", 10) || 10, 1), 400);
  const direct = url.searchParams.get("dir") || "down";
  const rows = [];
  let upstreamRequests = 0;
  for (let offset = 0; rows.length < want && upstreamRequests < MAX_BOARD_STOCK_UPSTREAM_REQUESTS; offset += 100) {
    upstreamRequests++;
    const value = await fetchJson(`https://proxy.finance.qq.com/cgi/cgi-bin/rank/hs/getBoardRankList?board_code=${encodeURIComponent(code)}&sort_type=PriceRatio&direct=${encodeURIComponent(direct)}&offset=${offset}&count=100`);
    const list = Array.isArray(value?.data?.rank_list) ? value.data.rank_list : [];
    rows.push(...list.map(mapBoardStock));
    if (list.length < 100) break;
  }
  const result = rows.slice(0, want).filter((row) => row.code && row.name);
  if (!result.length) throw new Error("board stocks unavailable");
  return result;
}

function parseFutures(text) {
  const out = Object.create(null);
  const re = /(?:hq_str_|v_)(\w+)="([^"]*)"/g;
  let match;
  while ((match = re.exec(text))) {
    const fields = match[2].split(",");
    if (fields.length < 14 || !fields[0]) continue;
    const price = num(fields[0]);
    const prev = num(fields[7]);
    out[match[1]] = { symbol: match[1], name: fields[13], price, high: num(fields[4]), low: num(fields[5]), open: num(fields[8]), prev, change: changeOf(price, prev), pct: pctOf(price, prev), time: `${fields[12]} ${fields[6]}`.trim() };
  }
  return out;
}

function parseSinaDomestic(text) {
  const out = Object.create(null);
  const re = /hq_str_(nf_\w+)="([^"]*)"/g;
  let match;
  while ((match = re.exec(text))) {
    const fields = match[2].split(",");
    if (fields.length < 17 || !fields[0]) continue;
    const prevSettle = num(fields[10]) || num(fields[5]);
    const bid = num(fields[6]);
    const ask = num(fields[7]);
    const price = num(fields[8]) || (bid && ask ? +((bid + ask) / 2).toFixed(2) : (bid || ask || prevSettle));
    const prev = prevSettle || price;
    out[match[1]] = { symbol: match[1], name: fields[0], price, high: num(fields[3]), low: num(fields[4]), open: num(fields[2]), prev, change: changeOf(price, prev), pct: pctOf(price, prev), time: fields[16] };
  }
  return out;
}

async function loadBtc() {
  try {
    const value = await fetchJson("https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT", { headers: { Referer: "https://www.binance.com/" } });
    if (value?.lastPrice) {
      const price = num(value.lastPrice), prev = num(value.prevClosePrice);
      return { symbol: "BTCUSDT", name: "BTC/USDT", price, prev, open: num(value.openPrice), high: num(value.highPrice), low: num(value.lowPrice), change: num(value.priceChange), pct: num(value.priceChangePercent), time: "" };
    }
  } catch { /* OKX fallback */ }
  const value = await fetchJson("https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT");
  const item = value?.data?.[0];
  if (!item?.last) throw new Error("btc unavailable");
  const price = num(item.last), prev = num(item.open24h);
  return { symbol: "BTCUSDT", name: "BTC/USDT", price, prev, open: prev, high: num(item.high24h), low: num(item.low24h), change: +(price - prev).toFixed(2), pct: pctOf(price, prev), time: "" };
}

async function loadFutures(url) {
  const codes = [...new Set(parseCsv(url.searchParams.get("list") || "hf_GC,hf_XAU,hf_SI,hf_CAD,hf_CL,hf_VX,nf_AU0,BTCUSDT"))]
    .filter((code) => /^(hf|nf)_[A-Za-z0-9]{1,12}$/.test(code) || code === "BTCUSDT").slice(0, 60);
  if (!codes.length) throw Object.assign(new Error("invalid futures list"), { status: 400 });
  const out = Object.create(null);
  const jobs = [];
  const global = codes.filter((code) => code.startsWith("hf_"));
  const domestic = codes.filter((code) => code.startsWith("nf_"));
  if (global.length) jobs.push((async () => {
    try {
      const rows = parseFutures(await fetchText(`https://qt.gtimg.cn/q=${encodeURIComponent(global.join(","))}`, { encoding: "gbk" }));
      if (Object.keys(rows).length) Object.assign(out, rows);
      else throw new Error("empty Tencent global futures");
    } catch {
      try { Object.assign(out, parseFutures(await fetchText(`https://hq.sinajs.cn/list=${global.join(",")}`, { headers: { Referer: "https://finance.sina.com.cn/futures/" } }))); } catch {}
    }
  })());
  if (domestic.length) jobs.push((async () => {
    // Tencent is the preferred path for all future symbols. Sina is only a
    // fallback because its hq endpoint may return Forbidden from edge runtimes.
    try {
      const rows = parseFutures(await fetchText(`https://qt.gtimg.cn/q=${encodeURIComponent(domestic.join(","))}`, { encoding: "gbk" }));
      if (Object.keys(rows).length) Object.assign(out, rows);
      else throw new Error("empty Tencent domestic futures");
    } catch {
      try { Object.assign(out, parseSinaDomestic(await fetchText(`https://hq.sinajs.cn/list=${domestic.join(",")}`, { headers: { Referer: "https://finance.sina.com.cn/futures/" } }))); } catch {}
    }
  })());
  if (codes.includes("BTCUSDT")) jobs.push((async () => { try { out.BTCUSDT = await loadBtc(); } catch {} })());
  await Promise.all(jobs);
  if (!Object.keys(out).length) throw new Error("futures unavailable");
  return out;
}

function mapRankSina(row) {
  return { symbol: row.symbol, code: row.code, name: row.name, price: num(row.trade), change: num(row.pricechange), pct: num(row.changepercent), open: num(row.open), high: num(row.high), low: num(row.low), vol: num(row.volume), amount: num(row.amount), pe: num(row.per), pb: num(row.pb), total_mv: num(row.mktcap), circ_mv: num(row.nmc), turnover: num(row.turnoverratio), time: row.ticktime };
}

async function loadRank(url) {
  const sort = url.searchParams.get("sort") || "changepercent";
  const asc = url.searchParams.get("asc") || "0";
  const want = Math.min(Math.max(parseInt(url.searchParams.get("n") || "30", 10) || 30, 1), 100);
  try {
    const value = await fetchJson(`https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData?page=1&num=${Math.min(100, Math.max(want * 3, 60))}&sort=${encodeURIComponent(sort)}&asc=${encodeURIComponent(asc)}&node=hs_a&symbol=&_s_r_a=page`, { headers: { Referer: "https://finance.sina.com.cn/" } });
    const rows = Array.isArray(value) ? value.filter((row) => num(row.trade) > 0).slice(0, want).map(mapRankSina) : [];
    if (rows.length) return rows;
  } catch { /* Tencent fallback */ }
  const value = await fetchJson(`https://proxy.finance.qq.com/cgi/cgi-bin/rank/hs/getBoardRankList?board_code=aStock&sort_type=PriceRatio&direct=${asc === "1" ? "up" : "down"}&offset=0&count=${want}`);
  const rows = (Array.isArray(value?.data?.rank_list) ? value.data.rank_list : []).filter((row) => num(row.zxj) > 0).map((row) => ({ symbol: row.code, code: row.code.slice(2), name: row.name, price: num(row.zxj), change: num(row.zd), pct: num(row.zdf), open: 0, high: 0, low: 0, vol: num(row.volume), amount: num(row.volume) * 100 * num(row.zxj), pe: num(row.pe_ttm), pb: 0, total_mv: num(row.zsz) * 10000, circ_mv: num(row.ltsz) * 10000, turnover: num(row.hsl), time: "" }));
  if (!rows.length) throw new Error("rank unavailable");
  return rows;
}

function mapMoneyRow(row) {
  return { symbol: row.symbol, name: row.name, price: num(row.trade), pct: +(num(row.changeratio) * 100).toFixed(2), amount: num(row.amount), netIn: num(row.netamount), netRatio: +(num(row.ratioamount) * 100).toFixed(2), r0Net: num(row.r0_net), turnover: num(row.turnover) };
}

function mapEastmoneyMoney(row) {
  return { symbol: toMarketCode6(String(row.f12 || "")), name: row.f14, price: num(row.f2), pct: num(row.f3), amount: num(row.f6), netIn: num(row.f62), netRatio: num(row.f184), r0Net: num(row.f66), turnover: num(row.f8) };
}

async function loadMoneyflow(url) {
  const n = Math.min(Math.max(parseInt(url.searchParams.get("n") || "20", 10) || 20, 1), 100);
  try {
    const value = await fetchJsonFromHosts(`/api/qt/clist/get?fid=f62&po=1&pz=${n}&pn=1&np=1&fltt=2&invt=2&fs=${encodeURIComponent(EM_FS)}&fields=f12,f14,f2,f3,f62,f184,f66,f6,f8`, { headers: { Referer: "https://quote.eastmoney.com/" }, validateJson: (v) => Array.isArray(v?.data?.diff) && v.data.diff.length > 0 });
    const rows = value.data.diff.filter((row) => row.f14 && num(row.f2) > 0).map(mapEastmoneyMoney);
    if (rows.length) return rows;
  } catch { /* Sina fallback */ }
  const value = await fetchJson(`https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/MoneyFlow.ssl_bkzj_ssggzj?page=1&num=${n}&sort=netamount&asc=0`, { headers: { Referer: "https://finance.sina.com.cn/" }, validateJson: (v) => Array.isArray(v) && v.length > 0 });
  const rows = value.filter((row) => typeof row.name === "string" && row.name.trim()).map(mapMoneyRow);
  if (!rows.length) throw new Error("moneyflow unavailable");
  return rows;
}

function mapEastmoneyFlowRow(row) {
  return {
    symbol: toMarketCode6(String(row.f12 || "")),
    name: row.f14 || "",
    price: num(row.f2),
    pct: num(row.f3),
    amount: num(row.f6),
    netIn: num(row.f62),
    netRatio: num(row.f184),
    r0Net: num(row.f66),
    turnover: num(row.f8),
  };
}

async function loadBoardFlow(url) {
  const n = Math.min(Math.max(parseInt(url.searchParams.get("n") || "20", 10) || 20, 6), 30);
  const value = await fetchJson("https://proxy.finance.qq.com/cgi/cgi-bin/rank/pt/getRank?board_type=hy&sort_type=price&direct=down&offset=0&count=100", {
    validateJson: (v) => Array.isArray(v?.data?.rank_list) && v.data.rank_list.length > 0,
  });
  const all = value.data.rank_list.filter((row) => row?.code && row?.name && row.zljlr != null);
  const sorted = [...all].sort((a, b) => num(b.zljlr) - num(a.zljlr));
  const half = Math.floor(n / 2);
  return [...sorted.slice(0, half), ...sorted.slice(-half).reverse()]
    .filter((row, index, rows) => rows.findIndex((item) => item.code === row.code) === index)
    .map((row) => ({ code: row.code, name: row.name, netIn: num(row.zljlr) * 10000, points: [] }));
}

async function loadBoardMoneyflow(url) {
  const code = String(url.searchParams.get("code") || "").trim();
  const n = Math.min(Math.max(parseInt(url.searchParams.get("n") || "15", 10) || 15, 1), 50);
  if (!/^(pt\d+|BK\d{4})$/i.test(code)) throw Object.assign(new Error("invalid board code"), { status: 400 });

  if (/^BK\d{4}$/i.test(code)) {
    const value = await fetchJsonFromHosts(`/api/qt/clist/get?fid=f62&po=1&pz=${Math.max(n * 3, 50)}&pn=1&np=1&fltt=2&invt=2&fs=${encodeURIComponent(`b:${code.toUpperCase()}`)}&fields=f12,f14,f2,f3,f62,f184,f66,f6,f8`, {
      headers: { Referer: "https://quote.eastmoney.com/" },
      validateJson: (v) => Array.isArray(v?.data?.diff) && v.data.diff.length > 0,
    });
    const rows = value.data.diff.filter((row) => row.f14 && num(row.f2) > 0).slice(0, n).map(mapEastmoneyFlowRow);
    if (rows.length) return rows;
  }

  const members = await fetchJson(`https://proxy.finance.qq.com/cgi/cgi-bin/rank/hs/getBoardRankList?board_code=${encodeURIComponent(code)}&sort_type=turnover&direct=down&offset=0&count=100`, {
    validateJson: (v) => Array.isArray(v?.data?.rank_list) && v.data.rank_list.length > 0,
  });
  const memberCodes = new Set((members.data.rank_list || []).map((row) => String(row.code || "").toLowerCase()).filter(Boolean));
  const flow = await fetchJsonFromHosts(`/api/qt/clist/get?fid=f62&po=1&pz=1000&pn=1&np=1&fltt=2&invt=2&fs=${encodeURIComponent(EM_FS)}&fields=f12,f14,f2,f3,f62,f184,f66,f6,f8`, {
    headers: { Referer: "https://quote.eastmoney.com/" },
    validateJson: (v) => Array.isArray(v?.data?.diff) && v.data.diff.length > 0,
  });
  const rows = flow.data.diff
    .filter((row) => memberCodes.has(toMarketCode6(String(row.f12 || "")).toLowerCase()) && row.f14 && num(row.f2) > 0)
    .map(mapEastmoneyFlowRow)
    .sort((a, b) => b.netIn - a.netIn)
    .slice(0, n);
  if (!rows.length) throw new Error("board moneyflow unavailable");
  return rows;
}

async function loadStockFlows(url) {
  const codes = [...new Set(parseCsv(url.searchParams.get("codes")).map((code) => code.toLowerCase()).filter((code) => /^(sh|sz|bj|nq)\d{6}$/.test(code)))].slice(0, 50);
  if (!codes.length) return [];
  const secids = codes.map((code) => `${code.startsWith("sh") ? 1 : 0}.${code.slice(2)}`).join(",");
  const value = await fetchJsonFromHosts(`/api/qt/ulist.np/get?secids=${secids}&fields=f12,f62,f184&np=1&fltt=2&invt=2`, {
    headers: { Referer: "https://quote.eastmoney.com/" },
    validateJson: (v) => Array.isArray(v?.data?.diff) && v.data.diff.length > 0,
  });
  const byCode = new Map((value.data.diff || []).map((row) => [toMarketCode6(String(row.f12 || "")).toLowerCase(), {
    code: toMarketCode6(String(row.f12 || "")),
    netIn: num(row.f62),
    netRatio: num(row.f184),
  }]));
  return codes.map((code) => byCode.get(code)).filter(Boolean);
}

function parseNewsItem(item) {
  const raw = item.rich_text || "";
  const match = raw.match(/^【(.+?)】([\s\S]*)$/);
  return { id: item.id, title: match ? match[1] : "", content: match ? match[2] : raw, time: item.create_time };
}

async function loadStockSearch(url) {
  const query = String(url.searchParams.get("q") || "").trim().slice(0, 64);
  if (!query) return [];
  const results = [];

  try {
    const text = await fetchText(`https://suggest3.sinajs.cn/suggest/type=&key=${encodeURIComponent(query)}`, {
      encoding: "gbk",
      headers: { Referer: "https://finance.sina.com.cn/" },
    });
    const match = text.match(/suggestvalue=\"([^\"]+)\"/);
    if (match) {
      for (const part of match[1].split(";")) {
        const fields = part.split(",");
        const code = String(fields[3] || "").toLowerCase();
        if (fields.length >= 4 && /^(sh|sz|bj)\d{6}$/.test(code)) {
          results.push({ code, name: fields[0] || "", pinyin: fields[4] || "" });
        }
      }
    }
  } catch { /* 新浪不可用时继续尝试东方财富 */ }

  try {
    const value = await fetchJson(`https://searchadapter.eastmoney.com/api/suggest/get?input=${encodeURIComponent(query)}&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=8`, {
      headers: { Referer: "https://www.eastmoney.com/" },
      validateJson: (payload) => Array.isArray(payload?.QuotationCodeTable?.Data),
    });
    for (const item of value.QuotationCodeTable.Data) {
      const rawCode = String(item?.Code || "");
      if (!/^\d{6}$/.test(rawCode)) continue;
      const code = item?.Classify === "NEEQ" ? `bj${rawCode}` : toMarketCode6(rawCode);
      if (!results.some((result) => result.code === code)) {
        results.push({ code, name: item?.Name || "", pinyin: item?.PinYin || "" });
      }
    }
  } catch { /* 两个搜索源都不可用时返回空建议 */ }

  return results.slice(0, 10);
}

async function loadKline(url) {
  const code = String(url.searchParams.get("code") || "").trim().toLowerCase();
  const period = url.searchParams.get("period") === "week" ? "week" : "day";
  const count = Math.min(Math.max(parseInt(url.searchParams.get("count") || (period === "week" ? "160" : "320"), 10) || 160, 30), 320);
  if (!/^(sh|sz|bj)\d{6}$/.test(code)) throw Object.assign(new Error("invalid kline code"), { status: 400 });
  // 腾讯 fqkline 接口近期开始对原有 param 格式返回 `param error`，
  // 导致详情页的日K/周K全部变成空图。东方财富历史K线接口返回稳定的
  // 复权字符串数组，直接在 Worker 侧归一化成前端使用的 OHLCV 结构。
  const market = code.startsWith("sh") ? 1 : 0;
  const secid = `${market}.${code.slice(2)}`;
  const klt = period === "week" ? 102 : 101;
  const value = await fetchJsonFromHosts(`/api/qt/stock/kline/get?secid=${secid}&klt=${klt}&fqt=1&beg=0&end=20500101&lmt=${count}&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56`, {
    headers: { Referer: "https://quote.eastmoney.com/" },
    validateJson: (v) => Array.isArray(v?.data?.klines) && v.data.klines.length > 0,
  });
  const rows = value.data.klines;
  return {
    code,
    period,
    points: rows.map((row) => {
      const [t, o, c, h, l, v] = String(row || "").split(",");
      return { t: t || "", o: num(o), c: num(c), h: num(h), l: num(l), v: num(v) };
    }).filter((row) => row.t && [row.o, row.c, row.h, row.l, row.v].every(Number.isFinite)),
  };
}

function secuCode(raw) {
  const match = String(raw || "").trim().toLowerCase().match(/^(sh|sz|bj|nq)?(\d{6})$/);
  if (!match) return null;
  const market = (match[1] || toMarketCode6(match[2]).slice(0, 2)).toUpperCase();
  return `${match[2]}.${market}`;
}

async function loadStockBoards(url) {
  const code = String(url.searchParams.get("code") || "").trim().toLowerCase();
  const match = code.match(/^(sh|sz|bj|nq)(\d{6})$/);
  if (!match) throw Object.assign(new Error("invalid stock code"), { status: 400 });
  const market = match[1] === "sh" ? 1 : 0;
  const value = await fetchJsonFromHosts(`/api/qt/stock/get?secid=${market}.${match[2]}&fields=f57,f58,f127,f128,f129`, {
    headers: { Referer: "https://quote.eastmoney.com/" },
    validateJson: (v) => !!v?.data,
  });
  const data = value.data || {};
  return {
    code,
    industry: data.f127 || "",
    area: data.f128 || "",
    concepts: String(data.f129 || "").split(",").map((item) => item.trim()).filter(Boolean),
  };
}

async function loadFinanceMain(url) {
  const code = String(url.searchParams.get("code") || "").trim();
  const secu = secuCode(code);
  if (!secu) throw Object.assign(new Error("invalid stock code"), { status: 400 });
  const base = "https://datacenter.eastmoney.com/securities/api/data/v1/get";
  const finUrl = `${base}?reportName=RPT_F10_FINANCE_MAINFINADATA&columns=ALL&filter=${encodeURIComponent(`(SECUCODE=\"${secu}\")`)}&pageNumber=1&pageSize=12&sortTypes=-1&sortColumns=REPORT_DATE&source=HSF10&client=PC`;
  const orgUrl = `${base}?reportName=RPT_F10_ORG_BASICINFO&columns=ALL&filter=${encodeURIComponent(`(SECUCODE=\"${secu}\")`)}&pageNumber=1&pageSize=1&source=HSF10&client=PC`;
  const [financial, organization] = await Promise.all([
    fetchJson(finUrl, { headers: { Referer: "https://data.eastmoney.com/" }, validateJson: (v) => Array.isArray(v?.result?.data) && v.result.data.length > 0 }),
    fetchJson(orgUrl, { headers: { Referer: "https://data.eastmoney.com/" }, validateJson: (v) => Array.isArray(v?.result?.data) }).catch(() => ({ result: { data: [] } })),
  ]);
  const rows = financial.result.data;
  const org = organization?.result?.data?.[0] || {};
  return {
    name: rows[0]?.SECURITY_NAME_ABBR || "",
    industry: org.BOARD_NAME_2LEVEL || org.BOARD_NAME_1LEVEL || org.BOARD_NAME_3LEVEL || org.CSRC_INDUSTRY_NAME || "",
    mainop: [],
    mainopHistory: [],
    balance: { totalLiabilities: 0, accountsReceivable: 0 },
    cash: { operate: 0, capex: 0, free: 0 },
    reports: rows.map((row) => ({
      label: row.REPORT_DATE_NAME || "",
      date: String(row.REPORT_DATE || "").slice(0, 10),
      revenue: num(row.TOTALOPERATEREVE),
      netProfit: num(row.PARENTNETPROFIT),
      revenueYoY: num(row.TOTALOPERATEREVETZ),
      profitYoY: num(row.PARENTNETPROFITTZ),
      roe: num(row.ROEJQ),
      grossMargin: num(row.XSMLL),
      netMargin: num(row.XSJLL),
      debtRatio: num(row.ZCFZL),
      roic: num(row.ROIC),
      eps: num(row.EPSJB),
      ocfPerShare: num(row.MGJYXJJE),
    })),
  };
}

async function loadNews(url) {
  const page = url.searchParams.get("page") || "1";
  const size = Math.min(Math.max(parseInt(url.searchParams.get("size") || "40", 10) || 40, 1), 50);
  try {
    const value = await fetchJson(`https://zhibo.sina.com.cn/api/zhibo/feed?page=${encodeURIComponent(page)}&page_size=${size}&zhibo_id=152&tag_id=0`, { headers: { Referer: "https://finance.sina.com.cn/" }, validateJson: (v) => Array.isArray(v?.result?.data?.feed?.list) && v.result.data.feed.list.length > 0 });
    return value.result.data.feed.list.map(parseNewsItem);
  } catch { /* WSCN fallback */ }
  const value = await fetchJson(`https://api-one-wscn.awtmt.com/apiv1/content/lives?channel=global-channel&limit=${size}`, { validateJson: (v) => Array.isArray(v?.data?.items) && v.data.items.length > 0 });
  const items = value.data.items.filter((item) => item.content_text || item.content).map((item, index) => ({ id: item.id || item.display_time * 100 + index, title: item.title || "", content: (item.content_text || item.content || "").replace(/<[^>]+>/g, ""), time: item.display_time ? new Date(item.display_time * 1000).toISOString() : "" }));
  if (!items.length) throw new Error("news unavailable");
  return items;
}

async function loadTreasuries() {
  const value = await fetchJson(`https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${TREASURY_SYMBOLS.join("|")}&requestMethod=quick&noform=1&partnerId=2&fund=1&output=json`, { validateJson: (v) => Array.isArray(v?.FormattedQuoteResult?.FormattedQuote) && v.FormattedQuoteResult.FormattedQuote.length > 0 });
  const rows = value.FormattedQuoteResult.FormattedQuote.filter((row) => row.code === 0 && row.last).map((row) => ({ symbol: row.symbol, name: row.shortName || row.name, yield: num(String(row.last).replace("%", "")), change: num(row.change), time: row.last_time }));
  if (!rows.length) throw new Error("treasuries unavailable");
  return rows;
}

function healthData() {
  return {
    status: "up",
    uptimeSec: Math.round((Date.now() - state.started) / 1000),
    requests: state.requests,
    upstream: state.upstream,
    upstreamErrors: state.upstreamErrors,
    cacheHits: state.cacheHits,
    cacheMisses: state.cacheMisses,
    errors: state.errors,
    memoryCacheEntries: state.memoryCache.size,
    lastRequestAt: state.lastRequestAt,
  };
}

const handlers = {
  "/api/quotes": { ttl: TTL.quotes, source: "tencent/sina", load: loadQuotes },
  "/api/minute": { ttl: TTL.minute, source: "tencent/eastmoney", load: async (url) => loadMinute(url.searchParams.get("code") || "sh000001") },
  "/api/kline": { ttl: TTL.kline, source: "eastmoney-multi-host", load: loadKline },
  "/api/batch-minute": { ttl: TTL["batch-minute"], source: "tencent/eastmoney", load: loadBatchMinute },
  "/api/boards": { ttl: TTL.boards, source: "tencent/last-good", load: loadBoards },
  "/api/board-stocks": { ttl: TTL["board-stocks"], source: "tencent/eastmoney/last-good", load: loadBoardStocks },
  "/api/futures": { ttl: TTL.futures, source: "tencent/sina/binance/okx", load: loadFutures },
  "/api/rank": { ttl: TTL.rank, source: "sina/tencent", load: loadRank },
  "/api/moneyflow": { ttl: TTL.moneyflow, source: "eastmoney/sina", load: loadMoneyflow },
  "/api/board-flow": { ttl: TTL["board-flow"], source: "tencent-hy/last-good", load: loadBoardFlow },
  "/api/board-moneyflow": { ttl: TTL["board-moneyflow"], source: "eastmoney/tencent/last-good", load: loadBoardMoneyflow },
  "/api/stock-flows": { ttl: TTL["stock-flows"], source: "eastmoney/sina/last-good", load: loadStockFlows },
  "/api/stock-flow": { ttl: TTL["stock-flow"], source: "eastmoney/sina/last-good", load: async (url) => {
    const codesUrl = new URL(url);
    codesUrl.searchParams.set("codes", url.searchParams.get("code") || "");
    const rows = await loadStockFlows(codesUrl);
    if (!rows.length) throw new Error("stock-flow unavailable");
    return rows[0];
  } },
  "/api/news": { ttl: TTL.news, source: "sina/wscn/last-good", load: loadNews },
  "/api/stock-boards": { ttl: TTL["stock-boards"], source: "eastmoney-multi-host", load: loadStockBoards },
  "/api/finance-main": { ttl: TTL["finance-main"], source: "eastmoney-datacenter", load: loadFinanceMain },
  "/api/stock-search": { ttl: TTL["stock-search"], source: "sina/eastmoney", load: loadStockSearch },
  "/api/treasuries": { ttl: TTL.treasuries, source: "cnbc/last-good", load: loadTreasuries },
};

export async function onRequest(context) {
  const { request, waitUntil } = context;
  const url = new URL(request.url);
  const cors = corsHeaders(request);
  state.requests++;
  state.lastRequestAt = new Date().toISOString();

  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" } });
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { ...cors, Allow: "GET, OPTIONS" } });
  if (!url.pathname.startsWith("/api/")) return failResponse(404, "not found");
  if (url.pathname === "/api/health") return jsonResponse({ ok: true, data: healthData(), ts: Date.now() }, 200, { ...cors, "Cache-Control": "no-store", "X-Cache": "BYPASS" });

  const route = handlers[url.pathname];
  if (!route) return jsonResponse({ ok: false, error: "not found" }, 404, { ...cors, "Cache-Control": "no-store" });
  try {
    const result = await getCachedData(request, route.ttl, () => route.load(url, context), route.source);
    const response = okResponse(result.data, route.ttl, result.hit, result);
    Object.entries(cors).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  } catch (error) {
    state.errors++;
    const status = error?.status || 502;
    const response = failResponse(status, status === 400 ? error.message : "upstream error");
    Object.entries(cors).forEach(([key, value]) => response.headers.set(key, value));
    return response;
  }
}


