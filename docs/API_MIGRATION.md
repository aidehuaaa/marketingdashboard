# Cloudflare Pages Functions API 迁移

## 范围

本次只新增 Cloudflare Pages Functions 后端入口，不修改 `src`、`package.json`、`vite.config.ts`、`server` 或其他文档。入口为 `functions/api/[[path]].js`，使用原生 `Request`、`Response`、`fetch`、`AbortSignal` 与 Cache API。

## 已迁移接口

| 路径 | 主要数据源 | 缓存 TTL |
| --- | --- | ---: |
| `/api/quotes` | 腾讯 `qt.gtimg.cn`；VIX 追加新浪 | 30 秒 |
| `/api/minute` | 腾讯分钟线；外汇使用东方财富分时 | 30 秒 |
| `/api/batch-minute` | 多个 `/api/minute` 代码，单代码 Cache API | 30 秒 |
| `/api/boards` | 腾讯板块排行 | 60 秒 |
| `/api/board-stocks` | 腾讯板块成分排行 | 60 秒 |
| `/api/futures` | 腾讯期货优先；新浪仅作回退；BTC 使用 Binance、失败时 OKX | 30 秒 |
| `/api/rank` | 新浪个股排行；失败时腾讯排行 | 60 秒 |
| `/api/moneyflow` | 东方财富 `clist`；失败时新浪资金流 | 60 秒 |
| `/api/board-flow` | 腾讯申万行业板块资金流排行；无分钟曲线时 `points` 为空数组 | 60 秒 |
| `/api/board-moneyflow` | 东方财富板块成分资金流；腾讯成分清单 + 东方财富全市场流向补齐 | 60 秒 |
| `/api/stock-flow` | 东方财富 `ulist.np` | 60 秒 |
| `/api/stock-flows` | 东方财富 `ulist.np` 批量 | 60 秒 |
| `/api/news` | 新浪 7x24；失败时华尔街见闻 | 120 秒 |
| `/api/stock-search` | 新浪 suggest；失败时东方财富搜索 | 10 秒 |
| `/api/treasuries` | CNBC 美债报价 | 300 秒 |
| `/api/health` | Functions 进程级 best-effort 统计 | 不缓存 |

成功响应保持 `{ ok: true, data, ts }`。上游状态码、响应体、JSON/文本结构和关键字段均通过校验后才进入响应与缓存；失败响应为 `{ ok: false, error }`，不写入缓存，也不使用模拟行情或本地持久化快照。

## 缓存与额度保护

- Cache API 的 key 使用完整请求 URL，因此查询参数天然隔离。
- 只缓存成功的 `200` 数据响应；错误、空数组、空对象和结构不合格响应不缓存。
- 上游请求使用 `AbortSignal` 超时；东财资金流按主机链逐一回退，不做无界自动重试。
- `getCachedData` 以完整 URL 作为 in-flight key；同一缓存键在 miss 窗口内共享一个 Promise，并在 `finally` 清理，避免并发 miss 放大上游调用。
- `batch-minute` 最多接受 30 个合法代码，并复用每个代码的分钟线缓存。
- `board-stocks` 每页最多 100 行，`n` 最大 400，因此正常最多 4 次腾讯上游请求，代码层硬上限为 50 次，低于 Cloudflare 子请求上限。
- 进程级统计包含请求数、上游调用数、上游错误、缓存命中/未命中及错误数；Cloudflare 实例回收后统计会重置，这是预期行为。

## 未迁移

本批未迁移原服务中的其他路径，包括个股所属板块、财报、黄金、商品现货、AI、登录/托管、MCP、手速排行榜、历史美债曲线、POST 线索和其他实验性接口。`_routes.json` 只把 `/api/*` 交给 Functions，静态构建产物不会经过 Functions。

## 已知限制

- 上游站点可能按地区、出口 IP、TLS 指纹、Referer、限流或验证页拒绝 Cloudflare 请求；此时接口如实返回错误，不伪造数据。
- 已完成的真实上游可达性记录：腾讯 quote、腾讯 minute、腾讯板块 rank、WSCN news、东方财富 rank/flow、腾讯外盘期货文本、Yahoo Chart、OKX BTC 可达；新浪 hq futures 返回 Forbidden；CNBC quote 与 `home.treasury.gov` CSV 连接关闭。因而期货优先腾讯，新浪仅回退；美债不可达时 `/api/treasuries` 保持明确错误，不生成假数据。
- Cloudflare 本地 Wrangler 与线上边缘的出口网络不同；本地真实 API 成功不等于线上一定成功，必须分别记录。
- 无 Node `Buffer`/`iconv-lite`/`curl` 通道；腾讯 GBK 文本使用 Web `TextDecoder("gbk")`，运行时不支持该标签时会回退 UTF-8，中文字段可能受上游编码影响。
- `board-stocks`、`batch-minute` 会产生有限的并发上游请求；可继续按实际访问量调低上限或增加前端轮询间隔。

## 本地检查命令

在项目根目录执行：

```powershell
npm ci
npm run build
npx wrangler pages dev dist
```

另开 PowerShell 后验证：

```powershell
Invoke-RestMethod "http://localhost:8788/api/health"
Invoke-RestMethod "http://localhost:8788/api/quotes?codes=sh000001,sz000001"
Invoke-RestMethod "http://localhost:8788/api/minute?code=sh000001"
Invoke-RestMethod "http://localhost:8788/api/futures?list=hf_GC,nf_AU0,BTCUSDT"
Invoke-RestMethod "http://localhost:8788/api/news?size=5"
Invoke-RestMethod "http://localhost:8788/api/treasuries"
```

第一次请求应观察真实上游结果；同一完整 URL 的第二次请求应带 `X-Cache: HIT`（Wrangler/Cache API 是否持久化仍以本地运行时实际行为为准）。

## 本地真实上游验证记录

在 2026-12-10 使用 Node 22 直接加载 `functions/api/[[path]].js` 做了真实网络验证（不是模拟数据，也不是 Wrangler 结果）：

- `/api/health`、`/api/quotes`、`/api/minute`、`/api/boards`、`/api/rank`、`/api/moneyflow`、`/api/news`、`/api/futures`、`/api/treasuries` 均返回 `200`、`ok: true`，且数组/对象数据结构非空。
- `/api/futures?list=hf_CL,hf_GC,hf_SI,hf_CAD,hf_VX,nf_AU0,BTCUSDT` 实测返回腾讯外盘期货和 `nf_AU0`；BTC 是否返回取决于 Binance/OKX 当次出口可达性，不会补零或伪造。
- 同一完整 URL 的两次并发报价请求只产生 1 次上游 `fetch`；`board-stocks?n=400` 在满页测试中只产生 4 次上游请求。
- 浏览器出口曾观察到新浪期货 Forbidden、CNBC/财政部连接关闭；本地 Node 出口本次仍取得 CNBC 10 条真实美债记录。这说明上游可达性随出口环境变化，Wrangler 本地与 Cloudflare Pages 线上仍需分别复测。
- 本机未安装 Wrangler，`npx wrangler` 进入安装等待后已取消；因此 Wrangler/线上验证尚未宣称成功，也未执行 push/deploy。
