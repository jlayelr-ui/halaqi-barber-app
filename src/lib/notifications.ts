export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const result = await Notification.requestPermission();
  return result === 'granted';
}

export function triggerDeviceNotification(
  title: string,
  body: string,
  url = '/',
  tag?: string
): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  const options: NotificationOptions & { renotify?: boolean } = {
    body,
    dir: 'rtl',
    lang: 'ar',
    icon: '/icon-192.png',
    ...(tag ? { tag, renotify: false } : {}),
  };
  try {
    new Notification(title, options);
  } catch {
    navigator.serviceWorker?.ready
      .then((reg) =>
        reg.showNotification(title, {
          ...options,
          data: { url },
        })
      )
      .catch(() => {});
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export interface SerializedPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/**
 * Creates a real Web Push subscription if VITE_VAPID_PUBLIC_KEY is configured.
 * Returns null gracefully when VAPID keys are not yet configured.
 */
export async function subscribeWebPush(): Promise<SerializedPushSubscription | null> {
  const vapidKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim();
  if (!vapidKey || typeof window === 'undefined' || !('PushManager' in window)) {
    return null;
  }
  const granted = await requestNotificationPermission();
  if (!granted) return null;

  const reg = await registerServiceWorker();
  if (!reg) return null;

  const readyReg = await navigator.serviceWorker.ready;
  let subscription = await readyReg.pushManager.getSubscription();
  if (!subscription) {
    subscription = await readyReg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    });
  }

  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return null;
  }

  return {
    endpoint: json.endpoint,
    p256dh: json.keys.p256dh,
    auth: json.keys.auth,
  };
}
