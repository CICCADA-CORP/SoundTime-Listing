import { applyD1Migrations, env, SELF } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const BASE_URL = "https://listing.test";

async function api(path, init) {
  return SELF.fetch(`${BASE_URL}${path}`, init);
}

async function postAnnounce(payload) {
  return api("/api/announce", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function mockNodeFetch({
  info = {},
  healthy = true,
  rejectHttps = false,
} = {}) {
  const nodeInfo = {
    name: "Mock Node",
    description: "Mock description",
    version: "1.0.0",
    track_count: 12,
    user_count: 3,
    open_registration: true,
    p2p_enabled: false,
    p2p_node_id: null,
    ...info,
  };
  const calls = [];

  const fetchMock = vi.fn(async (input) => {
    const url = typeof input === "string" ? input : input.url;
    calls.push(url);

    if (rejectHttps && url.startsWith("https://")) {
      return new Response("unavailable", { status: 503 });
    }

    if (url.endsWith("/healthz")) {
      if (!healthy) return new Response("unhealthy", { status: 503 });
      return jsonResponse({ status: "ok" });
    }

    if (url.endsWith("/api/nodeinfo")) {
      return jsonResponse(nodeInfo);
    }

    return new Response("not found", { status: 404 });
  });

  return { fetchMock, calls, nodeInfo };
}

async function insertNode(overrides = {}) {
  const id = overrides.id ?? crypto.randomUUID();
  const node = {
    domain: "node.example.com",
    name: "Test Node",
    description: "Test description",
    version: "1.0.0",
    track_count: 10,
    user_count: 2,
    open_registration: 1,
    p2p_enabled: 0,
    p2p_node_id: null,
    country: null,
    token: `${id.replace(/-/g, "")}${"0".repeat(32)}`,
    is_online: 1,
    down_since: null,
    ...overrides,
    id,
  };

  await env.DB.prepare(`
    INSERT INTO nodes (
      id, domain, name, description, version, track_count, user_count,
      open_registration, p2p_enabled, p2p_node_id, country, token,
      is_online, down_since
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    node.id,
    node.domain,
    node.name,
    node.description,
    node.version,
    node.track_count,
    node.user_count,
    node.open_registration,
    node.p2p_enabled,
    node.p2p_node_id,
    node.country,
    node.token,
    node.is_online,
    node.down_since,
  ).run();

  return node;
}

async function getRow(domain) {
  return env.DB.prepare("SELECT * FROM nodes WHERE domain = ?").bind(domain).first();
}

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM nodes").run();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("POST /api/announce", () => {
  it("returns 400 when domain is missing", async () => {
    const response = await postAnnounce({});
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe("domain is required");
  });

  it("returns 400 for malformed JSON", async () => {
    const response = await api("/api/announce", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"domain":',
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid JSON" });
  });

  it("returns 413 when the request body exceeds 16 KiB", async () => {
    const response = await postAnnounce({
      domain: "large.example.com",
      description: "d".repeat(17 * 1024),
    });

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "payload too large" });
    expect(await getRow("large.example.com")).toBe(null);
  });

  it("returns 400 for invalid domains (path, spaces, scheme with path)", async () => {
    const invalidDomains = [
      "node.example.com/path",
      "node example.com",
      "https://node.example.com/path",
      "node.example.com:0",
      "node.example.com:08",
      "node.example.com:65536",
    ];

    for (const domain of invalidDomains) {
      const response = await postAnnounce({ domain });
      expect(response.status, domain).toBe(400);
      const body = await response.json();
      expect(body.error, domain).toBe("invalid domain");
    }
  });

  it("registers a reachable node and returns a 64-char hex token", async () => {
    const { fetchMock, calls } = mockNodeFetch({
      info: {
        name: "Mock Node",
        track_count: 12,
        user_count: 3,
        version: "1.2.3",
        open_registration: true,
        p2p_enabled: false,
      },
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await postAnnounce({ domain: "node.example.com" });
    expect(response.status).toBe(201);
    const body = await response.json();

    expect(body.status).toBe("registered");
    expect(typeof body.id).toBe("string");
    expect(body.id.length).toBeGreaterThan(0);
    expect(body.domain).toBe("node.example.com");
    expect(body.token).toMatch(/^[0-9a-f]{64}$/);
    expect(body.token).toHaveLength(64);
    expect(typeof body.message).toBe("string");

    expect(calls).toContain("https://node.example.com/healthz");
    expect(calls).toContain("https://node.example.com/api/nodeinfo");

    const row = await getRow("node.example.com");
    expect(row).toBeTruthy();
    expect(row.id).toBe(body.id);
    expect(row.token).toBe(body.token);
    expect(row.track_count).toBe(12);
    expect(row.user_count).toBe(3);
    expect(row.is_online).toBe(1);
  });

  it("registers an IPv4 literal through sslip.io while storing the original domain", async () => {
    const { fetchMock, calls } = mockNodeFetch();
    vi.stubGlobal("fetch", fetchMock);

    const response = await postAnnounce({ domain: "51.158.125.227" });
    expect(response.status).toBe(201);
    const body = await response.json();

    expect(body.status).toBe("registered");
    expect(body.domain).toBe("51.158.125.227");
    expect(calls).toEqual([
      "https://51-158-125-227.sslip.io/healthz",
      "https://51-158-125-227.sslip.io/api/nodeinfo",
    ]);

    const row = await getRow("51.158.125.227");
    expect(row).toBeTruthy();
    expect(row.domain).toBe("51.158.125.227");
    expect(await getRow("51-158-125-227.sslip.io")).toBe(null);
  });

  it("registers localhost with a port over HTTP only", async () => {
    const { fetchMock, calls } = mockNodeFetch();
    vi.stubGlobal("fetch", fetchMock);

    const response = await postAnnounce({ domain: "LOCALHOST:8880/" });
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.domain).toBe("localhost:8880");

    expect(calls).toEqual([
      "http://localhost:8880/healthz",
      "http://localhost:8880/api/nodeinfo",
    ]);
    expect(await getRow("localhost:8880")).toBeTruthy();
  });

  it("normalizes uppercase domains for storage, lookup and duplicate checks", async () => {
    const { fetchMock, calls } = mockNodeFetch();
    vi.stubGlobal("fetch", fetchMock);

    const registration = await postAnnounce({ domain: "EXAMPLE.COM" });
    expect(registration.status).toBe(201);
    const registered = await registration.json();
    expect(registered.domain).toBe("example.com");
    expect(calls).toContain("https://example.com/healthz");

    const response = await api("/api/nodes/example.com");
    expect(response.status).toBe(200);
    expect((await response.json()).domain).toBe("example.com");

    const duplicate = await postAnnounce({ domain: "example.com" });
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).error).toBe("domain already registered");
  });

  it("returns 409 with a hint when the domain is already registered without a token", async () => {
    const { fetchMock } = mockNodeFetch();
    vi.stubGlobal("fetch", fetchMock);

    const first = await postAnnounce({ domain: "node.example.com" });
    expect(first.status).toBe(201);

    const second = await postAnnounce({ domain: "node.example.com" });
    expect(second.status).toBe(409);
    const body = await second.json();
    expect(body.error).toBe("domain already registered");
    expect(body.hint).toBeTruthy();
    expect(body.hint.toLowerCase()).toContain("token");
  });

  it("updates the node and refreshes stats on heartbeat with a valid token", async () => {
    const initial = mockNodeFetch({
      info: { name: "Initial", track_count: 12, user_count: 3, version: "1.0.0" },
    });
    vi.stubGlobal("fetch", initial.fetchMock);

    const registered = await postAnnounce({ domain: "node.example.com" });
    expect(registered.status).toBe(201);
    const { id, token } = await registered.json();

    const updated = mockNodeFetch({
      info: {
        name: "Updated Node",
        description: "Updated description",
        version: "2.1.0",
        track_count: 99,
        user_count: 7,
        open_registration: false,
        p2p_enabled: true,
        p2p_node_id: "peer-42",
      },
    });
    vi.stubGlobal("fetch", updated.fetchMock);

    const response = await postAnnounce({
      domain: "node.example.com",
      token,
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("updated");
    expect(body.id).toBe(id);
    expect(body.domain).toBe("node.example.com");

    // Heartbeats only fetch nodeinfo, not the health endpoint.
    expect(updated.calls).toEqual(["https://node.example.com/api/nodeinfo"]);

    const row = await getRow("node.example.com");
    expect(row.track_count).toBe(99);
    expect(row.user_count).toBe(7);
    expect(row.version).toBe("2.1.0");
    expect(row.name).toBe("Updated Node");
    expect(row.description).toBe("Updated description");
    expect(row.open_registration).toBe(0);
    expect(row.p2p_enabled).toBe(1);
    expect(row.p2p_node_id).toBe("peer-42");
    expect(row.is_online).toBe(1);
    expect(row.down_since).toBe(null);
    expect(row.last_seen).toBeTruthy();
  });

  it("returns 401 for an unknown token", async () => {
    const response = await postAnnounce({
      domain: "node.example.com",
      token: "f".repeat(64),
    });
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error).toBe("invalid token");
  });

  it("returns 403 when the token belongs to another domain", async () => {
    const token = "b".repeat(64);
    await insertNode({ domain: "first.example.com", token });

    const { fetchMock, calls } = mockNodeFetch();
    vi.stubGlobal("fetch", fetchMock);

    const response = await postAnnounce({
      domain: "second.example.com",
      token,
    });
    expect(response.status).toBe(403);
    const body = await response.json();
    expect(body.error).toBe("token does not match domain");
    expect(calls).toHaveLength(0);
  });
});

describe("GET /api/nodes", () => {
  it("returns an empty list when there are no nodes", async () => {
    const response = await api("/api/nodes");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ total: 0, nodes: [] });
  });

  it("lists a registered node with JavaScript booleans", async () => {
    const { fetchMock } = mockNodeFetch({
      info: { open_registration: true, p2p_enabled: false },
    });
    vi.stubGlobal("fetch", fetchMock);

    const registration = await postAnnounce({ domain: "node.example.com" });
    expect(registration.status).toBe(201);

    const response = await api("/api/nodes");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.total).toBe(1);
    expect(body.nodes).toHaveLength(1);

    const node = body.nodes[0];
    expect(node.domain).toBe("node.example.com");
    expect(node.is_online).toBe(true);
    expect(typeof node.is_online).toBe("boolean");
    expect(typeof node.open_registration).toBe("boolean");
    expect(typeof node.p2p_enabled).toBe("boolean");
    expect(node.open_registration).toBe(true);
    expect(node.p2p_enabled).toBe(false);
    expect(node).not.toHaveProperty("token");
  });

  it("excludes offline nodes unless include_offline=true", async () => {
    await insertNode({
      domain: "online.example.com",
      track_count: 5,
      is_online: 1,
    });
    await insertNode({
      domain: "offline.example.com",
      track_count: 99,
      is_online: 0,
    });

    const defaultResponse = await api("/api/nodes");
    expect(defaultResponse.status).toBe(200);
    const defaultBody = await defaultResponse.json();
    expect(defaultBody.total).toBe(1);
    expect(defaultBody.nodes.map((node) => node.domain)).toEqual(["online.example.com"]);

    const allResponse = await api("/api/nodes?include_offline=true");
    expect(allResponse.status).toBe(200);
    const allBody = await allResponse.json();
    expect(allBody.total).toBe(2);
    expect(allBody.nodes.map((node) => node.domain)).toEqual([
      "online.example.com",
      "offline.example.com",
    ]);

    const offline = allBody.nodes.find((node) => node.domain === "offline.example.com");
    expect(offline.is_online).toBe(false);
    expect(typeof offline.is_online).toBe("boolean");
  });

  it("sorts nodes by track_count descending", async () => {
    await insertNode({ domain: "low.example.com", track_count: 5 });
    await insertNode({ domain: "high.example.com", track_count: 80 });
    await insertNode({ domain: "mid.example.com", track_count: 20 });

    const response = await api("/api/nodes");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.total).toBe(3);
    expect(body.nodes.map((node) => node.track_count)).toEqual([80, 20, 5]);
    expect(body.nodes.map((node) => node.domain)).toEqual([
      "high.example.com",
      "mid.example.com",
      "low.example.com",
    ]);
  });
});

describe("GET /api/nodes/:domain", () => {
  it("returns a single node with JavaScript booleans", async () => {
    await insertNode({
      domain: "single.example.com",
      open_registration: 0,
      p2p_enabled: 1,
      is_online: 1,
    });

    const response = await api("/api/nodes/single.example.com");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.domain).toBe("single.example.com");
    expect(body.open_registration).toBe(false);
    expect(body.p2p_enabled).toBe(true);
    expect(body.is_online).toBe(true);
    expect(typeof body.open_registration).toBe("boolean");
    expect(typeof body.p2p_enabled).toBe("boolean");
    expect(typeof body.is_online).toBe("boolean");
    expect(body).not.toHaveProperty("token");
  });

  it("routes raw and URL-encoded colons in a domain with a port", async () => {
    await insertNode({ domain: "music.example.com:8880" });

    const encoded = await api("/api/nodes/music.example.com%3A8880");
    expect(encoded.status).toBe(200);
    expect((await encoded.json()).domain).toBe("music.example.com:8880");

    const raw = await api("/api/nodes/music.example.com:8880");
    expect(raw.status).toBe(200);
    expect((await raw.json()).domain).toBe("music.example.com:8880");
  });

  it("returns 404 for an unknown domain", async () => {
    const response = await api("/api/nodes/unknown.example.com");
    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.error).toBe("node not found");
  });
});

describe("GET /api/stats", () => {
  it("returns zeros on an empty database", async () => {
    const response = await api("/api/stats");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      total_nodes: 0,
      online_nodes: 0,
      total_tracks: 0,
      total_users: 0,
    });
  });

  it("aggregates totals and online counts correctly", async () => {
    await insertNode({
      domain: "online1.example.com",
      is_online: 1,
      track_count: 10,
      user_count: 2,
    });
    await insertNode({
      domain: "online2.example.com",
      is_online: 1,
      track_count: 20,
      user_count: 3,
    });
    await insertNode({
      domain: "offline.example.com",
      is_online: 0,
      track_count: 30,
      user_count: 5,
    });

    const response = await api("/api/stats");
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.total_nodes).toBe(3);
    expect(body.online_nodes).toBe(2);
    expect(body.total_tracks).toBe(60);
    expect(body.total_users).toBe(10);
  });

  it("ignores negative counters injected directly into D1", async () => {
    await insertNode({
      domain: "invalid-stats.example.com",
      track_count: -100,
      user_count: -5,
    });

    const response = await api("/api/stats");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      total_nodes: 1,
      online_nodes: 1,
      total_tracks: 0,
      total_users: 0,
    });
  });
});

describe("DELETE /api/nodes/:domain", () => {
  it("returns 401 without an Authorization Bearer header", async () => {
    const node = await insertNode({ domain: "delete.example.com" });

    const response = await api("/api/nodes/delete.example.com", { method: "DELETE" });
    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body.error).toBe("token required");

    const row = await getRow(node.domain);
    expect(row).toBeTruthy();
  });

  it("returns 404 with a wrong token", async () => {
    await insertNode({ domain: "delete.example.com", token: "d".repeat(64) });

    const response = await api("/api/nodes/delete.example.com", {
      method: "DELETE",
      headers: { authorization: `Bearer ${"e".repeat(64)}` },
    });
    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.error).toBe("node not found or invalid token");
  });

  it("removes the node with the correct token and then returns 404", async () => {
    const token = "d".repeat(64);
    await insertNode({ domain: "delete.example.com", token });

    const response = await api("/api/nodes/delete.example.com", {
      method: "DELETE",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "removed",
      domain: "delete.example.com",
    });

    expect(await getRow("delete.example.com")).toBe(null);

    const getResponse = await api("/api/nodes/delete.example.com");
    expect(getResponse.status).toBe(404);
  });
});

describe("CORS", () => {
  it("sets access-control-allow-origin on GET responses", async () => {
    const response = await api("/api/nodes");
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("answers OPTIONS preflight with 204 and CORS headers", async () => {
    const response = await api("/api/announce", { method: "OPTIONS" });
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    const allowedMethods = response.headers.get("access-control-allow-methods") ?? "";
    expect(allowedMethods).toContain("GET");
    expect(allowedMethods).toContain("POST");
    expect(allowedMethods).toContain("DELETE");
    const allowedHeaders = response.headers.get("access-control-allow-headers") ?? "";
    expect(allowedHeaders).toContain("Content-Type");
    expect(allowedHeaders).toContain("Authorization");
  });
});

describe("field truncation", () => {
  it("truncates name to 100 chars and description to 500 chars", async () => {
    const longName = "n".repeat(150);
    const longDescription = "d".repeat(650);
    const { fetchMock } = mockNodeFetch();
    vi.stubGlobal("fetch", fetchMock);

    const response = await postAnnounce({
      domain: "long.example.com",
      name: longName,
      description: longDescription,
    });
    expect(response.status).toBe(201);

    const getResponse = await api("/api/nodes/long.example.com");
    expect(getResponse.status).toBe(200);
    const node = await getResponse.json();
    expect(node.name).toBe("n".repeat(100));
    expect(node.name).toHaveLength(100);
    expect(node.description).toBe("d".repeat(500));
    expect(node.description).toHaveLength(500);
  });

  it("truncates p2p_node_id from nodeinfo to 256 chars", async () => {
    const { fetchMock } = mockNodeFetch({
      info: { p2p_node_id: "p".repeat(300) },
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await postAnnounce({ domain: "peer.example.com" });
    expect(response.status).toBe(201);

    const row = await getRow("peer.example.com");
    expect(row.p2p_node_id).toBe("p".repeat(256));
    expect(row.p2p_node_id).toHaveLength(256);
  });
});
