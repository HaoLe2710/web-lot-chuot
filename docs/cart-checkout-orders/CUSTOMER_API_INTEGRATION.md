# Customer API handoff

## Version and connection

All paths use `/api/v1`. The browser should call the same-origin Customer BFF at `/api/v1/...`; the BFF forwards to Backend. The Backend base URL is server configuration and must not be embedded as a secret or API credential in browser code. Contracts are in `backend/openapi.json`; shared TypeScript declarations are generated at `frontend/global/src/api/schema.d.ts`.

## Guest ownership and BFF requirements

1. On first cart visit, call `GET /api/v1/cart`. Backend creates a 256-bit base64url `pod_guest_cart` session token, stores only its SHA-256 hash and responds with `Set-Cookie: pod_guest_cart=…; Path=/api/v1; HttpOnly; SameSite=Lax` (also `Secure` in production). There is no explicit `Max-Age`; guest-cart database expiry is TBD.
2. The Customer BFF must forward the incoming `Cookie` and the request `Origin` to Backend. It must relay Backend `Set-Cookie` to the browser without removing `HttpOnly`, `SameSite`, `Secure` or `Path`. The cookie is not readable by JavaScript and must never be copied to local storage, URLs or logs.
3. All cart mutations, quote, checkout and guest-order lookup require an `Origin` that exactly matches configured `CUSTOMER_ORIGIN`/allowed origins. Send JSON and preserve the `Idempotency-Key` on checkout. Return `Cache-Control: no-store` responses without caching PII.
4. Do not forward Admin cookies or treat an Admin bearer as a Customer identity. An `Authorization` header on these guest routes currently returns `503 CUSTOMER_AUTH_UNAVAILABLE`. Authenticated cart, guest-to-user merge and account order history await Customer auth integration.

## Endpoints

| Method and path | Request | Success | Common errors |
|---|---|---|---|
| `GET /api/v1/cart` | No body | `200 { data: CartView }`; initializes cookie when absent | `400 GUEST_CART_COOKIE_INVALID`, `503 CUSTOMER_AUTH_UNAVAILABLE` |
| `POST /api/v1/cart/items` | `{ "variantId": "var_…", "quantity": 2 }` | `200 { data: CartView }` | `403 CSRF_REJECTED`, `428 GUEST_CART_SESSION_REQUIRED`, `409 VARIANT_INACTIVE` / `PRODUCT_NOT_AVAILABLE` / `INVENTORY_MAPPING_INVALID` |
| `PATCH /api/v1/cart/items/{id}` | `{ "quantity": 3 }` | `200 { data: CartView }` | `403 CSRF_REJECTED`, `428 GUEST_CART_SESSION_REQUIRED`, `404 CART_ITEM_NOT_FOUND` |
| `DELETE /api/v1/cart/items/{id}` | No body | `200 { data: CartView }` | `403 CSRF_REJECTED`, `428 GUEST_CART_SESSION_REQUIRED`, `404 CART_ITEM_NOT_FOUND` |
| `DELETE /api/v1/cart/items` | No body | `200 { data: CartView }` | `403 CSRF_REJECTED`, `428 GUEST_CART_SESSION_REQUIRED` |
| `POST /api/v1/cart/validate` | `{ "cartId": "crt_…" }` | `200 { data: CartView }` | `403 CSRF_REJECTED`, `428 GUEST_CART_SESSION_REQUIRED`, `404 CART_NOT_FOUND` |
| `GET /api/v1/checkout/options` | No body | `200 { data: { checkoutAvailable, paymentMethods } }` | `503` only for an unavailable service |
| `POST /api/v1/checkout/quote` | `{ "cartId": "crt_…" }` | `200 { data: CheckoutQuote }` | `403 CSRF_REJECTED`, `428 GUEST_CART_SESSION_REQUIRED`, `404 CART_NOT_FOUND`; policy blockers are returned in the quote |
| `POST /api/v1/checkout` | See request example below | `201 { data: CheckoutResult }` | `403 CSRF_REJECTED`, `409 PRICING_CHANGED` / `IDEMPOTENCY_KEY_REUSED` / `INSUFFICIENT_STOCK`, `503 CHECKOUT_UNAVAILABLE` |
| `POST /api/v1/orders/lookup` | `{ "orderNumber": "ORD-…" }` | `200 { data: GuestOrder }` | `403 CSRF_REJECTED`, `404 ORDER_NOT_FOUND`, `428 GUEST_CART_SESSION_REQUIRED` |

Guest endpoints also return `429` when their per-route rate limit is exceeded. A supplied `Authorization` header currently produces `503 CUSTOMER_AUTH_UNAVAILABLE` because Customer account authentication has not been integrated.

Cart response contains `id`, `status`, lines with Product/Variant IDs and display data, option labels, public thumbnail, quantity, current unit price, line total, availability/issues, estimated subtotal and currency. It never returns raw inventory balances, internal inventory IDs/configuration or storage keys. A cart is not a stock reservation.

Example cart success response:

```json
{
  "data": {
    "id": "crt_example",
    "status": "ACTIVE",
    "items": [{
      "id": "cit_example",
      "product": { "id": "prd_example", "name": "Desk Mat", "slug": "desk-mat" },
      "variant": { "id": "var_example", "sku": "MAT-BLACK", "options": [{ "code": "color", "label": "Màu sắc", "value": "Đen" }] },
      "thumbnail": { "mediaId": "med_example", "url": "https://cdn.example.test/desk-mat.jpg" },
      "quantity": 1,
      "currentUnitPrice": "251000.00",
      "lineTotal": "251000.00",
      "currency": "VND",
      "availability": "AVAILABLE",
      "issues": []
    }],
    "currency": "VND",
    "estimatedSubtotal": "251000.00",
    "validationIssues": [],
    "updatedAt": "2026-12-01T10:00:00.000Z"
  }
}
```

