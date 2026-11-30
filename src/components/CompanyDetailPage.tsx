import { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, Building2, RefreshCw } from "lucide-react";
import type { CompanyDirectoryRecord, StockQuote, SourcedField } from "../types.js";
import { MISSING, formatCurrencyPrice, normalizeQuote } from "../quoteUtils.js";
import { StockChart } from "./StockChart.js";

interface CompanyDetailResponse {
  record: CompanyDirectoryRecord;
  quote: StockQuote;
  metadata: { generatedAt: string; sourceCommit: string; filteringRules: string[] };
  details: {
    profile: Record<string, SourcedField<unknown>>;
    financialMetrics: Record<string, SourcedField<number>>;
    revenueBusinesses: unknown[];
    unavailable: Array<{ field: string; reason: string }>;
  };
}

const QUOTE_RANGE_BY_SELECTION: Record<string, string> = {
  "1d": "1d",
  "5d": "5d",
  "1m": "1mo",
  "6m": "6mo",
  "1y": "1y"
};

function sourceValue(field: SourcedField<unknown> | undefined): string {
  if (!field || field.value === null) return MISSING;
  return typeof field.value === "number" ? field.value.toLocaleString() : String(field.value);
}

export function CompanyDetailPage({ symbol }: { symbol: string }) {
  const [data, setData] = useState<CompanyDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [historyQuote, setHistoryQuote] = useState<StockQuote | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [range, setRange] = useState("1m");
  const [retryCount, setRetryCount] = useState(0);
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const exchange = new URLSearchParams(window.location.search).get("exchange");
    const params = new URLSearchParams();
    if (exchange) params.set("exchange", exchange);
    params.set("range", "1m");
    setData(null);
    setError(null);
    setHistoryQuote(null);
    setHistoryError(null);
    setLoading(true);
    fetch(`/api/company/${encodeURIComponent(symbol)}?${params}`, { signal: controller.signal })
      .then(async (response) => {
        const body: unknown = await response.json();
        if (!response.ok) {
          const message = typeof body === "object" && body !== null && "error" in body
            ? String((body as { error: { message?: string } }).error.message ?? "Request failed")
            : "Request failed";
          throw new Error(message);
        }
        if (typeof body !== "object" || body === null || !("record" in body) || !("quote" in body)) {
          throw new Error("Company detail response is invalid");
        }
        const detail = body as CompanyDetailResponse;
        const quote = normalizeQuote(detail.quote);
        if (!quote || quote.symbol !== detail.record.security.symbol || quote.companyName !== detail.record.company.name) {
          throw new Error("Company detail and quote symbols do not match");
        }
        setData({ ...detail, quote });
        setHistoryQuote(quote);
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setError(reason instanceof Error ? reason.message : "Detail request failed");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [symbol]);

  useEffect(() => {
    if (!data) return;
    if (retryCount === 0 && data.quote.range === QUOTE_RANGE_BY_SELECTION[range]) {
      setHistoryQuote(data.quote);
      setHistoryError(null);
      setHistoryLoading(false);
      return;
    }

    const controller = new AbortController();
    const params = new URLSearchParams({
      symbol: data.record.security.symbol,
      exchange: data.record.security.exchange,
      range
    });
    setHistoryQuote(null);
    setHistoryError(null);
    setHistoryLoading(true);
    fetch(`/api/company-history?${params}`, { signal: controller.signal })
      .then(async (response) => {
        const body: unknown = await response.json();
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
          quote.symbol !== data.record.security.symbol ||
          quote.companyName !== data.record.company.name ||
          quote.range !== QUOTE_RANGE_BY_SELECTION[range]
        ) {
          throw new Error("Historical prices do not match the selected security and range");
        }
        setHistoryQuote(quote);
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        setHistoryError(reason instanceof Error ? reason.message : "History request failed");
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });
    return () => controller.abort();
  }, [data, range, retryCount]);

  const runAnalysis = async () => {
    if (!data || data.quote.status !== "ok") return;
    setAnalyzing(true);
    setAnalysis(null);
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol: data.quote.symbol })
      });
      const body: unknown = await response.json();
      if (!response.ok) {
        const message = typeof body === "object" && body !== null && "error" in body
          ? String((body as { error: { message?: string } }).error.message ?? "Analysis unavailable")
          : "Analysis unavailable";
        throw new Error(message);
      }
      setAnalysis("AI 分析已取得。");
    } catch (reason: unknown) {
      setAnalysis(reason instanceof Error ? reason.message : "AI 分析不可用");
    } finally {
      setAnalyzing(false);
    }
  };

  if (loading) return <main className="min-h-screen bg-slate-50 p-8"><div className="mx-auto max-w-5xl h-64 animate-pulse rounded-2xl bg-white" /></main>;
  if (error || !data) return (
    <main className="min-h-screen bg-slate-50 p-8">
      <div className="mx-auto max-w-5xl rounded-2xl border border-rose-200 bg-white p-6 text-rose-800"><AlertTriangle className="inline h-4 w-4" /> {error ?? "Unknown company"}</div>
    </main>
  );

  const record = data.record;
  const quote = data.quote;
  const chartQuote = historyQuote?.range === QUOTE_RANGE_BY_SELECTION[range] ? historyQuote : null;
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 md:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <button type="button" onClick={() => { window.location.href = "/stocks"; }} className="flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-slate-900">
          <ArrowLeft className="h-3.5 w-3.5" /> 返回证券目录
        </button>
        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-white"><Building2 className="h-6 w-6" /></div>
            <div>
              <div className="font-mono text-sm font-bold text-slate-900">{record.security.symbol}</div>
              <h1 className="mt-1 text-2xl font-extrabold text-slate-900">{record.company.name}</h1>
              <p className="mt-2 text-xs text-slate-500">{record.security.exchangeName} · {record.security.type === "adr" ? "ADR" : record.security.type === "common_stock" ? "普通股" : "证券类型未知"} · 源代号 {record.security.sourceSymbol}</p>
              {record.security.type === "unknown" && (
                <p className="mt-2 text-xs text-amber-800">来源未提供可确认证券类型的结构化字段；不会根据名称或代号推断类型。</p>
              )}
            </div>
          </div>
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            <div><div className="text-xs text-slate-400">产业</div><div className="mt-1 text-sm font-semibold">{record.company.sector ?? MISSING}</div></div>
            <div><div className="text-xs text-slate-400">行业</div><div className="mt-1 text-sm font-semibold">{record.company.industry ?? MISSING}</div></div>
            <div><div className="text-xs text-slate-400">国家</div><div className="mt-1 text-sm font-semibold">{record.company.country ?? MISSING}</div></div>
          </div>
          {record.company.summary && <p className="mt-5 text-sm leading-6 text-slate-600">{record.company.summary}</p>}
        </section>

        <section className="space-y-4">
          <StockChart
            stocks={chartQuote ? [chartQuote] : []}
            selectedSymbol={data.record.security.symbol}
            selectedRange={range}
            onRangeChange={(nextRange) => {
              if (nextRange !== range) setRetryCount(0);
              setRange(nextRange);
            }}
            isLoading={historyLoading || (!historyError && !chartQuote)}
            loadError={historyError}
            onRetry={() => setRetryCount((count) => count + 1)}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              最新报价：{formatCurrencyPrice(quote.price, quote.currency)} · {quote.status === "stale" ? "显示最后有效旧数据" : quote.status === "unavailable" ? quote.unavailableReason ?? "行情不可用" : "状态正常"}
            </div>
            <button type="button" onClick={runAnalysis} disabled={quote.status !== "ok" || analyzing} className="flex items-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">
              <RefreshCw className={`h-3.5 w-3.5 ${analyzing ? "animate-spin" : ""}`} /> AI 分析
            </button>
          </div>
          {analysis && <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">{analysis}</div>}
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="text-xs font-semibold text-slate-400">财务指标</div>
            <div className="mt-3 space-y-2 text-sm">
              {Object.entries(data.details.financialMetrics).slice(0, 8).map(([key, field]) => (
                <div key={key} className="flex justify-between gap-3"><span className="text-slate-500">{key}</span><span className="font-mono font-semibold">{field.value === null ? MISSING : field.value.toLocaleString()}</span></div>
              ))}
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap justify-between gap-3 text-xs text-slate-500">
            <span>目录来源：FinanceDatabase {data.metadata.sourceCommit.slice(0, 12)}</span>
            <span>目录更新时间：{new Date(data.metadata.generatedAt).toLocaleString()}</span>
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-500">
            公司介绍、财报、申报原文链接和部分资料仅在供应商提供时显示。缺值不会填入估算或虚构数据。
            FinanceDatabase 软件许可与金融数据展示授权需另行核实；当前仅用于有限覆盖开发验证。
          </p>
        </section>
      </div>
    </main>
  );
}
