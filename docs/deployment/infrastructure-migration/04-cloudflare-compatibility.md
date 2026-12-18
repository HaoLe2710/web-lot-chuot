# Cloudflare Workers compatibility assessment

**Reviewed:** 2026-12-18
**Target:** two separate Workers for Admin and Customer.
**Readiness:** Admin's local compatibility spike is **PASSED WITH CONDITIONS**. The source is configured for vinext and a local Cloudflare Worker preview passed. No Worker is deployed. Customer deployment remains **BLOCKED** pending owner handoff and approval of Customer-owned changes.

## Owner update — 2026-12-18

Admin BFF includes a same-origin proxy for `/api/v1/health/ready`, separate server-only timeouts, cookie-preserving transient refresh handling, and bounded retries for the readiness GET only. The Admin compatibility check reported 16 supported and 2 partial items. The vinext Worker build and local workerd preview passed against the checked-out source. The local BFF reached the live Render API for readiness, login, cookie, `/me`, Catalog read, refresh, CSRF denial and logout checks. Customer source and AGENT files remain unchanged. No Worker deployment occurred.

## Current source features

| Area | Admin source | Customer source | Worker compatibility concern |
|---|---|---|---|
| Framework | Next.js App Router, `next` `^16.4.6`, React `^19.3.1`, TypeScript. | Same Next.js and React versions. | Cloudflare currently recommends vinext, which is beta. Admin check ran against this source and exact installed Next version. Customer was not checked. |
| Rendering | Server components, route handlers, Admin BFF under `src/app/api/v1/[...path]/route.ts`. | Home/catalog/customize routes include `force-dynamic`, product detail resolves API-backed metadata in `generateMetadata`. | SSR and API route support are available in documented adapters. CPU, response streaming and dynamic upstream behavior need test. |
| Node APIs | BFF imports `node:crypto` `randomUUID`, uses `fetch`, `AbortSignal.timeout`, `NextRequest`, and `NextResponse`. | Server catalog fetch and client-side UI. | Admin Worker build and local workerd preview passed with Node compatibility enabled. This does not cover all routes or a deployed account environment. |
| Authentication | Same-origin BFF, HttpOnly cookies, `Secure` in production, `SameSite=Lax`, `Set-Cookie`, Origin/CSRF checks, `no-store`, Idempotency-Key forwarding. Transient refresh/network errors preserve cookies. | No Customer `src/app/api` BFF route exists in checked-out source. Current backend contract expects guest cookie and Origin forwarding plus unchanged `Set-Cookie`. | Admin must pass request/response cookie and header tests. Customer requires its owner to decide and implement a BFF or another approved safe server boundary. |
| Backend endpoint | BFF uses `API_BASE_URL ?? NEXT_PUBLIC_API_BASE_URL`. | Server-side catalog client reads `NEXT_PUBLIC_API_BASE_URL`. | Admin's `API_BASE_URL` is set only in the Wrangler Worker config as a server-side variable and reached Render in local preview. The Render URL and scanned local sensitive values were absent from client assets. Customer remains untested. |
| Images | Admin uses `next/image` with Cloudinary remote pattern. | Customer uses `next/image` with Cloudinary and Unsplash remote patterns. | Admin uses vinext without an optimizer to avoid paid Cloudflare Images. The compatibility check reports original remote image sources are served as-is. Product-media visual testing remains open because the Dev catalog has no product rows. |
| 3D/customizer | No Admin 3D dependency in its package manifest. | Customer package includes `three`, `@react-three/fiber`, and `@react-three/drei`. `product-customizer.tsx` uses a client-side Three.js Canvas. | Verify client-only modules do not leak into Worker server bundle, preview remains responsive, and generated Worker size stays under 64 MiB. Do not edit this active Customer work here. |
| Cache behavior | Admin BFF explicitly sets `cache: no-store` for backend fetches and Problem responses. | Dynamic API-backed routes. | Preserve per-user isolation, guest cookies, and metadata freshness. Do not enable a shared cache for authenticated or guest-specific content. |

## Adapter comparison

