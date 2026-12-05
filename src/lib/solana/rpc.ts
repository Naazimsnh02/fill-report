import "server-only";
import { heliusRpcUrl } from "@/lib/server/env";
import { fetchWithRetry, UpstreamError } from "@/lib/server/http";
import { createLimiter } from "@/lib/server/limiter";

/** Helius free tier is ~10 req/s; stay under it per instance. */
const limit = createLimiter(6, 110);

interface JsonRpcResponse<T> {
  jsonrpc: "2.0";
  id: number | string;
  result?: T;
  error?: { code: number; message: string };
}

export class RpcError extends Error {
  constructor(
    public readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = "RpcError";
  }
}

/** Server-side JSON-RPC call through Helius. The URL (which embeds the key) never leaves this module. */
export async function rpcCall<T>(method: string, params: unknown[]): Promise<T> {
  return limit(async () => {
    const res = await fetchWithRetry(
      heliusRpcUrl(),
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      },
      { upstream: "Solana RPC" },
    );
    if (!res.ok) throw new UpstreamError("Solana RPC", res.status, `Solana RPC returned ${res.status}`);
    const body = (await res.json()) as JsonRpcResponse<T>;
    if (body.error) throw new RpcError(body.error.code, body.error.message);
    return body.result as T;
  });
}
