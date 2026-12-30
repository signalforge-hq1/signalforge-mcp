/**
 * HTTP client for the three RapidAPI-only Signal Forge APIs.
 * The user's RapidAPI key is read from RAPIDAPI_KEY and is only ever sent as the
 * X-RapidAPI-Key header. It is never logged and never included in tool output.
 */

export type ApiId = "contacts" | "email_risk" | "domain_audit";

export interface ApiTarget {
  id: ApiId;
  /** RapidAPI host for this listing. */
  host: string;
  path: string;
  listingUrl: string;
  label: string;
}

export const APIS: Record<ApiId, ApiTarget> = {
  contacts: {
    id: "contacts",
    host: "signal-forge-website-contact-extractor.p.rapidapi.com",
    path: "/v1/contacts/extract",
    listingUrl: "https://rapidapi.com/signalforgehq1/api/signal-forge-website-contact-extractor",
    label: "Website Contact Extractor",
  },
  email_risk: {
    id: "email_risk",
    host: "signal-forge-signup-fraud-and-email-risk-api.p.rapidapi.com",
    path: "/v1/fraud/email-risk",
    listingUrl: "https://rapidapi.com/signalforgehq1/api/signal-forge-signup-fraud-and-email-risk-api",
    label: "Signup Fraud and Email Risk API",
  },
  domain_audit: {
    id: "domain_audit",
    host: "signal-forge-domain-email-security-and-ssl-audit-api.p.rapidapi.com",
    path: "/v1/security/domain-audit",
    listingUrl: "https://rapidapi.com/signalforgehq1/api/signal-forge-domain-email-security-and-ssl-audit-api",
    label: "Domain Email Security and SSL Audit API",
  },
};

export interface ClientOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  /** Per-attempt timeout in milliseconds. Default 60000. */
  timeoutMs?: number;
  /** Delay before the single cold-start retry. Default 2000. */
  retryDelayMs?: number;
  /**
   * Testing only: send requests to this origin (for example a local copy of the
   * Signal Forge backend) instead of the RapidAPI gateway. The X-RapidAPI-Host
   * header is still sent.
   */
  baseUrlOverride?: string;
  sleep?: (ms: number) => Promise<void>;
}

export type ErrorKind =
  | "missing_key"
  | "unauthorized"
  | "provider_configuration_error"
  | "not_subscribed"
  | "rate_limited"
  | "quota_exceeded"
  | "bad_request"
  | "timeout"
  | "gateway_unavailable"
  | "upstream_error"
  | "network_error"
  | "invalid_response";

export class SignalForgeError extends Error {
  kind: ErrorKind;
  status?: number;
  apiCode?: string;
  requestId?: string;
  retryAfterSeconds?: number;
  attempts: number;

  constructor(kind: ErrorKind, message: string, extra: Partial<Omit<SignalForgeError, "kind" | "message" | "attempts">> & { attempts?: number } = {}) {
    super(message);
    this.name = "SignalForgeError";
    this.kind = kind;
    this.status = extra.status;
    this.apiCode = extra.apiCode;
    this.requestId = extra.requestId;
    this.retryAfterSeconds = extra.retryAfterSeconds;
    this.attempts = extra.attempts ?? 1;
  }
}

export interface ApiSuccess {
  body: Record<string, unknown>;
  status: number;
  attempts: number;
  requestId?: string;
  rateLimit: Record<string, string>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Remove the API key from any text before it can reach the agent or a log. */
export function redact(text: string, apiKey?: string): string {
  if (!apiKey || apiKey.length < 6) return text;
  return text.split(apiKey).join("[redacted]");
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const n = Number(value);
  if (Number.isFinite(n) && n >= 0) return n;
  const t = Date.parse(value);
  if (!Number.isNaN(t)) return Math.max(0, Math.round((t - Date.now()) / 1000));
  return undefined;
}

function collectRateLimit(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((v, k) => {
    const key = k.toLowerCase();
    if (key.startsWith("x-ratelimit-")) out[key] = v;
  });
  return out;
}

interface ErrorBody {
  message?: string;
  code?: string;
  requestId?: string;
}

function readErrorBody(text: string): ErrorBody {
  try {
    const j = JSON.parse(text);
    if (j && typeof j === "object") {
      const err = (j as any).error;
      if (err && typeof err === "object") {
        return { message: typeof err.message === "string" ? err.message : undefined, code: typeof err.code === "string" ? err.code : undefined, requestId: typeof (j as any).requestId === "string" ? (j as any).requestId : undefined };
      }
      return { message: typeof (j as any).message === "string" ? (j as any).message : undefined };
    }
  } catch {
    /* not JSON */
  }
  const trimmed = text.trim();
  return trimmed ? { message: trimmed.slice(0, 300) } : {};
}

function isColdStartStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

export class SignalForgeClient {
  private apiKey?: string;
  private fetchImpl: typeof fetch;
  private timeoutMs: number;
  private retryDelayMs: number;
  private baseUrlOverride?: string;
  private sleep: (ms: number) => Promise<void>;

  constructor(opts: ClientOptions = {}) {
    const key = opts.apiKey?.trim();
    this.apiKey = key ? key : undefined;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? 60_000;
    this.retryDelayMs = opts.retryDelayMs ?? 2_000;
    this.baseUrlOverride = opts.baseUrlOverride?.replace(/\/+$/, "") || undefined;
    this.sleep = opts.sleep ?? defaultSleep;
  }

  get hasKey(): boolean {
    return Boolean(this.apiKey);
  }

