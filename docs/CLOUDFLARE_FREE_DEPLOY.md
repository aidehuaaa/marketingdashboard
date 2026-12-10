# Cloudflare Pages 免费部署

本项目部署目标是 Cloudflare Pages Free + Pages Functions，只使用静态资源、Functions 和 Cache API。

## GitHub

1. Fork `theBigGavin/marketingdashboard` 到自己的 GitHub 账户。
2. 使用 `cloudflare-free` 分支作为部署分支。
3. 将本地改造提交并推送到自己的 Fork；不要向上游 `main` 提交。

## Cloudflare Pages

创建 Pages 项目并连接自己的 Fork：

- 生产分支：`cloudflare-free`
- 构建命令：`npm ci && npm run build`
- 构建输出目录：`dist`
- 根目录：项目根目录
- Node.js 版本：22

不要添加 Workers Paid、D1、R2、KV、Durable Objects、Containers 或任何付费 API。
不需要配置密钥即可运行第一批公开行情接口。

## 本地模拟

```powershell
npm ci
npm run build
npx wrangler pages dev dist
```

另开终端检查：

```powershell
Invoke-RestMethod "http://localhost:8788/"
Invoke-RestMethod "http://localhost:8788/api/health"
Invoke-RestMethod "http://localhost:8788/api/quotes?codes=sh000001,sz000001"
```

## 免费额度保护

- 前端行情、期货：约 30 秒级。
- 板块、排行、资金流：约 60 秒级。
- 快讯：约 120 秒级。
- 美债：约 300 秒级。
- 浏览器后台标签页停止轮询，恢复后补拉一次。
- Functions 只匹配 `/api/*`，静态资源不经过 Functions。
- 相同完整 URL 使用 Cache API，并合并同一时刻的在途请求。
- 上游失败不写入缓存，不进行无限重试，也不伪造数据。

Cloudflare 免费额度达到上限时，API 可以暂时不可用；本项目不设置自动升级或付费资源。

## 线上验证

本项目已完成一次线上部署：

- Pages 项目：`marketingdashboard`
- 生产分支：`cloudflare-free`
- 线上地址：`https://marketingdashboard-c9s.pages.dev/`

部署成功后，使用 Pages 域名逐个检查：

```powershell
Invoke-RestMethod "https://<your-project>.pages.dev/api/health"
Invoke-RestMethod "https://<your-project>.pages.dev/api/quotes?codes=sh000001"
Invoke-RestMethod "https://<your-project>.pages.dev/api/minute?code=sh000001"
Invoke-RestMethod "https://<your-project>.pages.dev/api/boards?type=01&n=10"
Invoke-RestMethod "https://<your-project>.pages.dev/api/futures?list=hf_GC,hf_CL,BTCUSDT"
Invoke-RestMethod "https://<your-project>.pages.dev/api/rank?sort=changepercent&asc=0&n=10"
Invoke-RestMethod "https://<your-project>.pages.dev/api/moneyflow?n=10"
Invoke-RestMethod "https://<your-project>.pages.dev/api/news?size=5"
Invoke-RestMethod "https://<your-project>.pages.dev/api/treasuries"
```

线上真实访问必须单独记录，不能用本地构建或 Wrangler 结果替代。
