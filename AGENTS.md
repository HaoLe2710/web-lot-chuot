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
- **Drizzle ORM + Drizzle Kit + node-postgres (`pg`)**. Current Dev database: **Supabase Free PostgreSQL 17.12**, with migrations `0000`–`0003` applied and access through restricted `pod_runtime`. Phase 4 migration `0004` is generated in source but has not been applied. The previous Aiven Dev instance remains unchanged and was not accessed for the Render/Cloudflare checks. Future Production direction remains separate and unchanged.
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

## 4. Dev infrastructure baseline — CONFIRMED DIRECTION, TARGET SERVICES DEPLOYED

| Concern | Current Dev provider | Confirmed Dev target | Status |
|---|---|---|---|
| Backend hosting | Render Free Web Service in Singapore | Render Free Web Service in Singapore | Run #59 verified deployment `dep-dcj305ec6qcc73a5jq20` on repository SHA `39b7b782128bc748bdd71bb2d792d1d6c05371c0`, including readiness. Backend application source remains unchanged from Phase 4 SHA `2e1f974306b9c83d95cfa986995c930010ba4107`. Auto-deploy remains Off. Phase 4 business acceptance remains pending. |
| PostgreSQL | Fresh Supabase Free PostgreSQL in Singapore | Supabase Free PostgreSQL | PostgreSQL 17.12, migrations `0000`–`0003`, Admin/RBAC seed and restricted `pod_runtime` are verified. Phase 4 migration `0004`, `payment:mock` and `shipment:mock` seed, and grants on the new tables remain unverified. Client TLS and hostname verification are configured. Aiven remains untouched and no data was copied. |
| Admin and Customer hosting | Separate Cloudflare Workers Free (`web-lot-chuot-admin-dev`, `web-lot-chuot-customer-dev`); Netlify retained for rollback | Separate Cloudflare Workers | Admin deployment/version `1e07d419-f33e-4fa7-b8df-f10703625f86` / `9bc90dee-fd77-4a2f-883e-8a09d4d5bdc7`, source SHA `2e1f974306b9c83d95cfa986995c930010ba4107`. Customer deployment/version `f4f00504-5d78-45f6-8507-b3ff3279e000` / `82686e74-ea93-4274-9ee0-c1688c7a23b3`, source SHA `2e1f974306b9c83d95cfa986995c930010ba4107`. Run #56 verified the active versions and 100% traffic. Customer/Render HTTP smoke passed. Admin/Customer UI source was unchanged and CI reported no updated asset files to upload. Current-version Admin browser acceptance remains untested. |
| Media | Cloudinary | Cloudinary | Retained. |
| CI/CD | GitHub Actions controlling Render and separate Admin/Customer Workers | GitHub Actions controlling Render and separate Admin/Customer Workers | Run #59 passed quality and Render deployment/readiness for SHA `39b7b782128bc748bdd71bb2d792d1d6c05371c0`. Run #56 remains the latest Admin/Customer deployment verification and smoke. Run #57's Render attempt ended `update_failed` and was superseded by successful runs #58 and #59. Feature-branch runs skip watermark persistence. `feature/cart-checkout-order-management` was merged into `dev` at `c637ac7`. |

- These provider decisions apply to **Dev only**. They do not approve Production infrastructure, domains, DNS changes, resources, credentials, migrations or deployments.
- **Migration status: DEV_READY_WITH_LIMITATIONS.** Supabase schema, roles and strict client TLS are verified through migration `0003`. Phase 4 migration `0004` and new Admin permission definitions are source changes only. They have not been applied or seeded. New-table `pod_runtime` grants and cloud mock-flag values are unverified. Keep the flags disabled until the migration, grants and permission seed are handled through the approved operator process. Run #56 passed deployment/readiness and Customer/Render HTTP smoke. No Mock Payment or Shipment business endpoint was tested. Customer business capabilities remain incomplete: catalog has no linked product fixture, cart/account/order views are preview-only, there is no Customer auth or backend guest-cart session, and checkout/cancellation remain fail-closed. The Supabase Data API setting is not verified and the pooler-to-PostgreSQL leg was observed unencrypted. Cold-start optimization is backlog and does not block Dev readiness. Keep Aiven, Hostless and Netlify intact for rollback, and do not infer Production readiness.
- The operating target is $0/month **within each provider's Free limits**. Continue monitoring quotas, suspension, sleep and account eligibility. Any paid overage or plan change needs separate approval. This is not a Production SLA.
- Keep Next.js, React, TypeScript, pnpm, Fastify, Node.js, Drizzle, `pg`, PostgreSQL, custom JWT/RBAC, Cloudinary, OpenAPI, Vitest, and the `pg-boss` foundation. Supabase is PostgreSQL hosting only.
- Do not introduce Supabase Auth/SDK/Storage, frontend database access, Hono, Cloudflare Backend, D1, R2, microservices, or a replacement ORM/database as part of this target.
- Supabase Dev is initialized from the versioned Drizzle migrations. Keep Aiven untouched. Do not use `drizzle-kit push` or modify migration files already applied elsewhere.
- Dev database logins are limited to Supabase `postgres` for setup/migrations/bootstrap/seeding and restricted `pod_runtime` for Fastify. Do not use `postgres` in Render runtime. Do not add `pod_migrator` or `pod_queue` for this phase. Disable the Supabase Data API if it is unused.
- Use Supabase Shared Session Pooler for Render's persistent `pg.Pool` when IPv6 connectivity is unverified. Keep strict TLS/hostname verification and start with `PG_POOL_MAX=3` if measurements support it.
- Render Free sleep is accepted for Dev. Admin checks `/api/v1/health/ready` on entry and performs bounded, read-only reconnect attempts. Normal BFF requests use a separate configurable timeout. Network errors must not be presented as business rejection or clear a session. Do not automatically retry side-effect mutations. Preserve the existing Idempotency-Key and request body for supported idempotent commands.
- A separate Cloudflare Cron Trigger for liveness may be proposed only after measuring cold starts and reviewing current provider policies, Free quotas, workspace instance hours, cost and benefit. It is optional, inactive by default, and requires explicit owner approval. Never add a paid Render Cron Job or backend keep-alive logic for this purpose.
- See [project status](docs/PROJECT_STATUS.md) and [Phase 4 implementation summary](docs/mock-payment-shipment/06-implementation-summary.md) for the latest verified deployment IDs, Worker versions, source SHAs and test evidence. Run #59 is the latest Render deployment and readiness verification. Run #56 remains the latest Admin/Customer deployment verification and smoke. Run #57's Render deployment attempt ended `update_failed` and was superseded by successful runs #58 and #59. The Customer HTTP smoke is not browser E2E or commerce acceptance, and no Phase 4 business endpoint has been tested in cloud. Current Admin browser tests have not been repeated against its latest Worker version. Legacy-provider retirement has not occurred. Cold-start optimization stays backlog.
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
- Real payment and shipping providers, payment retry/refund/expiry policy, reservation handling after failure/expiry, shipment redelivery/return/cancellation policy, Shopify integration/synchronization/data ownership. Phase 4 Mock APIs are Dev-only source implementations and do not resolve these production decisions.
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
