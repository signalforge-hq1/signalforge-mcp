import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { APIS, SignalForgeClient, SignalForgeError, type ApiTarget } from "./client.js";

const countryCode = z
  .string()
  .regex(/^[A-Za-z]{2}$/, "Use a two-letter ISO country code such as US, GB or DE.")
  .describe("Two-letter ISO country code used to interpret phone numbers. Default US.");

export const contactsInput = {
  url: z
    .string()
    .min(1)
    .max(2048)
    .describe("Public business website to scan, for example https://www.python.org or python.org. A bare domain is treated as HTTPS. Private, local and non-HTTP addresses are rejected."),
  maxPages: z.int().min(1).max(8).optional().describe("Maximum pages to crawl on the same website, including the starting page. 1 to 8, default 4."),
  defaultCountry: countryCode.optional(),
  checkEmailDomains: z.boolean().optional().describe("Also check whether each email's domain publishes MX, SPF and DMARC records. This does not verify individual mailboxes. Default false."),
  stopWhenComplete: z.boolean().optional().describe("Stop crawling once an email, a phone number and an address have been found. Default true."),
};

export const emailRiskInput = {
  email: z.string().min(1).max(320).describe("Email address to assess, for example Jane.Doe+signup@gmail.com. Invalid syntax returns a high-risk assessment instead of an error."),
  phone: z.string().min(1).max(64).optional().describe("Optional phone number to validate and format offline, for example +1 212-555-0198. Does not check whether the number is active."),
  country_code: countryCode.optional(),
  check_mx: z.boolean().optional().describe("Look up MX records (falling back to A/AAAA records) for the email domain. Default true. Set false for an offline-only check. No SMTP mailbox verification is ever performed."),
};

export const domainAuditInput = {
  domain: z.string().min(1).max(2048).describe("Public domain name or HTTP/HTTPS URL to audit, for example example.com or https://example.com. The hostname is extracted and audited."),
  dkim_selectors: z
    .array(z.string().min(1).max(100))
    .max(10)
    .optional()
    .describe("Up to 10 DKIM selectors to check, for example [\"google\", \"selector1\"]. Defaults to common selectors: default, google, selector1, selector2, k1, s1, mail, dkim. An empty list skips DKIM checks."),
  check_ssl: z.boolean().optional().describe("Inspect the TLS certificate and protocol on port 443. Default true."),
  check_headers: z.boolean().optional().describe("Inspect HTTPS response security headers (HSTS, CSP, X-Frame-Options and others). Default true."),
};

const metaSchema = z
  .object({
    requestId: z.string().optional().describe("Unique request identifier, useful when reporting a problem."),
    durationMs: z.number().optional().describe("Server processing time in milliseconds."),
  })
  .loose();

function outputSchema(dataDescription: string, data: z.ZodType) {
  return {
    data: data.describe(dataDescription),
    meta: metaSchema.optional(),
  };
}

const str = (d: string) => z.string().nullable().optional().describe(d);
const bool = (d: string) => z.boolean().nullable().optional().describe(d);
const num = (d: string) => z.number().nullable().optional().describe(d);
const strs = (d: string) => z.array(z.string()).optional().describe(d);

