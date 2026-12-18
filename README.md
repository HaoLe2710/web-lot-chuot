# POD Commerce Foundation

This workspace contains the Fastify backend foundation, the Vietnam Customer app, the Admin app, and shared generated frontend contracts. Identity/RBAC, Catalog, Inventory V2, Product Media, Guest Cart, Checkout, Order Management, OpenAPI and Admin UI have source implementations with different levels of verification. Full checkout, transaction, Customer API and browser acceptance remains incomplete. Payment integration, production artwork rendering and fulfillment are not established as complete.

## Start locally

1. Install Node.js 22 LTS and pnpm 11.
2. Run `pnpm install` from the repository root.
3. Copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL` only for an explicitly approved local or Dev PostgreSQL target. The current deployed Dev API remains on Hostless/Aiven. The fresh Supabase Dev database is initialized and verified. The local operator environment now uses Supabase `pod_runtime`; keep the Supabase `postgres` URL restricted to controlled migration/bootstrap commands. Never use a `postgres` URL as Backend runtime credentials. Do not run migrations unless the target and PostgreSQL version have been verified.
4. Copy each frontend `.env.example` to `.env.local` in its app directory.
5. Run `pnpm dev` to start the API, customer app, and admin app together.

See [Bootstrap_Setup.md](docs/backend/Bootstrap_Setup.md) for local setup. Start with the [documentation index](docs/README.md), [project status](docs/PROJECT_STATUS.md), [architecture](docs/ARCHITECTURE.md), and [roadmap](docs/ROADMAP.md). The approved Dev direction is Render Free and Supabase Free PostgreSQL, with separate Cloudflare Workers planned. Supabase initialization and local runtime verification are complete. Render configuration is prepared for the feature branch. Create the Render service only after verifying Free/Singapore availability and service inventory in Dashboard. Aiven remains intact and the deployed API has not been cut over. Read the [infrastructure readiness report](docs/deployment/infrastructure-migration/08-final-readiness-report.md) and [execution runbook](docs/deployment/infrastructure-migration/06-execution-and-cutover-runbook.md) before infrastructure work.
