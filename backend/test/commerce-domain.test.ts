import { describe, expect, it } from 'vitest';
import type { CartItemRow, CartRow, CartSaleLine, CommerceStore, CommerceTransaction } from '../core/repositories/commerce-store.js';
import type { InventoryStore } from '../core/repositories/inventory-store.js';
import { addMoneyMinorUnits, formatMoneyMinorUnits, multiplyMoneyMinorUnits, parseMoneyMinorUnits } from '../core/shared/money.js';
import { CartService, type CartView } from '../ecommerce/cart/cart-service.js';
import { buildQuote, type CheckoutPolicy } from '../ecommerce/checkout/checkout-service.js';
import { createGuestCartToken, hashGuestCartToken } from '../ecommerce/cart/guest-cart-token.js';

const instant = new Date('2026-12-01T08:00:00.000Z');

function cartRow(id: string, tokenHash: string): CartRow {
  return {
    id, userId: null, guestTokenHash: tokenHash, status: 'ACTIVE', expiresAt: null,
    createdAt: instant, updatedAt: instant,
  };
}

function cartItem(id: string, cartId: string, variantId: string, quantity: number): CartItemRow {
  return { id, cartId, variantId, quantity, customization: null, sourceMediaId: null, previewMediaId: null, createdAt: instant, updatedAt: instant };
}

function saleLine(variantId: string, overrides: Partial<CartSaleLine> = {}): CartSaleLine {
  return {
    variantId, productId: `prd_${variantId}`, productName: `Product ${variantId}`, productSlug: `product-${variantId}`,
    productStatus: 'ACTIVE', productTypeId: 'pty_test', productTypeName: 'Print', productTypeCode: 'print', productTypeActive: true,
    optionConfig: {}, variantSku: `SKU-${variantId}`, variantOptionValues: { size: 'M' }, variantPrice: '125.50', variantCurrency: 'VND',
    variantStatus: 'ACTIVE', variantInventoryItemId: 'inv_shared', inventoryItemName: 'Blank', inventoryItemCode: 'BLANK-01',
    inventorySpecifications: { size: 'A3' }, inventoryUnit: 'piece', inventoryStatus: 'ACTIVE', onHandQty: 10, reservedQty: 0, artworkMediaId: null,
    ...overrides,
  };
}

class MemoryCommerce {
  carts: CartRow[];
  items: CartItemRow[];
  sales: CartSaleLine[];
  reservationsCreated = 0;
  movementsCreated = 0;
  private nextItem = 1;

  constructor(carts: CartRow[], items: CartItemRow[], sales: CartSaleLine[]) {
    this.carts = carts;
    this.items = items;
    this.sales = sales;
  }

  async transaction<T>(work: (transaction: CommerceTransaction) => Promise<T>): Promise<T> {
    return work({ commerce: this as unknown as CommerceStore, inventory: {} as InventoryStore });
  }
  async findActiveGuestCart(tokenHash: string): Promise<CartRow | null> { return this.carts.find((row) => row.guestTokenHash === tokenHash && row.status === 'ACTIVE') ?? null; }
  async createGuestCart(tokenHash: string): Promise<CartRow> {
    const row = cartRow(`crt_new_${this.carts.length + 1}`, tokenHash);
    this.carts.push(row);
    return row;
  }
  async listCartItems(cartId: string): Promise<CartItemRow[]> { return this.items.filter((row) => row.cartId === cartId); }
  async listCartSaleLines(variantIds: string[]): Promise<CartSaleLine[]> { return this.sales.filter((row) => variantIds.includes(row.variantId)); }
  async listPublicProductMedia(): Promise<[]> { return []; }
  async findMergeableCartItems(cartId: string, variantId: string): Promise<CartItemRow[]> { return this.items.filter((row) => row.cartId === cartId && row.variantId === variantId && row.customization === null && row.sourceMediaId === null && row.previewMediaId === null); }
  async createCartItem(cartId: string, variantId: string, quantity: number): Promise<CartItemRow> {
    const row = cartItem(`cit_new_${this.nextItem++}`, cartId, variantId, quantity);
    this.items.push(row);
    return row;
  }
  async updateCartItemQuantity(cartId: string, itemId: string, quantity: number): Promise<CartItemRow | null> {
    const row = this.items.find((item) => item.cartId === cartId && item.id === itemId);
    if (!row) return null;
    row.quantity = quantity;
    return row;
  }
  async removeCartItem(cartId: string, itemId: string): Promise<boolean> {
    const index = this.items.findIndex((item) => item.cartId === cartId && item.id === itemId);
    if (index < 0) return false;
    this.items.splice(index, 1);
    return true;
  }
  async clearCartItems(cartId: string): Promise<void> { this.items = this.items.filter((row) => row.cartId !== cartId); }
  async touchCart(cartId: string): Promise<void> {
    const row = this.carts.find((cart) => cart.id === cartId);
    if (row) row.updatedAt = new Date(instant.getTime() + 1000);
  }
}

describe('exact money arithmetic', () => {
  it('multiplies and sums minor units without floating point drift', () => {
    const line = multiplyMoneyMinorUnits(parseMoneyMinorUnits('0.10'), 3);
    expect(formatMoneyMinorUnits(addMoneyMinorUnits(line, parseMoneyMinorUnits('0.20')))).toBe('0.50');
  });

  it('rejects invalid precision, negative values, and numeric(18,2) overflow', () => {
    expect(() => parseMoneyMinorUnits('1.001')).toThrow(RangeError);
    expect(() => parseMoneyMinorUnits('-1.00')).toThrow(RangeError);
    expect(() => multiplyMoneyMinorUnits(parseMoneyMinorUnits('9999999999999999.99'), 2)).toThrow(RangeError);
  });
});

