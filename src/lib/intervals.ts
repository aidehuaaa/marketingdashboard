// 轮询间隔统一常量 — 新增面板时从这里取值, 不要手写魔法数字
// 口径说明:
//   MINUTE        = 30s   分时图
//   STOCK_FLOW    = 60s   个股资金流
//   NEWS          = 120s  快讯
//   MONEYFLOW     = 60s   个股主力净流入榜单(东财口径)
//   RANK          = 60s   个股榜单(热门/涨幅/跌幅)
//   SECTOR        = 60s   板块榜 / 板块成分股
//   CHAIN_BOARDS  = 60s   产业链面板关联板块
//   FIN           = 30min 财报数据(后端 1h 缓存, 前端半频)
//   TREASURY      = 1h    美债历史
//   TREASURY_LIVE = 300s  美债实时收益率(顶部跑马灯 + 面板共享)
//   AA_MODELS     = 1h    AI 模型定价(后端 24h 缓存)
//   SPOT          = 1h    现货表(后端 8h 缓存)
export const POLL = {
  MINUTE: 30000,
  STOCK_FLOW: 60000,
  NEWS: 120000,
  MONEYFLOW: 60000,
  RANK: 60000,
  SECTOR: 60000,
  CHAIN_BOARDS: 60000,
  FIN: 1800000,
  TREASURY: 3600000,
  TREASURY_LIVE: 300000,
  AA_MODELS: 3600000,
  SPOT: 3600000,
} as const;
