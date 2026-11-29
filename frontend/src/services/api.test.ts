import test from 'node:test';
import assert from 'node:assert/strict';
import { apiRequest, ApiError, registerUnauthorizedHandler } from './api';

test('apiRequest handles 401 on login endpoint without triggering session expired callback', async () => {
  let unauthorizedCalled = false;
  registerUnauthorizedHandler(() => {
    unauthorizedCalled = true;
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          message: 'Invalid email or password.',
          code: 'HTTP_401',
        },
      }),
      {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }
    );

  try {
    await apiRequest('/auth/login', {
      method: 'POST',
      body: { email: 'bad@user.com', password: 'wrong' },
      skipAuth: true,
    });
    assert.fail('Should have thrown ApiError');
  } catch (err) {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 401);
    assert.equal(err.message, 'Invalid email or password.');
    assert.equal(unauthorizedCalled, false, 'onUnauthorizedCallback should not be called for login');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('apiRequest handles 401 on authenticated endpoint by triggering session expired callback', async () => {
  let unauthorizedCalled = false;
  registerUnauthorizedHandler(() => {
    unauthorizedCalled = true;
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        error: {
          message: 'Invalid or expired authentication token',
          code: 'HTTP_401',
        },
      }),
      {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }
    );

  try {
    await apiRequest('/dashboard/summary', {
      method: 'GET',
    });
    assert.fail('Should have thrown ApiError');
  } catch (err) {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 401);
    assert.equal(err.message, 'Your session has expired. Please sign in again.');
    assert.equal(unauthorizedCalled, true, 'onUnauthorizedCallback should be called for expired session');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
