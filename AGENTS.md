# AGENTS.md — POD Commerce | Repository Guardrails v2.0

> **Placement:** `D:/SideProject/web-lot-chuot/AGENTS.md` (repository root).
> **Status:** Decisions labeled **CONFIRMED** below are approved. Items labeled **TBD** must not be silently invented.
> **Scope:** Coordinates the Vietnam custom storefront, Admin UI, Product Customizer, Backend and planned international Shopify channel.
> **Read order:** This file → `frontend/AGENTS.md` for Frontend work or `backend/AGENTS.md` for Backend work → actual source code, manifests and contracts. For cross-stack tasks, read all three.

## 1. Product direction — CONFIRMED

- Build a print-on-demand e-commerce system selling ready-made and customer-customizable products; initial categories: aluminum prints, printed bags, mousepads/desk mats and phone cases.
- Customers can upload an image, position/crop/zoom it within the *configured* print area, preview and purchase. Browser preview is **not** the authoritative production print file.
- Catalog must accommodate future Product Types, options, variants/SKUs and versioned print templates without hardcoding the initial four categories.
- Support product discovery, SEO-friendly public pages, cart, orders, fulfillment status, customer accounts and Admin workflows.
- **Guest checkout is required**: registration/sign-in must not block placing an order. Email/password and Google OAuth/OIDC login are available to customers; other providers may be added when needed.
- Channels: custom Vietnam storefront + planned Shopify international storefront. The specifics of shared inventory, price, order and product synchronization remain **TBD**.

## 2. Frontend baseline — CONFIRMED

**Source of detailed FE rules:** `frontend/AGENTS.md`. Do not duplicate its entire design system here.

- Framework: **Next.js App Router + React + TypeScript Strict**; package manager **pnpm**.
- Styling: **Tailwind CSS v4 + CSS variables**; components **shadcn/ui + Radix UI**; icons **Lucide**.
- Forms: **React Hook Form + Zod**. Data fetching: Next.js server fetching; **TanStack Query when necessary**. Local/editor state: React state + **Zustand when necessary**.
- API: **openapi-fetch + openapi-typescript** once the genuine approved OpenAPI contract exists; no fabricated endpoints or duplicated hand-maintained DTOs.
- Admin tables: **TanStack Table**. Customizer: **React Konva + Konva**. Upload: **Uppy**. CMS editor: **Tiptap**. Charts: **Recharts**, where applicable.
- Testing: **Vitest + Testing Library + Playwright + axe**.
- International Shopify theme: **Liquid + Online Store 2.0 theme**, App Extension only when required; do not assume React code can be copied into Liquid.
- **Confirmed visual palette: Vibrant Creative Studio — Bright & Bold**: White `#FFFFFF`, Ice White `#F5F8FF`, Deep Ink `#1B2130`, Vivid Cobalt `#2359DE`, Vibrant Coral `#FF6A4A`, Sunny Yellow `#FFE681`. Brand name/logo **TBD**. Avoid older Ink/Bone/Lime or dark/gaming palettes.
- Keep storefront product-first, mobile-friendly, accessible, fast and SEO-aware; keep Customizer neutral enough to judge artwork; keep Admin task-focused.

Use a confirmed library **only where its feature requires it**. Do not install all libraries indiscriminately or substitute unapproved alternatives.

## 3. Backend baseline — CONFIRMED

**Source of detailed BE rules:** `backend/AGENTS.md`. Backend architecture and stack are **no longer undecided**.

