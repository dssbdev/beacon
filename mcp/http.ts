import { createHash, timingSafeEqual } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { loadEnvFile } from "../src/lib/env-file";

// Beacon MCP over Streamable HTTP: the same tools as mcp/server.ts (stdio), for a client that
// cannot start Beacon as a local process, such as one on another machine.
//
// Stateless: every POST /mcp gets a fresh McpServer (mcp/tools.ts) and a fresh transport, both
// closed when the response ends. There are no session ids, so restarting this process never
// strands a client on a dead session. Responses are plain JSON, not SSE: no tool streams or sends
// notifications, and JSON passes through any proxy.
//
// Exposure: the server binds a loopback address only (BEACON_MCP_HOST, default 127.0.0.1; 0.0.0.0
// and :: are refused). To reach it from another machine, put a TLS-terminating reverse proxy or a
// private-network tunnel in front of it. Every request needs `Authorization: Bearer
// <BEACON_MCP_TOKEN>` (compared in constant time), and its Host header must name an allowed host:
// the DNS-rebinding check, which compares host names without ports. The loopback names are always
// allowed; the public name of the proxy or tunnel is added through BEACON_MCP_ALLOWED_HOSTS.
//
// Configuration comes from the environment. A .env in the working directory is read first, and a
// variable already set wins over it. The file is read here because the BEACON_MCP_* checks below
// run before the tools are imported; src/db/index.ts reads it again on import, which changes
// nothing, since the loader never overwrites a variable that is set.

loadEnvFile(".env");

const MCP_PATH = "/mcp";
const MIN_TOKEN_LENGTH = 32;

function fail(message: string): never {
  console.error(`beacon mcp http: ${message}`);
  process.exit(1);
}

const host = (process.env.BEACON_MCP_HOST ?? "127.0.0.1").trim();
if (host === "" || host === "0.0.0.0" || host === "::") fail(`BEACON_MCP_HOST=${host || "(empty)"} is not allowed: bind a loopback address and put a reverse proxy or a tunnel in front of it`);

const port = Number.parseInt(process.env.BEACON_MCP_PORT ?? "3002", 10);
if (!Number.isInteger(port) || port <= 0 || port > 65535) fail(`BEACON_MCP_PORT=${process.env.BEACON_MCP_PORT} is not a port`);

const token = (process.env.BEACON_MCP_TOKEN ?? "").trim();
if (token.length < MIN_TOKEN_LENGTH) {
  fail(`BEACON_MCP_TOKEN must be set (at least ${MIN_TOKEN_LENGTH} characters). Make one with: node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`);
}

/** The host name of a Host header, an Origin or a bind address, without its port ("[::1]" keeps its brackets); null when it is not one. */
function hostnameOf(value: string): string | null {
  try {
    return new URL(value.includes("://") ? value : `http://${value}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

// A proxy that forwards the original Host header needs its public name in
// BEACON_MCP_ALLOWED_HOSTS; one that rewrites Host to the loopback address matches the names below.
const allowedHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const bindName = hostnameOf(host);
if (bindName) allowedHosts.add(bindName);
for (const entry of (process.env.BEACON_MCP_ALLOWED_HOSTS ?? "").split(",")) {
  if (!entry.trim()) continue;
  const name = hostnameOf(entry.trim());
  if (!name) fail(`BEACON_MCP_ALLOWED_HOSTS has an entry that is not a host name: ${entry.trim()}`);
  allowedHosts.add(name);
}

// Both sides hashed to the same length first, so the comparison time says nothing about the token.
const digest = (value: string) => createHash("sha256").update(value).digest();
const tokenDigest = digest(token);

function bearerOk(req: IncomingMessage): boolean {
  const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "");
  const given = match?.[1]?.trim() ?? "";
  return given.length > 0 && timingSafeEqual(digest(given), tokenDigest);
}

function reject(res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}) {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }));
}

async function main() {
  // Imported after the .env is read: src/db/index.ts reads the database variables when it loads.
  const { createServer } = await import("./tools");

  async function handleMcp(req: IncomingMessage, res: ServerResponse) {
    const server = createServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  }

  const httpServer = createHttpServer((req, res) => {
    // DNS rebinding: the Host (and the Origin, when a browser sends one) must name an allowed host.
    const hostName = req.headers.host ? hostnameOf(req.headers.host) : null;
    if (!hostName || !allowedHosts.has(hostName)) return reject(res, 403, `Invalid Host: ${req.headers.host ?? "(none)"}`);
    const origin = req.headers.origin;
    if (origin && origin !== "null") {
      const originName = hostnameOf(origin);
      if (!originName || !allowedHosts.has(originName)) return reject(res, 403, `Invalid Origin: ${origin}`);
    }

    const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    if (pathname !== MCP_PATH) return reject(res, 404, "Not found");

    if (!bearerOk(req)) {
      console.error(`beacon mcp http: 401 ${req.method} ${pathname} (missing or wrong bearer token)`);
      return reject(res, 401, "Unauthorized", { "www-authenticate": "Bearer" });
    }

    // Stateless: no standalone SSE stream (GET) and no session to end (DELETE).
    if (req.method !== "POST") return reject(res, 405, "Method not allowed", { allow: "POST" });

    handleMcp(req, res).catch((err: unknown) => {
      console.error("beacon mcp http: request failed:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null }));
      }
    });
  });

  httpServer.on("error", (err) => fail(`cannot listen on ${host}:${port}: ${err.message}`));
  httpServer.listen(port, host, () => {
    console.error(`beacon mcp server running (streamable http, stateless) on http://${host}:${port}${MCP_PATH}`);
    console.error(`allowed hosts: ${[...allowedHosts].join(", ")}`);
  });

  const stop = (signal: string) => {
    console.error(`${signal}: stopping beacon mcp http`);
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)));
