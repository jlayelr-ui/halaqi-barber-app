import type {
  Appointment,
  AppointmentStatus,
  Barber,
  NotificationItem,
  Salon,
  SalonMode,
  Service,
} from '../types';
import { supabase } from './supabase';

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

export function normalizePhone(phone: string): string {
  return phone.replace(/\s+/g, '').trim();
}

export function normalizeSalon(row: Record<string, unknown>): Salon {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    phone: String(row.phone ?? ''),
    mode: (row.mode === 'solo' ? 'solo' : 'salon') as SalonMode,
    status: String(row.status ?? 'open') as Salon['status'],
    kids_price: Number(row.kids_price ?? 15),
    kids_duration: Number(row.kids_duration ?? 15),
    next_ticket: Number(row.next_ticket ?? 101),
  };
}

export function normalizeBarber(row: Record<string, unknown>): Barber {
  return {
    id: String(row.id),
    salon_id: String(row.salon_id),
    name: String(row.name ?? ''),
    role: String(row.role ?? 'حلاق'),
    rating: Number(row.rating ?? 4.9),
  };
}

export function normalizeService(row: Record<string, unknown>): Service {
  return {
    id: String(row.id),
    salon_id: String(row.salon_id),
    name: String(row.name ?? ''),
    price: Number(row.price ?? 0),
    duration: Number(row.duration ?? 20),
  };
}

export function normalizeAppointment(
  row: Record<string, unknown>,
  myIds: Set<string>
): Appointment {
  const id = String(row.id);
  return {
    id,
    salon_id: String(row.salon_id),
    barber_id: row.barber_id ? String(row.barber_id) : null,
    service_id: row.service_id ? String(row.service_id) : null,
    service_name: String(row.service_name ?? ''),
    barber_name: String(row.barber_name ?? ''),
    ticket_number: Number(row.ticket_number ?? 0),
    customer_name: String(row.customer_name ?? ''),
    customer_phone: String(row.customer_phone ?? '—'),
    kids_count: Number(row.kids_count ?? 0),
    total_price: Number(row.total_price ?? 0),
    duration_minutes: Number(row.duration_minutes ?? 20),
    status: String(row.status ?? 'waiting') as AppointmentStatus,
    is_mine: myIds.has(id),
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

export async function fetchSalons(): Promise<Salon[]> {
  const client = requireClient();
  const { data, error } = await client
    .from('salons')
    .select('*')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => normalizeSalon(row as Record<string, unknown>));
}

export async function findSalonByPhone(phone: string): Promise<Salon | null> {
  const client = requireClient();
  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone) return null;
  const { data, error } = await client
    .from('salons')
    .select('*')
    .eq('phone', cleanPhone)
    .maybeSingle();
  if (error) throw error;
  return data ? normalizeSalon(data as Record<string, unknown>) : null;
}

export async function fetchSalonDetails(
  salonId: string,
  myIds: Set<string>
): Promise<{
  salon: Salon;
  barbers: Barber[];
  services: Service[];
  appointments: Appointment[];
  notifications: NotificationItem[];
}> {
  const client = requireClient();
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
      .limit(100),
  ]);

  if (salonRes.error) throw salonRes.error;
  if (barbersRes.error) throw barbersRes.error;
  if (servicesRes.error) throw servicesRes.error;
  if (apptsRes.error) throw apptsRes.error;
  if (notifsRes.error) throw notifsRes.error;

  return {
    salon: normalizeSalon(salonRes.data as Record<string, unknown>),
    barbers: (barbersRes.data ?? []).map((row) =>
      normalizeBarber(row as Record<string, unknown>)
    ),
    services: (servicesRes.data ?? []).map((row) =>
      normalizeService(row as Record<string, unknown>)
    ),
    appointments: (apptsRes.data ?? []).map((row) =>
      normalizeAppointment(row as Record<string, unknown>, myIds)
    ),
    notifications: (notifsRes.data ?? []).map((row) =>
      normalizeNotification(row as Record<string, unknown>)
    ),
  };
}

