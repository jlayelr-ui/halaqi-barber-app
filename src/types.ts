export type SalonMode = 'solo' | 'salon';

export type SalonStatus =
  | 'open'
  | 'paused'
  | 'prayer'
  | 'meal'
  | 'left'
  | 'off_today';

export type AppointmentStatus = 'waiting' | 'in_progress' | 'done' | 'cancelled';

export interface Salon {
  id: string;
  name: string;
  phone: string;
  mode: SalonMode;
  status: SalonStatus;
  kids_price: number;
  kids_duration: number;
  next_ticket: number;
}

export interface Barber {
  id: string;
  salon_id: string;
  name: string;
  role: string;
  rating: number;
}

export interface Service {
  id: string;
  salon_id: string;
  name: string;
  price: number;
  duration: number;
}

export interface Appointment {
  id: string;
  salon_id: string;
  barber_id: string | null;
  service_id: string | null;
  service_name: string;
  barber_name: string;
  ticket_number: number;
  customer_name: string;
  customer_phone: string;
  kids_count: number;
  total_price: number;
  duration_minutes: number;
  status: AppointmentStatus;
  is_mine?: boolean;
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

