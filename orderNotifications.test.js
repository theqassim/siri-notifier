'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildOrderNotification, collectAdminTokens } = require('./orderNotifications');

test('selects active admin devices and deduplicates tokens', () => {
  const longToken = 'x'.repeat(180);
  assert.deepEqual(
    collectAdminTokens({
      admin1: { role: 'admin', status: 'active', fcm_token: ' token-a ' },
      admin2: { role: 'admin', status: 'active', fcm_token: 'token-a' },
      longToken: { role: 'admin', status: 'active', fcm_token: longToken },
      inactive: { role: 'admin', status: 'blocked', fcm_token: 'token-b' },
      worker: { role: 'worker', status: 'active', fcm_token: 'token-c' },
      noToken: { role: 'admin', status: 'active', fcm_token: '' }
    }),
    [
      { token: 'token-a', userIds: ['admin1', 'admin2'] },
      { token: longToken, userIds: ['longToken'] }
    ]
  );
});

test('builds a concise notification without exposing client contact details', () => {
  assert.deepEqual(
    buildOrderNotification({
      worker_name: 'عامل',
      company_name: 'شركة',
      service_type: 'صيانة',
      client_phone: '01000000000'
    }, 'order-1'),
    { title: 'New contract', body: 'عامل - شركة - صيانة' }
  );
});

test('falls back to the order id when order details are missing', () => {
  assert.deepEqual(
    buildOrderNotification({}, 'order-2'),
    { title: 'New contract', body: 'New contract registered (order-2)' }
  );
});