  async call(api: ApiTarget, payload: Record<string, unknown>): Promise<ApiSuccess> {
    if (!this.apiKey) {
      throw new SignalForgeError(
        "missing_key",
        `RAPIDAPI_KEY is not set. Subscribe to the ${api.label} on RapidAPI (the Basic plan is free), copy your RapidAPI key, and set it as the RAPIDAPI_KEY environment variable in this MCP server's configuration. Get a key: ${api.listingUrl}`,
      );
    }
    let attempt = 0;
    // One retry, only for cold-start style failures (timeouts and 502/503/504).
    for (;;) {
      attempt += 1;
      try {
        return await this.attempt(api, payload, attempt);
      } catch (e) {
        const err = e instanceof SignalForgeError ? e : new SignalForgeError("network_error", String(e));
        const retryable = err.kind === "timeout" || err.kind === "gateway_unavailable" || err.kind === "network_error";
        if (retryable && attempt === 1) {
          await this.sleep(this.retryDelayMs);
          continue;
        }
        err.attempts = attempt;
        throw err;
      }
    }
  }

  private async attempt(api: ApiTarget, payload: Record<string, unknown>, attempt: number): Promise<ApiSuccess> {
    const origin = this.baseUrlOverride ?? `https://${api.host}`;
    const url = `${origin}${api.path}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          "x-rapidapi-key": this.apiKey!,
          "x-rapidapi-host": api.host,
          "user-agent": "signalforge-mcp",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (e: any) {
      clearTimeout(timer);
      if (controller.signal.aborted || e?.name === "AbortError" || e?.name === "TimeoutError") {
        throw new SignalForgeError("timeout", `The ${api.label} did not respond within ${Math.round(this.timeoutMs / 1000)} seconds.`, { attempts: attempt });
      }
      throw new SignalForgeError("network_error", redact(`Could not reach ${api.label}: ${e?.cause?.code ?? e?.message ?? "network error"}.`, this.apiKey), { attempts: attempt });
    }
    let text: string;
    try {
      text = await res.text();
    } catch (e: any) {
      clearTimeout(timer);
      if (controller.signal.aborted) {
        throw new SignalForgeError("timeout", `The ${api.label} response timed out after ${Math.round(this.timeoutMs / 1000)} seconds.`, { attempts: attempt });
      }
      throw new SignalForgeError("network_error", `The connection to ${api.label} was interrupted while reading the response.`, { attempts: attempt });
    }
    clearTimeout(timer);

    const requestId = res.headers.get("x-request-id") ?? undefined;
    if (res.ok) {
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        throw new SignalForgeError("invalid_response", `${api.label} returned a response that is not JSON (HTTP ${res.status}).`, { status: res.status, requestId, attempts: attempt });
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new SignalForgeError("invalid_response", `${api.label} returned an unexpected response shape.`, { status: res.status, requestId, attempts: attempt });
      }
      return { body: body as Record<string, unknown>, status: res.status, attempts: attempt, requestId: requestId ?? ((body as any).meta?.requestId as string | undefined), rateLimit: collectRateLimit(res.headers) };
    }

    const info = readErrorBody(text);
    const detail = info.message ? redact(info.message, this.apiKey) : undefined;
    const retryAfterSeconds = parseRetryAfter(res.headers.get("retry-after"));
    const base = { status: res.status, apiCode: info.code, requestId: requestId ?? info.requestId, retryAfterSeconds, attempts: attempt };
    const suffix = detail ? ` Server message: ${detail}` : "";

    if (info.message?.toLowerCase().includes("x-rapidapi-proxy-secret")) {
      throw new SignalForgeError(
        "provider_configuration_error",
        `Signal Forge service configuration issue, not your key; please report it (HTTP ${res.status}). Report it at https://github.com/signalforge-hq1/signalforge-mcp/issues.${suffix}`,
        base,
      );
    }
    if (res.status === 401) {
      throw new SignalForgeError("unauthorized", `RapidAPI rejected the API key (HTTP 401). Check that RAPIDAPI_KEY holds your current RapidAPI key, with no extra spaces or quotes.${suffix}`, base);
    }
    if (res.status === 403) {
      throw new SignalForgeError("not_subscribed", `Access denied (HTTP 403). RapidAPI returns 403 both for a key that is not subscribed to the ${api.label} and for some invalid keys. Confirm RAPIDAPI_KEY is your current RapidAPI key, then make sure it is subscribed to this API at ${api.listingUrl}/pricing (the Basic plan is free).${suffix}`, base);
    }
    if (res.status === 429) {
      const quotaHit = Object.entries(collectRateLimit(res.headers)).some(([k, v]) => /requests-remaining$/.test(k) && Number(v) === 0) || /quota|exceeded|limit/i.test(detail ?? "") && /month|quota|plan/i.test(detail ?? "");
      const wait = retryAfterSeconds !== undefined ? ` Retry after about ${retryAfterSeconds} seconds.` : "";
      if (quotaHit) {
        throw new SignalForgeError("quota_exceeded", `Rate or quota limit reached (HTTP 429) for the ${api.label}. If the monthly plan quota is used up, wait for the monthly reset or upgrade the plan on ${api.listingUrl}/pricing.${wait}${suffix}`, base);
      }
      throw new SignalForgeError("rate_limited", `Too many requests (HTTP 429) for the ${api.label}.${wait || " Wait a moment before trying again."}${suffix}`, base);
    }
    if (isColdStartStatus(res.status)) {
      throw new SignalForgeError("gateway_unavailable", `The ${api.label} is temporarily unavailable (HTTP ${res.status}). This can happen while the backend wakes up.${suffix}`, base);
    }
    if (res.status >= 400 && res.status < 500) {
      throw new SignalForgeError("bad_request", `The ${api.label} rejected the request (HTTP ${res.status}${info.code ? `, ${info.code}` : ""}).${suffix}`, base);
    }
    throw new SignalForgeError("upstream_error", `The ${api.label} returned an unexpected error (HTTP ${res.status}).${suffix}`, base);
  }
}
