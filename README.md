# POD Commerce Foundation

This workspace contains the Fastify backend foundation, the Vietnam Customer app, the Admin app, and shared generated frontend contracts. Identity/RBAC, Catalog, Inventory V2, Product Media, Guest Cart, Checkout, Order Management, OpenAPI and Admin UI have source implementations with different levels of verification. Phase 4 adds Dev-gated Mock Payment and Mock Shipment APIs. The real payment and carrier providers, production workflow, cloud migration, and runtime acceptance remain incomplete. Admin and Customer UI integration is a later task.

## Start locally

1. Install Node.js 22 LTS and pnpm 11.
2. Run `pnpm install` from the repository root.
3. Copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL` only for an explicitly approved local or Dev PostgreSQL target. The current Dev API is deployed to Render and uses restricted Supabase `pod_runtime`. Keep the Supabase `postgres` URL restricted to controlled migration/bootstrap commands. Never use a `postgres` URL as Backend runtime credentials. Do not run migrations unless the target and PostgreSQL version have been verified.
4. Copy each frontend `.env.example` to `.env.local` in its app directory.
5. Run `pnpm dev` to start the API, customer app, and admin app together.

See [Bootstrap_Setup.md](docs/backend/Bootstrap_Setup.md) for local setup. Start with the [documentation index](docs/README.md), [project status](docs/PROJECT_STATUS.md), [architecture](docs/ARCHITECTURE.md), and [roadmap](docs/ROADMAP.md). Dev infrastructure is deployed on Render, Supabase and separate Cloudflare Workers, with GitHub Actions as deployment controller. The overall status is **DEV_READY_WITH_LIMITATIONS**. Customer login, durable guest-cart, real order/checkout behavior and full browser commerce acceptance remain incomplete. Hostless, Netlify and Aiven are retained for rollback and have not been removed. Read the [infrastructure readiness report](docs/deployment/infrastructure-migration/08-final-readiness-report.md) and [execution runbook](docs/deployment/infrastructure-migration/06-execution-and-cutover-runbook.md) before infrastructure work.