- **Node.js + Fastify + TypeScript Strict + pnpm**.
- **REST `/api/v1` + TypeBox/JSON Schema + generated OpenAPI**; consistent success envelopes and RFC 9457 Problem Details for errors.
- **Drizzle ORM + Drizzle Kit + node-postgres (`pg`)**. Current Dev database: **Supabase Free PostgreSQL 17.12**, initialized from checked-in migrations and accessed by restricted `pod_runtime`. The previous Aiven Dev instance remains unchanged and was not accessed for the Render/Cloudflare checks. Future Production direction remains separate and unchanged.
- **Core-Centric Modular Monolith**, **not Microservices**. Core owns entity/Drizzle schemas, repository contracts/implementations, CRUD primitives, transaction boundaries, shared infrastructure adapters and contracts. Domain-specific use cases remain in their business modules.
- **Explicit constructor/factory DI + Composition Root**; no DI container without demonstrated need.
- Entity identifiers: **centrally generated NanoID, 18 Base58 random characters with controlled prefix** (e.g. `prd_`, `ord_`, `usr_`, `med_`, `dsn_`); generally the PK for business entities. SKU, order number, slug and authentication token are separate identifiers.
- **pg-boss** persistent jobs: bounded retries/backoff, idempotency, failed-job recovery, appropriately concurrent workers. Never assume exactly-once side effects.
- Authentication: short-lived **JWT access token + rotating opaque refresh token**; email/password and customer Google OAuth/OIDC; authorization via permission-based RBAC plus record ownership. **Guest checkout required.** Do not build traditional server-side session management or Redis by default.
- Media now: **Cloudinary** for product media and customer-uploaded custom images. Future: **self-built NAS**, protected behind Core storage contracts; distinct public product images and private customer originals.
- Logs/tests: **Pino**, **Vitest**, **Fastify `inject()`**, **real PostgreSQL integration tests** for repositories, transactions and queues.

### Existing Backend folders — preserve boundaries

```text
backend/
├── blog/
├── caching/
├── core/
├── ecommerce/
├── event-manager/
├── facility/
├── log-tracking/
└── media-storage/
```

Treat these as known directory **names**, not proof that any implementation or feature is complete. In particular, `facility`'s responsibility must be inspected, not guessed. Do not rename/migrate directories or introduce extra top-level modules without a task-specific need and repository inspection.

## 4. Dev infrastructure baseline — CONFIRMED DIRECTION, BACKEND AND ADMIN DEPLOYED

| Concern | Current Dev provider | Confirmed Dev target | Status |
|---|---|---|---|
| Backend hosting | Render Free Web Service in Singapore | Render Free Web Service in Singapore | Live at `https://web-lot-chuot-api-dev.onrender.com` on feature SHA `51e5b5af013c63b544d2eb3667c0c5ba2f5cc626`. Supabase readiness, authentication/RBAC, scoped API reads and fail-closed policy checks passed. Auto-deploy remains Off. |
| PostgreSQL | Fresh Supabase Free PostgreSQL in Singapore | Supabase Free PostgreSQL | PostgreSQL 17.12, all four Drizzle migrations, Admin/RBAC seed and restricted `pod_runtime` are verified. Client TLS and hostname verification are configured. Aiven remains untouched and no data was copied. |
| Admin and Customer hosting | Netlify | Separate Cloudflare Workers | Admin Worker `web-lot-chuot-admin-dev` is deployed on Workers Free. Customer Vinext/Wrangler configuration is prepared and locally verified, but the Customer Worker is not yet deployed. |
| Media | Cloudinary | Cloudinary | Retained. |
| CI/CD | GitHub Actions | GitHub Actions controlling Render and separate Admin/Customer Workers | Provider workflow, SHA/policy tests, exact-SHA deployment clients and fresh Render/Cloudflare watermarks are on remote feature branch at `b647aa9` (`514775b`, `4e24bf5`, `c939c94` source commits). Feature pushes run quality only; provider deployment is restricted to `dev` pushes or manual dispatch. GitHub run #39 passed lint, typecheck, unit/policy tests and standard builds, then stopped at Cloudflare build configuration because required public variables were absent or mismatched; all deployment jobs were skipped. |

