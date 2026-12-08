import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// Smoke test: starts the stdio server, lists its tools and calls brief_get.
// The server is given this process's whole environment, so the database variables set for
// `npm run mcp:test` choose the database it runs against, as they do for `npm run mcp`. Left to
// itself, the SDK passes a spawned server only a few variables (PATH, HOME, ...).
async function main() {
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
  const transport = new StdioClientTransport({ command: "npx", args: ["-y", "tsx", "mcp/server.ts"], env });
  const client = new Client({ name: "beacon-test", version: "0.1.0" });
  await client.connect(transport);

  const { tools } = await client.listTools();
  console.log(`tools (${tools.length}):`, tools.map((tool) => tool.name).join(", "));

  const brief = await client.callTool({ name: "brief_get", arguments: {} });
  const text = (brief.content as Array<{ type: string; text?: string }>)[0]?.text ?? "";
  console.log("brief_get →", text.slice(0, 400) + (text.length > 400 ? " …" : ""));
  // A tool that throws comes back as a result with isError, not as a rejected call.
  if (brief.isError) throw new Error(`brief_get returned an error: ${text}`);

  await client.close();
  console.log("MCP smoke test: OK");
}

main().catch((err) => {
  console.error("MCP smoke test FAILED:", err);
  process.exit(1);
});