describe('guest cart ownership and shared inventory view', () => {
  it('creates high-entropy guest credentials and stores only their hash representation', () => {
    const token = createGuestCartToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const hash = hashGuestCartToken(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain(token);
    expect(() => hashGuestCartToken('short-token')).toThrow();
  });

  it('keeps guest carts isolated and aggregates shared blank demand across variants', async () => {
    const tokenA = 'a'.repeat(64);
    const tokenB = 'b'.repeat(64);
    const rowA = cartRow('crt_a', tokenA);
    const rowB = cartRow('crt_b', tokenB);
    const store = new MemoryCommerce(
      [rowA, rowB],
      [cartItem('cit_a1', rowA.id, 'var_a', 6), cartItem('cit_a2', rowA.id, 'var_b', 5), cartItem('cit_b1', rowB.id, 'var_a', 1)],
      [saleLine('var_a'), saleLine('var_b')],
    );
    const service = new CartService(store as unknown as CommerceStore);

    const viewA = await service.getGuestCart(tokenA);
    const viewB = await service.getGuestCart(tokenB);

    expect(viewA.items.map(({ id }) => id)).toEqual(['cit_a1', 'cit_a2']);
    expect(viewA.items.map(({ availability }) => availability)).toEqual(['INSUFFICIENT_STOCK', 'INSUFFICIENT_STOCK']);
    expect(viewB.items.map(({ id }) => id)).toEqual(['cit_b1']);
    expect(viewA.validationIssues.map(({ code }) => code)).toEqual(['INSUFFICIENT_STOCK', 'INSUFFICIENT_STOCK']);
  });

  it('marks a formerly saleable variant unavailable and does not reserve inventory on cart mutation', async () => {
    const tokenHash = 'c'.repeat(64);
    const cart = cartRow('crt_c', tokenHash);
    const store = new MemoryCommerce([cart], [], [saleLine('var_c', { variantStatus: 'INACTIVE' })]);
    const service = new CartService(store as unknown as CommerceStore);

    await expect(service.addItem(tokenHash, 'var_c', 1)).rejects.toMatchObject({ code: 'VARIANT_INACTIVE' });
    store.sales[0] = saleLine('var_c');
    const view = await service.addItem(tokenHash, 'var_c', 2);

    expect(view.items[0]?.quantity).toBe(2);
    expect(view.items[0]?.availability).toBe('AVAILABLE');
    expect(store.reservationsCreated).toBe(0);
    expect(store.movementsCreated).toBe(0);
  });
});

describe('checkout quote policy and versioning', () => {
  const policy: CheckoutPolicy = { codEnabled: true, flatShippingFeeVnd: '5000.00', taxAmountVnd: '0.00', cancellationEnabled: false };
  const cart: CartView = {
    id: 'crt_quote', status: 'ACTIVE', currency: 'VND', updatedAt: instant.toISOString(), validationIssues: [],
    estimatedSubtotal: '251.00',
    items: [{ id: 'cit_quote', product: { id: 'prd_a', name: 'Print', slug: 'print' }, variant: { id: 'var_a', sku: 'SKU-A', options: [] }, thumbnail: null, quantity: 2, currentUnitPrice: '125.50', lineTotal: '251.00', currency: 'VND', availability: 'AVAILABLE', issues: [] }],
  };

  it('uses configured server-side amounts and exact totals', () => {
    const quote = buildQuote(cart, policy);
    expect(quote.canCheckout).toBe(true);
    expect(quote.totalAmount).toBe('5251.00');
    expect(quote.paymentMethods).toEqual(['COD']);
  });

  it('offers Mock Payment only when enabled and the exact VND total is a whole đồng amount', () => {
    const enabledPolicy = { ...policy, codEnabled: false, mockPaymentEnabled: true };
    const quote = buildQuote(cart, enabledPolicy);
    expect(quote.paymentMethods).toEqual(['MOCK_PAYMENT']);
    expect(quote.canCheckout).toBe(true);

    const unsupported = buildQuote({
      ...cart,
      estimatedSubtotal: '251.50',
      items: [{ ...cart.items[0]!, currentUnitPrice: '125.75', lineTotal: '251.50' }],
    }, enabledPolicy);
    expect(unsupported.paymentMethods).toEqual([]);
    expect(unsupported.blockers.map(({ code }) => code)).toContain('PAYMENT_METHODS_UNAVAILABLE');
  });

  it('keeps checkout closed until every pricing and payment policy is explicitly configured', () => {
    const quote = buildQuote(cart, { ...policy, codEnabled: false, flatShippingFeeVnd: null, taxAmountVnd: null });
    expect(quote.canCheckout).toBe(false);
    expect(quote.paymentMethods).toEqual([]);
    expect(quote.blockers.map(({ code }) => code)).toEqual(expect.arrayContaining(['PAYMENT_METHODS_UNAVAILABLE', 'SHIPPING_POLICY_UNCONFIGURED', 'TAX_POLICY_UNCONFIGURED']));
  });

  it('requires a new quote after a current price changes', () => {
    const first = buildQuote(cart, policy);
    const changed = buildQuote({ ...cart, items: [{ ...cart.items[0]!, currentUnitPrice: '126.00', lineTotal: '252.00' }], estimatedSubtotal: '252.00' }, policy);
    expect(changed.quoteVersion).not.toBe(first.quoteVersion);
    expect(changed.totalAmount).toBe('5252.00');
  });
});
