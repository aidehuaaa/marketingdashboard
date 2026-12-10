# 测试报告

## 结果口径

- A：本地构建与单元测试。
- B：Wrangler Pages 本地模拟。
- C：Cloudflare Pages 线上真实访问。

A/B 通过不代表 C 通过。上游接口访问还会受到 Cloudflare 出口、限流、Referer、TLS 指纹和验证页影响。

## 当前记录

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| Node.js | PASS | Node 22.15.1 |
| `npm ci` | PASS | 依赖安装完成；npm 报告 2 个依赖漏洞，未自动升级锁文件 |
| `npm run build` | PASS | TypeScript 与 Vite 构建通过 |
| `npm test` | PARTIAL | Vitest 6 个文件、51 个测试通过；原 server 测试有 4 个与代理/黄金测试环境相关的失败 |
| `node scripts/test-cloudflare-functions.mjs` | PASS | Functions harness 验证核心路由、响应信封、缓存 MISS/HIT、错误不缓存和 health 统计 |
| Functions 第二批资金流路由 | PASS | board-flow、board-moneyflow、stock-flow、stock-flows 已通过无外部网络契约 harness |
| Functions 股票搜索路由 | PASS | `/api/stock-search` 已恢复名称/拼音建议，并通过新浪/东方财富形状测试 |
| 上游腾讯行情 | PASS | `qt.gtimg.cn` 返回真实行情文本 |
| 上游腾讯分时 | PASS | `ifzq.gtimg.cn` 返回真实分钟数据 |
| 上游腾讯板块 | PASS | `mktHs/rank` 返回真实板块数据 |
| 上游腾讯期货 | PASS | `hf_CL/hf_GC/hf_SI/hf_CAD` 返回真实期货数据 |
| 上游东方财富排行/资金流 | PASS | `push2delay.eastmoney.com` 返回真实 JSON |
| 上游华尔街见闻快讯 | PASS | WSCN lives 接口返回真实快讯 |
| 新浪期货 | FAIL | 当前浏览器环境返回 `Forbidden` |
| CNBC/财政部美债 | FAIL | 当前浏览器环境连接关闭 |
| Wrangler 本地 | BLOCKED | `npx --yes wrangler --version` 等待下载超过 90 秒后停止，未得到版本或启动结果 |
| Cloudflare 线上 | PASS | `https://marketingdashboard-c9s.pages.dev/`；生产分支 `cloudflare-free`，部署提交 `ec1ec2b` |

线上真实验证（2026-12-10）：

- `/api/health`：HTTP 200，`status=up`，`upstreamErrors=0`，`errors=0`
- `/api/quotes`、`/api/minute`、`/api/boards`、`/api/rank`、`/api/moneyflow`、`/api/news`、`/api/futures`、`/api/treasuries`：全部 HTTP 200 且 `ok=true`
- `/api/board-flow`、`/api/board-moneyflow`、`/api/stock-flow`、`/api/stock-flows`：全部 HTTP 200 且 `ok=true`
- Pages 项目：`marketingdashboard`，域名 `marketingdashboard-c9s.pages.dev`

## 不可用数据源处理

接口失败时返回错误并在前端保留已有有效数据；不使用模拟行情。新浪期货与 CNBC/财政部接口在本地浏览器验证中受限，但 Cloudflare 线上 `/api/futures` 与 `/api/treasuries` 已真实返回数据。
