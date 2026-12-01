'use client';

import { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import type { Locale } from '@/lib/types';

function browserSupportsPush() {
  return typeof window !== 'undefined' && window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function alertSettings() {
  const response = await fetch('/api/phone-alerts', { cache: 'no-store' });
  if (!response.ok) throw new Error('Could not read phone alert settings');
  return response.json() as Promise<{ enabled: boolean; publicKey: string }>;
}

async function updateAlerts(settings: object) {
  const response = await fetch('/api/phone-alerts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  if (!response.ok) throw new Error('Could not update phone alert settings');
}

function applicationKey(value: string) {
  const encoded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  return Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
}

export default function PhoneAlerts({ locale, t }: { locale: Locale; t: (key: string) => string }) {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const supported = browserSupportsPush();
  useEffect(() => {
    if (!supported) return;
    let active = true;
    void (async () => {
      try {
        const registration = await navigator.serviceWorker.getRegistration();
        if (!registration || !(await registration.pushManager.getSubscription())) return;
        const settings = await alertSettings();
        if (active) setEnabled(settings.enabled);
      } catch {
        if (active) setError('pushFailed');
      }
    })();
    return () => { active = false; };
  }, [supported]);

  async function toggle() {
    setBusy(true);
    setError('');
    try {
      if (enabled) {
        await updateAlerts({ enabled: false });
        setEnabled(false);
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        await subscription?.unsubscribe();
        return;
      }
      if ((await Notification.requestPermission()) !== 'granted') {
        setError(Notification.permission === 'denied' ? 'pushPermissionDenied' : 'pushPermissionNeeded');
        return;
      }
      const settings = await alertSettings();
      const key = applicationKey(settings.publicKey);
      await navigator.serviceWorker.register('/office-push.js');
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      const oldKey = subscription?.options.applicationServerKey;
      if (subscription && oldKey && new Uint8Array(oldKey).join(',') !== key.join(',')) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await updateAlerts({ enabled: true, subscription: subscription.toJSON(), locale });
      setEnabled(true);
    } catch {
      setError('pushFailed');
    } finally {
      setBusy(false);
    }
  }

  return <div className="shift-bar phone-alerts">
    <span><Bell size={17} />{t(error || (supported ? enabled ? 'pushOn' : 'pushOff' : 'pushUnavailable'))}</span>
    {supported && <button type="button" className="text-button" disabled={busy} aria-pressed={enabled} onClick={() => void toggle()}>
      {t(busy ? 'working' : enabled ? 'disablePush' : 'enablePush')}
    </button>}
  </div>;
}
