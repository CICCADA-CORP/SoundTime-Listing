import { fetchHost, readBodyLimited, safeCounter, truncate } from "./utils.js";

const REQUEST_TIMEOUT_MS = 8000;
const MAX_NODE_RESPONSE_BYTES = 64 * 1024;
const USER_AGENT = "SoundTime-Listing/2.0";
const HEALTH_CHECK_CONCURRENCY = 8;
const REMOVAL_THRESHOLD_HOURS = 48;

function protocolsFor(domain) {
  // Optional ports stay in the URL; local host:port targets remain HTTP-only.
  return domain.startsWith("localhost") || domain.includes("127.0.0.1")
    ? ["http"]
    : ["https", "http"];
}

async function fetchEndpoint(domain, path, accept = () => true) {
  // Workers cannot fetch literal-IP URLs (Cloudflare error 1003), so only the
  // outbound host is mapped to sslip.io. Protocol selection uses the original domain.
  const outboundHost = fetchHost(domain);

  for (const proto of protocolsFor(domain)) {
    try {
      const response = await fetch(`${proto}://${outboundHost}${path}`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: { "User-Agent": USER_AGENT },
      });

      if (response.ok) {
        const bodyText = await readBodyLimited(response, MAX_NODE_RESPONSE_BYTES);
        if (bodyText === null) continue;

        const body = JSON.parse(bodyText);
        if (accept(body)) return body;
      }
    } catch {
      // Try the next protocol.
    }
  }

  return null;
}

/** Check that a SoundTime instance is reachable and reports itself healthy. */
export async function checkNodeHealth(domain) {
  const body = await fetchEndpoint(domain, "/healthz", (value) => value?.status === "ok");
  return body !== null;
}

/** Fetch fresh metadata and statistics from a SoundTime instance. */
export async function fetchNodeInfo(domain) {
  return fetchEndpoint(domain, "/api/nodeinfo");
}

/** Check nodes in small concurrent batches and group each batch's D1 writes. */
export async function runHealthChecks(env) {
  await env.DB.prepare("DELETE FROM challenges WHERE expires_at < datetime('now')").run();

  const { results: nodes = [] } = await env.DB.prepare("SELECT * FROM nodes").all();
  console.log(`[health] checking ${nodes.length} nodes...`);

  for (let offset = 0; offset < nodes.length; offset += HEALTH_CHECK_CONCURRENCY) {
    const batch = nodes.slice(offset, offset + HEALTH_CHECK_CONCURRENCY);
    const writes = [];

    await Promise.all(
      batch.map(async (node) => {
        const isHealthy = await checkNodeHealth(node.domain);

        if (isHealthy) {
          const info = await fetchNodeInfo(node.domain);

          writes.push(
            env.DB.prepare(`
              UPDATE nodes SET
                is_online = 1,
                last_healthy = datetime('now'),
                last_seen = datetime('now'),
                down_since = NULL,
                track_count = COALESCE(?, track_count),
                user_count = COALESCE(?, user_count),
                version = COALESCE(?, version),
                p2p_enabled = COALESCE(?, p2p_enabled),
                p2p_node_id = COALESCE(?, p2p_node_id),
                name = COALESCE(?, name),
                open_registration = COALESCE(?, open_registration)
              WHERE id = ?
            `).bind(
              safeCounter(info?.track_count, null),
              safeCounter(info?.user_count, null),
              truncate(info?.version || null, 32),
              info?.p2p_enabled != null ? (info.p2p_enabled ? 1 : 0) : null,
              truncate(info?.p2p_node_id || null, 256),
              truncate(info?.name || null, 100),
              info?.open_registration != null ? (info.open_registration ? 1 : 0) : null,
              node.id,
            ),
          );

          if (!node.is_online) {
            console.log(`[health] ✅ ${node.domain} is back online`);
          }
          return;
        }

        if (node.is_online) {
          console.log(`[health] ❌ ${node.domain} went offline`);
          writes.push(
            env.DB.prepare(`
              UPDATE nodes SET is_online = 0, down_since = datetime('now')
              WHERE id = ?
            `).bind(node.id),
          );
        }

        if (node.down_since) {
          const downSince = new Date(`${node.down_since}Z`).getTime();
          const hoursDown = (Date.now() - downSince) / (1000 * 60 * 60);

          if (hoursDown >= REMOVAL_THRESHOLD_HOURS) {
            console.log(
              `[health] 🗑️  removing ${node.domain} (down for ${Math.round(hoursDown)}h)`,
            );
            writes.push(env.DB.prepare("DELETE FROM nodes WHERE id = ?").bind(node.id));
          }
        }
      }),
    );

    if (writes.length > 0) {
      await env.DB.batch(writes);
    }
  }

  console.log("[health] checks complete");
}
