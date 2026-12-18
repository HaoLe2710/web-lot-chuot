# Cloudflare Workers compatibility assessment

**Reviewed:** 2026-12-18
**Target:** two separate Workers for Admin and Customer.
**Readiness:** Admin Worker deployment is **LIVE; ACCEPTANCE PARTIAL**. The Admin Worker uses vinext and Wrangler on Workers Free. Its exact hostname and source/version are recorded below. Deployed BFF auth/session, CSRF and Orders checks passed after the Render origin update. Metadata creation and Product Type create/read passed. Category, Inventory and Product fixture create/read/update passed, with verified cleanup. CPU/resource metrics, full authenticated browser coverage, restricted-role denial, product-media display, deployed API-unavailable handling and natural sleep recovery remain unverified. Customer deployment remains **BLOCKED** pending owner handoff and approval of Customer-owned changes.

## Owner update — 2026-12-18

Admin Worker `web-lot-chuot-admin-dev` is live at `https://web-lot-chuot-admin-dev.lengochao123-27102004.workers.dev`, version `90cf7262-a8dc-44e1-838e-04622453e9e6`, from source SHA `e6986c6b958ec200458bb360ace79f1db1cb1fe3`. It is manually deployed on Workers Free using Wrangler, with no custom domain or Git integration. Its `API_BASE_URL` binding points to Render Dev. Render `ADMIN_ORIGIN` is set to the exact Worker origin; `CUSTOMER_ORIGIN` remains unchanged. After the Render environment restart, deployed BFF checks passed unauthenticated `/me` rejection, Admin login, authenticated `/me` with 17 permissions, refresh and session persistence, Orders read, invalid-Origin CSRF denial, logout and public checkout options (`checkoutAvailable=false`, zero payment methods). Metadata creation and Product Type create/read passed through the deployed BFF. Category, Inventory and Product fixtures passed create/read/update, and cleanup removed each fixture and verified absence. Fourteen Admin route GETs returned 200. This route check did not exercise full authenticated UI navigation. In an earlier route sample, root took 6,005 ms, the other 13 routes took 95–483 ms, and the Worker readiness proxy took 150 ms. These are wall-time samples, and the first request is not isolated as a cold-start measurement. The Render preflight allowed the Admin origin and omitted an allow-origin header for an untrusted origin. Dashboard Overview showed 57 invocations, CPU Time 10 ms and 0 errors. The detailed Metrics page showed 0 invocations, no error-rate value and 0 µs for request-duration, CPU and wall-time P99. Workers Logs/Traces were disabled. The Overview/Metrics discrepancy leaves per-request CPU, error rate and remaining headroom unresolved. Memory, cold-start and resource-limit checks therefore remain unverified. Customer source and AGENT files remain unchanged.

## Current source features

| Area | Admin source | Customer source | Worker compatibility concern |
|---|---|---|---|
| Framework | Next.js App Router, `next` `^16.4.6`, React `^19.3.1`, TypeScript. | Same Next.js and React versions. | Cloudflare currently recommends vinext, which is beta. Admin check ran against this source and exact installed Next version. Customer was not checked. |
| Rendering | Server components, route handlers, Admin BFF under `src/app/api/v1/[...path]/route.ts`. | Home/catalog/customize routes include `force-dynamic`, product detail resolves API-backed metadata in `generateMetadata`. | SSR and API route support are available in documented adapters. CPU, response streaming and dynamic upstream behavior need test. |
| Node APIs | BFF imports `node:crypto` `randomUUID`, uses `fetch`, `AbortSignal.timeout`, `NextRequest`, and `NextResponse`. | Server catalog fetch and client-side UI. | Admin Worker build and local workerd preview passed with Node compatibility enabled. This does not cover all routes or a deployed account environment. |
| Authentication | Same-origin BFF, HttpOnly cookies, `Secure` in production, `SameSite=Lax`, `Set-Cookie`, Origin/CSRF checks, `no-store`, Idempotency-Key forwarding. Transient refresh/network errors preserve cookies. | No Customer `src/app/api` BFF route exists in checked-out source. Current backend contract expects guest cookie and Origin forwarding plus unchanged `Set-Cookie`. | Admin must pass request/response cookie and header tests. Customer requires its owner to decide and implement a BFF or another approved safe server boundary. |
| Backend endpoint | BFF uses `API_BASE_URL ?? NEXT_PUBLIC_API_BASE_URL`. | Server-side catalog client reads `NEXT_PUBLIC_API_BASE_URL`. | The deployed Admin Worker binds only the non-secret server-side `API_BASE_URL` to Render Dev. Its deployed BFF reached Render. Customer remains untested. |
| Images | Admin uses `next/image` with Cloudinary remote pattern. | Customer uses `next/image` with Cloudinary and Unsplash remote patterns. | Admin uses vinext without an optimizer to avoid paid Cloudflare Images. The compatibility check reports original remote image sources are served as-is. Product-media visual testing remains open because the Dev catalog has no product rows. |
| 3D/customizer | No Admin 3D dependency in its package manifest. | Customer package includes `three`, `@react-three/fiber`, and `@react-three/drei`. `product-customizer.tsx` uses a client-side Three.js Canvas. | Verify client-only modules do not leak into Worker server bundle, preview remains responsive, and generated Worker size stays under 64 MiB. Do not edit this active Customer work here. |
| Cache behavior | Admin BFF explicitly sets `cache: no-store` for backend fetches and Problem responses. | Dynamic API-backed routes. | Preserve per-user isolation, guest cookies, and metadata freshness. Do not enable a shared cache for authenticated or guest-specific content. |

