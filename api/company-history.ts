import type { VercelRequest, VercelResponse } from "@vercel/node";
import {
  allowCompanyHistoryRequest,
  getCompanyHistory
} from "../lib/companyHistory.js";

function clientKey(req: VercelRequest): string {
  const forwarded = req.headers["x-forwarded-for"];
  const address = Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(",")[0]?.trim();
  return address || req.socket.remoteAddress || "unknown";
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed" } });
    return;
  }
  if (!allowCompanyHistoryRequest(clientKey(req))) {
    res.setHeader("Retry-After", "60");
    res.setHeader("Cache-Control", "no-store");
    res.status(429).json({ error: { code: "RATE_LIMITED", message: "History request limit reached. Try again shortly." } });
    return;
  }

  const symbol = req.query.symbol;
  const range = req.query.range;
  const exchange = req.query.exchange;
  if (typeof symbol !== "string" || (range !== undefined && typeof range !== "string") ||
    (exchange !== undefined && typeof exchange !== "string")) {
    res.setHeader("Cache-Control", "no-store");
    res.status(400).json({ error: { code: "INVALID_QUERY", message: "Supply one symbol, range, and optional exchange." } });
    return;
  }
  try {
    const result = await getCompanyHistory(
      symbol,
      typeof range === "string" ? range : "1m",
      typeof exchange === "string" ? exchange : null
    );
    if ("status" in result) {
      res.setHeader("Cache-Control", "no-store");
      res.status(result.status).json({ error: { code: result.code, message: result.message } });
      return;
    }
    res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=30");
    res.status(200).json({ quote: result.quote, directoryUpdatedAt: result.directoryUpdatedAt });
  } catch (error) {
    console.error("/api/company-history failed:", error instanceof Error ? error.message : "unknown error");
    res.setHeader("Cache-Control", "no-store");
    res.status(500).json({ error: { code: "HISTORY_UNAVAILABLE", message: "Historical prices could not be loaded." } });
  }
}