export const contactsData = z
  .object({
    inputUrl: str("The URL as submitted."),
    url: str("The final URL of the starting page after redirects."),
    domain: str("Website domain."),
    status: str("Extraction status: success, or partial when some content could not be retrieved."),
    hasContacts: bool("True when at least one email, phone number or address was found."),
    name: str("Business or site name."),
    description: str("Site description from page metadata."),
    emails: strs("Public email addresses found on the website."),
    phones: strs("Phone numbers normalized to international E.164 format."),
    phoneDetails: z.array(z.object({ e164: str("E.164 number."), international: str("International display format."), extension: str("Extension, if any.") }).loose()).optional().describe("Details for each phone number."),
    socialProfiles: z.record(z.string(), z.array(z.string())).optional().describe("Social profile URLs grouped by platform (linkedin, x, instagram, facebook, youtube, tiktok, github)."),
    additionalSocialProfiles: z.array(z.unknown()).optional().describe("Other social profile links found."),
    addresses: z
      .array(
        z
          .object({
            formatted: str("Full address on one line."),
            streetAddress: str("Street address."),
            addressLocality: str("City."),
            addressRegion: str("State or region."),
            postalCode: str("Postal code."),
            addressCountry: str("Country."),
          })
          .loose(),
      )
      .optional()
      .describe("Postal addresses found."),
    organization: z.record(z.string(), z.unknown()).nullable().optional().describe("Organization details from structured data, when present."),
    contactForms: z.array(z.unknown()).optional().describe("Contact forms found, with their page URLs."),
    emailDomainChecks: z.array(z.unknown()).optional().describe("MX, SPF and DMARC results per email domain, only when checkEmailDomains is true."),
    contactSources: z
      .array(z.object({ type: str("Contact type: email, phone or address."), value: str("The contact value."), urls: strs("Pages where it was found.") }).loose())
      .optional()
      .describe("Where each contact was found."),
    pagesCrawled: strs("Pages successfully read during this request."),
    errors: z.array(z.unknown()).optional().describe("Non-fatal or partial extraction errors."),
    filtered: z.record(z.string(), z.unknown()).optional().describe("Counts of candidate emails and phones that were filtered out, with reasons."),
    durationSecs: num("Crawl duration in seconds."),
    scrapedAt: str("UTC timestamp of the extraction."),
  })
  .loose();

export const emailRiskData = z
  .object({
    status: str("Assessment status: success, or partial when a check could not be completed."),
    email: str("The email address as submitted."),
    valid_syntax: bool("Whether the email syntax is valid."),
    normalized_email: str("Lower-cased, normalized email address."),
    canonical_email: str("Canonical form used to detect duplicates; for Gmail, dots and plus tags are ignored."),
    local_part: str("Part before the @."),
    domain: str("Email domain."),
    is_disposable: bool("True when the domain is on the bundled list of known disposable email domains."),
    disposable_domain: str("Matched disposable domain, if any."),
    is_free_webmail: bool("True for free webmail providers. Does not increase the score."),
    webmail_provider: str("Webmail provider name, if detected."),
    is_role_account: bool("True for role addresses such as info@, admin@ or support@."),
    typo_suggestion: str("Suggested correction for a likely domain misspelling, for example gmial.com to gmail.com."),
    dns: z
      .object({
        checked: bool("Whether DNS was checked."),
        status: str("DNS check status."),
        mx_records: z.array(z.object({ priority: num("MX priority."), host: str("MX host.") }).loose()).optional().describe("MX records found."),
        fallback_records: z.array(z.unknown()).optional().describe("A/AAAA records used when no MX records exist."),
        null_mx: bool("True when the domain publishes a null MX (does not accept mail)."),
        accepts_mail: bool("Whether the domain appears able to receive mail."),
      })
      .loose()
      .nullable()
      .optional()
      .describe("DNS mail-routing results."),
    phone: z
      .object({
        valid: bool("Whether the phone number is valid for its country."),
        possible: bool("Whether the number has a possible length."),
        e164: str("E.164 format."),
        international: str("International display format."),
        national: str("National display format."),
        country_code: str("Detected country."),
        calling_code: num("Calling code."),
        type: str("Line type, for example MOBILE or FIXED_LINE."),
      })
      .loose()
      .nullable()
      .optional()
      .describe("Offline phone validation, only when a phone was submitted."),
    risk_score: num("Risk score from 0 to 100: sum of reason points, capped at 100."),
    risk_level: str("low (0-29), medium (30-59) or high (60-100)."),
    recommended_action: str("allow, review or block."),
    reasons: z
      .array(z.object({ code: str("Signal code."), points: num("Points this signal added."), message: str("Plain-English explanation.") }).loose())
      .optional()
      .describe("Signals detected, each with its point value and explanation."),
    smtp_checked: bool("Always false. This API does not perform SMTP mailbox verification."),
    disclaimer: str("Notes on the limits of the assessment."),
  })
  .loose();

const checkStatus = str("Check status, for example ok, none, skipped or error.");

