#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer, VERSION } from "./server.js";

async function main() {
  if (process.argv.includes("--version") || process.argv.includes("-v")) {
    process.stdout.write(VERSION + "\n");
    return;
  }
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    process.stdout.write(
      "signalforge-mcp: MCP server (stdio) for Signal Forge RapidAPI tools.\n" +
        "Set RAPIDAPI_KEY to your RapidAPI key. See https://github.com/signalforge-hq1/signalforge-mcp\n",
    );
    return;
  }
  if (!process.env.RAPIDAPI_KEY?.trim()) {
    // stderr only: stdout is reserved for MCP protocol messages.
    process.stderr.write("signalforge-mcp: RAPIDAPI_KEY is not set. Tools will return instructions for adding it.\n");
  }
  const server = createServer();
  await server.connect(new StdioServerTransport());
}

main().catch((err) => {
  process.stderr.write(`signalforge-mcp failed to start: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
