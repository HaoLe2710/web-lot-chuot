# Cloudflare Workers compatibility assessment

**Reviewed:** 2026-12-18
**Target:** two separate Workers for Admin and Customer.
**Readiness:** Admin is **READY WITH CONDITIONS** for a compatibility spike. Customer deployment is **BLOCKED** pending owner handoff and approval of Customer-owned changes. Neither app has been built or run on Workers.

## Owner update — 2026-12-18

Admin BFF now includes a same-origin proxy for the existing public `/api/v1/health/ready` endpoint, independent server-only upstream/readiness timeouts, and cookie-preserving handling for transient refresh errors. Admin retries only the readiness GET within a 75-second total window. Mutations are not automatically retried. These source changes do not select or test a Cloudflare adapter and do not alter the planned later Worker compatibility spike. Customer and its AGENT files remain unchanged. Customer Cloudflare migration is outside the current implementation phase.

## Current source features

| Area | Admin source | Customer source | Worker compatibility concern |
|---|---|---|---|
| Framework | Next.js App Router, `next` `^16.4.6`, React `^19.3.1`, TypeScript. | Same Next.js and React versions. | Cloudflare's current Next guide recommends vinext, which is in beta. The compatibility dashboard evidence does not match this exact repository version. Run the checker against both packages before selecting an adapter. |
| Rendering | Server components, route handlers, Admin BFF under `src/app/api/v1/[...path]/route.ts`. | Home/catalog/customize routes include `force-dynamic`, product detail resolves API-backed metadata in `generateMetadata`. | SSR and API route support are available in documented adapters. CPU, response streaming and dynamic upstream behavior need test. |
| Node APIs | BFF imports `node:crypto` `randomUUID`, uses `fetch`, `AbortSignal.timeout`, `NextRequest`, and `NextResponse`. | Server catalog fetch and client-side UI. | Cloudflare lists `node:crypto` as supported with current Node compatibility, including `randomUUID`. Confirm import/runtime behavior through vinext/OpenNext build and workerd test. |
| Authentication | Same-origin BFF, HttpOnly cookies, `Secure` in production, `SameSite=Lax`, `Set-Cookie`, Origin/CSRF checks, `no-store`, Idempotency-Key forwarding. Transient refresh/network errors preserve cookies. | No Customer `src/app/api` BFF route exists in checked-out source. Current backend contract expects guest cookie and Origin forwarding plus unchanged `Set-Cookie`. | Admin must pass request/response cookie and header tests. Customer requires its owner to decide and implement a BFF or another approved safe server boundary. |
| Backend endpoint | BFF uses `API_BASE_URL ?? NEXT_PUBLIC_API_BASE_URL`. | Server-side catalog client reads `NEXT_PUBLIC_API_BASE_URL`. | Admin's `API_BASE_URL` is suitable as a server-only binding if adapter supports runtime env. Customer env is named `NEXT_PUBLIC_*` and may be embedded at build time. Confirm build-time vs runtime binding semantics. |
| Images | Admin uses `next/image` with Cloudinary remote pattern. | Customer uses `next/image` with Cloudinary and Unsplash remote patterns. | vinext with no optimizer returns original image URL and `/_next/image` returns 400. Cloudflare image optimization relies on Cloudflare Images. Cloudinary URL/crop/size behavior needs a low-cost approved solution and visual review. |
| 3D/customizer | No Admin 3D dependency in its package manifest. | Customer package includes `three`, `@react-three/fiber`, and `@react-three/drei`. `product-customizer.tsx` uses a client-side Three.js Canvas. | Verify client-only modules do not leak into Worker server bundle, preview remains responsive, and generated Worker size stays under 64 MiB. Do not edit this active Customer work here. |
| Cache behavior | Admin BFF explicitly sets `cache: no-store` for backend fetches and Problem responses. | Dynamic API-backed routes. | Preserve per-user isolation, guest cookies, and metadata freshness. Do not enable a shared cache for authenticated or guest-specific content. |

## Adapter comparison

| Criterion | OpenNext for Cloudflare | vinext | Assessment for these apps |
|---|---|---|---|
| Current Cloudflare guidance | Official adapter remains documented. Current Cloudflare guide says new Workers Next.js applications should use vinext. | Cloudflare recommends vinext as the default. | Official preference currently favors vinext. |
| Maturity | Cloudflare OpenNext guide documents broad App Router, route handlers, RSC, SSR, ISR, Server Actions, middleware, streaming and image support, with Cloudflare Images. | Cloudflare describes vinext as beta. Common App Router, route handlers, metadata, SSR and middleware are supported. | OpenNext has a broader established support table. vinext is the recommended path but beta. A source-specific test must decide. |
| Configuration | `open-next.config.ts`, Wrangler config with worker entry and assets, and `@opennextjs/cloudflare`. | `vinext init`, `vite.config.ts`, `cloudflare.config.ts`, generated scripts and `cf` CLI. Cloudflare warns Wrangler automatic setup configures OpenNext. | No Cloudflare adapter or Wrangler config currently exists. Preserve current `next dev` while piloting. Do not run the initializer in this assessment. |
| Images | Documented image optimization uses Cloudflare Images. | Image option `cloudflare-images` uses Cloudflare Images. Without an optimizer, remote source URLs render directly and `/_next/image` returns 400. | Since the confirmed objective is $0/month and Cloudinary remains current, test unoptimized original Cloudinary URLs first. If visual results fail, pause for an approved image transformation/cost decision. |
| Runtime limits | Both ultimately use Workers limits. | Both ultimately use Workers limits. | Adapter compatibility does not remove Free plan CPU, memory, request, or bundle limits. |
| Version evidence | No project-specific build evidence. | Cloudflare recommends `vinext check`, current compatibility dashboard does not establish compatibility with repository Next `16.4.6`. | **No adapter is approved yet.** Run `vinext check` and both local Worker builds on the implementation branch. Use OpenNext as the comparison/fallback if a needed route fails on vinext. |

