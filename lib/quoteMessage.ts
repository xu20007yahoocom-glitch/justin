import type { StockQuote } from "../src/types.js";

export function formatQuoteLine(quote: StockQuote): string {
  if (quote.status === "unavailable" || quote.price === null) {
    return `*${quote.symbol}*: —（資料不可用：${quote.unavailableReason ?? "未知原因"}）`;
  }
  const stale = quote.status === "stale" ? `（舊資料，最後成功同步 ${quote.lastSuccessAt ?? "—"}）` : "";
  if (quote.changePercent === null) {
    return `*${quote.symbol}*: $${quote.price.toFixed(2)} (漲跌 —) ${stale}`.trimEnd();
  }
  const arrow = quote.changePercent > 0 ? "🔺" : quote.changePercent < 0 ? "🔻" : "▫️";
  const sign = quote.changePercent > 0 ? "+" : "";
  return `*${quote.symbol}*: $${quote.price.toFixed(2)} (${arrow} ${sign}${quote.changePercent.toFixed(2)}% vs 前收) ${stale}`.trimEnd();
}
