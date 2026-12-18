import assert from 'node:assert/strict';
import test from 'node:test';
import { assertCheckoutProtection, CustomerSmokeError } from './smoke-cloudflare-customer.mjs';

const checkoutHtml = ({ notice = true, confirmationDisabled = true } = {}) => `
  <main>
    ${notice ? '<div class="commerce-notice" role="status"><svg aria-hidden="true"></svg><span>Preview checkout · API hiện hỗ trợ guest cart và COD khi cấu hình thương mại sẵn sàng.</span></div>' : ''}
    <button type="submit" class="commerce-primary"${confirmationDisabled ? ' disabled=""' : ''}><svg aria-hidden="true"></svg> Xác nhận đơn preview</button>
  </main>
`;

test('accepts initial checkout HTML with preview notice and disabled order confirmation', () => {
  assert.doesNotThrow(() => assertCheckoutProtection(checkoutHtml()));
});

test('rejects checkout HTML missing the initial preview notice', () => {
  assert.throws(
    () => assertCheckoutProtection(checkoutHtml({ notice: false })),
    (error) => error instanceof CustomerSmokeError && error.stage === 'checkout' && /initial preview-only notice/.test(error.message),
  );
});

test('rejects checkout HTML with an enabled order confirmation control', () => {
  assert.throws(
    () => assertCheckoutProtection(checkoutHtml({ confirmationDisabled: false })),
    (error) => error instanceof CustomerSmokeError && error.stage === 'checkout' && /disabled preview confirmation control/.test(error.message),
  );
});
