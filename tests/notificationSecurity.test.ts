import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import disabledApiHandler from "../api/[...path].js";
import cron from "../api/cron.js";

function responseRecorder() {
  const headers = new Map<string, string>();
  let statusCode = 0;
  let payload: unknown;
  const response = {
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(value: unknown) {
      payload = value;
      return this;
    }
  };
  return { response: response as unknown as VercelResponse, headers, status: () => statusCode, payload: () => payload };
}

let requestCount = 0;

function request(method: string, route: string, body?: unknown, authorization?: string): VercelRequest {
  requestCount += 1;
  return {
    method,
    url: route,
    headers: {
      "x-forwarded-for": `192.0.2.${(requestCount % 250) + 1}`,
      ...(authorization ? { authorization } : {})
    },
    body,
    socket: { remoteAddress: "192.0.2.1" }
  } as unknown as VercelRequest;
}

test("merged Telegram endpoints preserve methods and fail closed without exposing config", () => {
  const disabled = [
    ["GET", "/api/telegram/status", "安全登入系统尚未完成，通知功能暂时停用。"],
    ["POST", "/api/telegram/settings", "安全登入系统尚未完成，通知功能暂时停用。"],
    ["POST", "/api/telegram/test", "安全登入系统尚未完成，测试通知功能暂时停用。"],
    ["GET", "/api/telegram/logs", "安全登入与用户隔离尚未完成，通知记录暂时不可用。"]
  ] as const;
  for (const [method, route, message] of disabled) {
    const result = responseRecorder();
    disabledApiHandler(
      request(method, route, method === "POST" ? { telegramBotToken: "submitted-secret" } : undefined),
      result.response
    );
    assert.equal(result.status(), 503);
    const body = result.payload();
    assert.ok(typeof body === "object" && body !== null && "error" in body);
    const error = body.error;
    assert.ok(typeof error === "object" && error !== null && "code" in error && "message" in error);
    assert.equal(error.code, "AUTHENTICATION_UNAVAILABLE");
    assert.equal(error.message, message);
    assert.equal(result.headers.get("cache-control"), "private, no-store, max-age=0");
    assert.doesNotMatch(JSON.stringify(body), /submitted-secret|telegramBotToken|telegramChatId|success/);
  }
});

test("WhatsApp legacy URLs remain disabled without reading or changing notification data", () => {
  const disabled = [
    ["GET", "/api/whatsapp/status?view=1", "/api/telegram/status"],
    ["POST", "/api/whatsapp/settings", "/api/telegram/settings"],
    ["POST", "/api/whatsapp/test", "/api/telegram/test"],
    ["DELETE", "/api/whatsapp/test", "/api/telegram/test"]
  ] as const;
  for (const [method, route, replacement] of disabled) {
    const result = responseRecorder();
    disabledApiHandler(request(method, route, { telegramBotToken: "submitted-secret" }), result.response);
    assert.equal(result.status(), 410);
    assert.equal(result.headers.get("cache-control"), "private, no-store, max-age=0");
    const body = result.payload();
    assert.ok(typeof body === "object" && body !== null && "error" in body);
    assert.ok(typeof body.error === "object" && body.error !== null && "code" in body.error && "message" in body.error);
    const error = body.error;
    assert.equal(error.code, "DEPRECATED");
    const message = error.message;
    if (typeof message !== "string") assert.fail("Expected a deprecation message");
    assert.match(message, new RegExp(replacement.replaceAll("/", "\\/")));
    assert.doesNotMatch(JSON.stringify(body), /submitted-secret|telegramBotToken|telegramChatId|success/);
  }
});

test("unknown API paths return JSON 404 and preserve compatibility rewrites", () => {
  const result = responseRecorder();
  disabledApiHandler(request("GET", "/api/not-a-route"), result.response);
  assert.equal(result.status(), 404);
  assert.deepEqual(result.payload(), {
    error: { code: "NOT_FOUND", message: "API route not found." }
  });

  const config = JSON.parse(readFileSync(path.join(process.cwd(), "vercel.json"), "utf8")) as {
    rewrites: Array<{ source: string; destination: string }>;
  };
  assert.ok(config.rewrites.some((rewrite) =>
    rewrite.source === "/api/stocks/analyze" && rewrite.destination === "/api/analyze"
  ));
  assert.ok(config.rewrites.some((rewrite) => rewrite.source === "/((?!api/).*)"));
});

test("merged Telegram endpoint preserves method validation", () => {
  const result = responseRecorder();
  disabledApiHandler(request("POST", "/api/telegram/status"), result.response);
  assert.equal(result.status(), 405);
  assert.equal(result.headers.get("allow"), "GET");
  assert.equal(result.headers.get("cache-control"), "private, no-store, max-age=0");
  assert.deepEqual(result.payload(), {
    error: { code: "METHOD_NOT_ALLOWED", message: "不支援此請求方式。" }
  });
});

test("cron rejects missing and invalid credentials before making any provider request", async () => {
  const previousSecret = process.env.CRON_SECRET;
  let fetchCalls = 0;
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error("network is disabled in this test");
  }) as typeof fetch;
  try {
    delete process.env.CRON_SECRET;
    const missing = responseRecorder();
    await cron(request("GET", "/api/cron"), missing.response);
    assert.equal(missing.status(), 503);
    assert.doesNotMatch(JSON.stringify(missing.payload()), /secret|submitted/i);

    process.env.CRON_SECRET = "test-only-secret";
    const invalid = responseRecorder();
    await cron(request("GET", "/api/cron", undefined, "Bearer wrong"), invalid.response);
    assert.equal(invalid.status(), 401);
    assert.doesNotMatch(JSON.stringify(invalid.payload()), /test-only-secret|wrong/);
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
  }
});
