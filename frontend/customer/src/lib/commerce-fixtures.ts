export type CommerceItem = {
  id: string;
  name: string;
  kind: 'phone-case' | 'desk-mat';
  image: string;
  option: string;
  quantity: number;
  unitPrice: number;
  customization: string;
  isMock: true;
  artworkKey?: string;
  design?: { source: string | null; x: number; y: number; scale: number; rotation: number; flipX: boolean; flipY: boolean };
  dimensions?: { length: number; width: number; thickness: number };
};

export type MockAddress = { label: string; recipient: string; phone: string; line: string; ward: string; district: string; province: string };

const mockPhoneCase: CommerceItem = { id: 'mock-cart-phone-case', name: 'Clear iPhone Case', kind: 'phone-case', image: '/storefront-assets/customize-phone-case.png', option: 'iPhone 15 Pro Max', quantity: 1, unitPrice: 299000, customization: 'Artwork sóng biển · bản xem trước', isMock: true };
const mockDeskMat: CommerceItem = { id: 'mock-cart-desk-mat', name: 'Custom Desk Mat', kind: 'desk-mat', image: '/storefront-assets/customize-desk-mat.png', option: '900 × 400 × 4 mm', quantity: 1, unitPrice: 349000, customization: 'Artwork sóng biển · bản xem trước', isMock: true };
export const mockCartItems: CommerceItem[] = [mockPhoneCase, mockDeskMat];

export const mockCustomer = { name: 'Nguyễn Minh Anh', email: 'minhanh@example.test', phone: '090 000 0000' };
export const previewCartStorageKey = 'deskmat.preview-cart.v22';
export const mockAddresses: MockAddress[] = [{ label: 'Nhà riêng', recipient: 'Nguyễn Minh Anh', phone: '090 000 0000', line: 'Đường Nguyễn Huệ', ward: 'Phường Bến Nghé', district: 'Quận 1', province: 'TP. Hồ Chí Minh' }];

export const mockOrders = [
  { id: 'mock-order-2401', number: 'PREVIEW-2401', date: '12/11/2026', status: 'Đang chuẩn bị', total: 648000, itemCount: 2, image: mockPhoneCase.image, note: 'Đơn mẫu để xem giao diện; chưa phải đơn hàng thật.' },
  { id: 'mock-order-2397', number: 'PREVIEW-2397', date: '28/10/2026', status: 'Đã giao', total: 349000, itemCount: 1, image: mockDeskMat.image, note: 'Đơn mẫu để xem giao diện; chưa có tracking thật.' },
];

export function getMockOrder(id: string) { return mockOrders.find(order => order.id === id) ?? mockOrders[0] ?? { id: 'mock-order-preview', number: 'PREVIEW', date: '—', status: 'Preview', total: 0, itemCount: 1, image: mockDeskMat.image, note: 'Đơn mẫu để xem giao diện.' }; }

export function formatVnd(value: number): string { return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(value); }
export function cartSubtotal(items: CommerceItem[]): number { return items.reduce((total, item) => total + item.unitPrice * item.quantity, 0); }