export const domainAuditData = z
  .object({
    status: str("Audit status: success, or partial when some checks could not be completed."),
    domain: str("Audited domain."),
    addresses: strs("IP addresses the domain resolves to."),
    dns: z
      .object({
        spf: z.object({ status: checkStatus, present: bool("Whether an SPF record exists."), record: str("SPF record."), policy: str("SPF policy, for example fail, softfail or neutral."), qualifier: str("All-mechanism qualifier, for example -all."), dns_lookup_count: num("DNS lookups used by SPF."), lookup_limit: num("SPF lookup limit (10)."), warnings: z.array(z.unknown()).optional() }).loose().optional().describe("SPF record and policy."),
        dmarc: z.object({ status: checkStatus, present: bool("Whether a DMARC record exists."), record: str("DMARC record."), policy: str("DMARC policy: none, quarantine or reject."), effective_policy: str("Policy actually applied."), pct: num("Percentage of messages the policy applies to."), inherited: bool("Whether the policy is inherited from the organizational domain."), warnings: z.array(z.unknown()).optional() }).loose().optional().describe("DMARC record and policy."),
        dkim: z.object({ checked: bool("Whether DKIM selectors were checked."), found: bool("Whether any checked selector has a DKIM key."), found_selectors: strs("Selectors where a DKIM key was found."), selectors: z.array(z.unknown()).optional().describe("Per-selector results."), note: str("Note about selector coverage.") }).loose().optional().describe("DKIM results for the checked selectors."),
        mx: z.object({ status: checkStatus, records: z.array(z.unknown()).optional(), providers: strs("Detected email providers."), provider: str("Primary email provider."), null_mx: bool("Whether a null MX is published.") }).loose().optional().describe("MX records and email provider."),
        caa: z.object({ status: checkStatus, records: z.array(z.unknown()).optional(), inherited: bool("Whether CAA is inherited.") }).loose().optional().describe("CAA records."),
        ns: z.object({ status: checkStatus, records: strs("Nameservers."), inherited: bool("Whether nameservers are inherited.") }).loose().optional().describe("Nameservers."),
      })
      .loose()
      .optional()
      .describe("DNS and email-authentication results."),
    ssl: z
      .object({
        status: checkStatus,
        valid: bool("Whether the certificate is valid."),
        trusted: bool("Whether the certificate chains to a trusted authority."),
        issuer: z.record(z.string(), z.unknown()).nullable().optional().describe("Certificate issuer."),
        subject: z.record(z.string(), z.unknown()).nullable().optional().describe("Certificate subject."),
        subject_alt_names: strs("Subject alternative names."),
        valid_from: str("Start of validity."),
        valid_to: str("Expiry date."),
        days_until_expiry: num("Days until the certificate expires."),
        is_expired: bool("Whether the certificate has expired."),
        expiring_soon: bool("Whether the certificate expires soon."),
        protocol: str("Negotiated TLS protocol."),
        error: str("TLS error, if any."),
      })
      .loose()
      .nullable()
      .optional()
      .describe("TLS certificate results."),
    http_headers: z.record(z.string(), z.unknown()).nullable().optional().describe("HTTP security header results (HSTS, Content-Security-Policy, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy)."),
    security_score: num("Security score from 0 to 100."),
    grade: str("Letter grade A to F: A 90-100, B 80-89, C 70-79, D 60-69, F 0-59."),
    score_breakdown: z.record(z.string(), z.unknown()).optional().describe("Points earned and maximum per check."),
    recommendations: z.array(z.unknown()).optional().describe("Prioritized fixes in plain English."),
    checked_at: str("UTC timestamp of the audit."),
  })
  .loose();

export const TOOL_NAMES = {
  contacts: "extract_website_contacts",
  email_risk: "check_signup_email_risk",
  domain_audit: "audit_domain_security",
} as const;

