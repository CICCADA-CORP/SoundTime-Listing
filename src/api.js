import { checkNodeHealth, fetchNodeInfo } from "./health.js";
import {
  cleanDomain,
  fetchHost,
  generateToken,
  isValidDomain,
  json,
  readBodyLimited,
  safeCounter,
  splitDomainPort,
  truncate,
} from "./utils.js";

const MAX_ANNOUNCE_BODY_BYTES = 16 * 1024;
const CHALLENGE_PATH = "/.well-known/soundtime-listing-challenge";
const CHALLENGE_TIMEOUT_MS = 8000;
const MAX_CHALLENGE_RESPONSE_BYTES = 4 * 1024;
const CHALLENGE_USER_AGENT = "SoundTime-Listing/2.0";
const REGISTRATION_MESSAGE =
  "Save this token! You need it for future heartbeats and to remove your node.";

const NODE_COLUMNS = `
  id, domain, name, description, version, track_count, user_count,
  open_registration, p2p_enabled, p2p_node_id, country,
  first_seen, last_seen, last_healthy, is_online, down_since
`;

function asPublicNode(node) {
  return {
    ...node,
    open_registration: !!node.open_registration,
    p2p_enabled: !!node.p2p_enabled,
    is_online: !!node.is_online,
  };
}

function normalizeDomain(domain) {
  const { host, port } = splitDomainPort(cleanDomain(domain));
  const normalizedHost = host.toLowerCase();
  return port === null ? normalizedHost : `${normalizedHost}:${port}`;
}

function domainFromPath(pathname) {
  const match = pathname.match(/^\/api\/nodes\/([^/]+)\/?$/);
  return match ? normalizeDomain(decodeURIComponent(match[1])) : null;
}

