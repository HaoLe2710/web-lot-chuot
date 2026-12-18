<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Dev infrastructure guidance

- Current Dev host is Netlify. The confirmed target is a separate Cloudflare Worker using the existing Next.js Admin app. Migration is pending. No adapter is approved until the current installed Next version and Admin route requirements pass a compatibility spike.
- Cloudflare currently recommends vinext, which is in beta. OpenNext remains a comparison/fallback path if an Admin feature fails the vinext check. Keep `next dev` and existing tests working during a reviewed implementation.
- Admin API calls go through the same-origin BFF in `src/app/api/v1/[...path]/route.ts`. Preserve HttpOnly/Secure/SameSite cookies, `Set-Cookie`, Origin/CSRF checks, `Cache-Control: no-store`, Problem Details, and `Idempotency-Key` forwarding.
- BFF ordinary requests use `ADMIN_BFF_UPSTREAM_TIMEOUT_MS` with a 10-second default and a 30-second maximum. The read-only readiness route uses `ADMIN_BFF_READINESS_TIMEOUT_MS` with a 10-second default and a 75-second maximum. Both are server-only settings.
- Admin checks the existing `/api/v1/health/ready` endpoint before session verification and retries only that GET up to six times with a two-second interval inside a 75-second total window. Render Free sleep is accepted. Do not label every network failure as a cold start.
- Temporary readiness or refresh failures return service-unavailable responses and keep session cookies. Only an explicit unauthorized response may clear an expired session. Keep the Admin screen and any existing form state mounted when ordinary API requests fail.
- Do not automatically retry a mutation after a network timeout. For supported idempotent commands, keep the same Idempotency-Key and byte-for-byte request body when the operator explicitly retries.
- Keep `API_BASE_URL` server-only for BFF access. Never bind database URLs, JWT signing secrets, Cloudinary API secrets, or migration credentials to the Worker.
- Confirm Cloudinary `next/image` output with the chosen adapter. Workers Free has 10 ms CPU/request and 100,000 requests/day. Authentication, dynamic rendering, bundles, cookies, image handling and quota need tests before any deployment status change.
- See [Cloudflare compatibility assessment](../../docs/deployment/infrastructure-migration/04-cloudflare-compatibility.md) and [final readiness](../../docs/deployment/infrastructure-migration/08-final-readiness-report.md).