const DESCRIPTIONS = {
  contacts:
    "Extract publicly listed contact details from a business website: email addresses, phone numbers (normalized to E.164), postal addresses, social profile links, contact forms, the business name, and the page where each contact was found. " +
    "Reads the starting page and follows contact and about pages on the same site (up to 8 pages). Respects robots.txt and does not run JavaScript, so sites rendered only by JavaScript may return fewer contacts. " +
    "Use it to enrich CRM or lead lists, research prospective business customers, or build company directories. Optional DNS checks show whether an email domain can receive mail; they do not verify individual mailboxes. " +
    "Use contact data in line with applicable privacy and anti-spam laws. Each call uses one request from the user's RapidAPI plan for the Signal Forge Website Contact Extractor.",
  email_risk:
    "Assess how risky an email address is for a signup or registration. Returns a risk score from 0 to 100, a risk level (low, medium, high), a recommended action (allow, review, block), and each signal with its points and a plain-English explanation. " +
    "Checks email syntax, MX records, known disposable email domains, role accounts (info@, admin@), free webmail, and common domain typos (with a suggested correction). Also returns a canonical form that ignores Gmail dots and plus tags, which helps spot duplicate accounts. " +
    "Optionally validates and formats a phone number offline. Does not perform SMTP mailbox verification and cannot confirm a mailbox exists; results are heuristic signals, not proof of fraud. Submitted emails and phone numbers are not stored. " +
    "Each call uses one request from the user's RapidAPI plan for the Signal Forge Signup Fraud and Email Risk API.",
  domain_audit:
    "Audit the public email-authentication, DNS, TLS and HTTP security-header configuration of a domain. Returns a security score from 0 to 100, an A-F grade, a per-check point breakdown, and prioritized fixes in plain English. " +
    "Checks SPF, DMARC, DKIM (supplied or common selectors), MX records with email provider, CAA, nameservers, the TLS certificate (issuer, validity, days until expiry, protocol) and headers such as HSTS and Content-Security-Policy. " +
    "Use it to monitor domains, review customer or vendor domains during onboarding, catch expiring certificates, and reduce email spoofing risk. This is a passive configuration audit of public records, not a penetration test, and only the checked DKIM selectors can be detected. " +
    "Each call uses one request from the user's RapidAPI plan for the Signal Forge Domain Email Security and SSL Audit API.",
};

function stripUndefined(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

function errorResult(err: unknown, api: ApiTarget) {
  const e = err instanceof SignalForgeError ? err : new SignalForgeError("upstream_error", err instanceof Error ? err.message : String(err));
  const retried = e.attempts > 1 ? " The request was retried once." : "";
  let hint = "";
  if (e.kind === "timeout" || e.kind === "gateway_unavailable") {
    hint = " The Signal Forge backend may be waking from idle (cold start). Wait a few seconds and call the tool again.";
  }
  const rid = e.requestId ? ` (request id ${e.requestId})` : "";
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: `Signal Forge ${api.label} error [${e.kind}]: ${e.message}${retried}${hint}${rid}` }],
  };
}

async function run(client: SignalForgeClient, api: ApiTarget, args: Record<string, unknown>) {
  try {
    const res = await client.call(api, stripUndefined(args));
    const body = res.body as { data?: unknown; meta?: unknown };
    const structured: Record<string, unknown> = {};
    if (body && typeof body === "object" && "data" in body) {
      structured.data = body.data;
      if (body.meta !== undefined) structured.meta = body.meta;
    } else {
      structured.data = body;
    }
    return {
      content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
      structuredContent: structured,
    };
  } catch (err) {
    return errorResult(err, api);
  }
}

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

export function registerTools(server: McpServer, client: SignalForgeClient) {
  server.registerTool(
    TOOL_NAMES.contacts,
    {
      title: "Extract website contacts",
      description: DESCRIPTIONS.contacts,
      inputSchema: contactsInput,
      outputSchema: outputSchema("Contact extraction result.", contactsData),
      annotations: readOnly,
    },
    async (args) => run(client, APIS.contacts, args as Record<string, unknown>),
  );

  server.registerTool(
    TOOL_NAMES.email_risk,
    {
      title: "Check signup email risk",
      description: DESCRIPTIONS.email_risk,
      inputSchema: emailRiskInput,
      outputSchema: outputSchema("Email risk assessment.", emailRiskData),
      annotations: readOnly,
    },
    async (args) => run(client, APIS.email_risk, args as Record<string, unknown>),
  );

  server.registerTool(
    TOOL_NAMES.domain_audit,
    {
      title: "Audit domain email security and SSL",
      description: DESCRIPTIONS.domain_audit,
      inputSchema: domainAuditInput,
      outputSchema: outputSchema("Domain security audit result.", domainAuditData),
      annotations: readOnly,
    },
    async (args) => run(client, APIS.domain_audit, args as Record<string, unknown>),
  );
}
