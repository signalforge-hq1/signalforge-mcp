// End-to-end MCP protocol test over stdio using the official SDK client.
// Usage: node scripts/e2e-stdio.mjs [--expect-errors missing_key|rapidapi_401]
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2] ?? "real";

const env = {};
for (const [k, v] of Object.entries(process.env)) if (typeof v === "string") env[k] = v;
if (mode === "missing_key") delete env.RAPIDAPI_KEY;

const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(root, "dist/index.js")], env, stderr: "pipe" });
let stderr = "";
transport.stderr?.on("data", (d) => { stderr += d.toString(); });
const client = new Client({ name: "signalforge-e2e", version: "0.0.0" });
await client.connect(transport);
const info = client.getServerVersion();
console.log("server:", JSON.stringify(info));
const { tools } = await client.listTools();
console.log("tools:", tools.map((t) => `${t.name} (outputSchema: ${t.outputSchema ? "yes" : "no"})`).join(", "));

const calls = [
  ["extract_website_contacts", { url: "https://example.com", maxPages: 2 }],
  ["check_signup_email_risk", { email: "jane.doe+test@gmial.com" }],
  ["audit_domain_security", { domain: "example.com" }],
];

const summary = [];
for (const [name, args] of calls) {
  const t0 = Date.now();
  const res = await client.callTool({ name, arguments: args }, undefined, { timeout: 180000 });
  const ms = Date.now() - t0;
  const text = res.content?.[0]?.text ?? "";
  const key = process.env.RAPIDAPI_KEY;
  const leaked = key && key.length > 5 && (JSON.stringify(res).includes(key) || stderr.includes(key));
  let line = { tool: name, isError: Boolean(res.isError), ms, keyLeaked: Boolean(leaked) };
  if (res.isError) {
    line.error = text.slice(0, 400);
  } else {
    const d = res.structuredContent?.data ?? {};
    line.structured = Boolean(res.structuredContent);
    if (name === "extract_website_contacts") Object.assign(line, { status: d.status, hasContacts: d.hasContacts, emails: d.emails, phones: d.phones, pages: d.pagesCrawled?.length });
    if (name === "check_signup_email_risk") Object.assign(line, { status: d.status, risk_score: d.risk_score, risk_level: d.risk_level, action: d.recommended_action, typo: d.typo_suggestion, reasons: d.reasons?.map((r) => r.code) });
    if (name === "audit_domain_security") Object.assign(line, { status: d.status, security_score: d.security_score, grade: d.grade, spf: d.dns?.spf?.policy, dmarc: d.dns?.dmarc?.policy, ssl_days: d.ssl?.days_until_expiry });
    line.requestId = res.structuredContent?.meta?.requestId;
  }
  summary.push(line);
  console.log(JSON.stringify(line));
}
console.log("server stderr:", stderr.trim() || "(none)");
await client.close();