| Criterion | OpenNext for Cloudflare | vinext | Assessment for these apps |
|---|---|---|---|
| Current Cloudflare guidance | Official adapter remains documented. Current Cloudflare guide says new Workers Next.js applications should use vinext. | Cloudflare recommends vinext as the default. | Official preference currently favors vinext. |
| Maturity | Cloudflare OpenNext guide documents broad App Router, route handlers, RSC, SSR, ISR, Server Actions, middleware, streaming and image support, with Cloudflare Images. | Cloudflare describes vinext as beta. Common App Router, route handlers, metadata, SSR and middleware are supported. | OpenNext has a broader established support table. vinext is the recommended path but beta. A source-specific test must decide. |
| Configuration | `open-next.config.ts`, Wrangler config with worker entry and assets, and `@opennextjs/cloudflare`. | Admin uses `vite.config.ts`, `wrangler.jsonc`, Cloudflare's Vite plugin and local preview. Native `next dev`/`next build` scripts remain. | The vinext/Wrangler configuration is prepared. No deploy script was retained. `API_BASE_URL` points to the Render Dev URL and is a non-secret server-side binding. |
| Images | Documented image optimization uses Cloudflare Images. | Admin build uses image optimization `none`; remote Cloudinary URLs are served directly. | No paid image service was enabled. Source image sizing/visual quality on populated media records still needs review. |
| Runtime limits | Both ultimately use Workers limits. | Both ultimately use Workers limits. | Adapter compatibility does not remove Free plan CPU, memory, request, or bundle limits. |
| Version evidence | Latest OpenNext 1.21.1 peer range excludes installed Next 16.4.6. Version 1.20.3 accepts it, but install failed while resolving `@aws-sdk/signature-v4-multi-region@^3.996.53`, for which the registry returned 3.996.52 as latest. No OpenNext build was claimed. | vinext 1.4.9 check reported 16 supported, 2 partial, 0 unsupported. Vite 8.3.8 build passed. Local Worker preview passed with Cloudflare Vite plugin 1.68.0 and Wrangler 4.160.1. | **vinext selected for the prepared Admin Dev path, pending owner approval to deploy.** It remains beta, and only representative local routes were tested. |

