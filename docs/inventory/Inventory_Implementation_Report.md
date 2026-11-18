# Inventory Management Implementation Report

**Repository:** `HaoLe2710/web-lot-chuot`
**Branch:** `dev`
**Scope:** Inventory materials, stock movements, internal reservations, Product Variant mapping, and Admin UI. Cart, Checkout, Payment, migrations, and Aiven data changes are excluded.

## Architecture

- `backend/ecommerce/inventory` contains TypeBox contracts, the Fastify admin routes, and `InventoryService` business rules.
- `backend/core/repositories/inventory-store.ts` defines the persistence port. `drizzle-inventory-store.ts` implements it using the existing Drizzle schema and PostgreSQL transactions.
- `backend/src/main.ts` composes the Inventory service from the same database client as Catalog and Identity. The routes use the existing `adminWritesEnabled` safety gate.
- No new module, worker, queue, Redis instance, dependency, or database table was introduced.

## Database schema and migration

The implementation reuses the existing `inventory_items`, `stock_movements`, `stock_reservations`, `order_items`, and `product_variants.inventory_item_id` tables and constraints from the initial schema. There is **no schema change and no new migration**. No migration, GRANT, permission seed, or test fixture was applied to Aiven.

Item create sets counts to database defaults of zero. Item create/update contracts do not accept `onHandQty` or `reservedQty`; count changes only occur through receipts, adjustments, or reservation transitions. `availableQty` is returned as `onHandQty - reservedQty` by the backend.

## API

