import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Building2, RefreshCw, Search } from "lucide-react";
import type {
  CompanyDirectorySearchResponse,
  CompanyDirectoryRecord,
  CompanyExchange,
  CompanySecurityType,
  StockQuote
} from "../types.js";
import { readCompanyDirectoryResponse } from "../companyDirectoryResponse.js";
import { normalizeQuote } from "../quoteUtils.js";
import { StockChart } from "./StockChart.js";

const QUOTE_RANGE_BY_SELECTION: Record<string, string> = {
  "1d": "1d",
  "5d": "5d",
  "1m": "1mo",
  "6m": "6mo",
  "1y": "1y"
};

function exchangeLabel(exchange: CompanyExchange): string {
  if (exchange === "NASDAQ") return "Nasdaq";
  if (exchange === "NYSE") return "NYSE";
  return "NYSE American";
}

function typeLabel(type: CompanySecurityType): string {
  if (type === "adr") return "ADR";
  if (type === "common_stock") return "普通股";
  return "类型未知";
}

export function CompanyDirectoryPage() {
  const [query, setQuery] = useState("");
  const [exchange, setExchange] = useState("");
  const [securityType, setSecurityType] = useState("");
  const [confirmedOnly, setConfirmedOnly] = useState(false);
  const [sector, setSector] = useState("");
  const [industry, setIndustry] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CompanyDirectorySearchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chartSecurityId, setChartSecurityId] = useState<string | null>(null);
  const [chartRange, setChartRange] = useState("1m");
  const [chartRetryCount, setChartRetryCount] = useState(0);
  const [chartQuote, setChartQuote] = useState<StockQuote | null>(null);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);

  const requestDirectory = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ page: String(page), pageSize: "25" });
    if (query.trim()) params.set("q", query.trim());
    if (exchange) params.set("exchange", exchange);
    if (securityType) params.set("type", securityType);
    if (confirmedOnly) params.set("confirmedOnly", "true");
    if (sector) params.set("sector", sector);
    if (industry) params.set("industry", industry);
    fetch(`/api/company-directory?${params}`, { signal: controller.signal })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        const body = await readCompanyDirectoryResponse(response);
        if (controller.signal.aborted) return;
        setData(body);
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(reason instanceof Error && reason.message.startsWith("目录加载失败")
          ? reason.message
          : "目录加载失败：无法连接服务器，请稍后重试。");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
  };

  useEffect(() => {
    timerRef.current = window.setTimeout(requestDirectory, 220);
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      abortRef.current?.abort();
    };
  }, [query, exchange, securityType, confirmedOnly, sector, industry, page]);

  const openCompany = (record: CompanyDirectoryRecord) => {
    const exchangeParam = encodeURIComponent(record.security.exchange);
    window.location.href = `/stocks/${encodeURIComponent(record.security.symbol)}?exchange=${exchangeParam}`;
  };

  const chartRecord = data?.records.find((record) => record.security.id === chartSecurityId) ?? null;

  useEffect(() => {
    if (!chartRecord) return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      symbol: chartRecord.security.symbol,
      exchange: chartRecord.security.exchange,
      range: chartRange
    });
    setChartQuote(null);
    setChartError(null);
    setChartLoading(true);
    fetch(`/api/company-history?${params}`, { signal: controller.signal })
      .then(async (response) => {
        const body: unknown = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          const message = typeof body === "object" && body !== null && "error" in body
            ? String((body as { error: { message?: string } }).error.message ?? "History request failed")
            : "History request failed";
          throw new Error(message);
        }
        if (typeof body !== "object" || body === null || !("quote" in body)) {
          throw new Error("Historical quote response is invalid");
        }
        const quote = normalizeQuote(body.quote);
        if (
          !quote ||
          quote.symbol !== chartRecord.security.symbol ||
          quote.companyName !== chartRecord.company.name ||
          quote.range !== QUOTE_RANGE_BY_SELECTION[chartRange]
        ) {
          throw new Error("Historical prices do not match the selected security and range");
        }
        setChartQuote(quote);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted || (reason instanceof DOMException && reason.name === "AbortError")) return;
        setChartError(reason instanceof Error ? reason.message : "History request failed");
      })
      .finally(() => {
        if (!controller.signal.aborted) setChartLoading(false);
      });
    return () => controller.abort();
  }, [chartRecord, chartRange, chartRetryCount]);

  const pageCount = data ? Math.max(1, Math.ceil(data.resultCount / data.pageSize)) : 1;

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 md:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <button type="button" onClick={() => { window.location.href = "/"; }} className="mb-3 text-xs font-semibold text-slate-500 hover:text-slate-900">
              ← 返回首页
            </button>
            <h1 className="text-2xl font-extrabold text-slate-900">证券目录</h1>
            <p className="mt-1 text-xs text-slate-500">证券候选记录；来源未提供类型字段的条目会明确标为“类型未知”。</p>
          </div>
          <button type="button" onClick={requestDirectory} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> 重试
          </button>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="grid gap-3 md:grid-cols-5">
            <label className="relative md:col-span-2">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={query}
                onChange={(event) => { setPage(1); setQuery(event.target.value); }}
                placeholder="代号或英文名称"
                className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-slate-400"
              />
            </label>
            <select value={exchange} onChange={(event) => { setPage(1); setExchange(event.target.value); }} className="rounded-xl border border-slate-200 px-3 py-2 text-sm">
              <option value="">全部交易所</option>
              {data?.facets.exchanges.map((value) => <option key={value} value={value}>{exchangeLabel(value)}</option>)}
            </select>
            <select value={securityType} disabled={confirmedOnly} onChange={(event) => { setPage(1); setSecurityType(event.target.value); }} className="rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:opacity-50">
              <option value="">全部证券类型</option>
              {data?.facets.securityTypes.map((value) => <option key={value} value={value}>{typeLabel(value)}</option>)}
            </select>
            <select value={sector} onChange={(event) => { setPage(1); setSector(event.target.value); }} className="rounded-xl border border-slate-200 px-3 py-2 text-sm">
              <option value="">全部产业</option>
              {data?.facets.sectors.slice(0, 200).map((value) => <option key={value} value={value}>{value}</option>)}
              {data?.facets.hasUnclassifiedSector && <option value="__unclassified__">未分类产业</option>}
            </select>
          </div>
          <label className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={confirmedOnly}
              onChange={(event) => {
                setPage(1);
                setConfirmedOnly(event.target.checked);
                if (event.target.checked && securityType === "unknown") setSecurityType("");
              }}
              className="rounded border-slate-300"
            />
            仅已确认普通股／ADR
          </label>
          {data?.facets.industries.length ? (
            <select value={industry} onChange={(event) => { setPage(1); setIndustry(event.target.value); }} className="mt-3 rounded-xl border border-slate-200 px-3 py-2 text-sm">
              <option value="">全部行业</option>
              {data.facets.industries.slice(0, 300).map((value) => <option key={value} value={value}>{value}</option>)}
              {data.facets.hasUnclassifiedIndustry && <option value="__unclassified__">未分类行业</option>}
            </select>
          ) : null}
        </section>

        {error && (
          <div role="alert" className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={requestDirectory} className="shrink-0 font-semibold underline underline-offset-2">
              重试
            </button>
          </div>
        )}

        {loading && !data ? (
          <div className="grid gap-3 md:grid-cols-2">
            {[1, 2, 3, 4].map((item) => <div key={item} className="h-28 animate-pulse rounded-2xl border border-slate-100 bg-white" />)}
          </div>
        ) : data ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>{data.resultCount.toLocaleString()} 条证券候选记录 / 目录共 {data.directoryCount.toLocaleString()} 条</span>
              <span>来源：{data.metadata.source} · 更新：{new Date(data.metadata.generatedAt).toLocaleString()}</span>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
              <span>已确认普通股／ADR：{(data.metadata.securityTypeCounts.common_stock + data.metadata.securityTypeCounts.adr).toLocaleString()}</span>
              <span>类型未知：{data.metadata.securityTypeCounts.unknown.toLocaleString()}</span>
              <span>名称规则推断排除：{data.metadata.exclusionAudit.inferredByName.recordCount.toLocaleString()}</span>
            </div>
            {data.records.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center text-sm text-slate-500">没有匹配的证券候选记录。</div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {data.records.map((record) => (
                  <article
                    key={record.security.id}
                    className={`rounded-2xl border border-slate-200 bg-white p-4 transition hover:border-slate-400 hover:shadow-sm ${chartSecurityId === record.security.id ? "md:col-span-2" : ""}`}
                  >
                    <button type="button" onClick={() => openCompany(record)} className="w-full text-left">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                            <Building2 className="h-5 w-5" />
                          </div>
                          <div>
                            <div className="font-mono text-sm font-bold text-slate-900">{record.security.symbol}</div>
                            <div className="mt-0.5 text-sm font-semibold text-slate-700">{record.company.name}</div>
                          </div>
                        </div>
                        <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${record.security.type === "unknown" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{typeLabel(record.security.type)}</span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-x-4 text-[11px] text-slate-500">
                        <span>{exchangeLabel(record.security.exchange)}</span>
                        <span>{record.company.sector ?? "产业未提供"}</span>
                        <span>{record.company.industry ?? "行业未提供"}</span>
                      </div>
                      <div className="mt-3 text-xs font-semibold text-slate-700">查看公司详情 →</div>
                    </button>
                    <button
                      type="button"
                      aria-expanded={chartSecurityId === record.security.id}
                      aria-controls={`directory-chart-${record.security.id}`}
                      onClick={() => {
                        if (chartSecurityId === record.security.id) {
                          setChartSecurityId(null);
                          setChartQuote(null);
                          setChartError(null);
                        } else {
                          setChartSecurityId(record.security.id);
                          setChartRange("1m");
                          setChartRetryCount(0);
                        }
                      }}
                      className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-slate-400"
                    >
                      {chartSecurityId === record.security.id ? "关闭走势图" : "查看走势图"}
                    </button>
                    {chartSecurityId === record.security.id && chartRecord && (
                      <div id={`directory-chart-${record.security.id}`} className="mt-4">
                        <StockChart
                          stocks={chartQuote?.range === QUOTE_RANGE_BY_SELECTION[chartRange] ? [chartQuote] : []}
                          selectedSymbol={record.security.symbol}
                          selectedRange={chartRange}
                          onRangeChange={setChartRange}
                          isLoading={chartLoading}
                          loadError={chartError}
                          onRetry={() => setChartRetryCount((count) => count + 1)}
                        />
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
            <div className="flex items-center justify-center gap-3 pt-2 text-xs">
              <button type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="rounded-lg border border-slate-200 bg-white px-3 py-2 disabled:opacity-40">上一页</button>
              <span className="text-slate-500">第 {page} 页 / 共 {pageCount} 页</span>
              <button type="button" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 disabled:opacity-40">下一页</button>
            </div>
          </>
        ) : null}
      </div>
    </main>
  );
}
