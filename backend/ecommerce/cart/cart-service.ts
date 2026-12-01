import type { StoragePort } from '../../core/contracts/storage.js';
import type { CartRow, CartSaleLine, CommerceStore } from '../../core/repositories/commerce-store.js';
import { DomainError } from '../../core/shared/domain-error.js';
import { addMoneyMinorUnits, formatMoneyMinorUnits, multiplyMoneyMinorUnits, parseMoneyMinorUnits } from '../../core/shared/money.js';
import { normalizeOptionConfig } from '../catalog/rules.js';

const MAX_CART_LINES = 100;
const MAX_INTEGER_QUANTITY = 2_147_483_647;

export interface CartIssue {
  code: string;
  itemId?: string;
  message: string;
}

export interface CartItemView {
  id: string;
  product: { id: string; name: string; slug: string } | null;
  variant: { id: string; sku: string; options: Array<{ code: string; label: string; value: string }> } | null;
  thumbnail: { mediaId: string; url: string } | null;
  quantity: number;
  currentUnitPrice: string | null;
  lineTotal: string | null;
  currency: string | null;
  availability: 'AVAILABLE' | 'INSUFFICIENT_STOCK' | 'UNAVAILABLE';
  issues: CartIssue[];
}

export interface CartView {
  id: string;
  status: 'ACTIVE';
  items: CartItemView[];
  currency: 'VND';
  estimatedSubtotal: string | null;
  validationIssues: CartIssue[];
  updatedAt: string;
}

function conflict(code: string, detail: string): never {
  throw new DomainError(409, code, 'Conflict', detail);
}

function notFound(): never {
  throw new DomainError(404, 'CART_NOT_FOUND', 'Not Found', 'The active cart was not found.');
}

function uniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}

function saleBlocker(line: CartSaleLine | undefined): CartIssue | null {
  if (!line) return { code: 'VARIANT_NOT_AVAILABLE', message: 'Không tìm thấy biến thể này.' };
  if (line.productStatus !== 'ACTIVE' || !line.productTypeActive) return { code: 'PRODUCT_NOT_AVAILABLE', message: 'Sản phẩm hiện không được bán.' };
  if (line.variantStatus !== 'ACTIVE') return { code: 'VARIANT_INACTIVE', message: 'Biến thể hiện không được bán.' };
  if (!line.variantInventoryItemId || line.inventoryStatus === null) return { code: 'INVENTORY_MAPPING_INVALID', message: 'Biến thể chưa được gắn với phôi hợp lệ.' };
  if (line.inventoryStatus !== 'ACTIVE') return { code: 'INVENTORY_ITEM_INACTIVE', message: 'Phôi của biến thể hiện không khả dụng.' };
  if (line.variantCurrency.trim() !== 'VND') return { code: 'CURRENCY_UNSUPPORTED', message: 'Đơn vị tiền của biến thể chưa được hỗ trợ.' };
  return null;
}

function optionLabels(line: CartSaleLine): Array<{ code: string; label: string; value: string }> {
  const values: Array<{ code: string; label: string; value: string }> = [];
  let definitions: ReturnType<typeof normalizeOptionConfig>['options'] = [];
  try {
    definitions = normalizeOptionConfig(line.optionConfig).options;
  } catch {
    // Keep the stored values visible when a legacy option definition cannot be normalized.
  }
  for (const [code, rawValue] of Object.entries(line.variantOptionValues)) {
    const value = typeof rawValue === 'string' ? rawValue : String(rawValue);
    const definition = definitions.find((option) => option.code === code);
    values.push({
      code,
      label: definition?.label ?? code,
      value: definition?.valueLabels?.[value] ?? value,
    });
  }
  return values;
}

function thumbnailUrl(
  line: CartSaleLine,
  candidates: Array<{ mediaId: string; storageKey: string; variantId: string | null; isPrimary: boolean; sortOrder: number }>,
  storage?: StoragePort,
): CartItemView['thumbnail'] {
  if (!storage) return null;
  const variantMedia = candidates.find((media) => media.variantId === line.variantId);
  const productMedia = candidates.find((media) => media.variantId === null);
  const media = variantMedia ?? productMedia;
  return media ? { mediaId: media.mediaId, url: storage.getProductImageUrl(media.storageKey, 'thumbnail') } : null;
}