async function announce(request, env) {
  let bodyText;
  try {
    bodyText = await readBodyLimited(request, MAX_ANNOUNCE_BODY_BYTES);
  } catch {
    return json({ error: "invalid JSON" }, 400);
  }

  if (bodyText === null) {
    return json({ error: "payload too large" }, 413);
  }

  let body;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return json({ error: "invalid JSON" }, 400);
  }

  const { domain, name, description, version, token } = body ?? {};

  if (!domain || typeof domain !== "string") {
    return json({ error: "domain is required" }, 400);
  }

  const domainName = normalizeDomain(domain);
  if (!isValidDomain(domainName)) {
    return json({ error: "invalid domain" }, 400);
  }

  if (token) {
    const node = await env.DB.prepare("SELECT * FROM nodes WHERE token = ?")
      .bind(token)
      .first();

    if (!node) {
      return json({ error: "invalid token" }, 401);
    }

    if (node.domain !== domainName) {
      return json({ error: "token does not match domain" }, 403);
    }

    const info = await fetchNodeInfo(domainName);

    await env.DB.prepare(`
      UPDATE nodes SET
        name = ?,
        description = ?,
        version = ?,
        track_count = ?,
        user_count = ?,
        open_registration = ?,
        p2p_enabled = ?,
        p2p_node_id = ?,
        last_seen = datetime('now'),
        last_healthy = datetime('now'),
        is_online = 1,
        down_since = NULL
      WHERE token = ?
    `).bind(
      truncate(name || info?.name || node.name || "", 100),
      truncate(description || info?.description || node.description || "", 500),
      truncate(version || info?.version || node.version || "", 32),
      safeCounter(info?.track_count, node.track_count),
      safeCounter(info?.user_count, node.user_count),
      (info?.open_registration ?? node.open_registration ?? 1) ? 1 : 0,
      info?.p2p_enabled ? 1 : 0,
      truncate(info?.p2p_node_id || node.p2p_node_id || null, 256),
      token,
    ).run();

    return json({ status: "updated", id: node.id, domain: domainName });
  }

  const existing = await env.DB.prepare("SELECT * FROM nodes WHERE domain = ?")
    .bind(domainName)
    .first();

  if (existing) {
    return json(
      {
        error: "domain already registered",
        hint: "Include the token from your initial registration to update.",
      },
      409,
    );
  }

  if (!(await checkNodeHealth(domainName))) {
    return json(
      {
        error: "node is not reachable",
        hint: `Could not reach ${domainName}. Ensure your instance is online and accessible.`,
      },
      422,
    );
  }

  const info = await fetchNodeInfo(domainName);
  const newToken = generateToken();
  const id = crypto.randomUUID();

  await env.DB.prepare(`
    INSERT INTO nodes (id, domain, name, description, version, track_count, user_count,
                       open_registration, p2p_enabled, p2p_node_id, token)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    domainName,
    truncate(name || info?.name || "", 100),
    truncate(description || info?.description || "", 500),
    truncate(version || info?.version || "", 32),
    safeCounter(info?.track_count, 0),
    safeCounter(info?.user_count, 0),
    (info?.open_registration ?? 1) ? 1 : 0,
    info?.p2p_enabled ? 1 : 0,
    truncate(info?.p2p_node_id || null, 256),
    newToken,
  ).run();

  return json(
    {
      status: "registered",
      id,
      domain: domainName,
      token: newToken,
      message: REGISTRATION_MESSAGE,
    },
    201,
  );
}

async function parseV2Request(request) {
  let bodyText;
  try {
    bodyText = await readBodyLimited(request, MAX_ANNOUNCE_BODY_BYTES);
  } catch {
    return { response: json({ error: "invalid JSON" }, 400) };
  }

  if (bodyText === null) {
    return { response: json({ error: "payload too large" }, 413) };
  }

  try {
    return { body: JSON.parse(bodyText) };
  } catch {
    return { response: json({ error: "invalid JSON" }, 400) };
  }
}

function validateV2Domain(domain) {
  if (!domain || typeof domain !== "string") {
    return { response: json({ error: "domain is required" }, 400) };
  }

  const domainName = normalizeDomain(domain);
  if (!isValidDomain(domainName)) {
    return { response: json({ error: "invalid domain" }, 400) };
  }

  return { domainName };
}

async function issueChallenge(request, env) {
  const parsed = await parseV2Request(request);
  if (parsed.response) return parsed.response;

  const { domain, name, description, version } = parsed.body ?? {};
  const validated = validateV2Domain(domain);
  if (validated.response) return validated.response;
  const { domainName } = validated;

  const existing = await env.DB.prepare("SELECT * FROM nodes WHERE domain = ?")
    .bind(domainName)
    .first();

  if (existing) {
    return json(
      {
        error: "domain already registered",
        hint: "Include the token from your initial registration to update.",
      },
      409,
    );
  }

  const nonce = generateToken();
  await env.DB.prepare(`
    INSERT INTO challenges (domain, nonce, name, description, version, expires_at)
    VALUES (?, ?, ?, ?, ?, datetime('now', '+10 minutes'))
    ON CONFLICT(domain) DO UPDATE SET
      nonce = excluded.nonce,
      name = excluded.name,
      description = excluded.description,
      version = excluded.version,
      expires_at = excluded.expires_at
  `).bind(domainName, nonce, name || "", description || "", version || "").run();

  const { expires_at: expiresAt } = await env.DB.prepare(
    "SELECT expires_at FROM challenges WHERE domain = ?",
  ).bind(domainName).first();

  return json({
    status: "challenge_issued",
    domain: domainName,
    nonce,
    expires_at: expiresAt,
    instructions: `Publish this nonce at https://${domainName}${CHALLENGE_PATH} then call /api/v2/announce/verify`,
  });
}

function verificationFailed() {
  return json(
    {
      error: "domain verification failed",
      hint: "Ensure the nonce is published at the well-known path and try again",
    },
    403,
  );
}

