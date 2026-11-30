import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  LineChart,
  Line,
  Legend
} from "recharts";
import { LineChart as ChartIcon, Percent } from "lucide-react";
import type { StockQuote } from "../types.js";
import {
  MISSING,
  buildComparisonRows,
  direction,
  formatChartTime,
  formatCurrencyPrice,
  formatIsoTime,
  formatPercent,
  historyCoverageMessage
} from "../quoteUtils.js";

interface StockChartProps {
  stocks: StockQuote[];
  selectedSymbol: string;
  selectedRange: string;
  onRangeChange: (range: string) => void;
  isLoading?: boolean;
  loadError?: string | null;
  onRetry?: () => void;
}

interface TooltipRow {
  timestamp: number;
  [key: string]: number | null;
}

interface TooltipEntry {
  dataKey?: unknown;
  stroke?: string;
  payload?: unknown;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: TooltipEntry[];
}

const RANGES = [
  { label: "1D", value: "1d" },
  { label: "5D", value: "5d" },
  { label: "1M", value: "1m" },
  { label: "6M", value: "6m" },
  { label: "1Y", value: "1y" }
];

const COMPARE_COLORS: Record<string, string> = {
  UGI: "#3b82f6",
  LNG: "#10b981",
  DXCM: "#f59e0b",
  PTEN: "#8b5cf6",
  MPC: "#ec4899"
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export const StockChart: React.FC<StockChartProps> = ({
  stocks,
  selectedSymbol,
  selectedRange,
  onRangeChange,
  isLoading = false,
  loadError = null,
  onRetry
}) => {
  const [compareMode, setCompareMode] = useState(false);
  const activeStock = stocks.find((stock) => stock.symbol === selectedSymbol) ?? stocks[0];
  const comparison = useMemo(() => buildComparisonRows(stocks), [stocks]);
  if (!activeStock) {
    return (
      <div className="flex h-[460px] flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-center">
        {isLoading ? (
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" aria-label="載入歷史行情" />
        ) : (
          <>
            <p className="text-sm text-slate-600">{loadError ?? "尚无可绘制的行情数据"}</p>
            {onRetry && <button type="button" onClick={onRetry} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">重试</button>}
          </>
        )}
      </div>
    );
  }

  const timezone = activeStock.timezone;
  const range = activeStock.range || selectedRange;
  const rangeDirection = direction(activeStock.rangeChange);
  const lineColor =
    rangeDirection === "up" ? "#10b981" : rangeDirection === "down" ? "#f43f5e" : "#64748b";
  const hasHistory = activeStock.status !== "unavailable" && activeStock.history.length > 1;
  const hasComparison = comparison.rows.length > 1 && comparison.symbols.length > 0;
  const coverageMessage = historyCoverageMessage(activeStock, range);

  const SingleTooltip = ({ active, payload }: ChartTooltipProps) => {
    const point = payload?.[0]?.payload;
    if (!active || !isRecord(point) || typeof point.timestamp !== "number" || typeof point.price !== "number") {
      return null;
    }
    return (
      <div className="bg-slate-900 text-white p-3 rounded-xl border border-slate-800 shadow-xl font-sans text-xs">
        <div className="text-slate-400 font-medium mb-1">
          {formatChartTime(point.timestamp, range, timezone, true)}
        </div>
        <div className="text-sm font-bold text-slate-100">价格：{formatCurrencyPrice(point.price, activeStock.currency)}</div>
      </div>
    );
  };

  const CompareTooltip = ({ active, payload }: ChartTooltipProps) => {
    const row = payload?.[0]?.payload;
    if (!active || !isRecord(row) || typeof row.timestamp !== "number") return null;
    const comparisonRow = row as TooltipRow;
    return (
      <div className="bg-slate-900 text-white p-3 rounded-xl border border-slate-800 shadow-xl font-sans text-xs max-w-xs">
        <div className="text-slate-400 font-medium mb-2">
          {formatChartTime(comparisonRow.timestamp, range, timezone, true)}
        </div>
        <div className="space-y-1.5">
          {(payload ?? []).map((entry, index) => {
            const symbol = typeof entry.dataKey === "string" ? entry.dataKey : `series-${index}`;
            const price = comparisonRow[`${symbol}__price`] ?? null;
            const percent = comparisonRow[symbol] ?? null;
            const quote = stocks.find((stock) => stock.symbol === symbol);
            return (
              <div key={symbol} className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.stroke }} />
                  <span className="font-bold">{symbol}:</span>
                </div>
                <div className="font-mono text-right">
                  <span>{formatCurrencyPrice(price, quote?.currency ?? null)} </span>
                  <span className={percent === null ? "text-slate-400" : percent >= 0 ? "text-emerald-400" : "text-rose-400"}>
                    ({formatPercent(percent)})
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const emptyState = (message: string) => (
    <div className="flex h-full flex-col items-center justify-center gap-1 text-center text-sm text-slate-400">
      <span className="font-semibold text-slate-500">{MISSING}</span>
      <span>{message}</span>
      {onRetry && <button type="button" onClick={onRetry} className="mt-2 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700">重试</button>}
    </div>
  );
  const emptyMessage = historyCoverageMessage(activeStock, range) ?? "此区间没有足够的真实历史数据可绘图";

  if (isLoading) {
    return (
      <div className="flex h-[460px] flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" aria-label="載入歷史行情" />
        <p className="text-xs text-slate-500">加载 {activeStock.companyName} 的 {selectedRange} 历史行情…</p>
      </div>
    );
  }

  return (
    <div id="stock-chart-section" className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col h-[500px]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <ChartIcon className="w-5 h-5 text-slate-700" />
            {compareMode ? "Portfolio Market Comparison" : `${activeStock.companyName} (${activeStock.symbol})`}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {compareMode
              ? "按各档区间首笔价格归一化显示价格涨跌（不含股息、未换汇），按时间戳对齐且不补缺值"
              : (
                <>
                  <span className="block text-base font-bold text-slate-900">
                    {formatCurrencyPrice(activeStock.price, activeStock.currency)}
                    <span className="ml-2 text-xs font-normal text-slate-500">{activeStock.currency ?? "币别未知"}</span>
                  </span>
                  <span className="block">
                    日涨跌（较前收）：{formatCurrencyPrice(activeStock.change, activeStock.currency)} ({formatPercent(activeStock.changePercent)})
                    {" · "}区间涨跌：{formatCurrencyPrice(activeStock.rangeChange, activeStock.currency)} ({formatPercent(activeStock.rangeChangePercent)})
                  </span>
                </>
              )}
          </p>
          {activeStock.status === "stale" && (
            <p className="text-xs text-amber-700 mt-0.5">当前显示最后有效旧数据，不是本次取得的实时行情。</p>
          )}
          {coverageMessage && activeStock.status !== "unavailable" && activeStock.history.length > 1 && (
            <p className="text-xs text-amber-700 mt-0.5">{coverageMessage}</p>
          )}
        </div>
        <div className="flex items-center gap-3">
          {hasComparison && <button
            id="btn-toggle-compare"
            onClick={() => setCompareMode(!compareMode)}
            className={`flex items-center gap-1.5 py-1.5 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
              compareMode
                ? "bg-slate-900 border-slate-900 text-white shadow-sm"
                : "bg-white border-slate-200 text-slate-700 hover:border-slate-300"
            }`}
          >
            <Percent className="w-3.5 h-3.5" />
            <span>Compare {compareMode ? "ON" : "OFF"}</span>
          </button>}
          <div className="flex bg-slate-100 p-0.5 rounded-xl border border-slate-200/50">
            {RANGES.map((item) => (
              <button
                key={item.value}
                id={`btn-range-${item.value}`}
                onClick={() => onRangeChange(item.value)}
                className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                  selectedRange === item.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 w-full">
        {compareMode ? (
          hasComparison ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={comparison.rows} margin={{ top: 5, right: 5, left: -20, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis
                  dataKey="timestamp"
                  type="number"
                  scale="time"
                  domain={["dataMin", "dataMax"]}
                  tickFormatter={(timestamp: number) => formatChartTime(timestamp, range, timezone)}
                  stroke="#94a3b8"
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="#94a3b8"
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value) => `${value > 0 ? "+" : ""}${value}%`}
                />
                <Tooltip content={<CompareTooltip />} />
                <Legend iconType="circle" wrapperStyle={{ fontSize: "11px", paddingTop: "10px" }} />
                {comparison.symbols.map((symbol) => (
                  <Line
                    key={symbol}
                    type="monotone"
                    dataKey={symbol}
                    stroke={COMPARE_COLORS[symbol] ?? "#64748b"}
                    strokeWidth={2}
                    dot={false}
                    connectNulls={false}
                    activeDot={{ r: 4 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          ) : emptyState("没有具备足够真实历史数据的股票可供比较")
        ) : hasHistory ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={activeStock.history} margin={{ top: 5, right: 5, left: -15, bottom: 5 }}>
              <defs>
                <linearGradient id="colorPrice" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={lineColor} stopOpacity={0.15} />
                  <stop offset="95%" stopColor={lineColor} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis
                dataKey="timestamp"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                tickFormatter={(timestamp: number) => formatChartTime(timestamp, range, timezone)}
                stroke="#94a3b8"
                fontSize={10}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                stroke="#94a3b8"
                fontSize={10}
                tickLine={false}
                axisLine={false}
                domain={["auto", "auto"]}
                tickFormatter={(value) => formatCurrencyPrice(value, activeStock.currency, 0)}
              />
              <Tooltip content={<SingleTooltip />} />
              <Area
                type="monotone"
                dataKey="price"
                stroke={lineColor}
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#colorPrice)"
                dot={false}
                activeDot={{ r: 4 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : emptyState(emptyMessage)}
      </div>
      <div className="mt-2 border-t border-slate-100 pt-2 text-[10px] leading-4 text-slate-400">
        <p>来源：{activeStock.source ?? MISSING} · 报价时间：{formatIsoTime(activeStock.marketTime, activeStock.timezone)} · 更新时间：{formatIsoTime(activeStock.fetchedAt)}</p>
        <p>价格口径：{activeStock.priceAdjustment === "split_adjusted_not_dividend_adjusted" ? "拆股调整、未作股息调整；区间变化不是含股息再投资的总回报。" : "调整口径未知；不计算总回报。"}</p>
        {loadError && <p className="text-rose-700">{loadError} {onRetry && <button type="button" onClick={onRetry} className="ml-1 underline">重试</button>}</p>}
      </div>
    </div>
  );
};
