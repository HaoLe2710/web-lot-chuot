# Project roadmap

**Last reviewed:** 2026-12-18
**Current baseline:** `44d4e5de510cc1aecf11934a36095306b929dd53`
Status reflects source and dated evidence in [project status](PROJECT_STATUS.md).

| Order | Workstream | Status | Gate or completion evidence |
|---:|---|---|---|
| 1 | Dev infrastructure assessment, source preparation and project knowledge refresh | **COMPLETE** | Fresh Supabase schema initialization and verification are complete. Render config is prepared locally. Aiven, Render, Worker, Customer and CI/CD provider resources remain unchanged. |
| 2 | Fresh Supabase initialization and Render API acceptance | **DATABASE VERIFIED; FEATURE BRANCH PUBLISHED; DASHBOARD SETUP PENDING** | Project `onthsnzokuzripifahpx` and PostgreSQL 17.12 were verified. Migrations `0000`–`0003` applied unchanged. Source table/column sets and migration ledger match. API-role table grants were revoked. Admin/RBAC bootstrap and restricted `pod_runtime` were verified. Runtime TLS, role safety, startup and readiness passed. The pooler-to-PostgreSQL leg reports unencrypted, and no cloud SSL setting was changed. The reviewed source is on `feature/cart-checkout-order-management`; check service inventory and Free/Singapore eligibility in Dashboard before service creation and exact-SHA deployment. Do not copy, reset or modify Aiven data. |
| 3 | Cart/Checkout transaction acceptance | **DATABASE INTEGRATION PASSED, BROADER ACCEPTANCE INCOMPLETE** | Catalog 1/1, Inventory 2/2, and Cart/Checkout/Orders 4/4 PostgreSQL integration tests passed with cleaned fixtures. Full deployed API, Admin browser, Customer integration and business acceptance remain open. Checkout and cancellation stay fail-closed pending approved commercial policy. |
| 4 | Customer API integration | **PLANNED, owner handoff required** | Coordinate with Customer owner. Implement BFF contract for guest cookies, Origin, `Set-Cookie`, `no-store`, retries with the same idempotency key and exact body. Keep Customer source outside this task. |
| 5 | Payment Integration and Reconciliation | **PLANNED, business decisions TBD** | Requires approved payment provider, state machine, webhook authenticity, idempotency, reconciliation, refunds and accounting requirements. No payment success may be inferred today. |
| 6 | Production and Fulfillment | **PLANNED, policy/provider decisions TBD** | Requires shipping/factory providers, fulfillment state machine, address and event contracts, error/retry behavior, and order/stock reconciliation. |
| 7 | Product Customizer | **PLANNED** | Requires approved print templates, dimensions, safe areas, bleed, DPI, color profiles, original-image access, preflight and production renderer contracts. Browser preview remains non-authoritative. |
| 8 | Production Readiness | **DEFERRED** | Separate future Production infrastructure, backup/restore, monitoring, security review, capacity/SLA, provider contracts, incident and recovery drills. The current Dev Free-tier target carries no Production SLA. |

## Exit criteria for infrastructure implementation

- Render exact-SHA deployment works from the root Docker context. API readiness passes, graceful shutdown and restart behavior are observed, and a benchmark demonstrates acceptable Dev load on Free resource limits.
- Supabase project ref, Session Pooler and PostgreSQL 17.12 are verified. Checked-in migrations `0000`–`0003` applied unchanged. Ledger hashes/timestamps, 31 tables, source columns, 107 indexes, 31 primary keys, 48 foreign keys, 1 unique constraint and 44 check constraints were verified. The four media constraints are validated on the target. Admin/RBAC bootstrap and `pod_runtime` were verified. Client-to-pooler strict TLS passed. `pg_stat_ssl` reports the pooler-to-PostgreSQL session as unencrypted. The Data API state remains unchecked and project SSL enforcement was not changed. Aiven is unchanged and no Aiven data was copied.
- Supabase Admin/bootstrap/permission seeds ran with `postgres` only in a controlled operator process. Local Backend checks and PostgreSQL integration tests used only `pod_runtime` with `PG_POOL_MAX=3`. Render runtime must receive only `pod_runtime` after separate deployment approval.
- Admin readiness check uses a bounded GET retry window. Temporary Backend outages preserve cookies and do not redirect the operator to login. Normal requests have a configurable, reasonable timeout. Mutations are never retried automatically and existing idempotent retry requests retain the same key and body.
- Render Free sleep behavior and user-facing reconnect UX are accepted. A Cron Trigger is not enabled unless separately approved after current policy/quota/cost review.
- Admin and Customer each pass a compatibility spike against their current Next.js version. Admin authentication/BFF, cookie and CSRF behavior work. Customer owner reviews SSR, metadata and API binding behavior. Image rendering is validated with Cloudinary and no unapproved paid service.
- GitHub Actions has a single deployment mechanism per service, exact-commit verification, quality gates, stale-deployment protection and rollback instructions.
- PostgreSQL integration tests and browser acceptance are actually run and pass. Catalog, Inventory and Commerce database tests passed locally against the confirmed Supabase target. The Aiven-specific `database.integration.ts` suite was excluded. Cloud health checks do not substitute for transaction testing.
- Provider deployment evidence is dated and records exact SHA. Only then update status to **DEPLOYED** for each component.
