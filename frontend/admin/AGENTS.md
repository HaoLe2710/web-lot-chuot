<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Dev infrastructure guidance

- Admin Dev is deployed as the separate Cloudflare Worker `web-lot-chuot-admin-dev` at `https://web-lot-chuot-admin-dev.lengochao123-27102004.workers.dev`. It uses vinext 1.4.9, Wrangler and the existing Admin source. Its `API_BASE_URL` targets the Render Dev API. Customer remains on its existing host and is outside this deployment.
- Cloudflare currently recommends vinext for Next.js Workers, and vinext remains in beta. The Admin compatibility check reported 16 supported and 2 partial items. OpenNext 1.20.3 installation was blocked by an unavailable transitive AWS SDK package version. Keep `next dev`, `next build`, tests, typecheck and lint working.
- Admin API calls go through the same-origin BFF in `src/app/api/v1/[...path]/route.ts`. Preserve HttpOnly/Secure/SameSite cookies, `Set-Cookie`, Origin/CSRF checks, `Cache-Control: no-store`, Problem Details, and `Idempotency-Key` forwarding.
- BFF ordinary requests use `ADMIN_BFF_UPSTREAM_TIMEOUT_MS` with a 10-second default and a 30-second maximum. The read-only readiness route uses `ADMIN_BFF_READINESS_TIMEOUT_MS` with a 10-second default and a 75-second maximum. Both are server-only settings.
- Admin checks the existing `/api/v1/health/ready` endpoint before session verification and retries only that GET up to six times with a two-second interval inside a 75-second total window. Render Free sleep is accepted. Do not label every network failure as a cold start.
- Temporary readiness or refresh failures return service-unavailable responses and keep session cookies. Only an explicit unauthorized response may clear an expired session. Keep the Admin screen and any existing form state mounted when ordinary API requests fail.
- Do not automatically retry a mutation after a network timeout. For supported idempotent commands, keep the same Idempotency-Key and byte-for-byte request body when the operator explicitly retries.
- Keep `API_BASE_URL` server-only for BFF access. Never bind database URLs, JWT signing secrets, Cloudinary API secrets, or migration credentials to the Worker.
- Wrangler's generated config binds only the non-secret `API_BASE_URL` to `https://web-lot-chuot-api-dev.onrender.com`; the deployed Worker version is `90cf7262-a8dc-44e1-838e-04622453e9e6`, built from source commit `e6986c6b958ec200458bb360ace79f1db1cb1fe3`. Never add database/JWT/bootstrap secrets to the Worker. Admin `next/image` optimization is disabled to avoid paid Cloudflare Images. Populated Cloudinary media validation remains open.
- Workers Free has 10 ms CPU/request, 128 MB per-isolate memory, a 64 MiB Worker bundle limit and 100,000 requests/day/account. The local Wrangler dry-run package is 1.68 MiB. This does not measure deployed CPU, memory or cold starts.
- See [Cloudflare compatibility assessment](../../docs/deployment/infrastructure-migration/04-cloudflare-compatibility.md) and [final readiness](../../docs/deployment/infrastructure-migration/08-final-readiness-report.md).
