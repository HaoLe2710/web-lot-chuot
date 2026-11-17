const VND_FORMAT = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
  maximumFractionDigits: 0,
});
const VND_INTEGER_FORMAT = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

function normalizedPrice(value: string): string {
  const [whole = '0', fraction = ''] = value.split('.');
  const normalizedFraction = fraction.replace(/0+$/, '');
  return normalizedFraction ? `${whole}.${normalizedFraction}` : whole;
}

export function formatVnd(value: string | null | undefined): string {
  if (value === null || value === undefined || !/^(0|[1-9]\d{0,15})(?:\.\d{1,2})?$/.test(value)) {
    return 'Giá chưa được cập nhật';
  }
  const [whole = '0', fraction = ''] = value.split('.');
  if (fraction && /[^0]/.test(fraction)) {
    const formattedWhole = VND_INTEGER_FORMAT.format(BigInt(whole));
    return `${formattedWhole},${fraction.padEnd(2, '0')}\u00A0₫`;
  }
  return VND_FORMAT.format(BigInt(whole));
}

export function formatPriceRange(minimum: string | null, maximum: string | null): string {
  if (minimum === null) return 'Giá chưa được cập nhật';
  const min = formatVnd(minimum);
  if (maximum === null || normalizedPrice(minimum) === normalizedPrice(maximum)) return min;
  return `${min} – ${formatVnd(maximum)}`;
}
