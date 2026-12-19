# Database schema and transaction notes

## Migration

`backend/core/database/migrations/0004_past_quicksilver.sql` is an additive Drizzle migration. It adds nullable payment columns for existing rows, expands the payment method constraint, creates `payment_events`, `shipments`, and `shipment_events`, and adds their foreign keys, check constraints, and query/idempotency indexes. Existing migration files are unchanged.

The migration has not been applied to Supabase or another shared database. Do not use `drizzle-kit push`. Apply through the approved operator migration process only after confirming the target. Never use `pod_runtime` for DDL.

Before enabling either flag, verify that the deployed runtime role can read and write the new tables under the current default-privilege setup. This permission check has not been performed for migration `0004`. Seed the new `payment:mock` and `shipment:mock` permissions through the approved Admin permission-seed process. No seed was run for this work.

## Tables and constraints

- `payments` gains nullable `idempotency_key`, `amount_minor_units`, and `failure_reason`. The new VND amount stores integer đồng and is checked against the existing exact decimal order amount.
- `payment_events` stores normalized event fields, prior and resulting status, accepted or rejected outcome, actor/source, failure reason, and payload hash. Provider event IDs are unique per provider.
- `shipments` stores one Mock Shipment per order, a unique tracking number, state, timestamps, and delivery failure reason.
- `shipment_events` stores normalized status transitions, mock location, actor/source, processing result, and payload hash. Provider event IDs are unique per provider.
- Entity IDs use the repository's controlled `pev_`, `shp_`, and `sev_` prefixes.

The event tables intentionally constrain this implementation to mock providers. A future real provider requires a reviewed additive change to those constraints and its authentication contract.

## Transaction behavior

Checkout remains one transaction for the order snapshot, reservations, payment attempt, cart status, audit history, and idempotency record. The Mock Payment provider creates only a local random reference and performs no external call.

Payment event processing locks the payment and order. Payment status, event outcome, and audit log commit together. Rejected business events are stored for audit. Inventory reservation state is unchanged by payment outcomes.

Shipment creation locks the order, checks the unique-order constraint and production evidence, then writes the shipment, initial tracking event, audit record, and idempotency result together. Shipment transitions lock the shipment and order. Pickup and delivery update the order in the same transaction as the shipment and audit changes.

## Backward compatibility while flags are off

The legacy checkout and payment-list repository methods explicitly select and return the pre-existing payment columns. The new event, shipment, and Mock Payment fields are queried only after an enabled-Dev guard. Startup and existing API reads do not query the new tables. This source review supports deployment with both flags false before migration, but it does not prove the deployed runtime role can use the new schema after migration.
