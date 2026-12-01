import { generateVAPIDKeys, sendNotification } from 'web-push';
import { store } from './server';
import { translator } from './copy';
import type { PhoneAlert, PhoneSubscription } from './store';

const pushProviders = [
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'push.apple.com',
  'notify.windows.com',
  'wns.windows.com',
  'push.microsoftedge.com',
];

export function phoneSubscription(value: unknown): PhoneSubscription | null {
  if (!value || typeof value !== 'object') return null;
  const { endpoint, keys } = value as Partial<PhoneSubscription>;
  if (typeof endpoint !== 'string' || endpoint.length > 2048 || !keys) return null;
  let url: URL;
  try { url = new URL(endpoint); } catch { return null; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
    !pushProviders.some(host => url.hostname === host || url.hostname.endsWith('.' + host))) return null;
  if (typeof keys.p256dh !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(keys.p256dh) ||
    typeof keys.auth !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(keys.auth)) return null;
  return { endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

export async function getPhoneAlertKeys() {
  // Preferred: keep the VAPID private key in the server's environment, not in
  // the database, so a copy of the database does not leak it.
  // Generate a pair once with: npx web-push generate-vapid-keys
  const publicKey = process.env.OFFICE_PUSH_PUBLIC_KEY;
  const privateKey = process.env.OFFICE_PUSH_PRIVATE_KEY;
  if (publicKey && privateKey) return { publicKey, privateKey };
  if (publicKey || privateKey) throw new Error('Set both OFFICE_PUSH_PUBLIC_KEY and OFFICE_PUSH_PRIVATE_KEY, or neither.');
  // Legacy fallback for existing installs: keys generated once and stored in
  // the database. Migrate to the environment variables above when possible.
  return (await store()).phoneAlertKeys(generateVAPIDKeys);
}

export async function sendPhoneAlert(alert: PhoneAlert) {
  try {
    const db = await store();
    const recipients = await db.phoneAlertRecipients(alert);
    if (!recipients.length) return;
    const keys = await getPhoneAlertKeys();
    await Promise.all(recipients.map(async ({ subscription, locale, kind, sessionHash }) => {
      const t = translator(locale);
      const title = t(alert.type === 'handover' ? 'pushHandover' : alert.type === 'reassigned' ? 'pushReassigned' : kind === 'MENU' ? 'pushBuffet' : 'pushCleaning');
      const payload = JSON.stringify({ title, body: t('pushOpenBoard'), tag: `office-${alert.type}-${alert.jobId}`, locale, assigned: alert.type === 'reassigned' });
      try {
        await sendNotification(subscription, payload, {
          TTL: alert.type === 'request' ? 90 : 300,
          urgency: 'high',
          timeout: 5000,
          vapidDetails: { ...keys, subject: process.env.OFFICE_PUSH_SUBJECT ?? 'mailto:office-alerts@example.invalid' },
        });
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await (await store()).forgetPhoneSubscription(subscription.endpoint, sessionHash);
        else console.warn('Could not send office phone alert.', status ?? 'Connection error');
      }
    }));
  } catch {
    console.warn('Could not prepare office phone alerts.');
  }
}
