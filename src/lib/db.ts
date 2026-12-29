import type {
  Appointment,
  AppointmentStatus,
  Barber,
  NotificationItem,
  QueueItemPublic,
  ReviewItem,
  Salon,
  SalonMode,
  SalonReports,
  SalonStatus,
  Service,
  TicketToken,
  WorkingHours,
} from '../types';
import { getTripoliToday } from '../types';
import { normalizeLibyanPhone } from './phone';
import { supabase } from './supabase';

export type SchemaVersion = 'v2' | 'v1';

const DEFAULT_SERVICE_TEMPLATES = [
  { name: 'قص شعر', price: 25, duration: 25 },
  { name: 'تهذيب لحية', price: 15, duration: 15 },
  { name: 'حلاقة كاملة', price: 35, duration: 40 },
  { name: 'تنظيف بشرة', price: 30, duration: 30 },
];

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured');
  }
  return supabase;
}

export function isMissingRpcError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code: unknown }).code) : '';
  const msg = 'message' in err ? String((err as { message: unknown }).message).toLowerCase() : '';
  return code === 'PGRST202' || msg.includes('could not find the function') || msg.includes('schema cache');
}

export function formatDbErrorHint(err: unknown): string {
  const msg =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message: unknown }).message)
      : 'خطأ غير معروف في قاعدة البيانات';
  const upper = msg.toUpperCase();
  const lower = msg.toLowerCase();

  if (upper.includes('INVALID_PIN_LENGTH')) return 'يجب أن يكون رمز PIN بين 4 و16 خانة.';
  if (upper.includes('INVALID_PIN')) return 'رمز PIN غير صحيح لهذا الصالون.';
  if (upper.includes('INVALID_PHONE')) return 'رقم الهاتف غير صالح.';
  if (upper.includes('SALON_NAME_REQUIRED')) return 'يرجى إدخال اسم الصالون لإنشاء حساب جديد.';
  if (upper.includes('SALON_CLOSED')) return 'الحجز متوقف حالياً في هذا الصالون.';
  if (upper.includes('NO_SERVICES_SELECTED') || upper.includes('INVALID_SERVICES'))
    return 'يرجى اختيار خدمة صالحة واحدة على الأقل.';
  if (upper.includes('NO_ACTIVE_BARBERS') || upper.includes('BARBER_NOT_FOUND'))
    return 'لا يوجد حلاق متاح حالياً.';
  if (upper.includes('CANNOT_CANCEL')) return 'لا يمكن إلغاء هذا الدور (ربما بدأ بالفعل أو أُلغي مسبقاً).';
  if (upper.includes('CANNOT_DELETE_LAST_SERVICE')) return 'يجب الإبقاء على خدمة واحدة على الأقل.';
  if (upper.includes('CANNOT_DISABLE_LAST_BARBER')) return 'يجب الإبقاء على حلاق نشط واحد على الأقل.';
  if (upper.includes('UNAUTHORIZED')) return 'انتهت جلسة الحلاق، يرجى تسجيل الدخول مجدداً.';
  if (upper.includes('ALREADY_REVIEWED')) return 'تم إرسال تقييمك لهذا الموعد مسبقاً.';
  if (upper.includes('NOT_COMPLETED')) return 'يمكن التقييم بعد إتمام الخدمة فقط.';
  if (lower.includes('duplicate key') || lower.includes('23505')) {
    if (lower.includes('ticket') || lower.includes('appointments')) {
      return 'رقم التذكرة مستخدم اليوم بالفعل. يرجى المحاولة مرة أخرى أو تصفير العداد من لوحة الحلاق.';
    }
    if (lower.includes('phone') || lower.includes('salons') || lower.includes('slug')) {
      return 'رقم الهاتف مسجّل لصالون آخر بالفعل.';
    }
    return 'يوجد تكرار في البيانات. يرجى المحاولة مرة أخرى.';
  }
  if (lower.includes('permission denied') || lower.includes('42501'))
    return 'لا توجد صلاحية وصول (42501). يرجى تشغيل ملف supabase/schema.sql المحدّث في Supabase SQL Editor.';
  if (lower.includes('relation') || lower.includes('does not exist'))
    return 'الجداول غير موجودة بعد في Supabase. يرجى تشغيل supabase/schema.sql في SQL Editor.';
  if (lower.includes('jwt') || lower.includes('api key') || lower.includes('401'))
    return 'مفتاح Supabase غير صالح. تأكد من VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY.';
  return msg;
}

