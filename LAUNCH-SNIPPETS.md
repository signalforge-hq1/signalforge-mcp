# Launch snippets

The Signal Forge MCP server is published. Install instructions are in the [README](README.md).

- GitHub: https://github.com/signalforge-hq1/signalforge-mcp
- MCP Registry name: `dev.signalforge/mcp` ([registry entry](https://registry.modelcontextprotocol.io/v0.1/servers/dev.signalforge%2Fmcp/versions/latest))
- Claude Desktop extension: [signalforge-mcp-0.1.0.mcpb](https://github.com/signalforge-hq1/signalforge-mcp/releases/download/v0.1.0/signalforge-mcp-0.1.0.mcpb) from the [v0.1.0 release](https://github.com/signalforge-hq1/signalforge-mcp/releases/tag/v0.1.0)
- Website: the MCP section on [signalforge.dev](https://signalforge.dev/#mcp)

The snippets below are the launch copy used for the website and the examples README.

---

## 1. signalforge.dev section

Suggested placement: a new section on the homepage or a `/mcp` page, linked from the RapidAPI-only API cards.

### Use Signal Forge from AI agents (MCP)

Connect Claude Desktop, Cursor or other MCP clients to three Signal Forge APIs with one open-source MCP server:

- **extract_website_contacts**: public emails, phone numbers, addresses and social profiles from a business website.
- **check_signup_email_risk**: a 0–100 risk score, risk level, recommended action and the signals behind them.
- **audit_domain_security**: SPF, DMARC, DKIM, MX, TLS certificate and security headers, with a 0–100 score, an A–F grade and prioritized fixes.

The server is free and open source (MIT). You bring your own RapidAPI key, and usage counts against your RapidAPI plan for each API. Free Basic plans are available.

```json
{
  "mcpServers": {
    "signal-forge": {
      "command": "npx",
      "args": ["-y", "github:signalforge-hq1/signalforge-mcp"],
      "env": { "RAPIDAPI_KEY": "your-rapidapi-key" }
    }
  }
}
```

Links: [GitHub](https://github.com/signalforge-hq1/signalforge-mcp) · [Contact Extractor on RapidAPI](https://rapidapi.com/signalforgehq1/api/signal-forge-website-contact-extractor) · [Signup Fraud and Email Risk on RapidAPI](https://rapidapi.com/signalforgehq1/api/signal-forge-signup-fraud-and-email-risk-api) · [Domain Email Security and SSL Audit on RapidAPI](https://rapidapi.com/signalforgehq1/api/signal-forge-domain-email-security-and-ssl-audit-api)

Short meta description (under 160 characters):

> Open-source MCP server for Signal Forge: extract website contacts, score signup email risk, and audit domain email security from Claude, Cursor and other AI agents.

---

## 2. Examples README section

Suggested placement: a new section in `signalforge-examples/README.md`, after the per-API examples.

### MCP server for AI agents

The [Signal Forge MCP server](https://github.com/signalforge-hq1/signalforge-mcp) exposes the Website Contact Extractor, Signup Fraud and Email Risk API, and Domain Email Security and SSL Audit API as tools for MCP clients such as Claude Desktop and Cursor. It runs locally with `npx` and uses your own RapidAPI key.

```json
{
  "mcpServers": {
    "signal-forge": {
      "command": "npx",
      "args": ["-y", "github:signalforge-hq1/signalforge-mcp"],
      "env": { "RAPIDAPI_KEY": "your-rapidapi-key" }
    }
  }
}
```

| Tool | API | Example input |
| --- | --- | --- |
| `extract_website_contacts` | [Website Contact Extractor](https://rapidapi.com/signalforgehq1/api/signal-forge-website-contact-extractor) | `{"url": "https://www.python.org"}` |
| `check_signup_email_risk` | [Signup Fraud and Email Risk API](https://rapidapi.com/signalforgehq1/api/signal-forge-signup-fraud-and-email-risk-api) | `{"email": "jane.doe@example.com"}` |
| `audit_domain_security` | [Domain Email Security and SSL Audit API](https://rapidapi.com/signalforgehq1/api/signal-forge-domain-email-security-and-ssl-audit-api) | `{"domain": "example.com"}` |

Each tool call uses one request from your RapidAPI plan for that API.

---

## 3. Claude Desktop and Cursor (for either page)

### Claude Desktop

Download the [Signal Forge extension for Claude Desktop](https://github.com/signalforge-hq1/signalforge-mcp/releases/download/v0.1.0/signalforge-mcp-0.1.0.mcpb), open it with Claude Desktop, and enter your RapidAPI key. To configure it manually, use the JSON configuration above.

### Cursor

Add the JSON configuration above to `~/.cursor/mcp.json` (all projects) or to `.cursor/mcp.json` in a project.

---

## 4. n8n note (for either page)

n8n's built-in MCP Client nodes connect over HTTP only. Self-hosted n8n can use the community node `n8n-nodes-mcp` with STDIO credentials: Command `npx`, Arguments `-y github:signalforge-hq1/signalforge-mcp`, Environment Variables `RAPIDAPI_KEY=your-rapidapi-key`.
