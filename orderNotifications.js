'use strict';

const MAX_FIELD_LENGTH = 120;

function cleanText(value) {
  return typeof value === 'string' ? value.trim().slice(0, MAX_FIELD_LENGTH) : '';
}

function collectAdminTokens(users) {
  if (!users || typeof users !== 'object' || Array.isArray(users)) return [];

  const tokensByValue = new Map();
  for (const [userId, user] of Object.entries(users)) {
    if (user?.role !== 'admin' || user.status !== 'active') continue;

    const token = typeof user.fcm_token === 'string' ? user.fcm_token.trim() : '';
    if (!token) continue;

    const userIds = tokensByValue.get(token) || [];
    userIds.push(userId);
    tokensByValue.set(token, userIds);
  }

  return Array.from(tokensByValue, ([token, userIds]) => ({ token, userIds }));
}

function buildOrderNotification(order, orderId) {
  const details = [
    cleanText(order.worker_name),
    cleanText(order.company_name),
    cleanText(order.service_type)
  ].filter(Boolean);

  return {
    title: 'New contract',
    body: details.join(' - ') || `New contract registered (${cleanText(orderId)})`
  };
}

module.exports = { buildOrderNotification, collectAdminTokens };
