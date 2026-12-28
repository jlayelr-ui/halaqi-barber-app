// Supabase Edge Function: send-push
// Sends background Web Push notifications when a row is inserted into `public.notifications`.
// Required Edge Function Secrets:
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
//   VAPID_PUBLIC_KEY
//   VAPID_PRIVATE_KEY
//   VAPID_SUBJECT (e.g. mailto:admin@hallaqi-app.com)
//
// Trigger via Supabase -> Database -> Webhooks on table `public.notifications` (INSERT).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY') ?? '';
const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY') ?? '';
const vapidSubject = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@hallaqi-app.com';

if (vapidPublic && vapidPrivate) {
  webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
}

const supabase = createClient(supabaseUrl, serviceRoleKey);

interface NotificationPayload {
  record?: {
    id: string;
    salon_id: string;
    target_role: 'barber' | 'customer';
    appointment_id?: string | null;
    title: string;
    body: string;
  };
}

Deno.serve(async (req: Request) => {
  if (!vapidPublic || !vapidPrivate) {
    return new Response(
      JSON.stringify({ ok: false, error: 'VAPID keys not configured' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  let body: NotificationPayload;
  try {
    body = (await req.json()) as NotificationPayload;
  } catch {
    return new Response('Invalid JSON', { status: 400 });
  }

  const notif = body.record;
  if (!notif) {
    return new Response(JSON.stringify({ ok: true, skipped: true }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let query = supabase
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('salon_id', notif.salon_id)
    .eq('target_role', notif.target_role);

  if (notif.target_role === 'customer' && notif.appointment_id) {
    query = query.eq('appointment_id', notif.appointment_id);
  }

  const { data: subs, error } = await query;
  if (error) {
    return new Response(JSON.stringify({ ok: false, error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const payload = JSON.stringify({
    title: notif.title,
    body: notif.body,
    url: '/',
  });

  const staleIds: string[] = [];
  let sent = 0;

  await Promise.all(
    (subs ?? []).map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload
        );
        sent += 1;
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          staleIds.push(sub.id);
        }
      }
    })
  );

  if (staleIds.length > 0) {
    await supabase.from('push_subscriptions').delete().in('id', staleIds);
  }

  return new Response(
    JSON.stringify({ ok: true, sent, pruned: staleIds.length }),
    { headers: { 'Content-Type': 'application/json' } }
  );
});
