import type { VercelRequest, VercelResponse } from "@vercel/node";
import {
  enforceRateLimit,
  sendSecurityError,
  validateRequestMethod,
  validateRequestSize
} from "../../lib/telegramApiSecurity.js";

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (!validateRequestMethod(req, res, "POST")) return res;
  if (!enforceRateLimit(req, res, "/api/telegram/settings")) return res;
  if (!validateRequestSize(req, res)) return res;
  return sendSecurityError(res, 503, "AUTHENTICATION_UNAVAILABLE", "安全登入系统尚未完成，通知功能暂时停用。");
}
