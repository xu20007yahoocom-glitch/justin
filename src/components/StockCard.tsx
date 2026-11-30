import React from "react";
import { ArrowUpRight, ArrowDownRight, Minus, RefreshCw, AlertTriangle } from "lucide-react";
import { ResponsiveContainer, LineChart, Line, YAxis } from "recharts";
import { StockQuote } from "../types";
import {
  MISSING,
  direction,
  formatIsoTime,
  formatPercent,
  formatPrice,
  formatRangeText,
  formatSigned,
  formatVolume,
  statusLabel
} from "../quoteUtils";

interface StockCardProps {
  stock: StockQuote;
  isSelected: boolean;
  onSelect: () => void;
  onAnalyze: () => void;
  isAnalyzing: boolean;
}

const TONE = {
  up: { badge: "bg-emerald-50 text-emerald-700", text: "text-emerald-600", stroke: "#10b981" },
  down: { badge: "bg-rose-50 text-rose-700", text: "text-rose-600", stroke: "#f43f5e" },
  flat: { badge: "bg-slate-100 text-slate-600", text: "text-slate-500", stroke: "#64748b" },
  unknown: { badge: "bg-slate-100 text-slate-400", text: "text-slate-400", stroke: "#94a3b8" }
} as const;

export const StockCard: React.FC<StockCardProps> = ({
  stock,
  isSelected,
  onSelect,
  onAnalyze,
  isAnalyzing
}) => {
  const dir = direction(stock.change);
  const tone = TONE[dir];
  const unavailable = stock.status === "unavailable";
  const stale = stock.status === "stale";

  return (
    <div
      id={`stock-card-${stock.symbol}`}
      className={`relative flex flex-col p-5 rounded-2xl border transition-all duration-300 cursor-pointer ${
        isSelected
          ? "bg-slate-50 border-slate-900 shadow-md ring-1 ring-slate-950/5"
          : "bg-white border-slate-200 hover:border-slate-400 hover:shadow-sm"
      }`}
      onClick={onSelect}
    >
      {/* Header Info */}
      <div className="flex items-start justify-between">
        <div>
          <span className="inline-block px-2 py-0.5 text-xs font-bold font-mono tracking-wider bg-slate-100 text-slate-800 rounded-md">
            {stock.symbol}
          </span>
          <h3 className="mt-1.5 text-sm font-semibold text-slate-500 truncate max-w-[150px]">
            {stock.companyName}
          </h3>
        </div>
        <div className={`flex items-center gap-0.5 px-2 py-1 rounded-full text-xs font-semibold ${tone.badge}`}>
          {dir === "up" ? <ArrowUpRight className="w-3 h-3" /> : dir === "down" ? <ArrowDownRight className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
          <span>{formatPercent(stock.changePercent)}</span>
        </div>
      </div>

      {(stale || unavailable) && (
        <div className={`mt-3 flex items-start gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] leading-snug ${
          unavailable ? "border-slate-200 bg-slate-50 text-slate-600" : "border-amber-200 bg-amber-50 text-amber-800"
        }`}>
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>
            <span className="font-semibold">{statusLabel(stock.status)}</span>
            {stock.unavailableReason ? `：${stock.unavailableReason}` : ""}
            {stale ? `。最后成功同步：${formatIsoTime(stock.lastSuccessAt, stock.timezone)}` : ""}
          </span>
        </div>
      )}

      {/* Pricing and Sparkline Row */}
      <div className="flex items-end justify-between mt-4">
        <div>
          <div className="text-3xl font-bold font-sans tracking-tight text-slate-900">
            {formatPrice(stock.price)}
          </div>
          <div className={`text-xs font-medium mt-1 ${tone.text}`}>
            {formatSigned(stock.change)} (较前一交易日收盘)
          </div>
        </div>

        <div className="w-24 h-12 overflow-hidden opacity-85">
          {stock.history.length > 1 ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={stock.history}>
                <YAxis domain={["dataMin", "dataMax"]} hide />
                <Line type="monotone" dataKey="price" stroke={tone.stroke} strokeWidth={1.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-[10px] text-slate-300">{MISSING}</div>
          )}
        </div>
      </div>

      {/* Details Row */}
      <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-slate-100 text-[11px] font-mono text-slate-400">
        <div>
          <div className="text-slate-400">Open</div>
          <div className="font-semibold text-slate-700">{formatPrice(stock.open)}</div>
        </div>
        <div>
          <div className="text-slate-400">Range</div>
          <div className="font-semibold text-slate-700 truncate">{formatRangeText(stock.low, stock.high)}</div>
        </div>
        <div>
          <div className="text-slate-400">Volume</div>
          <div className="font-semibold text-slate-700">{formatVolume(stock.volume)}</div>
        </div>
      </div>

      <div className="mt-3 space-y-0.5 text-[10px] text-slate-400">
        <div>来源：{stock.source ?? MISSING}</div>
        <div>报价时间：{formatIsoTime(stock.marketTime, stock.timezone)}</div>
        <div>系统抓取：{formatIsoTime(stock.fetchedAt)}</div>
        <div>最后成功同步：{formatIsoTime(stock.lastSuccessAt)}</div>
      </div>

      <div className="mt-4 flex items-center justify-end" onClick={(e) => e.stopPropagation()}>
        <button
          id={`btn-analyze-${stock.symbol}`}
          onClick={onAnalyze}
          disabled={isAnalyzing || stock.status !== "ok"}
          title={stock.status !== "ok" ? "仅当前有效行情可发起分析" : undefined}
          className="flex items-center gap-1 py-1 px-2.5 rounded-lg bg-slate-900 text-[11px] font-medium text-white hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${isAnalyzing ? "animate-spin" : ""}`} />
          <span>AI Analysis</span>
        </button>
      </div>
    </div>
  );
};