Quote example (policy is incomplete, so checkout is blocked; quote still includes the current item and subtotal):

```json
{
  "data": {
    "cartId": "crt_example",
    "quoteVersion": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    "canCheckout": false,
    "currency": "VND",
    "subtotalAmount": "251000.00",
    "discountAmount": "0.00",
    "shippingFee": null,
    "taxAmount": null,
    "totalAmount": null,
    "paymentMethods": [],
    "blockers": [
      { "code": "PAYMENT_METHODS_UNAVAILABLE", "message": "Chưa có phương thức thanh toán được bật." },
      { "code": "SHIPPING_POLICY_UNCONFIGURED", "message": "Chưa cấu hình phí vận chuyển." },
      { "code": "TAX_POLICY_UNCONFIGURED", "message": "Chưa cấu hình cách tính thuế." }
    ],
    "items": [{
      "itemId": "cit_example",
      "productName": "Desk Mat",
      "variantSku": "MAT-BLACK",
      "quantity": 1,
      "unitPrice": "251000.00",
      "lineTotal": "251000.00",
      "availability": "AVAILABLE"
    }]
  }
}
```

Checkout request example (current supported method is COD only):

```http
POST /api/v1/checkout
Origin: https://shop.example
Cookie: pod_guest_cart=<browser-managed>
Content-Type: application/json
Idempotency-Key: checkout-<stable-client-generated-key>
```

```json
{
  "cartId": "crt_example",
  "quoteVersion": "<quoteVersion returned by the latest quote>",
  "paymentMethod": "COD",
  "contact": { "recipientName": "Nguyen An", "phone": "0900000000", "email": "an@example.test" },
  "shippingAddress": { "line1": "1 Main Street", "ward": "Ward 1", "district": "District 1", "province": "HCMC", "country": "VN" }
}
```

On success the response contains order ID/number, `PENDING` status, currency, total and a payment summary with ID, method, status, provider, transaction reference, amount and currency. Keep the same key and exact body for retries. A changed quote returns `409 PRICING_CHANGED`; fetch a new quote and get the customer's confirmation before retrying with a new key. Checkout recomputes all prices and aggregates shared phôi demand by Inventory Item under database locks.

Success response shape (all values are illustrative; the amount must match the accepted quote and does not define a shipping or tax policy):

```json
{
  "data": {
    "id": "ord_example",
    "orderNumber": "ORD-EXAMPLE",
    "status": "PENDING",
    "currency": "VND",
    "totalAmount": "281000.00",
    "payment": {
      "id": "pay_…",
      "method": "COD",
      "status": "PENDING",
      "provider": null,
      "transactionReference": null,
      "amount": "125000.00",
      "currency": "VND"
    }
  }
}
```

## Customer order response and states

Guest order lookup uses the same session cookie after checkout. The response is a safe order snapshot: display Product/Variant data, option labels, public thumbnail references, paid-at-purchase values, payment state and contact/address. It excludes private artwork/storage credentials and internal Inventory IDs/configuration. Incorrect order number or cookie returns the same `404 ORDER_NOT_FOUND` response.

Order starts `PENDING`. Admin may confirm eligible COD orders to `CONFIRMED`; payment remains `PENDING`. Eligible pre-production cancellation may set `CANCELLED` and release HELD phôi. Phase 4 adds a separate Dev-only Mock Payment event API. Payment success does not confirm the order or change inventory. Shipment creation remains behind approved completed production jobs and consumed reservations, which current source does not create. Refund, reservation expiry, real carrier integration and customer account history remain unavailable.

## Error and retry handling

Errors use RFC 9457 Problem Details: `application/problem+json` with `status`, `code`, `detail` and `requestId`. Important codes:

```json
{
  "type": "about:blank",
  "title": "Conflict",
  "status": 409,
  "detail": "The quote no longer matches the cart.",
  "code": "PRICING_CHANGED",
  "requestId": "req_example"
}
```

- `403 CSRF_REJECTED`: missing/unapproved Origin; fix the BFF forwarding and allowed-origin configuration.
- `428 GUEST_CART_SESSION_REQUIRED`, `401 GUEST_CART_TOKEN_INVALID`: initialize the cart and forward its cookie.
- `404 CART_NOT_FOUND`, `CART_ITEM_NOT_FOUND`, `ORDER_NOT_FOUND`: resource is missing or not owned by this guest.
- `409 VARIANT_INACTIVE`, `PRODUCT_NOT_AVAILABLE`, `INVENTORY_MAPPING_INVALID`, `INSUFFICIENT_STOCK`, `CART_REQUIRES_CHANGES`: render issues and let the customer update/remove lines.
- `409 PRICING_CHANGED`: re-quote and request confirmation; do not silently place the order at a new total.
- `409 IDEMPOTENCY_KEY_REUSED`: key was used with a different request; resolve the original request before starting a new one.
- `503 CHECKOUT_UNAVAILABLE`, `CUSTOMER_AUTH_UNAVAILABLE`: explicit policy or identity integration is missing; do not fake a successful checkout.

## Integration readiness

The original Cart/Checkout/Order API contract is extended by the Phase 4 handoff in [docs/mock-payment-shipment/FRONTEND_API_INTEGRATION.md](../mock-payment-shipment/FRONTEND_API_INTEGRATION.md). Mock endpoints are source contracts only until CI, migration, role grants, permission seed and cloud runtime verification are complete. No Customer BFF source was changed. Implement BFF cookie forwarding, Set-Cookie relay, Origin forwarding and stable checkout idempotency handling in the Customer-owned codebase before browser integration.
