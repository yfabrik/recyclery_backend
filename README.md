# Recyclerie Backend

Backend API for managing recyclerie (thrift store / recycling center) operations: inventory, donations, point of sale, cash sessions, gift cards, employee planning, and reporting.

Built with **Express 5**, **Sequelize**, and **TypeScript** (ESM).

# Recyclerie Backend

![tests](https://github.com/yfabrik/recyclery_backend/actions/workflows/unit-test.yml/badge.svg)

## Requirements

- [Node.js](https://nodejs.org/) **22+** (see `.nvmrc`; use `nvm use` if you use nvm)
- npm

## Quick start

```bash
cp .env.example .env
# Edit .env — at minimum set JWT_SECRET

npm install
npm run dev
```

The server listens on **http://0.0.0.0:5000**. API routes are under `/api`.

## Environment variables

Copy [`.env.example`](.env.example) to `.env`. The app **will not start** without `JWT_SECRET`.

| Variable                  | Required   | Description                                           |
| ------------------------- | ---------- | ----------------------------------------------------- |
| `JWT_SECRET`              | Yes        | Secret for signing JWT tokens                         |
| `NODE_ENV`                | No         | `development` (default), `test`, or `production`      |
| `DB_URL`                  | Production | MariaDB connection string (`mariadb://user:pass@host:3306/db`) |
| `DEFAULT_USERNAME`        | No         | Bootstrap admin username when DB is empty             |
| `DEFAULT_MAIL`            | No         | Bootstrap admin email                                 |
| `DEFAULT_PASS`            | No         | Bootstrap admin password                              |
| `RATE_LIMIT_WINDOW_MS`    | No         | Rate limit window in ms (default: 15 min)             |
| `RATE_LIMIT_MAX_REQUESTS` | No         | Max requests per IP per window (default: 1000)        |
| `RATE_LIMIT_WHITELIST`    | No         | Comma-separated IPs exempt from rate limiting         |

## Scripts

| Command        | Description                                      |
| -------------- | ------------------------------------------------ |
| `npm run dev`  | Start dev server with hot reload (`tsx --watch`) |
| `npm run jest` | Run tests (in-memory SQLite, `force: true` sync) |

## Database

- **Development:** MariaDB via `docker compose up -d` (see `docker-compose.yml`; local/dev, no replication)
- **Test:** in-memory SQLite (`db.sync` in tests only)
- **Production:** MariaDB **primary** (`docker-compose.prod.yml`). The API `DB_URL` points at this primary only — never at the replica.

### Production primary

MariaDB is published on `127.0.0.1:3306` only (not the public NIC). Binary logging and a replicator user are enabled. Copy [`.env.prod.example`](.env.prod.example) to `.env.prod` (gitignored) and set passwords.

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d
```

### Replica (other server)

A **live** copy of current data. Historical restore points are files on this host: daily physical snapshots (`mariadb-backup`, keep 30 days) and a gzipped SQL dump on the 1st (`mariadb-dump`, keep 12 months). Timezone is `Europe/Paris`. Do not run Chartbrew on the backup server.

The replica reaches the primary through an **SSH tunnel** sidecar (`MARIADB_MASTER_HOST=ssh-tunnel`). Primary MariaDB has no public 3306. Tunnel flaps pause replication until `autossh` reconnects.

On the **primary host** (not in Compose): create Unix user `replica-tunnel` (key-only, no shell) and paste [`config/ssh/replica-tunnel.sshd.example`](config/ssh/replica-tunnel.sshd.example) into sshd, then reload sshd. That user is a forwarding principal, not a MariaDB account.

Copy [`.env.replica.example`](.env.replica.example) to `.env.replica` (gitignored). Set `SSH_TUNNEL_HOST` to the primary’s SSH hostname and `SSH_TUNNEL_KEY` to the private key path.

```bash
docker compose --env-file .env.replica -f docker-compose.replica.yml up -d
```

### Restore

- **Current data, primary dead:** `STOP REPLICA; RESET REPLICA ALL;` then point `DB_URL` at the replica (or promote it: new `server-id`, enable binlog, drop `read-only`).
- **Any of the last 30 days:** `mariadb-backup --prepare` then `--copy-back` of that `YYYY-MM-DD` snapshot directory into a fresh datadir.
- **Older than 30 days (monthly):** `gunzip -c recyclerie-YYYY-MM.sql.gz | mariadb recyclerie` into a fresh instance.

Schema is managed with [sequelize-cli](https://github.com/sequelize/cli) migrations:

- **SQLite (current prod):** `src/current_migrations/` via `npm run db:migrate` ([`.sequelizerc.cjs`](.sequelizerc.cjs))
- **MariaDB (greenfield):** `src/future_migrations/` via `npm run db:migrate:mariadb` ([`.sequelizerc.mariadb.cjs`](.sequelizerc.mariadb.cjs))

```bash
docker compose up -d
npm run db:migrate:mariadb
```

Copy existing SQLite data to MariaDB (`DB_URL` or `DB_NAME`/`DB_USER`; optional `SQLITE_SOURCE_PATH`):

```bash
npm run db:migrate-data
```

On startup the app verifies migrations have been applied and optionally seeds a default admin when `DEFAULT_*` vars are set and no users exist.

## Chartbrew (read-only dashboards)

`docker compose up -d` starts Chartbrew with its own MySQL and Redis alongside MariaDB.

- UI: http://localhost:4018
- API: http://localhost:4019

The recyclerie read-only user is created on first MariaDB volume init. If the volume already exists:

```bash
docker compose exec -T mariadb mariadb -u root -precyclerie_root < scripts/chartbrew-user.sql
```

Then in Chartbrew, add a **MySQL/MariaDB** connection (Chartbrew runs on the same Docker network):

- Host: `mariadb`
- Port: `3306`
- Database: `recyclerie`
- User: `chartbrew`
- Password: value from `scripts/chartbrew-user.sql`

Paste [`scripts/chartbrew-agent-context.md`](scripts/chartbrew-agent-context.md) into Chartbrew’s AI / dataset description so it can generate SQL (schema, joins, revenue rules, examples).

### "Suivi des ventes" dashboard

[`scripts/chartbrew-sales-dashboard.mjs`](scripts/chartbrew-sales-dashboard.mjs) builds the Chartbrew twin of the app's Sales analytics page (KPIs, timelines, categories, stores, weekday/hour, payment methods, discounts, postal codes, gift card balance) through the Chartbrew API. It reads `CHARTBREW_API_URL`, `CHARTBREW_API_KEY` (a key from Chartbrew's user settings) and `CHARTBREW_URL`, and reuses the first MySQL connection.

```bash
node scripts/chartbrew-sales-dashboard.mjs --check    # run every query, create nothing (--from/--to YYYY-MM-DD to try a period)
node scripts/chartbrew-sales-dashboard.mjs            # create the dashboard
node scripts/chartbrew-sales-dashboard.mjs --recreate # rebuild it (deletes the dashboard and its datasets first)
```

Its SQL applies the page's rules (a Sale is a completed `sell` with at least one line; Refunds count on their own date; Paris time). The period is set with the **Du / Au** date filters at the top of the dashboard (inclusive Paris days); left empty, it is the current month to date. The timeline is by day up to 31 days, by Monday week up to 184, by month beyond, like the page. `--as-of YYYY-MM-DD` moves "today" for those defaults, e.g. on an older database copy.

### AI features without an OpenAI key

Chartbrew’s “Ask AI” only speaks the OpenAI API, so the compose stack runs a [LiteLLM](https://docs.litellm.ai/) gateway that presents an OpenAI-compatible endpoint and forwards to Ollama Cloud. Create a key at [ollama.com/settings/keys](https://ollama.com/settings/keys) and set it in `.env`:

```bash
OLLAMA_API_KEY=...
```

That is the only real credential. `CB_OPENAI_API_KEY` is a placeholder shared between Chartbrew and LiteLLM on the Docker network and needs no change.

Two details make this work, both in [`config/litellm.yaml`](config/litellm.yaml) and the `chartbrew` service:

- Chartbrew never exposes an OpenAI base URL, but its SDK reads `OPENAI_BASE_URL`, so the client is redirected with an env var instead of a patch.
- Chartbrew calls the Responses API, which Ollama does not implement. `use_chat_completions_api: true` makes LiteLLM bridge `/v1/responses` down to `/v1/chat/completions`.

The model is set once in `config/litellm.yaml`. It drives Chartbrew’s tool-calling orchestrator, so it needs solid function-calling support — change `model:` there if chart generation misbehaves.

## Docker

**Production MariaDB** — primary on the app host, replica compose on the backup host (see [Database](#database) for env files, SSH tunnel host setup, and restore):

```bash
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d
docker compose --env-file .env.replica -f docker-compose.replica.yml up -d
```

**Production image** (multi-stage build):

```bash
docker build -t recyclerie-backend .
docker run --env-file .env -p 5000:5000 recyclerie-backend
```

**Isolated dev container** (keeps `node_modules` in Docker volumes):

```bash
./run-dev-container.sh dev    # npm run dev with port mapping
./run-dev-container.sh shell  # interactive shell
./run-dev-container.sh run npm run jest
```

CI builds and pushes the image to GitHub Container Registry (see [`.github/workflows/docker.yml`](.github/workflows/docker.yml)):

| Push | Image tags |
| --- | --- |
| `with-imports` branch | `:with-imports` |
| tag `vX.Y.Z` | `:X.Y.Z` and `:latest` |

### Releasing

From a clean working tree on `with-imports`:

```bash
npm run release:patch   # 1.0.0 -> 1.0.1 (fixes)
npm run release:minor   # 1.0.0 -> 1.1.0 (features)
npm run release:major   # 1.0.0 -> 2.0.0 (breaking changes)
```

Each one bumps `package.json`, commits, tags `vX.Y.Z` and pushes the commit and the tag. CI then publishes `:X.Y.Z` and moves `:latest` to it. The tag run fails if the tag does not match `package.json`, so don't create release tags by hand. Deploy `:latest`, or pin `:X.Y.Z` to stay on one version.

## API overview

- **Public:** `POST /api/auth/login` (and `POST /api/auth/register` when not in production)
- **Protected:** all other `/api/*` routes require `Authorization: Bearer <token>`
- Role-based access: `employee`, `manager`, `admin` (see `src/middlewares/hasPermissions.ts`)

Main resource groups: recycleries/stores, users, donations, categories, collection points, arrivals, labeled items, cash registers & sessions, sales transactions, gift cards, promotions, employees, tasks & planning, eco-organisms, waste disposals, dashboard.

## Project layout

```
src/
  index.ts              # Entry point
  config/               # Shared config (e.g. JWT)
  models/               # Sequelize TypeScript models
  v1/routes/            # Express routers
  v1/controllers/       # Request handlers
  services/             # Domain logic (gift cards, tasks, logging, …)
  middlewares/          # Auth, permissions, errors
test/                   # Jest unit tests
config/config.json      # Sequelize per-environment config
```

## TypeScript model typing convention

In services/controllers, use the `Models` map from `src/models/db-types.ts`:

- Instance type: `Models["GiftCard"]`
- Field/ID type: `Models["GiftCard"]["id"]`

Prefer this over `InstanceType<typeof Model>` in app-layer code so typing stays consistent and discoverable.

## Further reading

- [`TS_MODEL_MIGRATION_STATUS.md`](TS_MODEL_MIGRATION_STATUS.md) — TypeScript model migration notes
- [`TODO.md`](TODO.md) — schema and migration backlog