- These provider decisions apply to **Dev only**. They do not approve Production infrastructure, domains, DNS changes, resources, credentials, migrations or deployments.
- **Migration status: SUPABASE INITIALIZED / RENDER AND ADMIN WORKER DEPLOYED / CUSTOMER AND CI/CD CUTOVER IN PROGRESS.** Customer's existing Next.js source and UI were left unchanged. Vinext 1.4.9, Cloudflare Vite plugin 1.68.0 and Wrangler 4.160.1 builds passed locally, and generated Worker config was checked for the intended name, `workers.dev`, `nodejs_compat`, static assets and Render API origin. The Customer Worker has not been deployed because the owner reserved that action. CI/CD source is prepared for Render exact-SHA deploys and separate Admin/Customer Wrangler deployments, with new provider watermarks and Customer auto-deploy gated off by default. GitHub Actions provider verification remains pending repository secrets/variables and an actual controlled run. Render `ADMIN_ORIGIN` remains the exact Admin origin; `CUSTOMER_ORIGIN` remains unchanged until the Customer URL is confirmed. Aiven and Netlify remain intact for rollback. No custom domain or Production infrastructure is included. Long cold-start/sleep recovery and Cloudflare resource optimization are intentionally deferred. Keep checkout and cancellation fail-closed.
- The target cost is $0/month **within each provider's Free limits**. Quotas, suspension, sleep, account eligibility, and any paid overage must be reviewed before implementation. This is not a Production SLA.
- Keep Next.js, React, TypeScript, pnpm, Fastify, Node.js, Drizzle, `pg`, PostgreSQL, custom JWT/RBAC, Cloudinary, OpenAPI, Vitest, and the `pg-boss` foundation. Supabase is PostgreSQL hosting only.
- Do not introduce Supabase Auth/SDK/Storage, frontend database access, Hono, Cloudflare Backend, D1, R2, microservices, or a replacement ORM/database as part of this target.
- Supabase Dev is initialized from the versioned Drizzle migrations. Keep Aiven untouched. Do not use `drizzle-kit push` or modify migration files already applied elsewhere.
- Dev database logins are limited to Supabase `postgres` for setup/migrations/bootstrap/seeding and restricted `pod_runtime` for Fastify. Do not use `postgres` in Render runtime. Do not add `pod_migrator` or `pod_queue` for this phase. Disable the Supabase Data API if it is unused.
- Use Supabase Shared Session Pooler for Render's persistent `pg.Pool` when IPv6 connectivity is unverified. Keep strict TLS/hostname verification and start with `PG_POOL_MAX=3` if measurements support it.
- Render Free sleep is accepted for Dev. Admin checks `/api/v1/health/ready` on entry and performs bounded, read-only reconnect attempts. Normal BFF requests use a separate configurable timeout. Network errors must not be presented as business rejection or clear a session. Do not automatically retry side-effect mutations. Preserve the existing Idempotency-Key and request body for supported idempotent commands.
- A separate Cloudflare Cron Trigger for liveness may be proposed only after measuring cold starts and reviewing current provider policies, Free quotas, workspace instance hours, cost and benefit. It is optional, inactive by default, and requires explicit owner approval. Never add a paid Render Cron Job or backend keep-alive logic for this purpose.
- Render remains deployed and scoped runtime-verified at Backend SHA `51e5b5af013c63b544d2eb3667c0c5ba2f5cc626`. Admin Worker version `71a23685-cfe1-4c21-9ae6-7fb61147ad71` was manually deployed from the local working tree at feature-branch HEAD `bb186382fb910722c1480fc78cb97c8e770d07ba`. The login-security and recovery changes are committed at `2faf0c3f46f40afa67852062560b3be1f599f1aa`, but that newer source commit has not been deployed to Admin or Render. CI/CD and Customer Worker configuration are committed at `514775b801e66d61b1ea8ba91ed4a7691f776458`; Backend Vitest worker limit and feature-branch quality trigger are in `4e24bf5ddc35ede1c18bf26b229df11fbc765a24` and `c939c94ad244c4f9b9b6a79175198602cbf49466`. These commits and the knowledge refresh are pushed to remote feature branch `feature/cart-checkout-order-management` at `b647aa977314a9c37b8aecce96ad720c1df28a32`. GitHub Actions run #39 passed lint, typecheck, unit/policy tests and standard builds, then stopped at Cloudflare build configuration because at least one required public Customer build variable was absent or mismatched; all provider deployment jobs were skipped. The exact Admin origin is configured on Render. Customer deployment, Render `CUSTOMER_ORIGIN` update, GitHub Actions provider activation and live Customer smoke checks remain pending. No merge to `dev` or Production deployment has occurred.
- Read [current infrastructure assessment](docs/deployment/infrastructure-migration/01-current-state-assessment.md), [final readiness](docs/deployment/infrastructure-migration/08-final-readiness-report.md), and [ADR-001](docs/decisions/ADR-001-dev-infrastructure-migration.md) before infrastructure work. Never mark a provider `DEPLOYED` from source or a merge alone.