export class CartService {
  constructor(private readonly store: CommerceStore, private readonly storage?: StoragePort) {}

  async getOrCreateGuestCart(tokenHash: string): Promise<CartRow> {
    const current = await this.store.findActiveGuestCart(tokenHash);
    if (current) return current;
    try {
      return await this.store.transaction(async ({ commerce }) => {
        const raced = await commerce.findActiveGuestCart(tokenHash, true);
        return raced ?? commerce.createGuestCart(tokenHash);
      });
    } catch (error) {
      if (!uniqueViolation(error)) throw error;
      const raced = await this.store.findActiveGuestCart(tokenHash);
      if (raced) return raced;
      throw error;
    }
  }

  async getGuestCart(tokenHash: string): Promise<CartView> {
    const cart = await this.getOrCreateGuestCart(tokenHash);
    return this.buildView(this.store, cart, tokenHash);
  }

  async addItem(tokenHash: string, variantId: string, quantity: number): Promise<CartView> {
    this.assertQuantity(quantity);
    await this.store.transaction(async ({ commerce }) => {
      const current = await commerce.findActiveGuestCart(tokenHash, true);
      if (!current) notFound();
      const sale = (await commerce.listCartSaleLines([variantId]))[0];
      const blocker = saleBlocker(sale);
      if (blocker) conflict(blocker.code, blocker.message);

      const duplicates = await commerce.findMergeableCartItems(current.id, variantId, true);
      if (duplicates.length === 0) {
        const lines = await commerce.listCartItems(current.id, true);
        if (lines.length >= MAX_CART_LINES) conflict('CART_LIMIT_REACHED', 'The cart contains the maximum number of items.');
        await commerce.createCartItem(current.id, variantId, quantity);
      } else {
        const first = duplicates[0];
        if (!first) throw new Error('Cart item lock returned an empty result.');
        const nextQuantity = duplicates.reduce((total, item) => total + item.quantity, quantity);
        this.assertQuantity(nextQuantity);
        await commerce.updateCartItemQuantity(current.id, first.id, nextQuantity);
        for (const duplicate of duplicates.slice(1)) await commerce.removeCartItem(current.id, duplicate.id);
      }
      await commerce.touchCart(current.id);
    });
    return this.buildView(this.store, await this.getOrCreateGuestCart(tokenHash), tokenHash);
  }

  async updateItem(tokenHash: string, itemId: string, quantity: number): Promise<CartView> {
    this.assertQuantity(quantity);
    await this.store.transaction(async ({ commerce }) => {
      const current = await commerce.findActiveGuestCart(tokenHash, true);
      if (!current) notFound();
      await commerce.listCartItems(current.id, true);
      if (!await commerce.updateCartItemQuantity(current.id, itemId, quantity)) {
        throw new DomainError(404, 'CART_ITEM_NOT_FOUND', 'Not Found', 'The cart item was not found.');
      }
      await commerce.touchCart(current.id);
    });
    return this.buildView(this.store, await this.getOrCreateGuestCart(tokenHash), tokenHash);
  }

  async removeItem(tokenHash: string, itemId: string): Promise<CartView> {
    await this.store.transaction(async ({ commerce }) => {
      const current = await commerce.findActiveGuestCart(tokenHash, true);
      if (!current) notFound();
      await commerce.listCartItems(current.id, true);
      if (!await commerce.removeCartItem(current.id, itemId)) {
        throw new DomainError(404, 'CART_ITEM_NOT_FOUND', 'Not Found', 'The cart item was not found.');
      }
      await commerce.touchCart(current.id);
    });
    return this.buildView(this.store, await this.getOrCreateGuestCart(tokenHash), tokenHash);
  }

  async clear(tokenHash: string): Promise<CartView> {
    await this.store.transaction(async ({ commerce }) => {
      const current = await commerce.findActiveGuestCart(tokenHash, true);
      if (!current) notFound();
      await commerce.listCartItems(current.id, true);
      await commerce.clearCartItems(current.id);
      await commerce.touchCart(current.id);
    });
    return this.buildView(this.store, await this.getOrCreateGuestCart(tokenHash), tokenHash);
  }