## Adapter comparison

| Criterion | OpenNext for Cloudflare | vinext | Assessment for these apps |
|---|---|---|---|
| Current Cloudflare guidance | Official adapter remains documented. Current Cloudflare guide says new Workers Next.js applications should use vinext. | Cloudflare recommends vinext as the default. | Official preference currently favors vinext. |
| Maturity | Cloudflare OpenNext guide documents broad App Router, route handlers, RSC, SSR, ISR, Server Actions, middleware, streaming and image support, with Cloudflare Images. | Cloudflare describes vinext as beta. Common App Router, route handlers, metadata, SSR and middleware are supported. | OpenNext has a broader established support table. vinext is the recommended path but beta. A source-specific test must decide. |
| Configuration | `open-next.config.ts`, Wrangler config with worker entry and assets, and `@opennextjs/cloudflare`. | Admin uses `vite.config.ts`, `wrangler.jsonc`, Cloudflare's Vite plugin and manual Wrangler deployment. Native `next dev`/`next build` scripts remain. | The vinext/Wrangler configuration is deployed manually. `API_BASE_URL` points to the Render Dev URL and is a non-secret server-side binding. No Git integration or CI deployment was configured. |
| Images | Documented image optimization uses Cloudflare Images. | Admin build uses image optimization `none`; remote Cloudinary URLs are served directly. | No paid image service was enabled. Source image sizing/visual quality on populated media records still needs review. |
| Runtime limits | Both ultimately use Workers limits. | Both ultimately use Workers limits. | Adapter compatibility does not remove Free plan CPU, memory, request, or bundle limits. |
| Version evidence | Latest OpenNext 1.21.1 peer range excludes installed Next 16.4.6. Version 1.20.3 accepts it, but install failed while resolving `@aws-sdk/signature-v4-multi-region@^3.996.53`, for which the registry returned 3.996.52 as latest. No OpenNext build was claimed. | vinext 1.4.9 check reported 16 supported, 2 partial, 0 unsupported. Vite 8.3.8 build passed. Local Worker preview passed with Cloudflare Vite plugin 1.68.0 and Wrangler 4.160.1. The deployed source commit and version are recorded above. | **vinext selected and deployed for Admin Dev.** It remains beta, and full authenticated UI and resource-limit acceptance remain open. |