All routes are permission-protected and documented in the generated OpenAPI contract:

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/admin/inventory/items` | `inventory:read` | Search, filter, sort, and paginate items |
| POST | `/api/v1/admin/inventory/items` | `inventory:create` | Create an item with zero stock |
| GET | `/api/v1/admin/inventory/items/{id}` | `inventory:read` | Item detail and linked variants |
| PATCH | `/api/v1/admin/inventory/items/{id}` | `inventory:update` | Edit descriptive fields or status; no quantities |
| GET | `/api/v1/admin/inventory/items/{id}/movements` | `inventory:read` | Read paginated append-only history |
| POST | `/api/v1/admin/inventory/items/{id}/receipts` | `inventory:create` | Record a positive receipt |
| POST | `/api/v1/admin/inventory/items/{id}/adjustments` | `inventory:adjust` | Record a non-zero adjustment with a reason |

Receipts and adjustments require the `Idempotency-Key` header. Reusing a key with the same item, movement type, delta, actor, and note returns the recorded movement without a second count change. Reusing it for a different payload returns `409`. Unique-key races roll back the losing transaction before the existing movement is checked.

There are no movement edit/delete routes and no hard-delete route for inventory items. Deactivation is rejected while any Variant remains linked or a reservation remains held; unlink Variants and resolve held reservations first.

## Transaction and reservation rules

- Receipt and adjustment transactions lock the item row with `SELECT … FOR UPDATE`, check integer bounds and `onHandQty >= reservedQty`, update counts, and insert the movement atomically.
- Adjustment below reserved quantity is rejected. A negative result is rejected as insufficient on-hand stock.
- Reservation methods are internal service operations; no route lets an administrator create arbitrary holds. `reserveForOrderItem` requires an existing `order_items` row, follows its Variant mapping, and verifies an active item and sufficient available quantity.
- Reserve locks the order item and inventory item; release/consume lock the reservation and then inventory item. The unique `order_item_id` constraint and those locks protect retries and concurrent allocations.
- Release changes `HELD → RELEASED` and releases reserved quantity once. Consume changes `HELD → CONSUMED`, decreases both counts, and inserts one `CONSUME` movement with a deterministic reservation operation key. Repeating a completed transition is idempotent; invalid terminal transitions return `409`.
- No expiration worker or Order/Payment state transition was added.

## Product Variant mapping

The Product Editor can search active inventory items by code or name and displays each item's available quantity. The Catalog service locks the linked item and rejects missing/inactive items before mapping. Clearing the mapping remains possible. Mapping does not reserve or consume stock, change pricing, publish products, or rewrite previous reservations/movements.

## RBAC and existing Admin accounts

The existing idempotent Admin-role permission seed now includes `inventory:read`, `inventory:create`, `inventory:update`, and `inventory:adjust`. Running the controlled seed synchronizes the `ADMIN` role's permission links, including for existing Admins; it does not recreate users or reset passwords. The API does not run this seed automatically.

After reviewing the target database and confirming it is **Aiven Dev**, run the seed from a secured environment with TLS and an operator connection allowed to modify `permissions` and `role_permissions`:

```powershell
$env:ADMIN_PERMISSION_SEED_CONFIRM = 'SYNC_ADMIN_ROLE_PERMISSIONS'
pnpm --filter @pod/backend admin:permissions:seed
Remove-Item Env:ADMIN_PERMISSION_SEED_CONFIRM
```

The command refuses production mode, requires the explicit confirmation, and refuses an unencrypted connection. Do not print or place the database connection string in shell history. The confirmation literal is a non-secret operator guard; it is not a credential. Do not use the runtime role for privileged seeding if it lacks these two table grants.

If Aiven Dev ACL inspection shows these table privileges are missing, apply the following reviewed SQL as a database operator. It was **not run** during this task:

```sql
BEGIN;
GRANT SELECT, INSERT, UPDATE ON TABLE public.inventory_items TO pod_api_dev;
GRANT SELECT, INSERT, UPDATE ON TABLE public.stock_reservations TO pod_api_dev;
REVOKE UPDATE, DELETE ON TABLE public.stock_movements FROM pod_api_dev;
GRANT SELECT, INSERT ON TABLE public.stock_movements TO pod_api_dev;
COMMIT;
```

The reservation engine also reads `order_items` and `product_variants`; movement history joins `users`, and detail joins `products`. Confirm the existing runtime role already has the necessary `SELECT` privileges on those existing tables and the existing Catalog role can update Variant mappings. A direct `REVOKE` does not remove privileges inherited through another role or the table owner's inherent rights, so inspect ownership and inherited memberships before claiming movement history is database-level append-only. Do not grant `UPDATE` or `DELETE` on `stock_movements` to the runtime role.

## Admin UI

- `/inventory`: searchable/filterable/sortable paginated list with on-hand, reserved, and available quantities.
- `/inventory/new` and `/inventory/{id}/edit`: validated create/edit forms. Counts are not editable here.
- `/inventory/{id}`: details, Variant links, receipt form, adjustment form with before/projected stock, confirmation dialog, and movement history with actor/reason/reference.
- UI/API errors, loading and empty states are present. Tables scroll horizontally on narrow screens; forms and actions remain keyboard-operable.

## Verification

| Check | Result |
|---|---|
| `pnpm api:types` | PASS |
| `pnpm lint` | PASS |
| `pnpm typecheck` | PASS on a serialized rerun after a transient `.next/types` race during parallel checks |
| `pnpm test` | PASS on a serialized rerun: backend 12 files/74 tests, shared 2/6, Customer 4/6, Admin 2/11 (20 files, 97 tests total) |
| Deployment-policy tests | PASS; 29 tests covering Hostless exact SHA/readiness, Netlify targeting/hooks, and no deploy on disallowed paths/events |
| Inventory PostgreSQL integration | **NOT VERIFIED**; the new isolated loopback-only suite is present, but no `INVENTORY_TEST_DATABASE_URL` was configured and Docker Engine was unavailable. It was run without a DB URL and reported one skipped file/two skipped cases. The regular PostgreSQL integration suite was not run because the repository's backend `.env` may target Aiven. |
| `pnpm build` | PASS; backend, Customer, and Admin builds completed. |
| Docker image build | NOT RUN; Docker CLI was present but the engine was unavailable. |
| Targeted secret-pattern scan | PASS; 33 changed/untracked files scanned, zero matches for private-key markers, AWS/GitHub tokens, JWT literals, or credential-bearing database URIs. No dedicated secret-scanner binary is installed, so this is not a Gitleaks-equivalent scan. |
| `git diff --check` | PASS; Git emitted only expected Windows LF/CRLF normalization warnings. |
| Hostless / Netlify deployment | Implementation commit `68817b57b17308bfd1966128725ea9207329590a` was pushed to `origin/dev`. GitHub Actions run status could not be retrieved: `gh` is unavailable and the unauthenticated Actions API returned HTTP 403. No run ID, Hostless deployment ID/readiness, or Netlify build/published status is verified. Cloud database seed/GRANT and Cloud E2E remain separate. |

The PostgreSQL concurrency result must remain **NOT VERIFIED** until `inventory.integration.ts` passes against a disposable loopback PostgreSQL instance. Unit tests with an in-memory transaction fake are not evidence of PostgreSQL row-lock behavior.

## Manual Dev acceptance still required

1. Run the permission seed and apply only the reviewed ACL statements if Aiven Dev inspection requires them; verify the runtime role is not `avnadmin` and has no database-administration privileges.
2. Verify `pod_api_dev` can insert/update the three Inventory tables as required, can only insert/read movements, and can select the existing order/catalog/user rows used by the service.
3. After Hostless readiness and Admin Netlify Dev publish, sign into an existing Admin account and verify its permissions include all four Inventory codes.
4. In Admin Dev, create a uniquely coded test item, receipt 100, adjust -5, verify on-hand 95/reserved 0/available 95 and history, map an active Variant, reload to confirm persistence, then unlink it before deactivation if desired.
5. Run the isolated PostgreSQL integration suite and the Dev UI/API flow before claiming cloud acceptance. No production deployment is part of this task.
