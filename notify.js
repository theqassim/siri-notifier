'use strict';
// Listens to /orders for a fixed time and pushes a notification to active admin devices
// for each new order. Dedupes through order_notified/<id>, so overlapping runs never double-send.
const { initializeApp, cert } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { getMessaging } = require('firebase-admin/messaging');
const { buildOrderNotification, collectAdminTokens } = require('./orderNotifications');

const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
const databaseURL = process.env.FIREBASE_DATABASE_URL || `https://${sa.project_id}-default-rtdb.firebaseio.com`;
if (!sa.project_id) { console.error('FIREBASE_SERVICE_ACCOUNT is missing'); process.exit(1); }
initializeApp({ credential: cert(sa), databaseURL });
const db = getDatabase();

const RUN_SECONDS = Number(process.env.RUN_SECONDS || 330);
const MAX_AGE_MS = 6 * 60 * 60 * 1000; // ignore old orders on first sight
const INVALID = new Set(['messaging/invalid-registration-token', 'messaging/registration-token-not-registered']);

async function adminDevices() {
  const users = (await db.ref('users').get()).val() || {};
  const byToken = new Map(collectAdminTokens(users).map(r => [r.token, r.userIds]));
  const dev = (await db.ref('fcm_devices').get()).val() || {};
  for (const [uid, devices] of Object.entries(dev)) {
    const u = users[uid];
    if (!u || u.status !== 'active') continue;
    for (const [deviceId, d] of Object.entries(devices || {})) {
      const t = typeof d?.token === 'string' ? d.token.trim() : '';
      if (t) byToken.set(t, [...(byToken.get(t) || []), `${uid}/${deviceId}`]);
    }
  }
  return Array.from(byToken, ([token, ids]) => ({ token, ids }));
}

async function notify(orderId, order) {
  if (!order || typeof order !== 'object' || order.status === 'approved' || order.status === 'rejected') return;
  const created = Date.parse(order.created_at || '');
  if (Number.isFinite(created) && Date.now() - created > MAX_AGE_MS) return;
  const claim = await db.ref(`order_notified/${orderId}`).transaction(cur => (cur ? undefined : Date.now()));
  if (!claim.committed) return;
  let devices;
  try { devices = await adminDevices(); } catch (e) { await db.ref(`order_notified/${orderId}`).remove(); throw e; }
  if (!devices.length) { if (!process.env.QUIET) console.warn('no admin devices'); await db.ref(`order_notified/${orderId}`).remove(); return; }
  const { title, body } = buildOrderNotification(order, orderId);
  const res = await getMessaging().sendEachForMulticast({
    tokens: devices.map(d => d.token),
    data: { type: 'new_order', orderId: String(orderId), title, body },
    notification: { title, body },
    android: { priority: 'high', ttl: 3600 * 1000, notification: { channelId: 'customer_ratings', notificationPriority: 'PRIORITY_HIGH', defaultSound: true } }
  });
  await Promise.all(res.responses.map(async (r, i) => {
    if (r.success) return;
    const code = r.error?.code || 'unknown';
    if (!process.env.QUIET) console.warn('push failed', code);
    if (!INVALID.has(code)) return;
    for (const id of devices[i].ids) {
      if (id.includes('/')) await db.ref(`fcm_devices/${id}`).remove();
      else await db.ref(`users/${id}/fcm_token`).remove();
    }
  }));
  if (!process.env.QUIET) console.log('notified', orderId, `${res.successCount}/${devices.length}`);
}

const queue = Promise.resolve();
let chain = queue;
db.ref('orders').on('child_added', snap => {
  chain = chain.then(() => notify(snap.key, snap.val())).catch(e => console.error('notify error', e.message));
}, e => { console.error(e); process.exit(1); });

setTimeout(async () => { await chain; process.exit(0); }, RUN_SECONDS * 1000);
