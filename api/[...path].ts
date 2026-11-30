import type { VercelRequest, VercelResponse } from "@vercel/node";
import {
  enforceRateLimit,
  sendDeprecatedTelegramResponse,
  sendSecurityError,
  setNoStoreHeaders,
  validateRequestMethod,
  validateRequestSize
} from "../lib/telegramApiSecurity.js";

interface DisabledTelegramEndpoint {
  method: "GET" | "POST";
  message: string;
  validateBody?: boolean;
}

const TELEGRAM_ENDPOINTS: Record<string, DisabledTelegramEndpoint> = {
  "/api/telegram/logs": {
    method: "GET",
    message: "安全登入与用户隔离尚未完成，通知记录暂时不可用。"
  },
  "/api/telegram/settings": {
    method: "POST",
    message: "安全登入系统尚未完成，通知功能暂时停用。",
    validateBody: true
  },
  "/api/telegram/status": {
    method: "GET",
    message: "安全登入系统尚未完成，通知功能暂时停用。"
  },
  "/api/telegram/test": {
    method: "POST",
    message: "安全登入系统尚未完成，测试通知功能暂时停用。",
    validateBody: true
  }
};

const WHATSAPP_REPLACEMENTS: Record<string, string> = {
  "/api/whatsapp/settings": "/api/telegram/settings",
  "/api/whatsapp/status": "/api/telegram/status",
  "/api/whatsapp/test": "/api/telegram/test"
};

function requestPath(req: VercelRequest): string {
  const pathname = new URL(req.url ?? "/", "http://vercel.local").pathname;
  return pathname.replace(/\/+$/, "") || "/";
}

export default function handler(req: VercelRequest, res: VercelResponse) {
  const pathname = requestPath(req);
  const telegramEndpoint = TELEGRAM_ENDPOINTS[pathname];
  if (telegramEndpoint) {
    if (!validateRequestMethod(req, res, telegramEndpoint.method)) return res;
    if (!enforceRateLimit(req, res, pathname)) return res;
    if (telegramEndpoint.validateBody && !validateRequestSize(req, res)) return res;
    return sendSecurityError(res, 503, "AUTHENTICATION_UNAVAILABLE", telegramEndpoint.message);
  }

  const whatsappReplacement = WHATSAPP_REPLACEMENTS[pathname];
  if (whatsappReplacement) {
    return sendDeprecatedTelegramResponse(res, whatsappReplacement);
  }

  setNoStoreHeaders(res);
  return res.status(404).json({
    error: { code: "NOT_FOUND", message: "API route not found." }
  });
}
