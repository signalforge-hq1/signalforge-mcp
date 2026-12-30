# Signal Forge MCP Server

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-signalforge-hq1-signalforge-mcp-c80d5fe3/badge.svg)](https://www.tensorblock.co/mcp/servers/github-signalforge-hq1-signalforge-mcp-c80d5fe3)


An open-source [Model Context Protocol](https://modelcontextprotocol.io) server that lets AI agents use three **Signal Forge** APIs through your own RapidAPI key:

| Tool | What it does | RapidAPI listing |
| --- | --- | --- |
| `extract_website_contacts` | Finds publicly listed contact details on a business website | [Website Contact Extractor](https://rapidapi.com/signalforgehq1/api/signal-forge-website-contact-extractor) |
| `check_signup_email_risk` | Scores an email address for signup-fraud signals | [Signup Fraud and Email Risk API](https://rapidapi.com/signalforgehq1/api/signal-forge-signup-fraud-and-email-risk-api) |
| `audit_domain_security` | Audits a domain's email authentication, DNS, TLS certificate and security headers | [Domain Email Security and SSL Audit API](https://rapidapi.com/signalforgehq1/api/signal-forge-domain-email-security-and-ssl-audit-api) |

Runs locally over stdio. Each user supplies their own RapidAPI key in the `RAPIDAPI_KEY` environment variable, so every call is billed to that user's RapidAPI plan. Signal Forge never sees or stores your key.

Website: [signalforge.dev](https://signalforge.dev)

## Requirements

- Node.js 18 or newer. The Claude Desktop extension uses the Node.js runtime bundled with Claude Desktop.
- Git, for the `npx -y github:signalforge-hq1/signalforge-mcp` install. The first launch downloads and builds the server from GitHub, which can take a little longer. An npm package is coming soon.
- A RapidAPI key subscribed to the Signal Forge APIs you want to use. Each listing has a free Basic plan.

## Quick start

The server speaks MCP over stdio, so you normally start it from an MCP client (see [Client setup](#client-setup)). To check that it runs:

```bash
RAPIDAPI_KEY=your-rapidapi-key npx -y github:signalforge-hq1/signalforge-mcp
```

It waits for MCP messages on stdin. Press Ctrl+C to exit.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `RAPIDAPI_KEY` | Yes | Your RapidAPI key. Find it on any RapidAPI API page under **Endpoints** or in the [RapidAPI developer dashboard](https://rapidapi.com/developer/apps). If it is missing, the server still starts and each tool returns instructions for adding it. |

The key is only sent to RapidAPI in the `X-RapidAPI-Key` header. It is never written to logs or tool output.

## Client setup

### Claude Desktop

**One-click install:** Download [signalforge-mcp-0.1.0.mcpb](https://github.com/signalforge-hq1/signalforge-mcp/releases/download/v0.1.0/signalforge-mcp-0.1.0.mcpb) and open the downloaded file with Claude Desktop. Click **Install**, then enter your RapidAPI key when prompted. The key is stored as a sensitive setting and passed to the server as `RAPIDAPI_KEY`.

**Alternative: JSON configuration**

Edit `claude_desktop_config.json`:

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "signal-forge": {
      "command": "npx",
      "args": ["-y", "github:signalforge-hq1/signalforge-mcp"],
      "env": {
        "RAPIDAPI_KEY": "your-rapidapi-key"
      }
    }
  }
}
```

Restart Claude Desktop after saving.

### Cursor

Add the same block to `~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` in a project:

```json
{
  "mcpServers": {
    "signal-forge": {
      "command": "npx",
      "args": ["-y", "github:signalforge-hq1/signalforge-mcp"],
      "env": {
        "RAPIDAPI_KEY": "your-rapidapi-key"
      }
    }
  }
}
```

### n8n

n8n's built-in **MCP Client** and **MCP Client Tool** nodes connect to MCP servers over HTTP (HTTP Streamable or SSE). They have no stdio or local-command option, so they cannot start this stdio server directly.

On a self-hosted n8n instance you can use the community node [**MCP Client** (`n8n-nodes-mcp`)](https://github.com/nerding-io/n8n-nodes-mcp), which supports a command-line (STDIO) connection:

1. Install `n8n-nodes-mcp` under **Settings → Community nodes** (self-hosted n8n only).
2. Create credentials of type **MCP Client (STDIO) API**:
   - **Command:** `npx`
   - **Arguments:** `-y github:signalforge-hq1/signalforge-mcp`
   - **Environment Variables:** `RAPIDAPI_KEY=your-rapidapi-key`
3. Add the **MCP Client** node, choose those credentials, and pick **List Tools** or **Execute Tool**. To use it inside an AI Agent, set `N8N_COMMUNITY_PACKAGES_ALLOW_TOOL_USAGE=true` on the n8n instance.

The command runs on the machine that runs n8n, so Node.js must be installed there.

## Tools

All tools are read-only. Each returns the API response as structured content (`structuredContent`) plus the same JSON as text.

### `extract_website_contacts`

Reads a public business website, follows its contact and about pages on the same site, and returns the contact details it finds.

| Input | Type | Description |
| --- | --- | --- |
| `url` | string, required | Public website URL or bare domain, for example `https://www.python.org`. |
| `maxPages` | integer 1–8 | Pages to crawl, including the start page. Default 4. |
| `defaultCountry` | string | Two-letter country code for phone numbers. Default `US`. |
| `checkEmailDomains` | boolean | Also check MX, SPF and DMARC records for each email domain. Default `false`. |
| `stopWhenComplete` | boolean | Stop once an email, phone and address are found. Default `true`. |

**Returns:** `status`, `hasContacts`, site `name` and `description`, `emails`, `phones` (E.164) with `phoneDetails`, `socialProfiles` grouped by platform, `addresses`, `contactForms`, `contactSources` (the page where each contact was found), `pagesCrawled`, and `emailDomainChecks` when requested. The crawler respects robots.txt and does not run JavaScript. Use contact data in line with applicable privacy and anti-spam laws.

### `check_signup_email_risk`

Scores an email address for signup and registration risk.

| Input | Type | Description |
| --- | --- | --- |
| `email` | string, required | Email address to assess. |
| `phone` | string | Optional phone number to validate and format offline. |
| `country_code` | string | Two-letter country code for the phone number. Default `US`. |
| `check_mx` | boolean | Check MX records for the email domain. Default `true`. |

**Returns:** `risk_score` (0–100), `risk_level` (`low` 0–29, `medium` 30–59, `high` 60–100), `recommended_action` (`allow`, `review`, `block`), `reasons` (each signal with its points and explanation), `normalized_email`, `canonical_email` (Gmail dots and plus tags ignored), `is_disposable`, `is_role_account`, `is_free_webmail`, `typo_suggestion`, DNS results, and phone results when a phone was sent. It does not do SMTP mailbox verification and cannot confirm that a mailbox exists. Results are heuristic signals, not proof of fraud.

### `audit_domain_security`

Audits the public security configuration of a domain.

| Input | Type | Description |
| --- | --- | --- |
| `domain` | string, required | Domain or HTTP/HTTPS URL, for example `example.com`. |
| `dkim_selectors` | string[], up to 10 | DKIM selectors to check. Defaults to common selectors. An empty list skips DKIM. |
| `check_ssl` | boolean | Inspect the TLS certificate on port 443. Default `true`. |
| `check_headers` | boolean | Inspect HTTPS security headers. Default `true`. |

**Returns:** `security_score` (0–100), `grade` (A–F), `score_breakdown`, `recommendations`, and results for SPF, DMARC, DKIM, MX (with email provider), CAA, nameservers, the TLS certificate (issuer, expiry, days until expiry, protocol) and HTTP security headers (HSTS, Content-Security-Policy, X-Frame-Options and others). This is a passive check of public configuration, not a penetration test, and only the checked DKIM selectors can be detected.

## Errors

Errors come back as MCP tool errors (`isError: true`) with a message that says what to fix:

| Situation | What the tool reports |
| --- | --- |
| `RAPIDAPI_KEY` not set | `missing_key`, with a link to the listing where you can subscribe and get a key. |
| HTTP 401 | `unauthorized`: RapidAPI rejected the key. |
| Error mentioning `X-RapidAPI-Proxy-Secret` | `provider_configuration_error`: a Signal Forge service configuration issue, not a problem with your key. Please report it. |
| HTTP 403 | `not_subscribed`: the key is not subscribed to that API, or the key is invalid. Includes the pricing page link. |
| HTTP 429 | `rate_limited` or `quota_exceeded`, with `Retry-After` when RapidAPI sends it. |
| Timeout, HTTP 502/503/504 | The server retries once. If it still fails, it suggests waiting a few seconds in case the backend was waking from idle. |
| HTTP 400/422 | `bad_request`, with the API's own error code and message, for example a blocked or unresolvable URL. |

## Pricing

The MCP server is free and open source. API usage is billed by RapidAPI according to the plan you subscribe to on each listing. Plans checked on December 30, 2026:

| Plan | Website Contact Extractor | Signup Fraud and Email Risk | Domain Email Security and SSL Audit |
| --- | --- | --- | --- |
| Basic | $0 / month, 50 requests | $0 / month, 500 requests | $0 / month, 300 requests |
| Pro | $9 / month, 11,000 requests | $9 / month, 22,000 requests | $9 / month, 11,000 requests |
| Ultra | $29 / month, 550,000 requests | $29 / month, 110,000 requests | $29 / month, 55,000 requests |
| Mega | $79 / month, 1,500,000 requests | $79 / month, 550,000 requests | $79 / month, 160,000 requests |

Each successful tool call uses one request from that API's plan. Plans are per API, so subscribe separately to each API you want to use. See the live pricing pages: [Contact Extractor](https://rapidapi.com/signalforgehq1/api/signal-forge-website-contact-extractor/pricing), [Signup Fraud and Email Risk](https://rapidapi.com/signalforgehq1/api/signal-forge-signup-fraud-and-email-risk-api/pricing), [Domain Email Security and SSL Audit](https://rapidapi.com/signalforgehq1/api/signal-forge-domain-email-security-and-ssl-audit-api/pricing).

## Development

```bash
git clone https://github.com/signalforge-hq1/signalforge-mcp.git
cd signalforge-mcp
npm install
npm test        # builds and runs unit tests with mocked HTTP
```

Build the Claude Desktop extension:

```bash
npm run build:mcpb   # writes release/signalforge-mcp-<version>.mcpb and prints its SHA-256
```

After rebuilding a release bundle, update `fileSha256` in `server.json` to match the new file.

Test the MCP protocol end to end with the MCP Inspector:

```bash
npm run build
npx @modelcontextprotocol/inspector --cli node dist/index.js -e RAPIDAPI_KEY=your-rapidapi-key --method tools/list
```

## License

[MIT](LICENSE) © Signal Forge. More at [signalforge.dev](https://signalforge.dev).
