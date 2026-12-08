import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./tools";

// Beacon MCP server over stdio: the entry point for an MCP client that starts Beacon as a local
// process (`tsx mcp/server.ts`). The tools live in mcp/tools.ts, shared with the Streamable HTTP
// entry point mcp/http.ts. The server uses the same database as the web app (src/db/index.ts says
// how the connection is configured) from a process of its own, so it works with the app closed.
// When the client closes stdin, the process exits by itself once the requests in flight are
// answered: the pool's idle connections do not keep it alive.

const server = createServer();
const transport = new StdioServerTransport();
server.connect(transport).then(() => {
  console.error("beacon mcp server running (stdio)");
});
