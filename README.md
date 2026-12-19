# SoundTime Listing

Public directory of [SoundTime](https://github.com/CICCADA-CORP/SoundTime) instances.

A Cloudflare Worker (backend 2.0.0) serves the directory SPA, a small JSON API and a cron-triggered health checker. Nodes self-register, send heartbeats with their token, are checked every 5 minutes, and are removed automatically after 48 hours offline. There are no runtime npm dependencies: the Worker uses Web APIs plus a single D1 database.

---

## Architecture

```
Browser (directory SPA, FR/EN, dark/light theme)
   │ HTTPS
   ▼
Cloudflare Worker — list.soundtime.app (src/index.js)
   │
   ├── /api/* ──────▶ src/api.js ──▶ D1 database "soundtime-listing" (binding DB)
   │
   ├── other paths ─▶ env.ASSETS (public/, SPA fallback for unknown paths)
   │
   └── Cron */5 * * * * ─▶ src/health.js (runHealthChecks)
                             ├── GET /healthz        on each node (https, then http)
                             ├── GET /api/nodeinfo   on each healthy node
                             ├── UPDATE / DELETE rows in D1
                             └── DELETE expired domain-ownership challenges
```

| Component | Path | Role |
|---|---|---|
| Worker entry | `src/index.js` | Exports `fetch` and `scheduled`. Routes `/api/*` to the API handlers (with CORS preflight), serves static assets for everything else. |
| API handlers | `src/api.js` | Domain-ownership challenges, registration/heartbeat (`announce`), node list, node detail, deletion, aggregate stats. |
| Health checks | `src/health.js` | Probes `/healthz` then `/api/nodeinfo`, updates online/offline state and metadata, purges nodes down for 48 h and expired challenges. |
| Utilities | `src/utils.js` | Domain cleanup/validation, text truncation, token/nonce generation, JSON responses and shared API headers. |
| Database schema | `migrations/0001_init.sql`, `migrations/0002_create_challenges.sql` | `nodes` and domain-ownership `challenges` tables, with their indexes. |
| Frontend | `public/` | Vanilla JS SPA (~58 KB of assets, no build step): `index.html`, `app.js`, `i18n.js` (EN/FR), `style.css`, `favicon.svg`. |
| Worker config | `wrangler.jsonc` | D1 binding `DB`, `ASSETS` binding with single-page-application fallback, cron `*/5 * * * *`, custom domain `list.soundtime.app`, observability. |
| Tests | `tests/`, `vitest.config.js` | Vitest with `@cloudflare/vitest-pool-workers` and an in-memory D1 database. |

Tooling requires Node.js >= 20. Dev dependencies are `wrangler`, `vitest` and `@cloudflare/vitest-pool-workers`.

---

## Quick start (local)

```bash
npm install
npx wrangler d1 migrations apply soundtime-listing --local
npm run dev
```

Open <http://localhost:8787>. `npm run dev` runs `wrangler dev`, which serves the Worker, the static assets and a local D1 database (state is kept in `.wrangler/`, which is gitignored). The API is available under `http://localhost:8787/api/...`.

---

## Deployment

The Worker is configured for the custom domain `list.soundtime.app`, which requires the `soundtime.app` zone to be active on the same Cloudflare account. If you use another domain, change the `routes` entry in `wrangler.jsonc`.

1. **Authenticate Wrangler**

   ```bash
   npx wrangler login
   ```

2. **Create the production D1 database**

   ```bash
   npm run db:create
   ```

   This runs `wrangler d1 create soundtime-listing` and prints a `database_id`. Copy that value into `wrangler.jsonc`, replacing `PLACEHOLDER_REPLACE_AFTER_CREATE`.

3. **Apply migrations to the production database**

   ```bash
   npm run db:migrate -- --remote
   ```

   This is equivalent to `npx wrangler d1 migrations apply soundtime-listing --remote`.

4. **Deploy**

   ```bash
   npm run deploy
   ```

   `wrangler deploy` uploads the Worker and static assets, registers the 5-minute cron trigger, and attaches the custom domain. Because the route uses `custom_domain: true`, Cloudflare creates the DNS record and provisions the TLS certificate automatically; the certificate can take about a minute to become active.

To stream production logs, run `npm run tail` (`wrangler tail`).

### npm scripts

| Script | Runs | Purpose |
|---|---|---|
| `npm run dev` | `wrangler dev` | Local Worker + assets on port 8787 |
| `npm run deploy` | `wrangler deploy` | Deploy Worker, assets, cron trigger and custom domain |
| `npm run db:create` | `wrangler d1 create soundtime-listing` | Create the production D1 database |
| `npm run db:migrate` | `wrangler d1 migrations apply soundtime-listing` | Apply D1 migrations (append `-- --remote` for production; local quick start uses the explicit `--local` command above) |
| `npm test` | `vitest run` | Run the test suite |
| `npm run tail` | `wrangler tail` | Stream live Worker logs |

---

## API

Base URL: `https://list.soundtime.app` (locally `http://localhost:8787`).

All API endpoints live under `/api/` and return JSON. JSON responses include `Content-Type: application/json; charset=utf-8`, `Access-Control-Allow-Origin: *` and `Cache-Control: no-store`. `OPTIONS /api/*` returns `204 No Content` with `Access-Control-Allow-Methods: GET,POST,DELETE` and `Access-Control-Allow-Headers: Content-Type,Authorization`. Unknown `/api/*` paths or methods return `404 {"error":"not found"}`; unexpected handler exceptions return `500 {"error":"internal server error"}`.

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v2/announce/challenge` | None | Issue a 10-minute domain-ownership nonce (recommended registration flow) |
| `POST` | `/api/v2/announce/verify` | Published nonce | Verify domain ownership and register the node |
| `POST` | `/api/announce` | None on first registration; token in body for heartbeat/update | Register a node or send a heartbeat (legacy v1 flow, still supported) |
| `GET` | `/api/nodes` | None | List online nodes; `?include_offline=true` includes offline nodes |
| `GET` | `/api/nodes/:domain` | None | Get a single node (online or offline) |
| `DELETE` | `/api/nodes/:domain` | `Authorization: Bearer <token>` | Remove a node |
| `GET` | `/api/stats` | None | Aggregate counts across all nodes |
| `OPTIONS` | `/api/*` | None | CORS preflight (`204`) |

### API v2 — Domain ownership challenge (recommended)

The v2 registration flow proves control of the node's HTTPS origin before adding it to the directory. It accepts the same `domain`, `name`, `description` and `version` metadata as v1, uses the same 16 KiB request-body limit and domain cleanup/validation, and returns the same registration token. Requesting a challenge does **not** create a node. The legacy `POST /api/announce` flow below remains supported for existing instances.

#### 1. Request a challenge

```bash
curl -X POST https://list.soundtime.app/api/v2/announce/challenge \
  -H "Content-Type: application/json" \
  -d '{
    "domain": "music.example.com",
    "name": "My SoundTime Instance",
    "description": "A community music server",
    "version": "2.0.0"
  }'
```

**`200 OK`**

```json
{
  "status": "challenge_issued",
  "domain": "music.example.com",
  "nonce": "9f3c1d7a4b2e6f08c5a9d1e4b7f2c6a8d0e3f5b7c9a1d2e4f6b8c0a2d4e6f8b1",
  "expires_at": "2026-12-19 12:45:00",
  "instructions": "Publish this nonce at https://music.example.com/.well-known/soundtime-listing-challenge then call /api/v2/announce/verify"
}
```

The nonce is 32 random bytes encoded as 64 lowercase hex characters and expires after 10 minutes. Requesting another challenge for the same unregistered domain replaces the previous nonce and metadata. A domain already present in `nodes` returns `409`, just as in v1.

#### 2. Publish and check the nonce

Configure the HTTPS origin for `music.example.com` to serve the exact nonce as plain text at `/.well-known/soundtime-listing-challenge`. Surrounding whitespace is accepted. Then confirm that the published value matches the response above:

```bash
curl --fail https://music.example.com/.well-known/soundtime-listing-challenge
```

The listing Worker fetches this proof over **HTTPS only** (no HTTP fallback), with an 8-second timeout, `User-Agent: SoundTime-Listing/2.0`, and a 4 KiB response-body limit.

#### 3. Verify ownership and register

```bash
curl -X POST https://list.soundtime.app/api/v2/announce/verify \
  -H "Content-Type: application/json" \
  -d '{"domain":"music.example.com"}'
```

After an exact nonce match, the Worker consumes the challenge, fetches `/api/nodeinfo` on a best-effort basis, inserts the node using the challenge metadata, and returns **`201 Created`** with the same body as v1 registration:

```json
{
  "status": "registered",
  "id": "3f1c2a9e-7b64-4d5e-9a10-2c8f6e4b1d77",
  "domain": "music.example.com",
  "token": "9f3c1d7a4b2e6f08c5a9d1e4b7f2c6a8d0e3f5b7c9a1d2e4f6b8c0a2d4e6f8b1",
  "message": "Save this token! You need it for future heartbeats and to remove your node."
}
```

Save the token for subsequent v1 heartbeats and deletion. Verification failures leave the challenge available for another attempt until it expires. Expired challenges are also purged by the cron health-check pass. Challenge issuance can be rate-limited at the Cloudflare WAF layer.

| Status | Body | When |
|---|---|---|
| `200` | `{"status":"challenge_issued","domain":"music.example.com","nonce":"<64-hex>","expires_at":"<UTC>","instructions":"..."}` | Challenge issued or replaced |
| `201` | Same registration body as v1 | Ownership proved and node inserted |
| `400` | `{"error":"domain is required"}` or `{"error":"invalid domain"}` | Missing or invalid domain |
| `403` | `{"error":"domain verification failed","hint":"Ensure the nonce is published at the well-known path and try again"}` | Proof URL unreachable, non-successful, oversized, or nonce mismatch |
| `404` | `{"error":"no pending challenge for this domain"}` | Verify called without a pending challenge |
| `409` | `{"error":"domain already registered","hint":"Include the token from your initial registration to update."}` | Challenge requested for a registered domain |
| `410` | `{"error":"challenge expired","hint":"Request a new challenge"}` | Challenge expired; its row is deleted |

### `POST /api/announce` — Register or heartbeat

This v1 endpoint remains supported without a domain-ownership challenge, both for first registration and for token-based heartbeats. New integrations should prefer the v2 challenge flow above.

JSON request body:

| Field | Type | Required | Notes |
|---|---|---|---|
| `domain` | string | Yes | Node hostname or IPv4 address, with an optional port. A leading `http://` or `https://` and one trailing `/` are stripped before validation. The host is at most 253 characters and is lowercased before storage; the port is preserved and must be a canonical integer from 1 to 65535 without leading zeros. Paths, whitespace and IPv6 are rejected. |
| `name` | string | No | Display name, max 100 characters. Longer values are truncated. Falls back to the value from `/api/nodeinfo`, then the stored value (on update). |
| `description` | string | No | Max 500 characters, truncated. Falls back to `/api/nodeinfo`, then the stored value (on update). |
| `version` | string | No | SoundTime version, max 32 characters, truncated. Falls back to `/api/nodeinfo`, then the stored value (on update). |
| `token` | string | No | Omit on first registration. Include the token returned at registration to update/heartbeat an existing node. Tokens are 64 lowercase hex characters (32 random bytes). |

The domain may include an optional port (e.g. `music.example.com:8880` or `203.0.113.10:8880`). The listing probes `https://` then `http://` on that host:port; local `localhost` and `127.0.0.1` targets use HTTP only.

IPv4 literal domains (e.g. `203.0.113.10` or `203.0.113.10:8880`) are supported: health checks and metadata fetches resolve through an sslip.io DNS mapping (Cloudflare Workers cannot fetch raw IP URLs). Hostnames are recommended for HTTPS.

#### First registration

Without a `token`, the handler:

1. Checks that `domain` is not already registered (otherwise returns `409`). This check runs **before** the reachability check.
2. Calls `GET /healthz` on the node; if it is not reachable/healthy, returns `422` and nothing is stored.
3. Best-effort fetches `GET /api/nodeinfo` to populate name, description, version, track/user counts, `open_registration`, `p2p_enabled` and `p2p_node_id` (if the request body supplies `name`/`description`/`version`, those take precedence; if `/api/nodeinfo` is unavailable, defaults are used and registration still succeeds).
4. Inserts the node as online, generates a new token and returns `201`.

```bash
curl -X POST https://list.soundtime.app/api/announce \
  -H "Content-Type: application/json" \
  -d '{
    "domain": "music.example.com",
    "name": "My SoundTime Instance",
    "description": "A community music server",
    "version": "2.0.0"
  }'
```

**`201 Created`**

```json
{
  "status": "registered",
  "id": "3f1c2a9e-7b64-4d5e-9a10-2c8f6e4b1d77",
  "domain": "music.example.com",
  "token": "9f3c1d7a4b2e6f08c5a9d1e4b7f2c6a8d0e3f5b7c9a1d2e4f6b8c0a2d4e6f8b1",
  "message": "Save this token! You need it for future heartbeats and to remove your node."
}
```

The `token` is returned only on this first registration — it is never exposed by `GET /api/nodes`, `GET /api/nodes/:domain` or `GET /api/stats`, and cannot be retrieved again. Keep it secret; you need it for heartbeats and to delete your node.

#### Heartbeat / update

Including a `token` looks up the node by token, rejects unknown tokens (`401`) and tokens belonging to another domain (`403`), fetches `/api/nodeinfo` (best effort), and updates the stored metadata using the body value first, then `/api/nodeinfo`, then the existing value. It sets `is_online = 1`, `last_seen = now`, `last_healthy = now` and clears `down_since`. The heartbeat path does not call `/healthz`; the cron health check verifies reachability afterwards.

```bash
curl -X POST https://list.soundtime.app/api/announce \
  -H "Content-Type: application/json" \
  -d '{
    "domain": "music.example.com",
    "token": "9f3c1d7a4b2e6f08c5a9d1e4b7f2c6a8d0e3f5b7c9a1d2e4f6b8c0a2d4e6f8b1"
  }'
```

**`200 OK`**

```json
{
  "status": "updated",
  "id": "3f1c2a9e-7b64-4d5e-9a10-2c8f6e4b1d77",
  "domain": "music.example.com"
}
```

#### Responses and errors

| Status | Body | When |
|---|---|---|
| `201` | `{"status":"registered","id":"<uuid>","domain":"music.example.com","token":"<64-hex>","message":"Save this token! You need it for future heartbeats and to remove your node."}` | New node registered |
| `200` | `{"status":"updated","id":"<uuid>","domain":"music.example.com"}` | Heartbeat accepted (token provided) |
| `400` | `{"error":"domain is required"}` | `domain` is missing, empty or not a string — or the request body is not valid JSON |
| `400` | `{"error":"invalid domain"}` | `domain` fails validation (invalid port, path, whitespace, leading/trailing hyphen, label > 63 chars, host > 253 chars, …) |
| `401` | `{"error":"invalid token"}` | A `token` was supplied but matches no stored node |
| `403` | `{"error":"token does not match domain"}` | The token is valid but belongs to a different `domain` |
| `409` | `{"error":"domain already registered","hint":"Include the token from your initial registration to update."}` | The domain exists and no `token` was sent |
| `422` | `{"error":"node is not reachable","hint":"Could not reach music.example.com. Ensure your instance is online and accessible."}` | `/healthz` failed during a new registration |
| `500` | `{"error":"internal server error"}` | Unhandled exception (logged to the Worker console) |

**`400 Bad Request` — invalid domain**

```json
{
  "error": "invalid domain"
}
```

**`401 Unauthorized` — unknown token**

```json
{
  "error": "invalid token"
}
```

**`403 Forbidden` — token belongs to another domain**

```json
{
  "error": "token does not match domain"
}
```

**`409 Conflict` — domain already registered**

```json
{
  "error": "domain already registered",
  "hint": "Include the token from your initial registration to update."
}
```

**`422 Unprocessable Entity` — node unreachable on first registration**

```json
{
  "error": "node is not reachable",
  "hint": "Could not reach music.example.com. Ensure your instance is online and accessible."
}
```

#### Validation summary

| Field | Limit | Behaviour over limit |
|---|---|---|
| `domain` | Host up to 253 characters, valid hostname or IPv4 address, optional port 1–65535 without leading zeros | Rejected with `400 {"error":"invalid domain"}` |
| `name` | 100 characters | Silently truncated |
| `description` | 500 characters | Silently truncated |
| `version` | 32 characters | Silently truncated |

`localhost` and `127.0.0.1`, including forms with an optional port such as `localhost:8787`, are accepted as domains and are probed over plain HTTP only. The host is lowercased before storage and comparison; the numeric port is preserved.

### `GET /api/nodes` — List nodes

By default only online nodes (`is_online = 1`) are returned, ordered by `track_count` descending. With `?include_offline=true` (only the exact string `true` enables it), all nodes are returned, ordered by `is_online` descending then `track_count` descending. `total` is the number of nodes in the response.

```bash
curl "https://list.soundtime.app/api/nodes?include_offline=true"
```

**`200 OK`**

```json
{
  "total": 2,
  "nodes": [
    {
      "id": "3f1c2a9e-7b64-4d5e-9a10-2c8f6e4b1d77",
      "domain": "music.example.com",
      "name": "My SoundTime Instance",
      "description": "A community music server",
      "version": "2.0.0",
      "track_count": 1240,
      "user_count": 37,
      "open_registration": true,
      "p2p_enabled": false,
      "p2p_node_id": null,
      "country": null,
      "first_seen": "2026-12-18 09:12:03",
      "last_seen": "2026-12-19 08:45:10",
      "last_healthy": "2026-12-19 08:45:10",
      "is_online": true,
      "down_since": null
    },
    {
      "id": "b8e4d2c1-5a36-4f7e-8c92-1d3a5e7f9b02",
      "domain": "offline.example.org",
      "name": "Offline Instance",
      "description": "Temporarily down",
      "version": "2.0.0",
      "track_count": 310,
      "user_count": 4,
      "open_registration": false,
      "p2p_enabled": true,
      "p2p_node_id": "st-peer-42",
      "country": null,
      "first_seen": "2026-12-01 12:00:00",
      "last_seen": "2026-12-18 22:10:05",
      "last_healthy": "2026-12-18 22:10:05",
      "is_online": false,
      "down_since": "2026-12-18 22:15:00"
    }
  ]
}
```

Public node fields (the `token` column is never included):

| Field | Type | Description |
|---|---|---|
| `id` | string (UUID) | Internal node identifier |
| `domain` | string | Registered hostname |
| `name` | string | Display name |
| `description` | string | Short description |
| `version` | string | Reported SoundTime version |
| `track_count` | integer | Track count reported by `/api/nodeinfo` (default `0`) |
| `user_count` | integer | User count reported by `/api/nodeinfo` (default `0`) |
| `open_registration` | boolean | Whether the node accepts registrations (default `true` on first registration) |
| `p2p_enabled` | boolean | Whether P2P is enabled (default `false`) |
| `p2p_node_id` | string \| null | P2P node identifier, if reported |
| `country` | string \| null | Reserved in the schema; not currently populated by the Worker |
| `first_seen` | string | First registration timestamp (UTC, `YYYY-MM-DD HH:MM:SS`) |
| `last_seen` | string | Last heartbeat or successful health check timestamp (UTC) |
| `last_healthy` | string | Last successful health check or heartbeat timestamp (UTC) |
| `is_online` | boolean | Current online state |
| `down_since` | string \| null | UTC timestamp when the node went offline; `null` while online |

Timestamps use SQLite `datetime('now')` format (UTC, no timezone suffix).

### `GET /api/nodes/:domain` — Node details

Returns the node object directly (no `total`/`nodes` wrapper), whether it is online or offline. The path segment is URL-decoded and passed through the same scheme/trailing-slash cleanup as `domain`.

```bash
curl https://list.soundtime.app/api/nodes/music.example.com
```

**`200 OK`**

```json
{
  "id": "3f1c2a9e-7b64-4d5e-9a10-2c8f6e4b1d77",
  "domain": "music.example.com",
  "name": "My SoundTime Instance",
  "description": "A community music server",
  "version": "2.0.0",
  "track_count": 1240,
  "user_count": 37,
  "open_registration": true,
  "p2p_enabled": false,
  "p2p_node_id": null,
  "country": null,
  "first_seen": "2026-12-18 09:12:03",
  "last_seen": "2026-12-19 08:45:10",
  "last_healthy": "2026-12-19 08:45:10",
  "is_online": true,
  "down_since": null
}
```

**`404 Not Found`**

```json
{
  "error": "node not found"
}
```

### `DELETE /api/nodes/:domain` — Remove a node

Requires `Authorization: Bearer <token>`. The header's `Bearer ` prefix is stripped and the token must match the given domain.

- Missing token: `401 {"error":"token required"}`
- Unknown domain or wrong token: `404 {"error":"node not found or invalid token"}` (an invalid token is reported as `404`, not `401`)

```bash
curl -X DELETE https://list.soundtime.app/api/nodes/music.example.com \
  -H "Authorization: Bearer 9f3c1d7a4b2e6f08c5a9d1e4b7f2c6a8d0e3f5b7c9a1d2e4f6b8c0a2d4e6f8b1"
```

**`200 OK`**

```json
{
  "status": "removed",
  "domain": "music.example.com"
}
```

The row and its token are permanently deleted. The domain can be registered again later (a fresh token and health check are required).

### `GET /api/stats` — Aggregate statistics

Counts and sums span **all** rows in the `nodes` table, including offline nodes. Missing sums are returned as `0`.

```bash
curl https://list.soundtime.app/api/stats
```

**`200 OK`**

```json
{
  "total_nodes": 2,
  "online_nodes": 1,
  "total_tracks": 1550,
  "total_users": 41
}
```

| Field | Description |
|---|---|
| `total_nodes` | Total rows in `nodes` (online + offline) |
| `online_nodes` | Rows with `is_online = 1` |
| `total_tracks` | Sum of `track_count` across all rows |
| `total_users` | Sum of `user_count` across all rows |

---

## SoundTime integration

In your SoundTime instance's admin panel, open the **Publish to Public Directory** section and set the listing server URL to:

```
https://list.soundtime.app
```

Current SoundTime integrations register via `POST /api/announce` and stay alive by sending periodic heartbeats (`POST /api/announce` with the saved token); this v1 flow remains supported. New integrations should use the recommended v2 ownership flow: `POST /api/v2/announce/challenge` → publish the returned nonce at `https://<domain>/.well-known/soundtime-listing-challenge` → `POST /api/v2/announce/verify`. The token returned at first registration must be stored by the instance for heartbeats and unregistering; keep it private.

The listing service probes your instance at its registered `domain`:

| Endpoint | Expected by listing | Notes |
|---|---|---|
| `GET /.well-known/soundtime-listing-challenge` | Plain-text nonce returned by the v2 challenge endpoint | Required only for v2 registration, over HTTPS, until the 10-minute challenge expires or verification succeeds. |
| `GET /healthz` | `200` with JSON `{"status":"ok"}` | Required for v1 first registration (`422` if this fails) and cron checks; not requested by the v2 verify handler. |
| `GET /api/nodeinfo` | JSON object with `name`, `description`, `version`, `track_count`, `user_count`, `open_registration`, `p2p_enabled`, `p2p_node_id` | Best effort: used to refresh metadata and stats. If unavailable, registration still succeeds with defaults and heartbeats keep existing values. |

The prober tries `https://` first and falls back to `http://` on the exact registered host:port (plain HTTP is used only for `localhost` and `127.0.0.1` domains, including optional ports). Make sure the instance is publicly reachable at the registered hostname and serves these endpoints.

---

## Node lifecycle

1. **Registration** — `POST /api/announce` without a `token`. The domain is validated, must not already exist, and must pass a `/healthz` check. Metadata is read from `/api/nodeinfo` (or the request body), the row is inserted as online, and a 64-character hex token is returned with the message: *"Save this token! You need it for future heartbeats and to remove your node."*
2. **Heartbeat** — `POST /api/announce` with `domain` + `token`. The node is immediately marked `is_online = 1`; `last_seen` and `last_healthy` are set to now, `down_since` is cleared, and metadata/counters are refreshed from the body and `/api/nodeinfo`. An unknown token returns `401`; a token for another domain returns `403`. The heartbeat path itself does not call `/healthz`.
3. **Health checks** — The cron trigger `*/5 * * * *` (every 5 minutes, 288 passes/day) runs `scheduled()` → `runHealthChecks()` over all rows, 8 nodes concurrently per batch with D1 writes grouped via `DB.batch`. For each node it requests `/healthz` (8 s timeout, `User-Agent: SoundTime-Listing/2.0`, `https` then `http` fallback):
   - **Healthy**: sets `is_online = 1`, `last_healthy = now`, `last_seen = now`, clears `down_since`, then fetches `/api/nodeinfo` and refreshes track/user counts, version (max 32 chars), name (max 100 chars), `open_registration`, `p2p_enabled` and `p2p_node_id` when those fields are present.
   - **Unreachable**: if the node was online, marks `is_online = 0` and records `down_since = now`. An already-offline node keeps its original `down_since`.
4. **Auto-removal** — Any node that is still unreachable when its `down_since` is at least 48 hours old is deleted during the health-check pass. A successful health check or a valid heartbeat clears `down_since`, resetting the 48-hour timer. Offline nodes remain visible via `?include_offline=true`, `GET /api/nodes/:domain` and `GET /api/stats` until deletion.

---

## Tests

```bash
npm test
```

`npm test` runs `vitest run`. Tests live in `tests/**/*.test.js` and execute inside the Workers runtime via the `@cloudflare/vitest-pool-workers` `cloudflareTest()` plugin (`vitest.config.js`). The config reads `wrangler.jsonc` and loads the SQL files in `migrations/` with `readD1Migrations`; they are exposed to tests through the `TEST_MIGRATIONS` binding and applied to an in-memory D1 database with `applyD1Migrations(env.DB, env.TEST_MIGRATIONS)`. Health-check tests stub outbound node requests with `vi.stubGlobal("fetch", ...)`, so no external network or production data is used.

---

## Free-plan limits

The directory fits on Cloudflare's free plan at small scale, with two limits to watch:

- **Cron subrequests**: a free-plan Cron Trigger invocation allows 50 subrequests. A healthy node needs 2 (`/healthz` + `/api/nodeinfo`), and protocol fallback can add more, so one pass can fully check roughly 25 nodes. Nodes beyond the cap may not be checked in that pass.
- **D1 writes**: the free plan includes 100,000 rows written per day. Each healthy node is updated once per cron pass, so with 288 passes/day the write budget is roughly 350 node updates per day before heartbeat writes.

If the directory grows beyond a few dozen nodes, upgrade to the Workers Paid plan (higher subrequest and D1 limits) or reduce the cron frequency.

---

## License

AGPL-3.0 — same as [SoundTime](https://github.com/CICCADA-CORP/SoundTime). See the [GNU AGPL-3.0 license text](https://www.gnu.org/licenses/agpl-3.0.html).
