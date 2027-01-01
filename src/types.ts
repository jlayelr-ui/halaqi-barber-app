export type SalonMode = 'solo' | 'salon';

export type SalonStatus =
  | 'open'
  | 'paused'
  | 'prayer'
  | 'meal'
  | 'left'
  | 'off_today';

export type AppointmentStatus =
  | 'waiting'
  | 'in_progress'
  | 'done'
  | 'cancelled'
  | 'no_show';

export interface WorkingHours {
  open: string;
  close: string;
  day_off?: string;
  friday_open?: string;
  friday_close?: string;
}

export const DAY_OFF_LABELS: Record<string, string> = {
  '': 'لا يوجد يوم عطلة',
  friday: 'الجمعة',
  saturday: 'السبت',
  sunday: 'الأحد',
  monday: 'الإثنين',
  tuesday: 'الثلاثاء',
  wednesday: 'الأربعاء',
  thursday: 'الخميس',
};

export interface Salon {
  id: string;
  name: string;
  phone: string;
  slug: string;
  mode: SalonMode;
  status: SalonStatus;
  status_until?: string | null;
  kids_price: number;
  kids_duration: number;
  grace_minutes: number;
  working_hours?: WorkingHours;
  has_pin?: boolean;
  next_ticket: number;
  waiting_count?: number;
  active_barbers_count?: number;
}

export interface Barber {
  id: string;
  salon_id: string;
  name: string;
  role: string;
  rating: number;
  rating_count?: number;
  active: boolean;
}

export interface Service {
  id: string;
  salon_id: string;
  name: string;
  price: number;
  duration: number;
  active: boolean;
}

export interface SelectedServiceSnapshot {
  id: string | null;
  name: string;
  price: number;
  duration: number;
}

export interface QueueItemPublic {
  id: string;
  barber_id: string | null;
  ticket_number: number;
  sort_order: number;
  duration_minutes: number;
  status: AppointmentStatus;
  called_at: string | null;
}

export interface Appointment {
  id: string;
  salon_id: string;
  salon_name?: string;
  salon_phone?: string;
  grace_minutes?: number;
  barber_id: string | null;
  service_id: string | null;
  service_name: string;
  services_json?: SelectedServiceSnapshot[];
  barber_name: string;
  ticket_number: number;
  sort_order: number;
  queue_date: string;
  customer_name: string;
  customer_phone: string;
  kids_count: number;
  total_price: number;
  duration_minutes: number;
  status: AppointmentStatus;
  called_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  is_walkin: boolean;
  rating_submitted: boolean;
  cancel_token?: string;
  ahead_count?: number;
  est_minutes?: number;
  is_mine?: boolean;
  created_at: string;
}

export interface ReviewItem {
  id: string;
  barber_id: string | null;
  barber_name?: string | null;
  rating: number;
  comment: string;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  salon_id: string;
  target_role: 'barber' | 'customer';
  appointment_id?: string | null;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
}

export interface TicketToken {
  id: string;
  cancel_token: string;
  salon_id: string;
}

export interface DailyReportRow {
  queue_date: string;
  done_count: number;
  cancelled_count: number;
  no_show_count: number;
  revenue: number;
}

export interface BarberReportRow {
  barber_name: string;
  done_count: number;
  no_show_count: number;
  revenue: number;
}

export interface ExportAppointmentRow {
  queue_date: string;
  ticket_number: number;
  customer_name: string;
  barber_name: string;
  service_name: string;
  kids_count: number;
  total_price: number;
  status: AppointmentStatus;
}

export interface SalonReports {
  since: string;
  until: string;
  daily: DailyReportRow[];
  by_barber: BarberReportRow[];
  rows: ExportAppointmentRow[];
}

export const SALON_STATUS_META: Record<
  SalonStatus,
  { badge: string; notice: string; colorClass: string; borderClass: string }
> = {
  open: {
    badge: 'مفتوح الآن',
    notice: '',
    colorClass: 'text-emerald-400',
    borderClass: 'border-emerald-500/40',
  },
  paused: {
    badge: 'متوقف',
    notice: 'الحجز متوقف حاليا',
    colorClass: 'text-rose-400',
    borderClass: 'border-rose-500/40',
  },
  prayer: {
    badge: 'في الصلاة',
    notice: 'الحلاق ذهب للصلاة حاليا',
    colorClass: 'text-amber-400',
    borderClass: 'border-amber-500/40',
  },
  meal: {
    badge: 'استراحة أكل',
    notice: 'الحلاق في استراحة أكل حاليا',
    colorClass: 'text-amber-400',
    borderClass: 'border-amber-500/40',
  },
  left: {
    badge: 'مغادر للغد',
    notice: 'غادر الحلاق المحل حتى اليوم التالي',
    colorClass: 'text-rose-400',
    borderClass: 'border-rose-500/40',
  },
  off_today: {
    badge: 'إجازة اليوم',
    notice: 'لا يوجد عمل هذا اليوم',
    colorClass: 'text-rose-400',
    borderClass: 'border-rose-500/40',
  },
};

export const APPOINTMENT_STATUS_META: Record<
  AppointmentStatus,
  { label: string; colorClass: string; dotClass: string }
> = {
  waiting: {
    label: 'في الانتظار',
    colorClass: 'text-amber-400',
    dotClass: 'bg-amber-400',
  },
  in_progress: {
    label: 'جاري الآن',
    colorClass: 'text-sky-400',
    dotClass: 'bg-sky-400',
  },
  done: {
    label: 'مكتمل',
    colorClass: 'text-emerald-400',
    dotClass: 'bg-emerald-400',
  },
  cancelled: {
    label: 'ملغي',
    colorClass: 'text-rose-400',
    dotClass: 'bg-rose-400',
  },
  no_show: {
    label: 'لم يحضر',
    colorClass: 'text-orange-400',
    dotClass: 'bg-orange-400',
  },
};

export function kidsLabel(n: number): string {
  if (!n || n <= 0) return '';
  if (n === 1) return '+1 طفل';
  if (n === 2) return '+2 طفلان';
  return `+${n} أطفال`;
}

export function waitingCountLabel(n: number): string {
  if (!n || n <= 0) return 'لا يوجد انتظار';
  if (n === 1) return 'زبون واحد';
  if (n === 2) return 'زبونان';
  if (n >= 3 && n <= 10) return `${n} زبائن`;
  return `${n} زبوناً`;
}

export function getTripoliToday(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Tripoli',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function formatTimeAr(iso?: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString('ar-LY', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}
