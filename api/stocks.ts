import type { VercelRequest, VercelResponse } from "@vercel/node";
import { fetchAllStocks, fetchStockFromYahoo, isValidSymbol, normalizeRange } from "../lib/stocksData.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const rawRange = Array.isArray(req.query?.range) ? req.query.range[0] : req.query?.range;
  const range = normalizeRange(typeof rawRange === "string" && rawRange ? rawRange : "1m");
  if (!range) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(400).json({ error: "Unsupported range. Use one of: 1d, 5d, 1m, 6m, 1y" });
  }
  const rawSymbol = Array.isArray(req.query?.symbol) ? req.query.symbol[0] : req.query?.symbol;
  if (typeof rawSymbol === "string" && rawSymbol.trim()) {
    const symbol = rawSymbol.trim().toUpperCase();
    if (!isValidSymbol(symbol)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(400).json({ error: "Invalid symbol" });
    }
    try {
      const quote = await fetchStockFromYahoo(symbol, range.canonical);
      res.setHeader("Cache-Control", quote.status === "ok" ? "s-maxage=15, stale-while-revalidate=30" : "no-store");
      return res.status(200).json(quote);
    } catch (error) {
      console.error("/api/stocks symbol failed:", error instanceof Error ? error.message : "unknown error");
      res.setHeader("Cache-Control", "no-store");
      return res.status(500).json({ error: "Failed to fetch stock data" });
    }
  }
  try {
    const results = await fetchAllStocks(range.canonical);
    const allOk = results.every((quote) => quote.status === "ok");
    res.setHeader("Cache-Control", allOk ? "s-maxage=15, stale-while-revalidate=30" : "no-store");
    return res.status(200).json(results);
  } catch (error) {
    console.error("/api/stocks failed:", error instanceof Error ? error.message : "unknown error");
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).json({ error: "Failed to fetch stock data" });
  }
}
