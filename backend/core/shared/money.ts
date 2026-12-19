const MAX_MINOR_UNITS = 999_999_999_999_999_999n;
const MONEY_PATTERN = /^(?:0|[1-9]\d{0,15})(?:\.(\d{1,2}))?$/;

export function parseMoneyMinorUnits(value: string): bigint {
  const match = MONEY_PATTERN.exec(value);
  if (!match) throw new RangeError('Money value is outside numeric(18,2) or has an invalid format.');
  const [wholeText = '0', fractionText = ''] = value.split('.');
  const minor = BigInt(wholeText) * 100n + BigInt(fractionText.padEnd(2, '0'));
  if (minor > MAX_MINOR_UNITS) throw new RangeError('Money value is outside numeric(18,2).');
  return minor;
}

/** Converts the exact VND database amount to whole đồng, the currency's smallest unit. */
export function parseVndDong(value: string): bigint {
  const match = /^(0|[1-9]\d{0,15})(?:\.00)?$/.exec(value);
  if (!match?.[1]) throw new RangeError('VND amounts must be whole đồng within numeric(18,2).');
  return BigInt(match[1]);
}

export function formatMoneyMinorUnits(value: bigint): string {
  if (value < 0n || value > MAX_MINOR_UNITS) throw new RangeError('Money value is outside numeric(18,2).');
  const whole = value / 100n;
  const fraction = (value % 100n).toString().padStart(2, '0');
  return `${whole}.${fraction}`;
}

export function multiplyMoneyMinorUnits(value: bigint, quantity: number): bigint {
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new RangeError('Quantity is outside the supported integer range.');
  const result = value * BigInt(quantity);
  if (result > MAX_MINOR_UNITS) throw new RangeError('Money multiplication exceeds numeric(18,2).');
  return result;
}

export function addMoneyMinorUnits(left: bigint, right: bigint): bigint {
  const result = left + right;
  if (result > MAX_MINOR_UNITS) throw new RangeError('Money addition exceeds numeric(18,2).');
  return result;
}
