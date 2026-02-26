# Dashboard Service

Standalone dashboard microservice for Daily News platform.

## Lifecycle and ownership

- This repository has an independent lifecycle from the core API repository.
- It has its own CI/build/release path and can be deployed or rolled back independently.
- It must not carry business data or database snapshots.

## Architecture

- Serves dashboard UI at `/dashboard/`.
- Serves authentication UI pages at `/login/` and `/logout/`.
- Proxies API calls from `/api/*` to `CORE_API_BASE_URL`.
- Health endpoint: `/health`.

## Local run

```bash
npm ci
cp .env.example .env
npm run dev
```

Dashboard URL: `http://127.0.0.1:8001/dashboard/`

## Run Both Services Together

If `daily-news-agent` exists as sibling checkout (`../daily-news-agent`):

```bash
npm run dev:with-core
```

This calls the core repo orchestrator and starts both API + dashboard processes with shared lifecycle (`Ctrl+C` stops both).

Optional path override:

```bash
CORE_REPO_PATH=/path/to/daily-news-agent npm run dev:with-core
```

## Guardrails

Run before publish:

```bash
npm run verify:public
```

This fails if:
- local `.env` contains values,
- tracked env files (non-example) exist,
- business/database data files are committed,
- SQL files contain data-manipulation statements.
