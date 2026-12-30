import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";
import { SignalForgeClient } from "../src/client.js";

const KEY = "unit-test-key-abcdef123456";

async function connect(fetchImpl: any, apiKey: string | undefined = KEY, useDefault = true) {
  const server = createServer(new SignalForgeClient({ apiKey: useDefault ? apiKey : undefined, fetchImpl, retryDelayMs: 0, sleep: async () => {} }));
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, server };
}

const ok = (data: unknown) => new Response(JSON.stringify({ data, meta: { requestId: "req-1", durationMs: 12 } }), { status: 200, headers: { "content-type": "application/json" } });

describe("MCP protocol (in-memory)", () => {
  it("lists three tools with descriptions, input and output schemas", async () => {
    const { client } = await connect(vi.fn());
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["audit_domain_security", "check_signup_email_risk", "extract_website_contacts"]);
    for (const t of tools) {
      expect(t.description!.length).toBeGreaterThan(200);
      expect(t.inputSchema.type).toBe("object");
      expect(t.outputSchema?.type).toBe("object");
      expect(t.annotations?.readOnlyHint).toBe(true);
    }
    const contacts = tools.find((t) => t.name === "extract_website_contacts")!;
    expect(contacts.inputSchema.required).toEqual(["url"]);
    expect((contacts.inputSchema.properties as any).maxPages.maximum).toBe(8);
  });

  it("calls extract_website_contacts and returns structured content", async () => {
    const fetchImpl = vi.fn(async () => ok({ status: "success", emails: ["hello@example.com"], phones: [], hasContacts: true }));
    const { client } = await connect(fetchImpl);
    const res: any = await client.callTool({ name: "extract_website_contacts", arguments: { url: "https://example.com", maxPages: 2 } });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent.data.emails).toEqual(["hello@example.com"]);
    expect(res.structuredContent.meta.requestId).toBe("req-1");
    expect(JSON.parse(res.content[0].text).data.emails).toEqual(["hello@example.com"]);
    expect(JSON.parse((fetchImpl.mock.calls[0] as any)[1].body)).toEqual({ url: "https://example.com", maxPages: 2 });
  });

  it("calls check_signup_email_risk", async () => {
    const fetchImpl = vi.fn(async () => ok({ risk_score: 10, risk_level: "low", recommended_action: "allow", reasons: [] }));
    const { client } = await connect(fetchImpl);
    const res: any = await client.callTool({ name: "check_signup_email_risk", arguments: { email: "jane@example.com", check_mx: false } });
    expect(res.structuredContent.data.risk_level).toBe("low");
    expect((fetchImpl.mock.calls[0] as any)[0]).toContain("signup-fraud-and-email-risk-api");
  });

  it("calls audit_domain_security", async () => {
    const fetchImpl = vi.fn(async () => ok({ domain: "example.com", security_score: 80, grade: "B", recommendations: [] }));
    const { client } = await connect(fetchImpl);
    const res: any = await client.callTool({ name: "audit_domain_security", arguments: { domain: "example.com", dkim_selectors: ["google"] } });
    expect(res.structuredContent.data.grade).toBe("B");
    expect((fetchImpl.mock.calls[0] as any)[0]).toContain("domain-email-security-and-ssl-audit-api");
  });

  it("rejects invalid arguments before calling the API", async () => {
    const fetchImpl = vi.fn();
    const { client } = await connect(fetchImpl);
    const res: any = await client.callTool({ name: "extract_website_contacts", arguments: { url: "https://example.com", maxPages: 50 } });
    expect(res.isError).toBe(true);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns a helpful error when RAPIDAPI_KEY is missing", async () => {
    const fetchImpl = vi.fn();
    const { client } = await connect(fetchImpl, undefined, false);
    const res: any = await client.callTool({ name: "check_signup_email_risk", arguments: { email: "jane@example.com" } });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("RAPIDAPI_KEY is not set");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns helpful errors for 401, 403 and 429 without leaking the key", async () => {
    for (const [status, kind] of [[401, "unauthorized"], [403, "not_subscribed"], [429, "rate_limited"]] as const) {
      const { client } = await connect(async () => new Response(JSON.stringify({ message: `x ${KEY}` }), { status }));
      const res: any = await client.callTool({ name: "audit_domain_security", arguments: { domain: "example.com" } });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain(`[${kind}]`);
      expect(res.content[0].text).not.toContain(KEY);
    }
  });
});