export function normalizeSalon(row: Record<string, unknown>): Salon {
  const wh = row.working_hours as WorkingHours | undefined;
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    phone: String(row.phone ?? ''),
    slug: String(row.slug ?? row.phone ?? row.id),
    mode: (row.mode === 'solo' ? 'solo' : 'salon') as SalonMode,
    status: String(row.status ?? 'open') as SalonStatus,
    status_until: row.status_until ? String(row.status_until) : null,
    kids_price: Number(row.kids_price ?? 15),
    kids_duration: Number(row.kids_duration ?? 15),
    grace_minutes: Number(row.grace_minutes ?? 10),
    working_hours: wh && wh.open && wh.close ? wh : { open: '09:00', close: '23:00' },
    has_pin: row.has_pin === undefined ? undefined : Boolean(row.has_pin),
    next_ticket: Number(row.next_ticket ?? 1),
    waiting_count: row.waiting_count !== undefined ? Number(row.waiting_count) : undefined,
    active_barbers_count:
      row.active_barbers_count !== undefined ? Number(row.active_barbers_count) : undefined,
  };
}

export function normalizeBarber(row: Record<string, unknown>): Barber {
  return {
    id: String(row.id),
    salon_id: String(row.salon_id),
    name: String(row.name ?? ''),
    role: String(row.role ?? 'حلاق'),
    rating: Number(row.rating ?? 4.9),
    rating_count: row.rating_count !== undefined ? Number(row.rating_count) : 0,
    active: row.active === undefined ? true : Boolean(row.active),
  };
}

export function normalizeService(row: Record<string, unknown>): Service {
  return {
    id: String(row.id),
    salon_id: String(row.salon_id),
    name: String(row.name ?? ''),
    price: Number(row.price ?? 0),
    duration: Number(row.duration ?? 20),
    active: row.active === undefined ? true : Boolean(row.active),
  };
}

export function normalizeQueueItem(row: Record<string, unknown>): QueueItemPublic {
  return {
    id: String(row.id),
    barber_id: row.barber_id ? String(row.barber_id) : null,
    ticket_number: Number(row.ticket_number ?? 0),
    sort_order: Number(row.sort_order ?? Number(row.ticket_number ?? 0) * 10),
    duration_minutes: Number(row.duration_minutes ?? 20),
    status: String(row.status ?? 'waiting') as AppointmentStatus,
    called_at: row.called_at ? String(row.called_at) : null,
  };
}

export function normalizeAppointment(
  row: Record<string, unknown>,
  myIds?: Set<string>
): Appointment {
  const id = String(row.id);
  const ticket = Number(row.ticket_number ?? 0);
  const rawSvcs = Array.isArray(row.services_json) ? row.services_json : [];
  return {
    id,
    salon_id: String(row.salon_id),
    salon_name: row.salon_name ? String(row.salon_name) : undefined,
    salon_phone: row.salon_phone ? String(row.salon_phone) : undefined,
    grace_minutes: row.grace_minutes !== undefined ? Number(row.grace_minutes) : undefined,
    barber_id: row.barber_id ? String(row.barber_id) : null,
    service_id: row.service_id ? String(row.service_id) : null,
    service_name: String(row.service_name ?? ''),
    services_json: rawSvcs.map((item) => {
      const s = item as Record<string, unknown>;
      return {
        id: s.id ? String(s.id) : null,
        name: String(s.name ?? ''),
        price: Number(s.price ?? 0),
        duration: Number(s.duration ?? 20),
      };
    }),
    barber_name: String(row.barber_name ?? ''),
    ticket_number: ticket,
    sort_order: Number(row.sort_order ?? ticket * 10),
    queue_date: row.queue_date
      ? String(row.queue_date)
      : String(row.created_at ?? getTripoliToday()).slice(0, 10),
    customer_name: String(row.customer_name ?? ''),
    customer_phone: String(row.customer_phone ?? '—'),
    kids_count: Number(row.kids_count ?? 0),
    total_price: Number(row.total_price ?? 0),
    duration_minutes: Number(row.duration_minutes ?? 20),
    status: String(row.status ?? 'waiting') as AppointmentStatus,
    called_at: row.called_at ? String(row.called_at) : null,
    started_at: row.started_at ? String(row.started_at) : null,
    completed_at: row.completed_at ? String(row.completed_at) : null,
    is_walkin: Boolean(row.is_walkin),
    rating_submitted: Boolean(row.rating_submitted),
    cancel_token: row.cancel_token ? String(row.cancel_token) : undefined,
    ahead_count: row.ahead_count !== undefined ? Number(row.ahead_count) : undefined,
    est_minutes: row.est_minutes !== undefined ? Number(row.est_minutes) : undefined,
    is_mine: myIds ? myIds.has(id) : false,
    created_at: String(row.created_at ?? new Date().toISOString()),
  };
}

