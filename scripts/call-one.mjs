import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const env = Object.fromEntries(Object.entries(process.env).filter(([,v]) => typeof v === "string"));
const t = new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], env, stderr: "pipe" });
const c = new Client({ name: "e2e", version: "0" });
await c.connect(t);
const r = await c.callTool({ name: process.argv[2], arguments: JSON.parse(process.argv[3]) }, undefined, { timeout: 180000 });
console.log(JSON.stringify({ isError: !!r.isError, structured: !!r.structuredContent, data: r.structuredContent?.data ?? r.content?.[0]?.text }, null, 1).slice(0, 3500));
await c.close();
