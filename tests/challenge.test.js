import { applyD1Migrations, env, SELF } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runHealthChecks } from "../src/health.js";

const BASE_URL = "https://listing.test";
const CHALLENGE_PATH = "/.well-known/soundtime-listing-challenge";

async function post(path, payload) {
  return SELF.fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

async function issueChallenge(payload = { domain: "node.example.com" }) {
  return post("/api/v2/announce/challenge", payload);
}

async function verifyChallenge(domain = "node.example.com") {
  return post("/api/v2/announce/verify", { domain });
}

async function getNode(domain) {
  return env.DB.prepare("SELECT * FROM nodes WHERE domain = ?").bind(domain).first();
}

async function getChallenge(domain) {
  return env.DB.prepare("SELECT * FROM challenges WHERE domain = ?").bind(domain).first();
}

async function insertChallenge({
  domain = "node.example.com",
  nonce = "a".repeat(64),
  name = "Challenge Node",
  description = "Challenge description",
  version = "2.0.0",
  expiration = "+10 minutes",
} = {}) {
  await env.DB.prepare(`
    INSERT INTO challenges (domain, nonce, name, description, version, expires_at)
    VALUES (?, ?, ?, ?, ?, datetime('now', ?))
  `).bind(domain, nonce, name, description, version, expiration).run();
}

function jsonResponse(data) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM nodes").run();
  await env.DB.prepare("DELETE FROM challenges").run();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("POST /api/v2/announce/challenge", () => {
  it("issues a 64-char hex nonce expiring in 10 minutes without creating a node", async () => {
    const response = await issueChallenge({
      domain: "https://NODE.EXAMPLE.COM/",
      name: "My Node",
      description: "My description",
      version: "2.0.0",
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("challenge_issued");
    expect(body.domain).toBe("node.example.com");
    expect(body.nonce).toMatch(/^[0-9a-f]{64}$/);
    expect(body.instructions).toContain(
      "https://node.example.com/.well-known/soundtime-listing-challenge",
    );
    expect(body.instructions).toContain("/api/v2/announce/verify");

    const expiresAt = Date.parse(`${body.expires_at.replace(" ", "T")}Z`);
    expect(expiresAt - Date.now()).toBeGreaterThan(9 * 60 * 1000);
    expect(expiresAt - Date.now()).toBeLessThanOrEqual(10 * 60 * 1000 + 1000);

    const challenge = await getChallenge("node.example.com");
    expect(challenge.nonce).toBe(body.nonce);
    expect(challenge.name).toBe("My Node");
    expect(await getNode("node.example.com")).toBe(null);
  });

  it("returns 400 for an invalid domain", async () => {
    const response = await issueChallenge({ domain: "node.example.com/path" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid domain" });
    expect(await getChallenge("node.example.com")).toBe(null);
  });

  it("returns 409 when the domain is already registered", async () => {
    await env.DB.prepare("INSERT INTO nodes (id, domain, token) VALUES (?, ?, ?)")
      .bind(crypto.randomUUID(), "node.example.com", "b".repeat(64))
      .run();

    const response = await issueChallenge();
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.error).toBe("domain already registered");
    expect(body.hint).toContain("token");
    expect(await getChallenge("node.example.com")).toBe(null);
  });

  it("replaces the previous nonce when a challenge is requested again", async () => {
    const firstResponse = await issueChallenge({ domain: "node.example.com", name: "First" });
    const first = await firstResponse.json();

    const secondResponse = await issueChallenge({ domain: "node.example.com", name: "Second" });
    expect(secondResponse.status).toBe(200);
    const second = await secondResponse.json();

    expect(second.nonce).not.toBe(first.nonce);
    const challenge = await getChallenge("node.example.com");
    expect(challenge.nonce).toBe(second.nonce);
    expect(challenge.name).toBe("Second");
    expect(await env.DB.prepare("SELECT COUNT(*) AS count FROM challenges").first()).toEqual({
      count: 1,
    });
    expect(await getNode("node.example.com")).toBe(null);
  });
});

describe("POST /api/v2/announce/verify", () => {
  it("returns 404 when there is no pending challenge", async () => {
    const response = await verifyChallenge();
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "no pending challenge for this domain" });
  });

  it("returns 410 and deletes an expired challenge", async () => {
    await insertChallenge({ expiration: "-1 second" });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await verifyChallenge();
    expect(response.status).toBe(410);
    expect(await response.json()).toEqual({
      error: "challenge expired",
      hint: "Request a new challenge",
    });
    expect(await getChallenge("node.example.com")).toBe(null);
    expect(await getNode("node.example.com")).toBe(null);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 403 for an incorrect nonce and keeps the challenge usable", async () => {
    await insertChallenge({ nonce: "c".repeat(64) });
    const fetchMock = vi.fn(async () => new Response("d".repeat(64)));
    vi.stubGlobal("fetch", fetchMock);

    const response = await verifyChallenge();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "domain verification failed",
      hint: "Ensure the nonce is published at the well-known path and try again",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`https://node.example.com${CHALLENGE_PATH}`);
    expect(await getChallenge("node.example.com")).toBeTruthy();
    expect(await getNode("node.example.com")).toBe(null);
  });

  it("returns 403 without an HTTP fallback when the proof URL is unreachable", async () => {
    await insertChallenge();
    const fetchMock = vi.fn(async () => {
      throw new Error("connection failed");
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await verifyChallenge();
    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe("domain verification failed");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`https://node.example.com${CHALLENGE_PATH}`);
    expect(await getChallenge("node.example.com")).toBeTruthy();
    expect(await getNode("node.example.com")).toBe(null);
  });

  it("registers the node after exact nonce verification and consumes the challenge", async () => {
    const issuedResponse = await issueChallenge({
      domain: "node.example.com",
      name: "Verified Node",
      description: "Verified description",
      version: "2.1.0",
    });
    const { nonce } = await issuedResponse.json();

    const calls = [];
    const fetchMock = vi.fn(async (input, init = {}) => {
      const url = typeof input === "string" ? input : input.url;
      calls.push({ url, init });

      if (url === `https://node.example.com${CHALLENGE_PATH}`) {
        return new Response(`  ${nonce}\n`);
      }
      if (url === "https://node.example.com/api/nodeinfo") {
        return jsonResponse({
          name: "Nodeinfo name",
          description: "Nodeinfo description",
          version: "9.9.9",
          track_count: 42,
          user_count: 7,
          open_registration: false,
          p2p_enabled: true,
          p2p_node_id: "peer-42",
        });
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await verifyChallenge();
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.status).toBe("registered");
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.domain).toBe("node.example.com");
    expect(body.token).toMatch(/^[0-9a-f]{64}$/);
    expect(body.message).toContain("Save this token");

    expect(calls.map(({ url }) => url)).toEqual([
      `https://node.example.com${CHALLENGE_PATH}`,
      "https://node.example.com/api/nodeinfo",
    ]);
    expect(calls[0].init.headers["User-Agent"]).toBe("SoundTime-Listing/2.0");
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);

    expect(await getChallenge("node.example.com")).toBe(null);
    const node = await getNode("node.example.com");
    expect(node).toBeTruthy();
    expect(node.id).toBe(body.id);
    expect(node.token).toBe(body.token);
    expect(node.name).toBe("Verified Node");
    expect(node.description).toBe("Verified description");
    expect(node.version).toBe("2.1.0");
    expect(node.track_count).toBe(42);
    expect(node.user_count).toBe(7);
    expect(node.open_registration).toBe(0);
    expect(node.p2p_enabled).toBe(1);
    expect(node.p2p_node_id).toBe("peer-42");
  });
});

describe("challenge compatibility and cleanup", () => {
  it("keeps v1 registration working without a domain ownership challenge", async () => {
    const fetchMock = vi.fn(async (input) => {
      const url = typeof input === "string" ? input : input.url;
      if (url === "https://legacy.example.com/healthz") {
        return jsonResponse({ status: "ok" });
      }
      if (url === "https://legacy.example.com/api/nodeinfo") {
        return jsonResponse({ name: "Legacy Node", track_count: 5, user_count: 2 });
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await post("/api/announce", { domain: "legacy.example.com" });
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.status).toBe("registered");
    expect(body.token).toMatch(/^[0-9a-f]{64}$/);
    expect((await getNode("legacy.example.com")).name).toBe("Legacy Node");
    expect(await getChallenge("legacy.example.com")).toBe(null);
  });

  it("purges only expired challenges during health checks", async () => {
    await insertChallenge({ domain: "expired.example.com", expiration: "-1 minute" });
    await insertChallenge({ domain: "pending.example.com", expiration: "+10 minutes" });

    await runHealthChecks(env);

    expect(await getChallenge("expired.example.com")).toBe(null);
    expect(await getChallenge("pending.example.com")).toBeTruthy();
  });
});
