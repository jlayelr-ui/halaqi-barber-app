import type {
  Appointment,
  Barber,
  NotificationItem,
  ReviewItem,
  Salon,
  Service,
} from '../types';
import { getTripoliToday } from '../types';

export const DEFAULT_SALON_ID = 'local-salon-1';

export const DEFAULT_SALON: Salon = {
  id: DEFAULT_SALON_ID,
  name: 'صالون الأناقة',
  phone: '0912345678',
  slug: '0912345678',
  mode: 'salon',
  status: 'open',
  status_until: null,
  kids_price: 15,
  kids_duration: 15,
  grace_minutes: 10,
  working_hours: { open: '09:00', close: '23:00' },
  has_pin: true,
  next_ticket: 104,
};

export const DEFAULT_BARBERS: Barber[] = [
  {
    id: 'b1',
    salon_id: DEFAULT_SALON_ID,
    name: 'محمود السالم',
    role: 'حلاق أول',
    rating: 4.9,
    rating_count: 14,
    active: true,
  },
  {
    id: 'b2',
    salon_id: DEFAULT_SALON_ID,
    name: 'طارق المنصور',
    role: 'متخصص لحية وتصفيف',
    rating: 4.8,
    rating_count: 9,
    active: true,
  },
];

export const DEFAULT_SERVICES: Service[] = [
  { id: 's1', salon_id: DEFAULT_SALON_ID, name: 'قص شعر', price: 25, duration: 25, active: true },
  { id: 's2', salon_id: DEFAULT_SALON_ID, name: 'تهذيب لحية', price: 15, duration: 15, active: true },
  { id: 's3', salon_id: DEFAULT_SALON_ID, name: 'حلاقة كاملة', price: 35, duration: 40, active: true },
  { id: 's4', salon_id: DEFAULT_SALON_ID, name: 'تنظيف بشرة', price: 30, duration: 30, active: true },
];

export function createDefaultAppointments(): Appointment[] {
  const today = getTripoliToday();
  const nowIso = new Date().toISOString();
  return [
    {
      id: 'a1',
      salon_id: DEFAULT_SALON_ID,
      barber_id: 'b1',
      service_id: 's3',
      service_name: 'حلاقة كاملة',
      services_json: [{ id: 's3', name: 'حلاقة كاملة', price: 35, duration: 40 }],
      barber_name: 'محمود السالم',
      ticket_number: 101,
      sort_order: 1010,
      queue_date: today,
      customer_name: 'يوسف الزروق',
      customer_phone: '0915551201',
      kids_count: 0,
      total_price: 35,
      duration_minutes: 40,
      status: 'in_progress',
      called_at: nowIso,
      started_at: nowIso,
      completed_at: null,
      is_walkin: false,
      rating_submitted: false,
      created_at: nowIso,
    },
    {
      id: 'a2',
      salon_id: DEFAULT_SALON_ID,
      barber_id: 'b1',
      service_id: 's1',
      service_name: 'قص شعر',
      services_json: [{ id: 's1', name: 'قص شعر', price: 25, duration: 25 }],
      barber_name: 'محمود السالم',
      ticket_number: 102,
      sort_order: 1020,
      queue_date: today,
      customer_name: 'عمر الفيتوري',
      customer_phone: '0924418832',
      kids_count: 1,
      total_price: 40,
      duration_minutes: 40,
      status: 'waiting',
      called_at: nowIso,
      started_at: null,
      completed_at: null,
      is_walkin: false,
      rating_submitted: false,
      created_at: nowIso,
    },
    {
      id: 'a3',
      salon_id: DEFAULT_SALON_ID,
      barber_id: 'b2',
      service_id: 's2',
      service_name: 'تهذيب لحية',
      services_json: [{ id: 's2', name: 'تهذيب لحية', price: 15, duration: 15 }],
      barber_name: 'طارق المنصور',
      ticket_number: 103,
      sort_order: 1030,
      queue_date: today,
      customer_name: 'خالد الشريف',
      customer_phone: '0942207741',
      kids_count: 0,
      total_price: 15,
      duration_minutes: 15,
      status: 'waiting',
      called_at: null,
      started_at: null,
      completed_at: null,
      is_walkin: true,
      rating_submitted: false,
      created_at: nowIso,
    },
  ];
}

export const DEFAULT_REVIEWS: ReviewItem[] = [
  {
    id: 'r1',
    barber_id: 'b1',
    barber_name: 'محمود السالم',
    rating: 5,
    comment: 'خدمة سريعة وتنظيم ممتاز للطابور.',
    created_at: new Date().toISOString(),
  },
];

export const DEFAULT_NOTIFS: NotificationItem[] = [
  {
    id: 'n1',
    salon_id: DEFAULT_SALON_ID,
    target_role: 'barber',
    appointment_id: 'a3',
    title: 'حجز جديد #103',
    body: 'خالد الشريف — تهذيب لحية • طارق المنصور',
    is_read: false,
    created_at: new Date().toISOString(),
  },
];
