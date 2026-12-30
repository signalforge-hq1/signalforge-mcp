import { describe, it, expect, vi } from "vitest";
import { APIS, SignalForgeClient, SignalForgeError } from "../src/client.js";

const KEY = "test-key-0123456789abcdef";

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

function clientWith(fetchImpl: any, extra: Record<string, unknown> = {}) {
  return new SignalForgeClient({ apiKey: KEY, fetchImpl, retryDelayMs: 0, sleep: async () => {}, ...extra });
}

async function caught(p: Promise<unknown>): Promise<SignalForgeError> {
  try {
    await p;
  } catch (e) {
    return e as SignalForgeError;
  }
  throw new Error("expected rejection");
}

describe("SignalForgeClient requests", () => {
  it("posts to the RapidAPI host with the key and host headers", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { data: { emails: [] }, meta: { requestId: "r1" } }));
    const res = await clientWith(fetchImpl).call(APIS.contacts, { url: "https://example.com" });
    expect(res.body).toEqual({ data: { emails: [] }, meta: { requestId: "r1" } });
    expect(res.attempts).toBe(1);
    const [url, init] = fetchImpl.mock.calls[0] as any;
    expect(url).toBe("https://signal-forge-website-contact-extractor.p.rapidapi.com/v1/contacts/extract");
    expect(init.method).toBe("POST");
    expect(init.headers["x-rapidapi-key"]).toBe(KEY);
    expect(init.headers["x-rapidapi-host"]).toBe(APIS.contacts.host);
    expect(JSON.parse(init.body)).toEqual({ url: "https://example.com" });
  });

  it("uses each API's own host and path", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { data: {} }));
    const c = clientWith(fetchImpl);
    await c.call(APIS.email_risk, { email: "a@example.com" });
    await c.call(APIS.domain_audit, { domain: "example.com" });
    expect((fetchImpl.mock.calls[0] as any)[0]).toBe("https://signal-forge-signup-fraud-and-email-risk-api.p.rapidapi.com/v1/fraud/email-risk");
    expect((fetchImpl.mock.calls[1] as any)[0]).toBe("https://signal-forge-domain-email-security-and-ssl-audit-api.p.rapidapi.com/v1/security/domain-audit");
  });

  it("fails with missing_key before any network call", async () => {
    const fetchImpl = vi.fn();
    const err = await caught(new SignalForgeClient({ apiKey: "  ", fetchImpl }).call(APIS.contacts, { url: "x" }));
    expect(err.kind).toBe("missing_key");
    expect(err.message).toContain("RAPIDAPI_KEY");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("SignalForgeClient errors", () => {
  it("maps 401 to unauthorized", async () => {
    const c = clientWith(async () => jsonResponse(401, { message: "Invalid API key." }));
    const err = await caught(c.call(APIS.contacts, {}));
    expect(err.kind).toBe("unauthorized");
    expect(err.status).toBe(401);
  });

  it("maps a proxy secret error to a provider-side configuration error", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(401, {
        error: { code: "unauthorized", message: "Missing or invalid X-RapidAPI-Proxy-Secret header." },
        requestId: "proxy-request-id",
      }),
    );
    for (const api of Object.values(APIS)) {
      const err = await caught(clientWith(fetchImpl).call(api, {}));
      expect(err.kind).toBe("provider_configuration_error");
      expect(err.status).toBe(401);
      expect(err.requestId).toBe("proxy-request-id");
      expect(err.message).toContain("Signal Forge service configuration issue, not your key; please report it");
      expect(err.message).not.toContain("RAPIDAPI_KEY");
      expect(err.message).not.toContain("RapidAPI rejected the API key");
    }
    expect(fetchImpl).toHaveBeenCalledTimes(Object.values(APIS).length);

    const normal = await caught(clientWith(async () => jsonResponse(401, { message: "Invalid API key." })).call(APIS.contacts, {}));
    expect(normal.kind).toBe("unauthorized");
    expect(normal.message).toContain("RapidAPI rejected the API key");
  });

  it("maps 403 to not_subscribed with the listing link", async () => {
    const c = clientWith(async () => jsonResponse(403, { message: "You are not subscribed to this API." }));
    const err = await caught(c.call(APIS.email_risk, {}));
    expect(err.kind).toBe("not_subscribed");
    expect(err.message).toContain(APIS.email_risk.listingUrl);
  });

  it("maps 429 to rate_limited and reads Retry-After", async () => {
    const c = clientWith(async () => jsonResponse(429, { message: "Too many requests" }, { "retry-after": "7" }));
    const err = await caught(c.call(APIS.domain_audit, {}));
    expect(err.kind).toBe("rate_limited");
    expect(err.retryAfterSeconds).toBe(7);
    expect(err.attempts).toBe(1);
  });

  it("maps a 429 with zero monthly requests remaining to quota_exceeded", async () => {
    const c = clientWith(async () => jsonResponse(429, { message: "limit" }, { "x-ratelimit-requests-remaining": "0" }));
    const err = await caught(c.call(APIS.domain_audit, {}));
    expect(err.kind).toBe("quota_exceeded");
  });

  it("maps backend validation errors and keeps the API message", async () => {
    const c = clientWith(async () => jsonResponse(422, { error: { code: "invalid_input", message: "Invalid input values." }, requestId: "abc" }));
    const err = await caught(c.call(APIS.contacts, {}));
    expect(err.kind).toBe("bad_request");
    expect(err.apiCode).toBe("invalid_input");
    expect(err.message).toContain("Invalid input values.");
    expect(err.requestId).toBe("abc");
  });

  it("retries once on 503 and succeeds", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse(503, { message: "Service Unavailable" }))
      .mockResolvedValueOnce(jsonResponse(200, { data: { ok: true } }));
    const res = await clientWith(fetchImpl).call(APIS.contacts, {});
    expect(res.attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("gives up after one retry on repeated 502", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(502, "bad gateway"));
    const err = await caught(clientWith(fetchImpl).call(APIS.contacts, {}));
    expect(err.kind).toBe("gateway_unavailable");
    expect(err.attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("retries once after a timeout, then reports timeout", async () => {
    const fetchImpl = vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal!.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }));
    const err = await caught(clientWith(fetchImpl, { timeoutMs: 20 }).call(APIS.contacts, {}));
    expect(err.kind).toBe("timeout");
    expect(err.attempts).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("succeeds when the retry after a timeout works", async () => {
    let n = 0;
    const fetchImpl = vi.fn((_url: string, init: RequestInit) => {
      n += 1;
      if (n === 1) {
        return new Promise((_resolve, reject) => {
          init.signal!.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        });
      }
      return Promise.resolve(jsonResponse(200, { data: { ok: true } }));
    });
    const res = await clientWith(fetchImpl, { timeoutMs: 20 }).call(APIS.contacts, {});
    expect(res.attempts).toBe(2);
  });

  it("does not retry 4xx errors", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(400, { error: { code: "blocked_url", message: "Blocked." } }));
    await caught(clientWith(fetchImpl).call(APIS.contacts, {}));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("never includes the API key in error messages", async () => {
    const c = clientWith(async () => jsonResponse(401, { message: `bad key ${KEY}` }));
    const err = await caught(c.call(APIS.contacts, {}));
    expect(err.message).not.toContain(KEY);
    expect(err.message).toContain("[redacted]");
  });

  it("reports non-JSON success bodies", async () => {
    const c = clientWith(async () => new Response("<html>", { status: 200 }));
    const err = await caught(c.call(APIS.contacts, {}));
    expect(err.kind).toBe("invalid_response");
  });
});
