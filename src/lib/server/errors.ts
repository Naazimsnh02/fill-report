import "server-only";
import { NextResponse } from "next/server";
import { ConfigError } from "./env";
import { UpstreamError } from "./http";

/** Map internal errors to safe JSON. Never echoes URLs, keys or stack traces. */
export function errorResponse(err: unknown): NextResponse {
  if (err instanceof ConfigError) {
    return NextResponse.json({ error: "Server is not configured: an API key is missing.", code: "config" }, { status: 500 });
  }
  if (err instanceof UpstreamError) {
    const status = err.status === 429 ? 503 : err.status >= 400 && err.status < 500 ? 422 : 502;
    return NextResponse.json({ error: err.message, code: "upstream", upstream: err.upstream, retryable: err.retryable || status !== 422 }, { status });
  }
  console.error("[fill-report] unexpected error:", err instanceof Error ? err.name + ": " + err.message : "unknown");
  return NextResponse.json({ error: "Something went wrong while building the report.", code: "internal", retryable: true }, { status: 500 });
}

export const tooMany = () =>
  NextResponse.json({ error: "Too many requests from your connection. Wait a minute and try again.", code: "rate_limited", retryable: true }, { status: 429 });