Official sources checked 2026-12-18: [Cloudflare Next.js guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/), [OpenNext adapter guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers Metrics](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/), [Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/), [process environment](https://developers.cloudflare.com/workers/runtime-apis/nodejs/process/), and [Wrangler versus Vite local development](https://developers.cloudflare.com/workers/local-development/wrangler-vs-vite/).

## Cloudflare Free limits checked on 2026-12-18

| Limit | Workers Free | Migration impact |
|---|---:|---|
| Requests | 100,000/day/account | Two Workers share account request budget. |
| CPU time | 10 ms per HTTP request | Overview showed 57 invocations, CPU Time 10 ms and 0 errors. The detailed Metrics page showed 0 invocations, no error-rate value and 0 µs request-duration/CPU/wall-time P99, so per-request CPU and remaining headroom are unresolved. |
| Memory | 128 MB per isolate | Render output and dependency loading need measurement. |
| Subrequests | 50 per request | API-backed pages can use multiple upstream fetches. Inventory and measure. |
| Simultaneous outgoing connections | 6 per request | Avoid parallel fetch fanout above the limit. |
| Worker script size | 64 MiB uncompressed | Admin Wrangler dry-run packaged 142 modules and assets at 1.68 MiB total upload, about 0.48 MiB gzip. This is local build output and leaves substantial size headroom. |
| Startup time | 1 second | Compatibility/build checks should detect oversized startup path. |
| Worker versions | 30-day retention | Preserve source-controlled tags and redeploy procedures. |
| Upload body | Free zone plan maximum is 100 MB | Customer image upload behavior still needs boundary and Cloudinary direct-upload design review. |

Cloudflare notes that time waiting on network fetches does not consume CPU, while SSR/authentication/large payload parsing can. This makes upstream latency and CPU a separate pair of measurements.

## Admin compatibility and deployment evidence

The source compatibility spike preceded the approved manual deployment. The deployed Worker and later runtime evidence are recorded here.

1. **Compatibility check passed with partial items.** vinext 1.4.9 reported 16 supported and 2 partial checks on Next 16.4.6. Partial items were `next/image` optimization and the App Router `reactStrictMode` flag. Cloudflare documents vinext as beta and recommends it for Next.js Workers.
2. **Build and local Worker preview passed.** `pnpm --filter @pod/admin build:vinext` built 14 pages and one route handler. Local workerd preview served `/login` and the BFF. Wrangler dry-run packaged 142 modules at 1.68 MiB total upload.
3. **BFF authentication passed locally through the Worker to Render.** Login, access/refresh cookies, `/me`, 17 permissions, Catalog read, refresh rotation and logout returned expected responses. Cookies had `HttpOnly`, `Secure`, `SameSite=Lax` and the existing `/api/v1/admin` scope. A request with a bad Origin returned `403 CSRF_REJECTED`. No token value was logged.
4. **Runtime API binding passed.** The Wrangler `API_BASE_URL` variable pointed to Render and the local BFF reached it. The Render URL and eight scanned sensitive local environment values were absent from the 45 client assets. No database URI, CA, JWT secret or migration credential is bound to the Worker.
5. **Images are configured without paid optimization.** Admin remote images are served directly from Cloudinary with no Workers Images binding. Product-media visual validation remains open because the new Dev database has no product rows.
6. **Deployed BFF and scoped CRUD passed; full UI and resource gates remain open.** After Render's origin update, deployed login, session persistence, refresh/logout, `/me` with 17 permissions, Orders read, CSRF denial and checkout-options fail-closed check passed. Metadata creation and Product Type create/read passed. Category, Inventory and Product fixtures passed create/read/update, then cleanup verified every row absent. Fourteen direct Admin route GETs returned 200, though they do not establish full authenticated page workflows. Earlier route wall times ranged from 95–483 ms after a 6,005 ms root request; the first request is not an isolated cold-start sample. Dashboard Overview showed 57 invocations, CPU Time 10 ms and 0 errors, while the detailed Metrics view showed 0 invocations/no data; Workers Logs/Traces were disabled. The displayed CPU figure equals the Workers Free 10 ms/request limit numerically, without proving that it is a per-invocation value or showing remaining headroom. Populated-media visual check, deployed API-unavailable handling and natural Render sleep recovery through the Worker have not completed.

OpenNext was reviewed as a documented fallback. The latest version's peer range excludes Next 16.4.6. The compatible 1.20.3 package installation was blocked by a transitive registry mismatch, because its dependency requested `@aws-sdk/signature-v4-multi-region@^3.996.53` while the registry reported 3.996.52 as latest. No dependency override was added.

The deployed source files are `frontend/admin/vite.config.ts`, `frontend/admin/wrangler.jsonc`, `frontend/admin/package.json`, `frontend/admin/.gitignore`, `pnpm-lock.yaml`, and the root pnpm build allowlist for `workerd`. Deployment is a manual Wrangler operation, not Git integration or CI/CD. The existing Next.js dev/build/test commands remain available.

## Customer compatibility and owner handoff

Do not change any path under `frontend/customer/**` in this task. The active Customer owner should review this section before implementation begins.

Required handoff:

- Select a customer-visible preview hostname and server-only `API_BASE_URL`/approved endpoint binding with the owner. Current `NEXT_PUBLIC_API_BASE_URL` is read by a server helper and may be embedded at build time by tooling.
- Establish a Customer API boundary for guest cookies and mutations. Backend handoff requires forwarding guest cookie and exact Origin, relaying `Set-Cookie` unchanged, `Cache-Control: no-store`, and reusing the same `Idempotency-Key` plus exact request body after an uncertain checkout result.
- If the browser calls Fastify directly, review exact CORS allowlist, credentialed cookies, Origin/CSRF, and preflight behavior. Keep DB access server-only.
- Test dynamic home/catalog pages, product detail metadata, not-found/error behavior, product variants, Cloudinary/Unsplash images, Product Customizer page, and Three.js client-only Canvas on Worker preview.
- Confirm Customer UI work and design decisions stay with its owner. Update `frontend/customer/AGENTS.md` only in a later owner-approved change.

## Readiness matrix

| Area | Compatibility | Evidence | Required change | Risk | Status |
|---|---|---|---|---|---|
| Next App Router / SSR | vinext local build and workerd preview passed | Exact Next 16.4.6 Admin source built 14 pages and one route handler | Complete browser route coverage on approved Worker preview | Beta adapter and untested uncommon routes | READY WITH CONDITIONS |
| Admin BFF and auth | Post-origin-update Worker calls to live Render passed | Unauthenticated rejection, login, `/me`, 17 permissions, refresh/session persistence, Orders read, CSRF denial, logout, checkout options, CRUD fixtures and verified cleanup, exact-origin CORS and 14 route GETs | Full authenticated browser navigation, restricted-role denial and natural sleep recovery | No restricted-role negative test; page requests did not exercise the full UI | READY WITH CONDITIONS |
| Customer API integration | Server fetch exists, no Customer BFF route | Catalog helper and Customer handoff docs | Owner-approved endpoint and API boundary | Guest cookie loss, browser CORS, public env build semantics | BLOCKED pending owner handoff |
| Image delivery | Cloudinary remote images use direct originals with optimization disabled | vinext compatibility check and build; no product records for visual validation | Review populated Admin media on a preview Worker | Responsive size/quality not visually reviewed; paid optimizer excluded | READY WITH CONDITIONS |
| Customer 3D customizer | Three.js is a client-side dependency in source | Customer package and `product-customizer.tsx` | Confirm it stays browser-side, bundle size and preview UX | Server bundle/CPU/size and browser performance | BLOCKED pending owner review |
| Workers Free capacity | Script is 1.68 MiB; platform allows 10 ms CPU, 128 MB isolate memory and 100,000 requests/day/account | Wrangler dry-run; deployed Worker; Overview shows 57 invocations, 10 ms CPU Time and 0 errors, while Metrics shows 0 invocations, no error-rate value and zero P99 values | Obtain consistent per-request CPU/error and cold-start measurements without enabling paid features | Overview and Metrics do not reconcile; per-request headroom, memory, wall time, startup/cold-start and resource-limit outcomes unclear | NOT VERIFIED |
| Adapter choice | vinext deployed for Admin Dev, still beta | 94% compatibility check, successful build, local preview, live deployed route and BFF checks. OpenNext install blocked by registry version mismatch. | Complete authenticated UI and recovery verification | OpenNext not build-tested, vinext uncommon route and resource coverage limited | READY WITH CONDITIONS |
| DNS/custom hostnames | No target records changed | Provider resources not inspected | Preview acceptance then separately approved routing cutover | Cookie/domain and rollback impact | NOT VERIFIED |

The deployed source is feature-branch commit `e6986c6b958ec200458bb360ace79f1db1cb1fe3`, manually pushed with Wrangler. Render Backend remains at `51e5b5af013c63b544d2eb3667c0c5ba2f5cc626`; auto-deploy is Off, and Cloudflare Git integration is not configured. Do not merge to `dev`, enable CI/CD deployment, migrate Customer or attach a custom domain as part of Admin acceptance. See [execution runbook](06-execution-and-cutover-runbook.md) and [final readiness](08-final-readiness-report.md) for the deployment record and open checks.