export function normalizeReview(row: Record<string, unknown>): ReviewItem {
  return {
    id: String(row.id),
    barber_id: row.barber_id ? String(row.barber_id) : null,
    barber_name: row.barber_name ? String(row.barber_name) : null,
    rating: Number(row.rating ?? 5),
    comment: String(row.comment ?? ''),
    created_at: String(row.created_at ?? new Date().toISOString()),
  };
}

export function normalizeNotification(row: Record<string, unknown>): NotificationItem {
  return {
    id: String(row.id),
    salon_id: String(row.salon_id),
    target_role: row.target_role === 'customer' ? 'customer' : 'barber',
    appointment_id: row.appointment_id ? String(row.appointment_id) : null,
    title: String(row.title ?? ''),
    body: String(row.body ?? ''),
    is_read: Boolean(row.is_read),
    created_at: String(row.created_at ?? new Date().toISOString()),
  };
}

// ---------- Directory ----------

export async function fetchDirectory(): Promise<{
  salons: Salon[];
  waitingCounts: Record<string, number>;
  schemaVersion: SchemaVersion;
}> {
  const client = requireClient();
  const { data, error } = await client.rpc('get_salon_directory');
  if (!error && Array.isArray(data)) {
    const salons = data.map((row) => normalizeSalon(row as Record<string, unknown>));
    const waitingCounts: Record<string, number> = {};
    for (const s of salons) {
      waitingCounts[s.id] = s.waiting_count ?? 0;
    }
    return { salons, waitingCounts, schemaVersion: 'v2' };
  }

  if (error && !isMissingRpcError(error)) {
    throw error;
  }

  // Legacy v1 fallback so live production stays online until supabase/schema.sql v2 is applied
  const [salonsRes, apptsRes] = await Promise.all([
    client.from('salons').select('*').order('created_at', { ascending: true }),
    client.from('appointments').select('salon_id').eq('status', 'waiting'),
  ]);
  if (salonsRes.error) throw salonsRes.error;
  if (apptsRes.error) throw apptsRes.error;

  const counts: Record<string, number> = {};
  for (const row of apptsRes.data ?? []) {
    const id = String((row as Record<string, unknown>).salon_id);
    counts[id] = (counts[id] ?? 0) + 1;
  }
  return {
    salons: (salonsRes.data ?? []).map((r) => normalizeSalon(r as Record<string, unknown>)),
    waitingCounts: counts,
    schemaVersion: 'v1',
  };
}

export async function findSalonBySlugOrPhone(
  query: string,
  schemaVersion: SchemaVersion
): Promise<Salon | null> {
  const client = requireClient();
  if (schemaVersion === 'v2') {
    const { data, error } = await client.rpc('get_salon_by_slug_or_phone', {
      p_query: query,
    });
    if (error) throw error;
    return data ? normalizeSalon(data as Record<string, unknown>) : null;
  }

  const norm = normalizeLibyanPhone(query);
  const { data, error } = await client.from('salons').select('*');
  if (error) throw error;
  const match = (data ?? []).find((row) => {
    const phone = normalizeLibyanPhone(String((row as Record<string, unknown>).phone ?? ''));
    return (norm && phone === norm) || String((row as Record<string, unknown>).id) === query;
  });
  return match ? normalizeSalon(match as Record<string, unknown>) : null;
}

// ---------- Public Salon Snapshot ----------

