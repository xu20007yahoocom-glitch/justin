import { test } from "node:test";
import assert from "node:assert/strict";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import handler from "../api/analyze.js";
import { clearQuoteCache } from "../lib/stocksData.js";

test("unavailable quote blocks AI analysis with a clear response before analysis data requests", async () => {
  const previousFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return new Response("{}", { status: 503 });
  }) as typeof fetch;
  clearQuoteCache();

  let statusCode = 0;
  let payload: unknown;
  const response = {
    setHeader() {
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
  const request = {
    method: "POST",
    body: { symbol: "UGI" },
    headers: {},
    socket: { remoteAddress: "192.0.2.10" }
  };

  try {
    await handler(request as VercelRequest, response as unknown as VercelResponse);
    assert.equal(statusCode, 503);
    assert.equal(fetchCalls, 3);
    assert.deepEqual(payload, {
      error: {
        code: "QUOTE_UNAVAILABLE",
        message: "行情來源暫時無法使用（HTTP 503）",
        symbol: "UGI"
      }
    });
  } finally {
    globalThis.fetch = previousFetch;
    clearQuoteCache();
  }
});
