import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SignalForgeClient, type ClientOptions } from "./client.js";
import { registerTools } from "./tools.js";

export const SERVER_NAME = "signalforge-mcp";
export const VERSION = "0.1.0";

export function clientOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): ClientOptions {
  const opts: ClientOptions = { apiKey: env.RAPIDAPI_KEY };
  const t = Number(env.SIGNALFORGE_TIMEOUT_MS);
  if (Number.isFinite(t) && t >= 1000) opts.timeoutMs = t;
  // Testing aid only: point at a local copy of the Signal Forge backend.
  if (env.SIGNALFORGE_BASE_URL) opts.baseUrlOverride = env.SIGNALFORGE_BASE_URL;
  return opts;
}

export function createServer(client: SignalForgeClient = new SignalForgeClient(clientOptionsFromEnv())): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, title: "Signal Forge", version: VERSION, websiteUrl: "https://signalforge.dev" },
    {
      instructions:
        "Signal Forge tools for AI agents, billed through the user's own RapidAPI key (RAPIDAPI_KEY). " +
        "extract_website_contacts finds public contact details on a business website. " +
        "check_signup_email_risk scores an email address for signup fraud signals. " +
        "audit_domain_security checks a domain's SPF, DMARC, DKIM, TLS certificate and security headers.",
    },
  );
  registerTools(server, client);
  return server;
}
