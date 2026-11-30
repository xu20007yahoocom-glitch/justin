import type { VercelRequest, VercelResponse } from "@vercel/node";
import companyHandler from "../company.js";

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ error: { code: "METHOD_NOT_ALLOWED", message: "Method not allowed" } });
    return;
  }
  const querySymbol = req.query.symbol;
  const symbol = Array.isArray(querySymbol) ? querySymbol[0] : querySymbol;
  if (typeof symbol === "string") {
    req.query.symbol = symbol;
    await companyHandler(req, res);
    return;
  }
  res.status(400).json({ error: { code: "INVALID_SYMBOL", message: "Symbol is required." } });
}
