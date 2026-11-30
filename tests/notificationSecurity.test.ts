import { test } from "node:test";
import assert from "node:assert/strict";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import telegramStatus from "../api/telegram/status.js";
import telegramSettings from "../api/telegram/settings.js";
import telegramTest from "../api/telegram/test.js";
import telegramLogs from "../api/telegram/logs.js";
import legacyStatus from "../api/whatsapp/status.js";
import legacySettings from "../api/whatsapp/settings.js";
import legacyTest from "../api/whatsapp/test.js";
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

test("notification management endpoints fail closed without exposing config or reporting success", () => {
  const disabled = [
    [telegramStatus, "GET", "/api/telegram/status"],
    [telegramSettings, "POST", "/api/telegram/settings"],
    [telegramTest, "POST", "/api/telegram/test"],
    [telegramLogs, "GET", "/api/telegram/logs"]
  ] as const;
  for (const [handler, method, route] of disabled) {
    const result = responseRecorder();
    handler(request(method, route, { telegramBotToken: "submitted-secret" }), result.response);
    assert.equal(result.status(), 503);
    const body = result.payload();
    assert.ok(typeof body === "object" && body !== null && "error" in body);
    const error = body.error;
    assert.ok(typeof error === "object" && error !== null && "code" in error && "message" in error);
    assert.equal(error.code, "AUTHENTICATION_UNAVAILABLE");
    assert.equal(typeof error.message, "string");
    assert.equal(result.headers.get("cache-control"), "private, no-store, max-age=0");
    assert.doesNotMatch(JSON.stringify(body), /submitted-secret|telegramBotToken|telegramChatId|success/);
  }
});

test("legacy WhatsApp routes are deprecated and do not return notification data", () => {
  for (const handler of [legacyStatus, legacySettings, legacyTest]) {
    const result = responseRecorder();
    handler(request("POST", "/api/whatsapp/legacy", { telegramBotToken: "submitted-secret" }), result.response);
    assert.equal(result.status(), 410);
    assert.equal(result.headers.get("cache-control"), "private, no-store, max-age=0");
    assert.doesNotMatch(JSON.stringify(result.payload()), /submitted-secret|telegramBotToken|telegramChatId|success/);
  }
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
