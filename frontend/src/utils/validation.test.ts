import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidEmail,
  normalizeShopifyDomain,
  paginateItems,
  validateLoginForm,
  validateRegisterForm,
} from './validation';

test('isValidEmail accepts standard work emails and rejects malformed input', () => {
  assert.equal(isValidEmail('claire@nordicgoods.co'), true);
  assert.equal(isValidEmail('ops+shopify@example.io'), true);
  assert.equal(isValidEmail('not-an-email'), false);
  assert.equal(isValidEmail('missing@tld'), false);
});

test('normalizeShopifyDomain validates and normalizes handles and URLs', () => {
  const fromHandle = normalizeShopifyDomain('nordic-goods');
  assert.equal(fromHandle.valid, true);
  assert.equal(fromHandle.normalized, 'nordic-goods.myshopify.com');

  const fromUrl = normalizeShopifyDomain('https://Kanso-Home.myshopify.com/admin');
  assert.equal(fromUrl.valid, true);
  assert.equal(fromUrl.normalized, 'kanso-home.myshopify.com');

  const wrongDomain = normalizeShopifyDomain('store.example.com');
  assert.equal(wrongDomain.valid, false);
  assert.ok(wrongDomain.error);

  const invalidChars = normalizeShopifyDomain('bad store!');
  assert.equal(invalidChars.valid, false);
});

test('validateLoginForm catches empty fields and short passwords', () => {
  const errors = validateLoginForm({ email: '', password: '123', rememberMe: false });
  assert.ok(errors.email);
  assert.ok(errors.password);

  const valid = validateLoginForm({
    email: 'owner@shopsync.example',
    password: 'Password123',
    rememberMe: true,
  });
  assert.deepEqual(valid, {});
});

test('validateRegisterForm enforces matching passwords and terms acceptance', () => {
  const errors = validateRegisterForm({
    businessName: 'A',
    fullName: '',
    email: 'bad',
    password: 'weak',
    confirmPassword: 'different',
    acceptedTerms: false,
  });
  assert.ok(errors.businessName);
  assert.ok(errors.fullName);
  assert.ok(errors.email);
  assert.ok(errors.password);
  assert.ok(errors.confirmPassword);
  assert.ok(errors.acceptedTerms);

  const valid = validateRegisterForm({
    businessName: 'Northwind Commerce',
    fullName: 'Claire Jensen',
    email: 'claire@northwind.co',
    password: 'StrongPassword9',
    confirmPassword: 'StrongPassword9',
    acceptedTerms: true,
  });
  assert.deepEqual(valid, {});
});

test('paginateItems clamps out-of-bounds pages and slices cleanly', () => {
  const items = Array.from({ length: 23 }, (_, i) => i + 1);
  const page2 = paginateItems(items, 2, 10);
  assert.equal(page2.page, 2);
  assert.equal(page2.totalPages, 3);
  assert.deepEqual(page2.items, [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);

  const clamped = paginateItems(items, 99, 10);
  assert.equal(clamped.page, 3);
  assert.deepEqual(clamped.items, [21, 22, 23]);
});