Official sources checked 2026-12-18: [Cloudflare Next.js guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/), [OpenNext adapter guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/), [process environment](https://developers.cloudflare.com/workers/runtime-apis/nodejs/process/), and [Wrangler versus Vite local development](https://developers.cloudflare.com/workers/local-development/wrangler-vs-vite/).

## Cloudflare Free limits checked on 2026-12-18

| Limit | Workers Free | Migration impact |
|---|---:|---|
| Requests | 100,000/day/account | Two Workers share account request budget. |
| CPU time | 10 ms per HTTP request | Cloudflare documentation says heavier authentication, SSR, and large payload handling often use 10–20 ms. Test real Admin and Customer routes. Exceeding the limit returns Error 1102. |
| Memory | 128 MB per isolate | Render output and dependency loading need measurement. |
| Subrequests | 50 per request | API-backed pages can use multiple upstream fetches. Inventory and measure. |
| Simultaneous outgoing connections | 6 per request | Avoid parallel fetch fanout above the limit. |
| Worker script size | 64 MiB uncompressed | Admin Wrangler dry-run packaged 142 modules and assets at 1.68 MiB total upload, about 0.48 MiB gzip. This is local build output and leaves substantial size headroom. |
| Startup time | 1 second | Compatibility/build checks should detect oversized startup path. |
| Worker versions | 30-day retention | Preserve source-controlled tags and redeploy procedures. |
| Upload body | Free zone plan maximum is 100 MB | Customer image upload behavior still needs boundary and Cloudinary direct-upload design review. |

Cloudflare notes that time waiting on network fetches does not consume CPU, while SSR/authentication/large payload parsing can. This makes upstream latency and CPU a separate pair of measurements.

## Admin compatibility spike and acceptance checklist

The source compatibility spike was run locally against the current Admin app. It did not create a Cloudflare resource or deploy a Worker.

1. **Compatibility check passed with partial items.** vinext 1.4.9 reported 16 supported and 2 partial checks on Next 16.4.6. Partial items were `next/image` optimization and the App Router `reactStrictMode` flag. Cloudflare documents vinext as beta and recommends it for Next.js Workers.
2. **Build and local Worker preview passed.** `pnpm --filter @pod/admin build:vinext` built 14 pages and one route handler. Local workerd preview served `/login` and the BFF. Wrangler dry-run packaged 142 modules at 1.68 MiB total upload.
3. **BFF authentication passed locally through the Worker to Render.** Login, access/refresh cookies, `/me`, 17 permissions, Catalog read, refresh rotation and logout returned expected responses. Cookies had `HttpOnly`, `Secure`, `SameSite=Lax` and the existing `/api/v1/admin` scope. A request with a bad Origin returned `403 CSRF_REJECTED`. No token value was logged.
4. **Runtime API binding passed.** The Wrangler `API_BASE_URL` variable pointed to Render and the local BFF reached it. The Render URL and eight scanned sensitive local environment values were absent from the 45 client assets. No database URI, CA, JWT secret or migration credential is bound to the Worker.
5. **Images are configured without paid optimization.** Admin remote images are served directly from Cloudinary with no Workers Images binding. Product-media visual validation remains open because the new Dev database has no product rows.
6. **Sleep recovery and deployed resource gates remain open.** The local Worker preview was not run across a sleeping Render backend. No deployed Worker exists, so account-level CPU, memory, cold-start, hostname-cookie, quota, rollback, and Error 1102 behavior have not been measured.

OpenNext was reviewed as a documented fallback. The latest version's peer range excludes Next 16.4.6. The compatible 1.20.3 package installation was blocked by a transitive registry mismatch, because its dependency requested `@aws-sdk/signature-v4-multi-region@^3.996.53` while the registry reported 3.996.52 as latest. No dependency override was added.

Prepared local files are `frontend/admin/vite.config.ts`, `frontend/admin/wrangler.jsonc`, `frontend/admin/package.json`, `frontend/admin/.gitignore`, `pnpm-lock.yaml`, and the root pnpm build allowlist for `workerd`. The existing Next.js dev/build/test commands remain available. No Cloudflare deploy command was added.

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
| Admin BFF and auth | Local Worker BFF calls to live Render passed | Secure cookies, login, `/me`, 17 permissions, refresh, CSRF denial, Catalog read and logout | Deploy only after explicit approval. Test actual hostname and sleep recovery | No deployed Worker; no restricted-role negative test | READY WITH CONDITIONS |
| Customer API integration | Server fetch exists, no Customer BFF route | Catalog helper and Customer handoff docs | Owner-approved endpoint and API boundary | Guest cookie loss, browser CORS, public env build semantics | BLOCKED pending owner handoff |
| Image delivery | Cloudinary remote images use direct originals with optimization disabled | vinext compatibility check and build; no product records for visual validation | Review populated Admin media on a preview Worker | Responsive size/quality not visually reviewed; paid optimizer excluded | READY WITH CONDITIONS |
| Customer 3D customizer | Three.js is a client-side dependency in source | Customer package and `product-customizer.tsx` | Confirm it stays browser-side, bundle size and preview UX | Server bundle/CPU/size and browser performance | BLOCKED pending owner review |
| Workers Free capacity | Script is 1.68 MiB; platform allows 10 ms CPU, 128 MB isolate memory and 100,000 requests/day/account | Wrangler dry-run and current Cloudflare limits docs | Measure CPU/errors and traffic after approved deploy | CPU/memory production use and cold start unknown | NOT VERIFIED |
| Adapter choice | vinext chosen for prepared Admin Dev path, still beta | 94% check, successful local build and Worker BFF preview. OpenNext install blocked by registry version mismatch. | Owner approval, remote branch source update, deployed smoke and rollback check | OpenNext not build-tested, vinext uncommon route coverage limited | READY WITH CONDITIONS |
| DNS/custom hostnames | No target records changed | Provider resources not inspected | Preview acceptance then separately approved routing cutover | Cookie/domain and rollback impact | NOT VERIFIED |

The source/config work is local and uncommitted. Cloudflare's Git integration cannot build this version until the authorized commit is pushed to the feature branch. Do not merge to `dev`, enable CI/CD deployment, or create the Worker before approval. See [execution runbook](06-execution-and-cutover-runbook.md) and [final readiness](08-final-readiness-report.md) for the approval gate and dashboard sequence.
