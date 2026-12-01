self.addEventListener('push', event => {
  if (!event.data) return;
  let payload;
  try { payload = event.data.json(); } catch { return; }
  if (typeof payload?.title !== 'string' || typeof payload.body !== 'string') return;
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body,
    tag: payload.tag,
    icon: '/brand/office-icon-192.png',
    lang: payload.locale === 'ar' ? 'ar' : 'en',
    dir: payload.locale === 'ar' ? 'rtl' : 'ltr',
    data: { assigned: payload.assigned === true },
  }));
});

self.addEventListener('notificationclick', event => {
  const path = event.notification.data?.assigned ? '/?view=staff&tab=myJobs' : '/?view=staff';
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(window => new URL(window.url).origin === self.location.origin);
    if (existing) {
      await existing.focus();
      await existing.navigate(path);
    } else {
      await self.clients.openWindow(path);
    }
  })());
});