export async function fetchWaitingCounts(): Promise<Record<string, number>> {
  const client = requireClient();
  const { data, error } = await client
    .from('appointments')
    .select('salon_id')
    .eq('status', 'waiting');
  if (error) throw error;
  const counts: Record<string, number> = {};
  for (const row of data ?? []) {
    const id = String((row as Record<string, unknown>).salon_id);
    counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

export async function registerSalonInDb(params: {
  name: string;
  phone: string;
  mode: SalonMode;
  barberNames: string[];
}): Promise<Salon> {
  const client = requireClient();
  const cleanPhone = normalizePhone(params.phone);
  const cleanName = params.name.trim();

  if (!cleanPhone) {
    throw new Error('يرجى إدخال رقم هاتف الصالون');
  }
  if (!cleanName) {
    throw new Error('يرجى كتابة اسم الصالون');
  }

  const { data: existing, error: findError } = await client
    .from('salons')
    .select('id, name')
    .eq('phone', cleanPhone)
    .maybeSingle();
  if (findError) throw findError;

  if (existing) {
    throw new Error(
      `DUPLICATE_PHONE:رقم الهاتف مسجّل مسبقاً باسم "${String(existing.name)}". استخدم تبويب "دخول" بدلاً من تسجيل صالون جديد.`
    );
  }

  const { data: created, error: createError } = await client
    .from('salons')
    .insert({
      name: cleanName,
      phone: cleanPhone,
      mode: params.mode,
      status: 'open',
      kids_price: 15,
      kids_duration: 15,
      next_ticket: 101,
    })
    .select('*')
    .single();
  if (createError) throw createError;
  const salon = normalizeSalon(created as Record<string, unknown>);

  const roleLabel = params.mode === 'solo' ? 'حلاق' : 'حلاق في الصالون';
  const uniqueNames = [...new Set(params.barberNames.map((n) => n.trim()).filter(Boolean))];
  const seedNames = uniqueNames.length > 0 ? uniqueNames : ['الحلاق'];
  const { error: insertBarbersError } = await client.from('barbers').insert(
    seedNames.map((name) => ({
      salon_id: salon.id,
      name,
      role: roleLabel,
      rating: 4.9,
    }))
  );
  if (insertBarbersError) throw insertBarbersError;

  const { error: insertSvcError } = await client.from('services').insert(
    DEFAULT_SERVICE_TEMPLATES.map((s) => ({
      salon_id: salon.id,
      ...s,
    }))
  );
  if (insertSvcError) throw insertSvcError;

  return salon;
}

export async function bookAppointmentInDb(params: {
  salonId: string;
  barberId: string | null;
  serviceId: string | null;
  serviceName: string;
  barberName: string;
  customerName: string;
  customerPhone: string;
  kidsCount: number;
  totalPrice: number;
  durationMinutes: number;
  fallbackTicket: number;
  myIds: Set<string>;
}): Promise<{ appointment: Appointment; nextTicket: number }> {
  const client = requireClient();

  const { data: rpcData, error: rpcError } = await client.rpc('book_appointment', {
    p_salon_id: params.salonId,
    p_barber_id: params.barberId,
    p_service_id: params.serviceId,
    p_service_name: params.serviceName,
    p_barber_name: params.barberName,
    p_customer_name: params.customerName,
    p_customer_phone: params.customerPhone || '—',
    p_kids_count: params.kidsCount,
    p_total_price: params.totalPrice,
    p_duration_minutes: params.durationMinutes,
  });

  if (!rpcError && rpcData) {
    const appt = normalizeAppointment(rpcData as Record<string, unknown>, params.myIds);
    return { appointment: appt, nextTicket: appt.ticket_number + 1 };
  }

  // Fallback if running against an older schema.sql without the book_appointment RPC
  const isMissingRpc =
    rpcError?.code === 'PGRST202' ||
    rpcError?.message?.toLowerCase().includes('book_appointment');
  if (rpcError && !isMissingRpc) {
    throw rpcError;
  }

  const { data: salonRow, error: salonReadError } = await client
    .from('salons')
    .select('next_ticket')
    .eq('id', params.salonId)
    .single();
  if (salonReadError) throw salonReadError;

  const ticket = Number(salonRow?.next_ticket ?? params.fallbackTicket);
  const { error: salonUpdateError } = await client
    .from('salons')
    .update({ next_ticket: ticket + 1 })
    .eq('id', params.salonId);
  if (salonUpdateError) throw salonUpdateError;

  const { data: inserted, error: insertError } = await client
    .from('appointments')
    .insert({
      salon_id: params.salonId,
      barber_id: params.barberId,
      service_id: params.serviceId,
      service_name: params.serviceName,
      barber_name: params.barberName,
      ticket_number: ticket,
      customer_name: params.customerName,
      customer_phone: params.customerPhone || '—',
      kids_count: params.kidsCount,
      total_price: params.totalPrice,
      duration_minutes: params.durationMinutes,
      status: 'waiting',
    })
    .select('*')
    .single();
  if (insertError) throw insertError;

  const appt = normalizeAppointment(inserted as Record<string, unknown>, params.myIds);
  return { appointment: appt, nextTicket: ticket + 1 };
}

export async function updateAppointmentStatusInDb(
  id: string,
  status: AppointmentStatus
): Promise<void> {
  const client = requireClient();
  const { error } = await client.from('appointments').update({ status }).eq('id', id);
  if (error) throw error;
}

export async function updateSalonInDb(
  id: string,
  patch: Partial<
    Pick<Salon, 'name' | 'phone' | 'status' | 'mode' | 'kids_price' | 'kids_duration'>
  >
): Promise<Salon> {
  const client = requireClient();
  const { data, error } = await client
    .from('salons')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw error;
  return normalizeSalon(data as Record<string, unknown>);
}

export async function addBarberInDb(
  salonId: string,
  name: string,
  role = 'حلاق في الصالون'
): Promise<Barber> {
  const client = requireClient();
  const { data, error } = await client
    .from('barbers')
    .insert({
      salon_id: salonId,
      name: name.trim(),
      role: role.trim() || 'حلاق',
      rating: 4.9,
      active: true,
    })
    .select('*')
    .single();
  if (error) throw error;
  return normalizeBarber(data as Record<string, unknown>);
}

export async function deactivateBarberInDb(id: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from('barbers').update({ active: false }).eq('id', id);
  if (error) throw error;
}

export async function createServiceInDb(
  salonId: string,
  name: string,
  price: number,
  duration: number
): Promise<Service> {
  const client = requireClient();
  const { data, error } = await client
    .from('services')
    .insert({ salon_id: salonId, name, price, duration })
    .select('*')
    .single();
  if (error) throw error;
  return normalizeService(data as Record<string, unknown>);
}

export async function updateServiceInDb(
  id: string,
  name: string,
  price: number,
  duration: number
): Promise<Service> {
  const client = requireClient();
  const { data, error } = await client
    .from('services')
    .update({ name, price, duration })
    .eq('id', id)
    .select('*')
    .single();
  if (error) throw error;
  return normalizeService(data as Record<string, unknown>);
}

export async function deleteServiceInDb(id: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from('services').delete().eq('id', id);
  if (error) throw error;
}

export async function insertNotificationInDb(
  salonId: string,
  targetRole: 'barber' | 'customer',
  title: string,
  body: string,
  appointmentId?: string | null
): Promise<NotificationItem> {
  const client = requireClient();
  const { data, error } = await client
    .from('notifications')
    .insert({
      salon_id: salonId,
      target_role: targetRole,
      title,
      body,
      appointment_id: appointmentId ?? null,
    })
    .select('*')
    .single();
  if (error) throw error;
  return normalizeNotification(data as Record<string, unknown>);
}

export async function markNotificationsReadInDb(
  salonId: string,
  targetRole: 'barber' | 'customer',
  ids?: string[]
): Promise<void> {
  const client = requireClient();
  if (ids) {
    if (ids.length === 0) return;
    const { error } = await client
      .from('notifications')
      .update({ is_read: true })
      .in('id', ids)
      .eq('is_read', false);
    if (error) throw error;
    return;
  }
  const { error } = await client
    .from('notifications')
    .update({ is_read: true })
    .eq('salon_id', salonId)
    .eq('target_role', targetRole)
    .eq('is_read', false);
  if (error) throw error;
}

export async function clearNotificationsInDb(
  salonId: string,
  targetRole: 'barber' | 'customer',
  ids?: string[]
): Promise<void> {
  const client = requireClient();
  if (ids) {
    if (ids.length === 0) return;
    const { error } = await client.from('notifications').delete().in('id', ids);
    if (error) throw error;
    return;
  }
  const { error } = await client
    .from('notifications')
    .delete()
    .eq('salon_id', salonId)
    .eq('target_role', targetRole);
  if (error) throw error;
}