  private assertQuantity(quantity: number): void {
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_INTEGER_QUANTITY) {
      throw new DomainError(400, 'INVALID_CART_QUANTITY', 'Bad Request', 'Quantity must be a positive whole number within the supported range.');
    }
  }

  async buildView(commerce: CommerceStore, cart: CartRow, tokenHash: string): Promise<CartView> {
    const owned = await commerce.findActiveGuestCart(tokenHash);
    if (!owned || owned.id !== cart.id || cart.status !== 'ACTIVE') notFound();
    const items = await commerce.listCartItems(cart.id);
    const sales = await commerce.listCartSaleLines([...new Set(items.map(({ variantId }) => variantId))]);
    const byVariant = new Map(sales.map((line) => [line.variantId, line]));
    const productIds = [...new Set(sales.map(({ productId }) => productId))];
    const variantIds = sales.map(({ variantId }) => variantId);
    const media = await commerce.listPublicProductMedia(productIds, variantIds);
    const mediaByProduct = new Map<string, typeof media>();
    for (const item of media) {
      const current = mediaByProduct.get(item.productId) ?? [];
      current.push(item);
      mediaByProduct.set(item.productId, current);
    }

    const demand = new Map<string, number>();
    for (const item of items) {
      const sale = byVariant.get(item.variantId);
      if (sale && !saleBlocker(sale) && sale.variantInventoryItemId) {
        demand.set(sale.variantInventoryItemId, (demand.get(sale.variantInventoryItemId) ?? 0) + item.quantity);
      }
    }

    let subtotalMinor = 0n;
    let subtotalValid = true;
    const viewItems: CartItemView[] = items.map((item) => {
      const sale = byVariant.get(item.variantId);
      const issues: CartIssue[] = [];
      const blocker = saleBlocker(sale);
      if (blocker) issues.push({ ...blocker, itemId: item.id });

      let lineTotal: string | null = null;
      let currentUnitPrice: string | null = sale?.variantPrice ?? null;
      if (sale) {
        try {
          const lineMinor = multiplyMoneyMinorUnits(parseMoneyMinorUnits(sale.variantPrice), item.quantity);
          subtotalMinor = addMoneyMinorUnits(subtotalMinor, lineMinor);
          lineTotal = formatMoneyMinorUnits(lineMinor);
          currentUnitPrice = formatMoneyMinorUnits(parseMoneyMinorUnits(sale.variantPrice));
        } catch {
          subtotalValid = false;
          currentUnitPrice = null;
          issues.push({ code: 'PRICE_UNAVAILABLE', itemId: item.id, message: 'Giá hiện tại chưa thể tính chính xác.' });
        }
      } else {
        subtotalValid = false;
      }

      let availability: CartItemView['availability'] = blocker ? 'UNAVAILABLE' : 'AVAILABLE';
      if (!blocker && sale?.variantInventoryItemId) {
        const sharedNeed = demand.get(sale.variantInventoryItemId) ?? item.quantity;
        const available = (sale.onHandQty ?? 0) - (sale.reservedQty ?? 0);
        if (sharedNeed > available) {
          availability = 'INSUFFICIENT_STOCK';
          issues.push({ code: 'INSUFFICIENT_STOCK', itemId: item.id, message: 'Tổng số lượng trong giỏ vượt quá lượng phôi hiện khả dụng.' });
        }
      }
      const mediaCandidates = sale ? mediaByProduct.get(sale.productId) ?? [] : [];
      return {
        id: item.id,
        product: sale ? { id: sale.productId, name: sale.productName, slug: sale.productSlug } : null,
        variant: sale ? { id: sale.variantId, sku: sale.variantSku, options: optionLabels(sale) } : null,
        thumbnail: sale ? thumbnailUrl(sale, mediaCandidates, this.storage) : null,
        quantity: item.quantity,
        currentUnitPrice,
        lineTotal,
        currency: sale?.variantCurrency.trim() ?? null,
        availability,
        issues,
      };
    });

    const validationIssues = viewItems.flatMap(({ issues }) => issues);
    return {
      id: cart.id,
      status: 'ACTIVE',
      items: viewItems,
      currency: 'VND',
      estimatedSubtotal: subtotalValid ? formatMoneyMinorUnits(subtotalMinor) : null,
      validationIssues,
      updatedAt: cart.updatedAt.toISOString(),
    };
  }
}