## 5. Global ownership and integration rules

1. **One source of truth per concern:** FE design rules in `frontend/AGENTS.md`; BE technical/architectural rules in `backend/AGENTS.md`; cross-stack decisions and product direction here. Current explicitly approved decisions supersede obsolete provisional text in earlier prototypes or legacy files.
2. **Core boundary:** Backend business modules call Core public ports/repositories and their own domain services, never directly import Drizzle, `pg`, Cloudinary SDK or pg-boss. Core must not import business modules. Generic CRUD must never bypass domain state transitions or authorization.
3. **API contract:** Backend TypeBox route schemas generate OpenAPI; Frontend generates typed clients only from real published/verified contracts. Changes to API require synchronized schema, docs and relevant tests.
4. **Money/orders/inventory:** Use exact monetary arithmetic; protect transaction boundaries, concurrency, idempotency and ownership. Do not invent payment success, stock guarantees or production status.
5. **Customization/media:** Preserve private originals and versioned design/print-template references. Validate uploads; distinguish browser preview from production renderer. Do not claim verified DPI/bleed/color fidelity without real print specifications.
6. **Shopify boundary:** Use Shopify-native commerce where appropriate for the international channel. Ownership/sync, webhooks, currencies and fulfillment integration need approved contracts, not assumptions.
7. **Simplicity:** Prefer the smallest correct implementation, reuse existing code, avoid premature Microservices, distributed infrastructure, duplicate abstractions, speculative documents and dependencies.

## 6. Explicitly open decisions — TBD

- Final brand name/logo and any design values not yet approved in FE rules.
- Detailed Product/Variant/Option/Print Template schema; pricing/promotion; inventory reservation policy and state machine; order/payment/refund/fulfillment workflows.
- Payment and shipping providers, Shopify integration/synchronization/data ownership.
- Physical print dimensions, bleed, safe areas, DPI thresholds, ICC/profile and production file specifications.
- Additional caching provider, NAS details, monitoring, Dev backup operation and Production hosting/backup/deployment process.
- Actual repository implementation details not yet verified by source inspection.

Do not interpret a **TBD** business decision as permission to choose silently. Implement approved independent work while reporting the missing decision clearly.

## 7. Agent execution and evidence standard

1. Inspect actual repository source, `package.json`, `pnpm-lock.yaml`, configs and related tests before coding; **do not claim a scaffold or module exists because an AGENTS document sketches it**.
2. Define scope, responsible module and input/output contract; keep changes targeted. No unrelated refactors or bulk formatting.
3. For backend: test relevant TypeBox/OpenAPI routes, repository migrations, transaction behavior, queue idempotency, auth/ownership and media access. For frontend: test responsive, accessibility, UX states, type safety and user flows.
4. Do not expose keys, passwords, access/refresh tokens, customer originals or sensitive data in code, logs, screenshots or public assets.
5. State clearly what changed, what tests actually ran and passed/failed, and what remains risky or TBD. Never claim production readiness from mocks alone.

**Precedence:** An explicit user decision is authoritative. For the same scope, this root file controls cross-project decisions while `frontend/AGENTS.md` and `backend/AGENTS.md` provide the detailed implementation standards. If older files still say **Backend TBD** or use the retired palette, treat that text as stale and follow the confirmed decisions here and in the current scoped AGENTS file; report any substantive contradiction instead of silently changing user decisions.
