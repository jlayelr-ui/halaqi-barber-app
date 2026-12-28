self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Only intercept same-origin GET requests so cross-origin Supabase/API calls stay untouched
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request).catch(() => {
      if (request.mode === 'navigate') {
        return fetch('/').catch(() => Response.error());
      }
      return Response.error();
    })
  );
});

// Handle Push Notifications from backend/FCM/Supabase Edge Function
self.addEventListener('push', (event) => {
  let data = { title: 'حلاقي', body: 'لديك إشعار جديد' };
  try {
    if (event.data) data = event.data.json();
  } catch {
    if (event.data) data.body = event.data.text();
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      dir: 'rtl',
      lang: 'ar',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      vibrate: [200, 100, 200],
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/'));
});