async function verifyChallenge(request, env) {
  const parsed = await parseV2Request(request);
  if (parsed.response) return parsed.response;

  const validated = validateV2Domain(parsed.body?.domain);
  if (validated.response) return validated.response;
  const { domainName } = validated;

  const challenge = await env.DB.prepare(`
    SELECT *, expires_at < datetime('now') AS is_expired
    FROM challenges WHERE domain = ?
  `).bind(domainName).first();

  if (!challenge) {
    return json({ error: "no pending challenge for this domain" }, 404);
  }

  if (challenge.is_expired) {
    await env.DB.prepare("DELETE FROM challenges WHERE domain = ?").bind(domainName).run();
    return json(
      { error: "challenge expired", hint: "Request a new challenge" },
      410,
    );
  }

  let publishedNonce;
  try {
    // The sslip.io mapping avoids Workers error 1003 for IP literals. HTTPS
    // certificate validation keeps v2 intended for TLS hostnames; v1 supports IPs.
    const response = await fetch(`https://${fetchHost(domainName)}${CHALLENGE_PATH}`, {
      signal: AbortSignal.timeout(CHALLENGE_TIMEOUT_MS),
      headers: { "User-Agent": CHALLENGE_USER_AGENT },
    });
    if (!response.ok) return verificationFailed();

    publishedNonce = await readBodyLimited(response, MAX_CHALLENGE_RESPONSE_BYTES);
    if (publishedNonce === null) return verificationFailed();
  } catch {
    return verificationFailed();
  }

  if (publishedNonce.trim() !== challenge.nonce) return verificationFailed();

  await env.DB.prepare("DELETE FROM challenges WHERE domain = ?").bind(domainName).run();

  const info = await fetchNodeInfo(domainName);
  const newToken = generateToken();
  const id = crypto.randomUUID();

  await env.DB.prepare(`
    INSERT INTO nodes (id, domain, name, description, version, track_count, user_count,
                       open_registration, p2p_enabled, p2p_node_id, token)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    domainName,
    truncate(challenge.name || info?.name || "", 100),
    truncate(challenge.description || info?.description || "", 500),
    truncate(challenge.version || info?.version || "", 32),
    safeCounter(info?.track_count, 0),
    safeCounter(info?.user_count, 0),
    (info?.open_registration ?? 1) ? 1 : 0,
    info?.p2p_enabled ? 1 : 0,
    truncate(info?.p2p_node_id || null, 256),
    newToken,
  ).run();

  return json(
    {
      status: "registered",
      id,
      domain: domainName,
      token: newToken,
      message: REGISTRATION_MESSAGE,
    },
    201,
  );
}

async function listNodes(request, env) {
  const includeOffline = new URL(request.url).searchParams.get("include_offline") === "true";
  const where = includeOffline ? "" : "WHERE is_online = 1";
  const order = includeOffline
    ? "ORDER BY is_online DESC, track_count DESC"
    : "ORDER BY track_count DESC";

  const { results: nodes = [] } = await env.DB.prepare(`
    SELECT ${NODE_COLUMNS} FROM nodes ${where} ${order}
  `).all();

  return json({ total: nodes.length, nodes: nodes.map(asPublicNode) });
}

async function getNode(env, domainName) {
  const node = await env.DB.prepare(`
    SELECT ${NODE_COLUMNS} FROM nodes WHERE domain = ?
  `).bind(domainName).first();

  return node ? json(asPublicNode(node)) : json({ error: "node not found" }, 404);
}

async function deleteNode(request, env, domainName) {
  const token = request.headers.get("authorization")?.replace("Bearer ", "");
  if (!token) {
    return json({ error: "token required" }, 401);
  }

  const node = await env.DB.prepare("SELECT * FROM nodes WHERE domain = ? AND token = ?")
    .bind(domainName, token)
    .first();

  if (!node) {
    return json({ error: "node not found or invalid token" }, 404);
  }

  await env.DB.prepare("DELETE FROM nodes WHERE id = ?").bind(node.id).run();
  return json({ status: "removed", domain: domainName });
}

async function stats(env) {
  const row = await env.DB.prepare(`
    SELECT
      COUNT(*) AS total_nodes,
      COALESCE(SUM(CASE WHEN is_online = 1 THEN 1 ELSE 0 END), 0) AS online_nodes,
      COALESCE(TOTAL(CASE WHEN typeof(track_count) = 'integer' AND track_count BETWEEN 0 AND 1000000000 THEN track_count ELSE 0 END), 0) AS total_tracks,
      COALESCE(TOTAL(CASE WHEN typeof(user_count) = 'integer' AND user_count BETWEEN 0 AND 1000000000 THEN user_count ELSE 0 END), 0) AS total_users
    FROM nodes
  `).first();

  return json({
    ...row,
    total_tracks: Math.round(Number(row.total_tracks)),
    total_users: Math.round(Number(row.total_users)),
  });
}

export async function handleApi(request, env) {
  const { pathname } = new URL(request.url);
  const method = request.method;

  if (method === "POST" && (pathname === "/api/announce" || pathname === "/api/announce/")) {
    return announce(request, env);
  }

  if (
    method === "POST" &&
    (pathname === "/api/v2/announce/challenge" || pathname === "/api/v2/announce/challenge/")
  ) {
    return issueChallenge(request, env);
  }

  if (
    method === "POST" &&
    (pathname === "/api/v2/announce/verify" || pathname === "/api/v2/announce/verify/")
  ) {
    return verifyChallenge(request, env);
  }

  if (method === "GET" && (pathname === "/api/nodes" || pathname === "/api/nodes/")) {
    return listNodes(request, env);
  }

  if (method === "GET" && (pathname === "/api/stats" || pathname === "/api/stats/")) {
    return stats(env);
  }

  const domainName = domainFromPath(pathname);
  if (domainName !== null && method === "GET") {
    return getNode(env, domainName);
  }
  if (domainName !== null && method === "DELETE") {
    return deleteNode(request, env, domainName);
  }

  return json({ error: "not found" }, 404);
}
