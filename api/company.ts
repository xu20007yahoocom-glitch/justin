import type { VercelRequest, VercelResponse } from "@vercel/node";
import { findCompanySecurity, companyDirectorySnapshot } from "../lib/companyDirectory.js";
import { normalizeRange } from "../lib/stocksData.js";
import { getCompanyHistory } from "../lib/companyHistory.js";
import { buildAnalysisContext } from "../lib/analysisData.js";

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed" } });
    return;
  }
  const rawSymbol = Array.isArray(req.query.symbol) ? req.query.symbol[0] : req.query.symbol;
  const rawExchange = Array.isArray(req.query.exchange) ? req.query.exchange[0] : req.query.exchange;
  const rawRange = Array.isArray(req.query.range) ? req.query.range[0] : req.query.range;
  if (typeof rawSymbol !== "string") {
    res.status(400).json({ error: { code: "INVALID_SYMBOL", message: "Symbol is required." } });
    return;
  }
  const lookup = findCompanySecurity(rawSymbol, typeof rawExchange === "string" ? rawExchange : null);
  if (lookup.error !== null) {
    res.setHeader("Cache-Control", "no-store");
    res.status(lookup.error === "ambiguous" ? 409 : 404).json({
      error: {
        code: lookup.error === "ambiguous" ? "AMBIGUOUS_SYMBOL" : "COMPANY_NOT_FOUND",
        message: lookup.error === "ambiguous"
          ? "This symbol is listed on multiple exchanges. Supply an exchange."
          : "Company or security was not found in the directory."
      }
    });
    return;
  }
  const range = normalizeRange(typeof rawRange === "string" ? rawRange : "1m");
  if (!range) {
    res.status(400).json({ error: { code: "INVALID_RANGE", message: "Unsupported range." } });
    return;
  }
  try {
    const history = await getCompanyHistory(rawSymbol, range.canonical, typeof rawExchange === "string" ? rawExchange : null);
    if ("status" in history) {
      res.setHeader("Cache-Control", "no-store");
      res.status(history.status).json({ error: { code: history.code, message: history.message } });
      return;
    }
    const quote = history.quote;
    const context = await buildAnalysisContext(quote, "zh-TW");
    res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=30");
    res.status(200).json({
      record: lookup.record,
      quote,
      metadata: companyDirectorySnapshot.metadata,
      details: {
        profile: context.companyBackgroundBase,
        financialMetrics: context.financialMetrics,
        revenueBusinesses: context.revenueBusinesses,
        unavailable: context.unavailable
      }
    });
  } catch (error) {
    console.error("/api/company failed:", error instanceof Error ? error.message : "unknown error");
    res.setHeader("Cache-Control", "no-store");
    res.status(500).json({ error: { code: "COMPANY_DETAIL_UNAVAILABLE", message: "Company detail could not be prepared." } });
  }
}
