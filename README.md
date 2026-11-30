# Stock Price Tracker

Stock Price Tracker 提供美国上市公司／证券目录、单一证券历史趋势图，以及行情与目录 API。历史价格来自 Yahoo Finance；目录是随代码发布的静态快照。

## 搜索公司与查看趋势图

1. 启动完整应用后打开 `http://localhost:3000/stocks`。
2. 按证券代号或英文公司名称搜索；可按交易所、证券类型、产业和行业筛选，并翻页浏览。
3. 点击「查看走势图」展开该证券的历史图表，再选择 1D、5D、1M、6M 或 1Y 区间。一次只展开一家公司；切换证券会替换当前图表，关闭图表会取消未完成的历史请求。
4. 点击证券名称可进入 `/stocks/:symbol` 公司详情页。若历史数据没有有效点或行情来源请求失败，页面显示不可用原因和重试入口，不会用模拟数据填补曲线。

历史曲线按交易所时区显示。价格使用拆股调整口径，不作股息调整，因此不代表含股息再投资的总回报。

## 目录来源与限制

随库快照位于 `data/company-directory.json`：

- 来源：FinanceDatabase（[`JerBouma/FinanceDatabase`](https://github.com/JerBouma/FinanceDatabase)），快照引用源提交 `99b29b13988724c35a8dfff5d8d15cef4a4514e4`。
- 快照生成时间：**2026-11-29 14:25:36 UTC**。
- 当前包含 **5,830** 条记录，覆盖源文件中的 Nasdaq NMS/NGM/NCM、NYSE 和 NYSE American；目录不等同于完整的美国证券全集，已退市条目不会进入可搜索记录。
- 当前分类统计为 **普通股 0、ADR 0、类型未知 5,830**。只有来源提供结构化证券类型时才标记为普通股或 ADR；不会根据名称或代码推断。名称规则排除可能误排有效证券，页面提供相应审计统计和样本。
- 更新快照会从 FinanceDatabase `main` 获取当前提交及上述交易所 CSV。每次同步都会改变随库数据；同步后应审阅提交差异、分类统计和排除审计。

## 本地开发与验证

```sh
npm ci
npm exec -- tsx server.ts
```

完整 Express API 与 Vite 开发页面由上述命令在 `http://localhost:3000` 提供。`npm run dev` 只启动 Vite，不会启动本项目的 Express API。

```sh
npm run sync:company-directory # 从 FinanceDatabase 同步并重建静态目录
npm run typecheck              # TypeScript 类型检查
npm test                       # Node 测试
npm run build                  # Vite 前端构建及 Express 服务 bundle
```

仓库有 `npm run lint` 脚本，但当前缺少 ESLint 可执行文件（且未配置 ESLint）；该检查目前不能运行，不能视为通过。

同步需要访问 GitHub；历史报价需要访问 Yahoo Finance。公司财务资料或 AI 分析还可能依赖相应供应商配置。

## 通知状态与待处理事项

仪表板中的 Telegram 通知界面目前停用；Vercel Telegram 接口 fail-closed。Express 旧 WhatsApp 路由 `/api/whatsapp/status`、`/api/whatsapp/settings` 和 `/api/whatsapp/test` 由前置处理统一返回 HTTP 410；当前不会读取配置、修改设置或发送测试推播。后置旧处理器仍存在，属于待清理代码，并未删除。Vercel 对应的旧 WhatsApp 接口固定返回 HTTP 410。

本次核查仅针对上述 Express 与 Vercel 旧 WhatsApp 路由、其方法与前置处理顺序，并对本机状态 GET 路由作了只读响应检查；这不构成全面安全审计，也不代表其他功能或接口均已完成安全审查。

**数据授权尚未核实。** 当前代码和快照不代表已获得 FinanceDatabase 软件／数据再分发权或 Yahoo Finance 行情展示许可。公开部署或商业展示前，须核对并取得适用授权。

其他尚待确认：

- 当前目录没有任何经结构化字段确认的普通股或 ADR；需确认上游字段能否支持目标分类，并审阅名称规则排除可能造成的误排。
- 目录只覆盖列出的 FinanceDatabase 交易所文件，不保证完整、实时或持续有效的上市证券覆盖。
- 生产环境的 Vercel 分支部署规则在项目设置中管理，本仓库没有配置该规则；推送前需确认目标分支是否会触发 Preview Deployment。