export async function fetchSalonPublicSnapshot(
  salonId: string,
  schemaVersion: SchemaVersion,
  legacyMyIds?: Set<string>
): Promise<{
  salon: Salon;
  barbers: Barber[];
  services: Service[];
  publicQueue: QueueItemPublic[];
  reviews: ReviewItem[];
  legacyAppointments?: Appointment[];
  legacyNotifications?: NotificationItem[];
}> {
  const client = requireClient();

  if (schemaVersion === 'v2') {
    const { data, error } = await client.rpc('get_salon_public_snapshot', {
      p_salon_id: salonId,
    });
    if (error) throw error;
    const obj = data as Record<string, unknown>;
    return {
      salon: normalizeSalon(obj.salon as Record<string, unknown>),
      barbers: ((obj.barbers as unknown[]) ?? []).map((r) =>
        normalizeBarber(r as Record<string, unknown>)
      ),
      services: ((obj.services as unknown[]) ?? []).map((r) =>
        normalizeService(r as Record<string, unknown>)
      ),
      publicQueue: ((obj.queue as unknown[]) ?? []).map((r) =>
        normalizeQueueItem(r as Record<string, unknown>)
      ),
      reviews: ((obj.recent_reviews as unknown[]) ?? []).map((r) =>
        normalizeReview(r as Record<string, unknown>)
      ),
    };
  }

  const [salonRes, barbersRes, servicesRes, apptsRes, notifsRes] = await Promise.all([
    client.from('salons').select('*').eq('id', salonId).single(),
    client
      .from('barbers')
      .select('*')
      .eq('salon_id', salonId)
      .eq('active', true)
      .order('created_at', { ascending: true }),
    client
      .from('services')
      .select('*')
      .eq('salon_id', salonId)
      .order('created_at', { ascending: true }),
    client
      .from('appointments')
      .select('*')
      .eq('salon_id', salonId)
      .order('ticket_number', { ascending: true }),
    client
      .from('notifications')
      .select('*')
      .eq('salon_id', salonId)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  if (salonRes.error) throw salonRes.error;
  if (barbersRes.error) throw barbersRes.error;
  if (servicesRes.error) throw servicesRes.error;
  if (apptsRes.error) throw apptsRes.error;
  if (notifsRes.error) throw notifsRes.error;

  const appts = (apptsRes.data ?? []).map((r) =>
    normalizeAppointment(r as Record<string, unknown>, legacyMyIds)
  );
  return {
    salon: normalizeSalon(salonRes.data as Record<string, unknown>),
    barbers: (barbersRes.data ?? []).map((r) => normalizeBarber(r as Record<string, unknown>)),
    services: (servicesRes.data ?? []).map((r) => normalizeService(r as Record<string, unknown>)),
    publicQueue: appts
      .filter((a) => a.status === 'waiting' || a.status === 'in_progress')
      .map((a) => ({
        id: a.id,
        barber_id: a.barber_id,
        ticket_number: a.ticket_number,
        sort_order: a.sort_order,
        duration_minutes: a.duration_minutes,
        status: a.status,
        called_at: a.called_at,
      })),
    reviews: [],
    legacyAppointments: appts,
    legacyNotifications: (notifsRes.data ?? []).map((r) =>
      normalizeNotification(r as Record<string, unknown>)
    ),
  };
}

// ---------- Customer Actions ----------

export async function bookAppointment(params: {
  schemaVersion: SchemaVersion;
  salonId: string;
  barberId: string | null; // null = any available barber
  serviceIds: string[];
  servicesFallback: Service[];
  barberFallback: Barber;
  customerName: string;
  customerPhone: string;
  kidsCount: number;
  kidsPriceFallback: number;
  kidsDurationFallback: number;
}): Promise<{ appointment: Appointment; nextTicket: number }> {
  const client = requireClient();
  const cleanPhone = normalizeLibyanPhone(params.customerPhone);

  if (params.schemaVersion === 'v2') {
    const { data, error } = await client.rpc('book_appointment', {
      p_salon_id: params.salonId,
      p_barber_id: params.barberId,
      p_service_ids: params.serviceIds,
      p_customer_name: params.customerName.trim(),
      p_customer_phone: cleanPhone,
      p_kids_count: params.kidsCount,
    });
    if (error) throw error;
    const obj = data as Record<string, unknown>;
    const appt = normalizeAppointment(obj.appointment as Record<string, unknown>);
    return {
      appointment: { ...appt, is_mine: true },
      nextTicket: Number(obj.next_ticket ?? appt.ticket_number + 1),
    };
  }

  // Legacy v1 booking RPC
  const totalPrice =
    params.servicesFallback.reduce((sum, s) => sum + s.price, 0) +
    params.kidsCount * params.kidsPriceFallback;
  const duration =
    params.servicesFallback.reduce((sum, s) => sum + s.duration, 0) +
    params.kidsCount * params.kidsDurationFallback;
  const serviceName = params.servicesFallback.map((s) => s.name).join(' + ');

  const { data, error } = await client.rpc('book_appointment', {
    p_salon_id: params.salonId,
    p_barber_id: params.barberFallback.id,
    p_service_id: params.servicesFallback[0]?.id ?? null,
    p_service_name: serviceName,
    p_barber_name: params.barberFallback.name,
    p_customer_name: params.customerName.trim(),
    p_customer_phone: cleanPhone || '—',
    p_kids_count: params.kidsCount,
    p_total_price: totalPrice,
    p_duration_minutes: duration,
  });
  if (error) throw error;
  const appt = normalizeAppointment(data as Record<string, unknown>);
  return { appointment: { ...appt, is_mine: true }, nextTicket: appt.ticket_number + 1 };
}

export async function fetchMyTickets(tokens: TicketToken[]): Promise<{
  appointments: Appointment[];
  notifications: NotificationItem[];
}> {
  if (tokens.length === 0) return { appointments: [], notifications: [] };
  const client = requireClient();
  const { data, error } = await client.rpc('get_my_appointments', {
    p_tokens: tokens.map((t) => ({ id: t.id, cancel_token: t.cancel_token })),
  });
  if (error) throw error;
  const obj = data as Record<string, unknown>;
  return {
    appointments: ((obj.appointments as unknown[]) ?? []).map((r) => ({
      ...normalizeAppointment(r as Record<string, unknown>),
      is_mine: true,
    })),
    notifications: ((obj.notifications as unknown[]) ?? []).map((r) =>
      normalizeNotification(r as Record<string, unknown>)
    ),
  };
}

export async function lookupTicket(
  salonId: string,
  phone: string,
  ticketNumber: number
): Promise<Appointment | null> {
  const client = requireClient();
  const { data, error } = await client.rpc('lookup_my_ticket', {
    p_salon_id: salonId,
    p_phone: normalizeLibyanPhone(phone),
    p_ticket_number: ticketNumber,
  });
  if (error) throw error;
  return data ? { ...normalizeAppointment(data as Record<string, unknown>), is_mine: true } : null;
}

export async function cancelMyAppointment(
  schemaVersion: SchemaVersion,
  appointmentId: string,
  cancelToken?: string
): Promise<void> {
  const client = requireClient();
  if (schemaVersion === 'v2' && cancelToken) {
    const { error } = await client.rpc('cancel_my_appointment', {
      p_appointment_id: appointmentId,
      p_cancel_token: cancelToken,
    });
    if (error) throw error;
    return;
  }
  const { error } = await client
    .from('appointments')
    .update({ status: 'cancelled' })
    .eq('id', appointmentId);
  if (error) throw error;
}

export async function submitAppointmentReview(
  appointmentId: string,
  cancelToken: string,
  rating: number,
  comment: string
): Promise<ReviewItem> {
  const client = requireClient();
  const { data, error } = await client.rpc('submit_review', {
    p_appointment_id: appointmentId,
    p_cancel_token: cancelToken,
    p_rating: rating,
    p_comment: comment,
  });
  if (error) throw error;
  return normalizeReview(data as Record<string, unknown>);
}

export async function savePushSubscription(params: {
  salonId: string;
  targetRole: 'barber' | 'customer';
  endpoint: string;
  p256dh: string;
  auth: string;
  appointmentId?: string | null;
  cancelToken?: string | null;
  sessionToken?: string | null;
}): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc('register_push_subscription', {
    p_salon_id: params.salonId,
    p_target_role: params.targetRole,
    p_endpoint: params.endpoint,
    p_p256dh: params.p256dh,
    p_auth: params.auth,
    p_appointment_id: params.appointmentId ?? null,
    p_cancel_token: params.cancelToken ?? null,
    p_session_token: params.sessionToken ?? null,
  });
  if (error) throw error;
}

// ---------- Barber Auth & Dashboard ----------

export async function barberLoginOrRegister(params: {
  schemaVersion: SchemaVersion;
  salonName: string;
  phone: string;
  pin: string;
  mode: SalonMode;
  barberNames: string[];
}): Promise<{ sessionToken: string; salon: Salon }> {
  const client = requireClient();
  const cleanPhone = normalizeLibyanPhone(params.phone);

  if (params.schemaVersion === 'v2') {
    const { data, error } = await client.rpc('barber_login_or_register', {
      p_salon_name: params.salonName.trim(),
      p_phone: cleanPhone,
      p_pin: params.pin.trim(),
      p_mode: params.mode,
      p_barber_names: params.barberNames,
    });
    if (error) throw error;
    const obj = data as Record<string, unknown>;
    return {
      sessionToken: String(obj.session_token),
      salon: normalizeSalon(obj.salon as Record<string, unknown>),
    };
  }

  // Legacy v1 login fallback
  const { data: existing, error: findError } = await client
    .from('salons')
    .select('*')
    .eq('phone', cleanPhone)
    .maybeSingle();
  if (findError) throw findError;

  let salon: Salon;
  if (existing) {
    throw new Error(
      'تم تعطيل الدخول بدون رمز PIN لحماية خصوصية الحلاقين. يرجى تحديث قاعدة البيانات بتشغيل ملف supabase/schema.sql (v2).'
    );
  } else {
    const { data: created, error: createError } = await client
      .from('salons')
      .insert({
        name: params.salonName.trim(),
        phone: cleanPhone,
        mode: params.mode,
        status: 'open',
        kids_price: 15,
        kids_duration: 15,
        next_ticket: 1,
      })
      .select('*')
      .single();
    if (createError) throw createError;
    salon = normalizeSalon(created as Record<string, unknown>);

    const roleLabel = params.mode === 'solo' ? 'حلاق' : 'حلاق في الصالون';
    const names = params.barberNames.filter((n) => n.trim());
    await client.from('barbers').insert(
      (names.length > 0 ? names : ['الحلاق']).map((name) => ({
        salon_id: salon.id,
        name,
        role: roleLabel,
        rating: 4.9,
      }))
    );
    await client.from('services').insert(
      DEFAULT_SERVICE_TEMPLATES.map((sv) => ({ salon_id: salon.id, ...sv }))
    );
  }

  return { sessionToken: 'legacy-session', salon };
}

export async function barberLogout(
  schemaVersion: SchemaVersion,
  salonId: string,
  sessionToken: string
): Promise<void> {
  if (schemaVersion !== 'v2' || sessionToken === 'legacy-session') return;
  const client = requireClient();
  await client.rpc('barber_logout', {
    p_salon_id: salonId,
    p_session_token: sessionToken,
  });
}

export async function fetchBarberDashboard(
  schemaVersion: SchemaVersion,
  salonId: string,
  sessionToken: string,
  queueDate?: string
): Promise<{
  salon: Salon;
  barbers: Barber[];
  services: Service[];
  appointments: Appointment[];
  notifications: NotificationItem[];
  queueDate: string;
}> {
  const client = requireClient();
  if (schemaVersion === 'v2') {
    const { data, error } = await client.rpc('barber_get_dashboard', {
      p_salon_id: salonId,
      p_session_token: sessionToken,
      p_queue_date: queueDate ?? null,
    });
    if (error) throw error;
    const obj = data as Record<string, unknown>;
    return {
      queueDate: String(obj.queue_date ?? getTripoliToday()),
      salon: normalizeSalon(obj.salon as Record<string, unknown>),
      barbers: ((obj.barbers as unknown[]) ?? []).map((r) =>
        normalizeBarber(r as Record<string, unknown>)
      ),
      services: ((obj.services as unknown[]) ?? []).map((r) =>
        normalizeService(r as Record<string, unknown>)
      ),
      appointments: ((obj.appointments as unknown[]) ?? []).map((r) =>
        normalizeAppointment(r as Record<string, unknown>)
      ),
      notifications: ((obj.notifications as unknown[]) ?? []).map((r) =>
        normalizeNotification(r as Record<string, unknown>)
      ),
    };
  }

  const snap = await fetchSalonPublicSnapshot(salonId, 'v1');
  return {
    queueDate: getTripoliToday(),
    salon: snap.salon,
    barbers: snap.barbers,
    services: snap.services,
    appointments: snap.legacyAppointments ?? [],
    notifications: snap.legacyNotifications ?? [],
  };
}

export async function barberUpdateSalon(
  schemaVersion: SchemaVersion,
  salonId: string,
  sessionToken: string,
  patch: Partial<{
    name: string;
    phone: string;
    status: SalonStatus;
    status_until: string | null;
    mode: SalonMode;
    kids_price: number;
    kids_duration: number;
    grace_minutes: number;
    working_hours: WorkingHours;
    new_pin: string;
  }>
): Promise<Salon> {
  const client = requireClient();
  if (schemaVersion === 'v2') {
    const { data, error } = await client.rpc('barber_update_salon', {
      p_salon_id: salonId,
      p_session_token: sessionToken,
      p_patch: patch,
    });
    if (error) throw error;
    return normalizeSalon(data as Record<string, unknown>);
  }

  const legacyPatch: Record<string, unknown> = {};
  if (patch.name !== undefined) legacyPatch.name = patch.name;
  if (patch.phone !== undefined) legacyPatch.phone = normalizeLibyanPhone(patch.phone);
  if (patch.status !== undefined) legacyPatch.status = patch.status;
  if (patch.mode !== undefined) legacyPatch.mode = patch.mode;
  if (patch.kids_price !== undefined) legacyPatch.kids_price = patch.kids_price;
  if (patch.kids_duration !== undefined) legacyPatch.kids_duration = patch.kids_duration;

  const { data, error } = await client
    .from('salons')
    .update(legacyPatch)
    .eq('id', salonId)
    .select('*')
    .single();
  if (error) throw error;
  return normalizeSalon(data as Record<string, unknown>);
}

export async function barberUpdateStatus(
  schemaVersion: SchemaVersion,
  salonId: string,
  sessionToken: string,
  appointmentId: string,
  status: AppointmentStatus
): Promise<{
  notifiedTicket: number | null;
  notifiedCustomer: string | null;
}> {
  const client = requireClient();
  if (schemaVersion === 'v2') {
    const { data, error } = await client.rpc('barber_update_appointment_status', {
      p_salon_id: salonId,
      p_session_token: sessionToken,
      p_appointment_id: appointmentId,
      p_status: status,
    });
    if (error) throw error;
    const obj = data as Record<string, unknown>;
    return {
      notifiedTicket: obj.notified_ticket ? Number(obj.notified_ticket) : null,
      notifiedCustomer: obj.notified_customer ? String(obj.notified_customer) : null,
    };
  }

  const mappedStatus = status === 'no_show' ? 'cancelled' : status;
  const { error } = await client
    .from('appointments')
    .update({ status: mappedStatus })
    .eq('id', appointmentId);
  if (error) throw error;
  return { notifiedTicket: null, notifiedCustomer: null };
}

export async function barberCallAppointment(
  salonId: string,
  sessionToken: string,
  appointmentId: string
): Promise<Appointment> {
  const client = requireClient();
  const { data, error } = await client.rpc('barber_call_appointment', {
    p_salon_id: salonId,
    p_session_token: sessionToken,
    p_appointment_id: appointmentId,
  });
  if (error) throw error;
  return normalizeAppointment(data as Record<string, unknown>);
}

export async function barberPostponeAppointment(
  salonId: string,
  sessionToken: string,
  appointmentId: string
): Promise<Appointment> {
  const client = requireClient();
  const { data, error } = await client.rpc('barber_postpone_appointment', {
    p_salon_id: salonId,
    p_session_token: sessionToken,
    p_appointment_id: appointmentId,
  });
  if (error) throw error;
  return normalizeAppointment(data as Record<string, unknown>);
}

export async function barberAddWalkin(params: {
  schemaVersion: SchemaVersion;
  salonId: string;
  sessionToken: string;
  barberId: string | null;
  serviceIds: string[];
  servicesFallback: Service[];
  barberFallback: Barber;
  customerName: string;
  customerPhone: string;
  kidsCount: number;
  kidsPriceFallback: number;
  kidsDurationFallback: number;
}): Promise<Appointment> {
  const client = requireClient();
  if (params.schemaVersion === 'v2') {
    const { data, error } = await client.rpc('barber_add_walkin', {
      p_salon_id: params.salonId,
      p_session_token: params.sessionToken,
      p_barber_id: params.barberId,
      p_service_ids: params.serviceIds,
      p_customer_name: params.customerName.trim(),
      p_customer_phone: normalizeLibyanPhone(params.customerPhone),
      p_kids_count: params.kidsCount,
    });
    if (error) throw error;
    const obj = data as Record<string, unknown>;
    return normalizeAppointment(obj.appointment as Record<string, unknown>);
  }

  const res = await bookAppointment({
    schemaVersion: 'v1',
    salonId: params.salonId,
    barberId: params.barberFallback.id,
    serviceIds: params.serviceIds,
    servicesFallback: params.servicesFallback,
    barberFallback: params.barberFallback,
    customerName: params.customerName,
    customerPhone: params.customerPhone || 'حضوري',
    kidsCount: params.kidsCount,
    kidsPriceFallback: params.kidsPriceFallback,
    kidsDurationFallback: params.kidsDurationFallback,
  });
  return res.appointment;
}

export async function barberUpsertService(
  schemaVersion: SchemaVersion,
  salonId: string,
  sessionToken: string,
  id: string | null,
  name: string,
  price: number,
  duration: number
): Promise<Service> {
  const client = requireClient();
  if (schemaVersion === 'v2') {
    const { data, error } = await client.rpc('barber_upsert_service', {
      p_salon_id: salonId,
      p_session_token: sessionToken,
      p_id: id,
      p_name: name.trim(),
      p_price: price,
      p_duration: duration,
    });
    if (error) throw error;
    return normalizeService(data as Record<string, unknown>);
  }

  if (id) {
    const { data, error } = await client
      .from('services')
      .update({ name: name.trim(), price, duration })
      .eq('id', id)
      .select('*')
      .single();
    if (error) throw error;
    return normalizeService(data as Record<string, unknown>);
  }
  const { data, error } = await client
    .from('services')
    .insert({ salon_id: salonId, name: name.trim(), price, duration })
    .select('*')
    .single();
  if (error) throw error;
  return normalizeService(data as Record<string, unknown>);
}

export async function barberDeleteService(
  schemaVersion: SchemaVersion,
  salonId: string,
  sessionToken: string,
  id: string
): Promise<void> {
  const client = requireClient();
  if (schemaVersion === 'v2') {
    const { error } = await client.rpc('barber_delete_service', {
      p_salon_id: salonId,
      p_session_token: sessionToken,
      p_id: id,
    });
    if (error) throw error;
    return;
  }
  const { error } = await client.from('services').delete().eq('id', id);
  if (error) throw error;
}

export async function barberUpsertBarber(
  salonId: string,
  sessionToken: string,
  id: string | null,
  name: string,
  role: string
): Promise<Barber> {
  const client = requireClient();
  const { data, error } = await client.rpc('barber_upsert_barber', {
    p_salon_id: salonId,
    p_session_token: sessionToken,
    p_id: id,
    p_name: name.trim(),
    p_role: role.trim() || 'حلاق',
  });
  if (error) throw error;
  return normalizeBarber(data as Record<string, unknown>);
}

export async function barberToggleBarber(
  salonId: string,
  sessionToken: string,
  id: string,
  active: boolean
): Promise<Barber> {
  const client = requireClient();
  const { data, error } = await client.rpc('barber_toggle_barber', {
    p_salon_id: salonId,
    p_session_token: sessionToken,
    p_id: id,
    p_active: active,
  });
  if (error) throw error;
  return normalizeBarber(data as Record<string, unknown>);
}

export async function barberMarkNotifsRead(
  schemaVersion: SchemaVersion,
  salonId: string,
  sessionToken: string
): Promise<void> {
  const client = requireClient();
  if (schemaVersion === 'v2') {
    await client.rpc('barber_mark_notifications_read', {
      p_salon_id: salonId,
      p_session_token: sessionToken,
    });
    return;
  }
  await client
    .from('notifications')
    .update({ is_read: true })
    .eq('salon_id', salonId)
    .eq('target_role', 'barber')
    .eq('is_read', false);
}

export async function barberClearNotifs(
  schemaVersion: SchemaVersion,
  salonId: string,
  sessionToken: string
): Promise<void> {
  const client = requireClient();
  if (schemaVersion === 'v2') {
    await client.rpc('barber_clear_notifications', {
      p_salon_id: salonId,
      p_session_token: sessionToken,
    });
    return;
  }
  await client
    .from('notifications')
    .delete()
    .eq('salon_id', salonId)
    .eq('target_role', 'barber');
}

export async function barberGetReports(
  salonId: string,
  sessionToken: string,
  days = 14
): Promise<SalonReports> {
  const client = requireClient();
  const { data, error } = await client.rpc('barber_get_reports', {
    p_salon_id: salonId,
    p_session_token: sessionToken,
    p_days: days,
  });
  if (error) throw error;
  const obj = data as Record<string, unknown>;
  return {
    since: String(obj.since ?? getTripoliToday()),
    until: String(obj.until ?? getTripoliToday()),
    daily: ((obj.daily as unknown[]) ?? []).map((r) => {
      const row = r as Record<string, unknown>;
      return {
        queue_date: String(row.queue_date),
        done_count: Number(row.done_count ?? 0),
        cancelled_count: Number(row.cancelled_count ?? 0),
        no_show_count: Number(row.no_show_count ?? 0),
        revenue: Number(row.revenue ?? 0),
      };
    }),
    by_barber: ((obj.by_barber as unknown[]) ?? []).map((r) => {
      const row = r as Record<string, unknown>;
      return {
        barber_name: String(row.barber_name),
        done_count: Number(row.done_count ?? 0),
        no_show_count: Number(row.no_show_count ?? 0),
        revenue: Number(row.revenue ?? 0),
      };
    }),
    rows: ((obj.rows as unknown[]) ?? []).map((r) => {
      const row = r as Record<string, unknown>;
      return {
        queue_date: String(row.queue_date),
        ticket_number: Number(row.ticket_number ?? 0),
        customer_name: String(row.customer_name ?? ''),
        barber_name: String(row.barber_name ?? ''),
        service_name: String(row.service_name ?? ''),
        kids_count: Number(row.kids_count ?? 0),
        total_price: Number(row.total_price ?? 0),
        status: String(row.status ?? 'done') as AppointmentStatus,
      };
    }),
  };
}

export async function barberResetCounter(
  schemaVersion: SchemaVersion,
  salonId: string,
  sessionToken: string
): Promise<void> {
  const client = requireClient();
  if (schemaVersion === 'v2') {
    const { error } = await client.rpc('barber_reset_counter', {
      p_salon_id: salonId,
      p_session_token: sessionToken,
    });
    if (error) throw error;
    return;
  }
  const { error } = await client
    .from('salons')
    .update({ next_ticket: 1 })
    .eq('id', salonId);
  if (error) throw error;
}
