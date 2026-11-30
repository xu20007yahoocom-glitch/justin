import type { VercelRequest, VercelResponse } from "@vercel/node";
import { fetchAllStocks } from "../lib/stocksData.js";
import { sendWhatsAppMessage, getLiveDashboardFooter } from "../lib/notifications.js";
import { formatQuoteLine } from "../lib/quoteMessage.js";

/**
 * Scheduled stock scrape + Telegram broadcast, triggered by Vercel Cron
 * (see vercel.json). NOTE: Vercel Hobby plan cron jobs can only run once
 * per day (not every 15 minutes) — see vercel.json comment for details.
 * Upgrade to Vercel Pro to run this on a tighter schedule (e.g. every 15
 * minutes) if real-time alerts are required.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return res.status(503).json({ error: { code: "CRON_AUTH_NOT_CONFIGURED", message: "Cron authorization is not configured" } });
  }
  const authHeader = req.headers?.authorization;
  if (authHeader !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Unauthorized" } });
  }

  console.log("Vercel Cron triggered: scraping stocks and broadcasting via Telegram...");

  try {
    const quotes = await fetchAllStocks("1d");

    let messageBody = `📈 *Stock Tracker Scheduled Alert* 📈\n`;
    messageBody += `Sent: ${new Date().toISOString()}\n\n`;

    quotes.forEach((quote) => {
      messageBody += `${formatQuoteLine(quote)}\n`;
      if (quote.price !== null) {
        if (quote.low !== null && quote.high !== null) {
          messageBody += `Range: $${quote.low.toFixed(1)} - $${quote.high.toFixed(1)}\n`;
        }
        messageBody += `Quote time: ${quote.marketTime ?? "—"}\n`;
      }
      messageBody += "\n";
    });

    messageBody += getLiveDashboardFooter();

    const result = await sendWhatsAppMessage(messageBody);
    return res.status(200).json({ success: true, timestamp: new Date().toISOString(), notification: result });
  } catch (error) {
    console.error("Scheduled scrape failed:", error instanceof Error ? error.message : "unknown error");
    return res.status(500).json({ success: false, error: "Scheduled scrape failed" });
  }
}