Official sources checked 2026-12-17: [Cloudflare Next.js guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/), [vinext migration guide](https://developers.cloudflare.com/workers/static-assets/migration-guides/vercel-to-workers/nextjs/), [OpenNext support matrix](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/), and [Node.js crypto support](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/).

## Cloudflare Free limits checked on 2026-12-17

| Limit | Workers Free | Migration impact |
|---|---:|---|
| Requests | 100,000/day/account | Two Workers share account request budget. |
| CPU time | 10 ms per HTTP request | Cloudflare documentation says heavier authentication, SSR, and large payload handling often use 10–20 ms. Test real Admin and Customer routes. Exceeding the limit returns Error 1102. |
| Memory | 128 MB per isolate | Render output and dependency loading need measurement. |
| Subrequests | 50 per request | API-backed pages can use multiple upstream fetches. Inventory and measure. |
| Simultaneous outgoing connections | 6 per request | Avoid parallel fetch fanout above the limit. |
| Worker script size | 64 MiB | Inspect generated server bundle for Next/runtime and Customer imports. |
| Startup time | 1 second | Compatibility/build checks should detect oversized startup path. |
| Worker versions | 30-day retention | Preserve source-controlled tags and redeploy procedures. |
| Upload body | Free zone plan maximum is 100 MB | Customer image upload behavior still needs boundary and Cloudinary direct-upload design review. |

Cloudflare notes that time waiting on network fetches does not consume CPU, while SSR/authentication/large payload parsing can. This makes upstream latency and CPU a separate pair of measurements.

## Admin compatibility spike and acceptance checklist

Run against current Admin source on an isolated branch and preview Worker domain. Do not change the app routes to make the test pass without a scoped code review.

1. Record installed Next/React and lockfile versions. Run the provider's `vinext check` and retain its report. Compare OpenNext only if a required Admin feature is incompatible or the beta path regresses.
2. Build and run the Worker locally with the adapter. Confirm App Router loading/error/not-found behavior and the generated Worker bundle size.
3. Exercise `/login` and protected Admin routes. Verify `HttpOnly`, `Secure`, `SameSite`, path/domain, `Set-Cookie`, refresh cookie forwarding, logout, role denial, and no token logging.
4. Exercise Admin BFF routes for request body, `Origin`, CSRF denial, forwarded Authorization/Cookie where expected, response content type, sanitized Problem Details, `Cache-Control: no-store`, `Set-Cookie`, and `Idempotency-Key` round trip.
5. Call a read-only catalog route through the Worker to the Render preview backend. Verify `API_BASE_URL` is runtime server-side, no database or secret value is in client assets, and Worker subrequest count stays below limits.
6. Test a sleeping Render backend. Admin now checks the existing readiness route with a separate timeout and a bounded GET-only retry window. Confirm the unavailable message, session preservation, form state, manual retry, and normal-request timeout. Do not automatically resend a mutation.
7. Render Cloudinary images with current `next/image` usage and original source URLs. Validate responsive sizing, image cache, protected media behavior, and `onLoad`/`onError` callbacks without adding a paid image service by assumption.
8. Test Error 1102 observability, 100k/day quota tracking, account secret binding, exact Worker version identity, rollback, and preview/staging separation.

No adapter, dependency, worker config, script, or code change was created during this assessment.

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
| Next App Router / SSR | Documented support in both adapters | Source uses App Router and `force-dynamic`, no Worker build | Adapter setup and exact-version route smoke tests | Beta/version/API differences | READY WITH CONDITIONS |
| Admin BFF and auth | Source has a same-origin BFF, readiness proxy and bounded Admin-entry retry | Cookies, Origin/CSRF, no-store, idempotency, separate timeouts and session-preserving transient errors | Worker preview acceptance checklist if/when Worker migration is scheduled | Cookie/header behavior and Cloudflare runtime remain untested | READY WITH CONDITIONS |
| Customer API integration | Server fetch exists, no Customer BFF route | Catalog helper and Customer handoff docs | Owner-approved endpoint and API boundary | Guest cookie loss, browser CORS, public env build semantics | BLOCKED pending owner handoff |
| Image delivery | Cloudinary remote images are configured | Next config and `next/image` use in apps | Validate unoptimized originals or secure approved transformation design | Current Next optimizer behavior differs | READY WITH CONDITIONS |
| Customer 3D customizer | Three.js is a client-side dependency in source | Customer package and `product-customizer.tsx` | Confirm it stays browser-side, bundle size and preview UX | Server bundle/CPU/size and browser performance | BLOCKED pending owner review |
| Workers Free capacity | Application may fit at low use | Published CPU and bundle limits | Benchmark representative routes and budget shared traffic | 10 ms CPU may reject SSR/auth workloads | BLOCKED for general rollout until measured |
| Adapter choice | Cloudflare currently recommends beta vinext | Official docs and no local project compatibility result | Run `vinext check` and route coverage, compare OpenNext if needed | Exact Next 16.4.6 unsupported evidence unknown | NOT VERIFIED |
| DNS/custom hostnames | No target records changed | Provider resources not inspected | Preview acceptance then separately approved routing cutover | Cookie/domain and rollback impact | NOT VERIFIED |

Proposed file inventory and CI changes are in [CI/CD migration plan](05-cicd-migration-plan.md). See [final readiness](08-final-readiness-report.md) for rollout gates.
