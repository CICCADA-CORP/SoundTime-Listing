import { applyD1Migrations, env } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { runHealthChecks } from "../src/health.js";

const OLD_TIMESTAMP = "2000-01-01 00:00:00";

function recentSqlTimestamp(sqliteTimestamp) {
  // D1 returns UTC timestamps without a trailing Z: "YYYY-MM-DD HH:MM:SS".
  return new Date(`${sqliteTimestamp.replace(" ", "T")}Z`).getTime();
}

function mockNodeFetch({ info = {}, reject = false, rejectHttps = false } = {}) {
  const nodeInfo = {
    name: "Mock Node",
    description: "Mock description",
    version: "1.0.0",
    track_count: 10,
    user_count: 2,
    open_registration: true,
    p2p_enabled: false,
    p2p_node_id: null,
    ...info,
  };
  const calls = [];

  const fetchMock = vi.fn(async (input) => {
    const url = typeof input === "string" ? input : input.url;
    calls.push(url);

    if (reject || (rejectHttps && url.startsWith("https://"))) {
      throw new Error("fetch failed");
    }

    if (url.endsWith("/healthz")) {
      return new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    if (url.endsWith("/api/nodeinfo")) {
      return new Response(JSON.stringify(nodeInfo), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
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
    first_seen: OLD_TIMESTAMP,
    last_seen: OLD_TIMESTAMP,
    last_healthy: OLD_TIMESTAMP,
    is_online: 1,
    down_since: null,
    ...overrides,
    id,
  };

  await env.DB.prepare(`
    INSERT INTO nodes (
      id, domain, name, description, version, track_count, user_count,
      open_registration, p2p_enabled, p2p_node_id, country, token,
      first_seen, last_seen, last_healthy, is_online, down_since
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    node.first_seen,
    node.last_seen,
    node.last_healthy,
    node.is_online,
    node.down_since,
  ).run();

  return node;
}

async function getNode(id) {
  return env.DB.prepare("SELECT * FROM nodes WHERE id = ?").bind(id).first();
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

describe("runHealthChecks", () => {
  it("marks a healthy node online, refreshes timestamps and updates stats", async () => {
    const node = await insertNode({
      domain: "healthy.example.com",
      last_healthy: OLD_TIMESTAMP,
      last_seen: OLD_TIMESTAMP,
      is_online: 0,
      down_since: "2026-01-01 00:00:00",
    });

    const { fetchMock, calls } = mockNodeFetch({
      info: {
        name: "Updated Node",
        version: "9.9.9",
        track_count: 123,
        user_count: 45,
        open_registration: false,
        p2p_enabled: true,
        p2p_node_id: "peer-xyz",
      },
    });
    vi.stubGlobal("fetch", fetchMock);

    await runHealthChecks(env);

    const row = await getNode(node.id);
    expect(row).toBeTruthy();
    expect(row.is_online).toBe(1);
    expect(row.down_since).toBe(null);
    expect(row.last_healthy).not.toBe(OLD_TIMESTAMP);
    expect(row.last_seen).not.toBe(OLD_TIMESTAMP);
    expect(Math.abs(Date.now() - recentSqlTimestamp(row.last_healthy))).toBeLessThan(60_000);
    expect(Math.abs(Date.now() - recentSqlTimestamp(row.last_seen))).toBeLessThan(60_000);

    expect(row.name).toBe("Updated Node");
    expect(row.version).toBe("9.9.9");
    expect(row.track_count).toBe(123);
    expect(row.user_count).toBe(45);
    expect(row.open_registration).toBe(0);
    expect(row.p2p_enabled).toBe(1);
    expect(row.p2p_node_id).toBe("peer-xyz");

    expect(calls).toEqual([
      "https://healthy.example.com/healthz",
      "https://healthy.example.com/api/nodeinfo",
    ]);
  });

  it("marks a previously online node offline and sets down_since when fetch fails", async () => {
    const node = await insertNode({
      domain: "down.example.com",
      is_online: 1,
      down_since: null,
    });

    const { fetchMock } = mockNodeFetch({ reject: true });
    vi.stubGlobal("fetch", fetchMock);

    await runHealthChecks(env);

    const row = await getNode(node.id);
    expect(row).toBeTruthy();
    expect(row.is_online).toBe(0);
    expect(row.down_since).toBeTruthy();
    expect(Math.abs(Date.now() - recentSqlTimestamp(row.down_since))).toBeLessThan(60_000);
  });

  it("removes nodes that have been down for at least 48 hours", async () => {
    const node = await insertNode({
      domain: "gone.example.com",
      is_online: 0,
    });
    await env.DB.prepare("UPDATE nodes SET down_since = datetime('now', '-50 hours') WHERE id = ?")
      .bind(node.id)
      .run();

    const { fetchMock } = mockNodeFetch({ reject: true });
    vi.stubGlobal("fetch", fetchMock);

    await runHealthChecks(env);

    const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM nodes").first();
    expect(row.count).toBe(0);
    expect(await getNode(node.id)).toBe(null);
  });

  it("keeps nodes that have been down for less than 48 hours", async () => {
    const node = await insertNode({
      domain: "recently-down.example.com",
      is_online: 0,
    });
    await env.DB.prepare("UPDATE nodes SET down_since = datetime('now', '-2 hours') WHERE id = ?")
      .bind(node.id)
      .run();

    const { fetchMock } = mockNodeFetch({ reject: true });
    vi.stubGlobal("fetch", fetchMock);

    await runHealthChecks(env);

    const row = await getNode(node.id);
    expect(row).toBeTruthy();
    expect(row.is_online).toBe(0);
    expect(row.down_since).toBeTruthy();
  });

  it("checks localhost nodes over http only", async () => {
    const node = await insertNode({
      domain: "localhost:8787",
      is_online: 1,
      track_count: 0,
    });

    const { fetchMock, calls } = mockNodeFetch({
      info: { track_count: 55, user_count: 6 },
    });
    vi.stubGlobal("fetch", fetchMock);

    await runHealthChecks(env);

    expect(calls).toEqual([
      "http://localhost:8787/healthz",
      "http://localhost:8787/api/nodeinfo",
    ]);
    expect(calls.every((url) => url.startsWith("http://localhost:8787"))).toBe(true);

    const row = await getNode(node.id);
    expect(row.is_online).toBe(1);
    expect(row.track_count).toBe(55);
  });

  it("checks 127.0.0.1 with a port over HTTP only through sslip.io", async () => {
    await insertNode({ domain: "127.0.0.1:8880" });

    const { fetchMock, calls } = mockNodeFetch();
    vi.stubGlobal("fetch", fetchMock);

    await runHealthChecks(env);

    expect(calls).toEqual([
      "http://127-0-0-1.sslip.io:8880/healthz",
      "http://127-0-0-1.sslip.io:8880/api/nodeinfo",
    ]);
  });

  it("tries HTTPS then HTTP on the sslip.io host for an IPv4 literal", async () => {
    await insertNode({ domain: "51.158.125.227" });

    const { fetchMock, calls } = mockNodeFetch({ rejectHttps: true });
    vi.stubGlobal("fetch", fetchMock);

    await runHealthChecks(env);

    expect(calls).toEqual([
      "https://51-158-125-227.sslip.io/healthz",
      "http://51-158-125-227.sslip.io/healthz",
      "https://51-158-125-227.sslip.io/api/nodeinfo",
      "http://51-158-125-227.sslip.io/api/nodeinfo",
    ]);
  });

  it("tries https first then falls back to http for regular domains", async () => {
    const node = await insertNode({
      domain: "fallback.example.com",
      is_online: 1,
      track_count: 0,
    });

    const { fetchMock, calls } = mockNodeFetch({
      rejectHttps: true,
      info: { track_count: 77, user_count: 8 },
    });
    vi.stubGlobal("fetch", fetchMock);

    await runHealthChecks(env);

    expect(calls).toEqual([
      "https://fallback.example.com/healthz",
      "http://fallback.example.com/healthz",
      "https://fallback.example.com/api/nodeinfo",
      "http://fallback.example.com/api/nodeinfo",
    ]);
    expect(calls[0].startsWith("https://")).toBe(true);

    const row = await getNode(node.id);
    expect(row.is_online).toBe(1);
    expect(row.track_count).toBe(77);
    expect(row.user_count).toBe(8);
  });
});
