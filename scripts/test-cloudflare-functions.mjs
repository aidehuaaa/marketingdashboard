import assert from "node:assert/strict";
import { onRequest } from "../functions/api/[[path]].js";

const cacheStore = new Map();
globalThis.caches = {
  default: {
    async match(request) {
      const hit = cacheStore.get(request.url);
      return hit ? hit.clone() : undefined;
    },
    async put(request, response) {
      cacheStore.set(request.url, response.clone());
    },
  },
};

function quoteText() {
  const f = Array(45).fill("");
  f[1] = "上证指数";
  f[3] = "3675.70";
  f[4] = "3635.07";
  f[5] = "3646.83";
  f[30] = "20261210110836";
  f[31] = "40.63";
  f[32] = "1.12";
  f[33] = "3678.98";
  f[34] = "3628.20";
  f[37] = "465331652718";
  f[38] = "0.55";
  return `v_sh000001="${f.join("~")}";`;
}

function futureText() {
  return 'v_hf_GC="3804.47,0.07,3807.80,3808.20,3867.10,3776.70,11:09:10,3801.80,3857.70,0,1,1,2026-12-10,纽约黄金";';
}

function json(value) {
  return new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
}

globalThis.fetch = async (input) => {
  const url = String(input);
  if (url.includes("qt.gtimg.cn/q=") && url.includes("hf_")) return new Response(futureText(), { status: 200 });
  if (url.includes("qt.gtimg.cn/q=")) return new Response(quoteText(), { status: 200 });
  if (url.includes("ifzq.gtimg.cn/appstock/app/minute")) {
    return json({ code: 0, data: { sh000001: { data: { prec: "3635.07", data: ["0930 3646.83", "0931 3637.32"] } } } });
  }
  if (url.includes("mktHs/rank")) return json({ code: 0, data: [{ bd_name: "半导体", bd_code: "pt01801081", bd_zxj: "8075.43", bd_zd: "441.81", bd_zdf: "5.79", bd_zdf5: "3.90", bd_zdf20: "6.11", nzg_code: "sz301583", nzg_name: "托伦斯", nzg_zxj: "126.23", nzg_zdf: "20.00" }] });
  if (url.includes("rank/pt/getRank")) return json({ data: { rank_list: [{ code: "pt01801081", name: "半导体", zljlr: "12345.67" }, { code: "pt01801120", name: "食品饮料", zljlr: "-2345.67" }] } });
  if (url.includes("getBoardRankList")) return json({ data: { rank_list: [{ code: "sz301583", name: "托伦斯", zxj: "126.23", zdf: "20.00", zd: "21.04", volume: "1000", hsl: "2.0", ltsz: "100", zsz: "120", pe_ttm: "30" }] } });
  if (url.includes("ulist.np/get")) return json({ data: { diff: [{ f12: "301583", f62: 866634800, f184: 9.5 }] } });
  if (url.includes("api/qt/clist/get")) return json({ data: { diff: [{ f12: "301583", f14: "托伦斯", f2: 126.23, f3: 20.0, f6: 1000000000, f62: 866634800, f184: 9.5, f66: 1000, f8: 2.1 }] } });
  if (url.includes("Market_Center.getHQNodeData")) return json([{ symbol: "sz301583", code: "301583", name: "托伦斯", trade: "126.23", pricechange: "21.04", changepercent: "20.00", open: "120", high: "126", low: "110", volume: "1000", amount: "100000", per: "30", pb: "2", mktcap: "100", nmc: "90", turnoverratio: "2", ticktime: "11:00:00" }]);
  if (url.includes("wscn.awtmt.com")) return json({ data: { items: [{ id: 1, title: "真实快讯", content_text: "测试内容", display_time: 1796870000 }] } });
  if (url.includes("zhibo.sina.com.cn")) return json({ result: { data: { feed: { list: [] } } } });
  if (url.includes("suggest3.sinajs.cn/suggest")) return new Response('var suggestvalue="贵州茅台,贵州茅台,sh600519,sh600519,gzmt";', { status: 200 });
  if (url.includes("searchadapter.eastmoney.com/api/suggest/get")) return json({ QuotationCodeTable: { Data: [{ Code: "600519", Name: "贵州茅台", PinYin: "gzmt" }] } });
  if (url.includes("quote.cnbc.com")) return json({ FormattedQuoteResult: { FormattedQuote: [{ code: 0, symbol: "US10Y", shortName: "US 10Y", last: "4.25", change: "0.01", last_time: "11:00" }] } });
  if (url.includes("hq.sinajs.cn")) return new Response("Forbidden", { status: 403 });
  return new Response("not mocked", { status: 404 });
};

async function call(path) {
  const response = await onRequest({ request: new Request(`https://test.example${path}`), waitUntil() {} });
  return { response, body: await response.json() };
}

const first = await call("/api/quotes?codes=sh000001");
assert.equal(first.response.status, 200);
assert.equal(first.body.ok, true);
assert.equal(first.response.headers.get("X-Cache"), "MISS");

const second = await call("/api/quotes?codes=sh000001");
assert.equal(second.response.status, 200);
assert.equal(second.response.headers.get("X-Cache"), "HIT");

for (const path of [
  "/api/minute?code=sh000001",
  "/api/boards?type=01&n=1",
  "/api/futures?list=hf_GC",
  "/api/rank?sort=changepercent&asc=0&n=1",
  "/api/moneyflow?n=1",
  "/api/board-flow?n=2",
  "/api/board-moneyflow?code=pt01801081&n=1",
  "/api/stock-flows?codes=sz301583",
  "/api/stock-flow?code=sz301583",
  "/api/stock-search?q=%E8%8C%85%E5%8F%B0",
  "/api/news?size=1",
  "/api/treasuries",
]) {
  const result = await call(path);
  assert.equal(result.response.status, 200, path);
  assert.equal(result.body.ok, true, path);
  assert.ok(result.body.data, path);
}

const invalid = await call("/api/quotes?codes=");
assert.equal(invalid.response.status, 400);
assert.equal(invalid.body.ok, false);
assert.equal(invalid.response.headers.get("Cache-Control"), "no-store");

const health = await call("/api/health");
assert.equal(health.response.status, 200);
assert.equal(health.body.ok, true);
assert.ok(health.body.data.requests >= 10);

console.log("Cloudflare Functions harness passed: routes, live-shaped payloads, cache MISS/HIT, invalid request and health stats.");
