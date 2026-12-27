import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Scissors,
  Search,
  QrCode,
  ChevronRight,
  Plus,
  Minus,
  AlertCircle,
  UserPlus,
  LogOut,
  Database,
  RefreshCw,
} from 'lucide-react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { Analytics } from '@vercel/analytics/react';
import type {
  Appointment,
  AppointmentStatus,
  Barber,
  NotificationItem,
  Salon,
  SalonMode,
  SalonStatus,
  Service,
} from './types';
import { SALON_STATUS_META, kidsLabel } from './types';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import {
  bookAppointmentInDb,
  clearNotificationsInDb,
  createServiceInDb,
  deleteServiceInDb,
  fetchSalonDetails,
  fetchSalons,
  fetchWaitingCounts,
  insertNotificationInDb,
  loginOrCreateSalon,
  markNotificationsReadInDb,
  normalizeAppointment,
  normalizeNotification,
  updateAppointmentStatusInDb,
  updateSalonInDb,
  updateServiceInDb,
} from './lib/db';
import {
  registerServiceWorker,
  triggerDeviceNotification,
} from './lib/notifications';
import { NotificationBell } from './components/NotificationBell';
import { TicketCard } from './components/TicketCard';
import { QrCodeSvg } from './components/QrCodeSvg';

const MY_APPTS_STORAGE_KEY = 'halaqi_my_appointment_ids';
const BARBER_SALON_STORAGE_KEY = 'halaqi_barber_salon_id';

const DEFAULT_SALON: Salon = {
  id: 'local-salon-1',
  name: 'صالون الأناقة',
  phone: '0912345678',
  mode: 'salon',
  status: 'open',
  kids_price: 15,
  kids_duration: 15,
  next_ticket: 104,
};

const DEFAULT_BARBERS: Barber[] = [
  { id: 'b1', salon_id: 'local-salon-1', name: 'محمود السالم', role: 'حلاق أول', rating: 4.9 },
  { id: 'b2', salon_id: 'local-salon-1', name: 'طارق المنصور', role: 'متخصص لحية وتصفيف', rating: 4.8 },
];

const DEFAULT_SERVICES: Service[] = [
  { id: 's1', salon_id: 'local-salon-1', name: 'قص شعر', price: 25, duration: 25 },
  { id: 's2', salon_id: 'local-salon-1', name: 'تهذيب لحية', price: 15, duration: 15 },
  { id: 's3', salon_id: 'local-salon-1', name: 'حلاقة كاملة', price: 35, duration: 40 },
  { id: 's4', salon_id: 'local-salon-1', name: 'تنظيف بشرة', price: 30, duration: 30 },
];

const DEFAULT_APPOINTMENTS: Appointment[] = [
  {
    id: 'a1',
    salon_id: 'local-salon-1',
    barber_id: 'b1',
    service_id: 's3',
    service_name: 'حلاقة كاملة',
    barber_name: 'محمود السالم',
    ticket_number: 101,
    customer_name: 'يوسف الزروق',
    customer_phone: '091-555-1201',
    kids_count: 0,
    total_price: 35,
    duration_minutes: 40,
    status: 'in_progress',
    created_at: new Date().toISOString(),
  },
  {
    id: 'a2',
    salon_id: 'local-salon-1',
    barber_id: 'b1',
    service_id: 's1',
    service_name: 'قص شعر',
    barber_name: 'محمود السالم',
    ticket_number: 102,
    customer_name: 'عمر الفيتوري',
    customer_phone: '092-441-8832',
    kids_count: 1,
    total_price: 40,
    duration_minutes: 40,
    status: 'waiting',
    created_at: new Date().toISOString(),
  },
  {
    id: 'a3',
    salon_id: 'local-salon-1',
    barber_id: 'b2',
    service_id: 's2',
    service_name: 'تهذيب لحية',
    barber_name: 'طارق المنصور',
    ticket_number: 103,
    customer_name: 'خالد الشريف',
    customer_phone: '094-220-7741',
    kids_count: 0,
    total_price: 15,
    duration_minutes: 15,
    status: 'waiting',
    created_at: new Date().toISOString(),
  },
];

const DEFAULT_NOTIFS: NotificationItem[] = [
  {
    id: 'n1',
    salon_id: 'local-salon-1',
    target_role: 'barber',
    title: 'حجز جديد #103',
    body: 'خالد الشريف — تهذيب لحية',
    is_read: false,
    created_at: new Date().toISOString(),
  },
];

function loadStoredMyIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(MY_APPTS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveStoredMyIds(ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MY_APPTS_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // Ignore storage quota/privacy errors
  }
}

function getErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return 'خطأ غير معروف في قاعدة البيانات';
}

function formatDbErrorHint(err: unknown): string {
  const msg = getErrorMessage(err);
  const lower = msg.toLowerCase();
  if (lower.includes('permission denied') || lower.includes('42501')) {
    return 'لا توجد صلاحية وصول للجداول (42501). يرجى إعادة تشغيل schema.sql المحدّث الذي يتضمن أوامر GRANT.';
  }
  if (lower.includes('relation') || lower.includes('schema cache') || lower.includes('does not exist')) {
    return 'الجداول غير موجودة بعد في Supabase. يرجى تشغيل ملف schema.sql في SQL Editor.';
  }
  if (lower.includes('jwt') || lower.includes('api key') || lower.includes('401') || lower.includes('invalid')) {
    return 'مفتاح Supabase غير صالح. يرجى التأكد من VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY.';
  }
  return msg;
}

type DbStatus = 'preview' | 'connecting' | 'connected' | 'error';

export default function App() {
  const [role, setRole] = useState<'customer' | 'barber'>('customer');
  const [custScreen, setCustScreen] = useState<'search' | 'salon'>('search');
  const [custTab, setCustTab] = useState<'book' | 'my'>('book');
  const [barberTab, setBarberTab] = useState<'queue' | 'services' | 'qr' | 'settings'>('queue');
  const [barberLoggedIn, setBarberLoggedIn] = useState(false);

  const [dbStatus, setDbStatus] = useState<DbStatus>(
    isSupabaseConfigured ? 'connecting' : 'preview'
  );
  const [dbError, setDbError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [salonsList, setSalonsList] = useState<Salon[]>(
    isSupabaseConfigured ? [] : [DEFAULT_SALON]
  );
  const [waitingCounts, setWaitingCounts] = useState<Record<string, number>>(
    isSupabaseConfigured ? {} : { [DEFAULT_SALON.id]: 2 }
  );

  const [salon, setSalon] = useState<Salon>(DEFAULT_SALON);
  const [barbers, setBarbers] = useState<Barber[]>(
    isSupabaseConfigured ? [] : DEFAULT_BARBERS
  );
  const [services, setServices] = useState<Service[]>(
    isSupabaseConfigured ? [] : DEFAULT_SERVICES
  );
  const [appointments, setAppointments] = useState<Appointment[]>(
    isSupabaseConfigured ? [] : DEFAULT_APPOINTMENTS
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>(
    isSupabaseConfigured ? [] : DEFAULT_NOTIFS
  );

  const myIdsRef = useRef<Set<string>>(loadStoredMyIds());
  const ownNotifIdsRef = useRef<Set<string>>(new Set());
  const activeSalonIdRef = useRef<string>(DEFAULT_SALON.id);

  // Customer UI state
  const [searchPhone, setSearchPhone] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    isSupabaseConfigured ? '' : 's1'
  );
  const [selectedBarberId, setSelectedBarberId] = useState<string>(
    isSupabaseConfigured ? '' : 'b1'
  );
  const [kidsCount, setKidsCount] = useState(0);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');

  // Barber Login & Forms
  const [loginMode, setLoginMode] = useState<SalonMode>('solo');
  const [loginSalonName, setLoginSalonName] = useState('');
  const [loginSalonPhone, setLoginSalonPhone] = useState('0912345678');
  const [loginBarberName, setLoginBarberName] = useState('');
  const [loginBarbersDraft, setLoginBarbersDraft] = useState<string[]>([
    'محمود السالم',
    'طارق المنصور',
  ]);
  const [newBarberDraft, setNewBarberDraft] = useState('');

  const [queueFilter, setQueueFilter] = useState<'all' | 'waiting' | 'in_progress' | 'done'>('all');
  const [walkinOpen, setWalkinOpen] = useState(false);
  const [walkinName, setWalkinName] = useState('');
  const [walkinServiceId, setWalkinServiceId] = useState(
    isSupabaseConfigured ? '' : 's1'
  );

  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [svcName, setSvcName] = useState('');
  const [svcPrice, setSvcPrice] = useState('');
  const [svcDuration, setSvcDuration] = useState('');

  const [settingsName, setSettingsName] = useState(DEFAULT_SALON.name);
  const [settingsPhone, setSettingsPhone] = useState(DEFAULT_SALON.phone);

  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout((window as unknown as { _t?: number })._t);
    (window as unknown as { _t?: number })._t = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const applySalonDetails = useCallback(
    (details: {
      salon: Salon;
      barbers: Barber[];
      services: Service[];
      appointments: Appointment[];
      notifications: NotificationItem[];
    }) => {
      activeSalonIdRef.current = details.salon.id;
      setSalon(details.salon);
      setSettingsName(details.salon.name);
      setSettingsPhone(details.salon.phone);
      setBarbers(details.barbers);
      setServices(details.services);
      setAppointments(details.appointments);
      setNotifications(details.notifications);
      setSalonsList((prev) => {
        const exists = prev.some((s) => s.id === details.salon.id);
        return exists
          ? prev.map((s) => (s.id === details.salon.id ? details.salon : s))
          : [...prev, details.salon];
      });
      setWaitingCounts((prev) => ({
        ...prev,
        [details.salon.id]: details.appointments.filter((a) => a.status === 'waiting').length,
      }));
      setSelectedBarberId((prev) =>
        details.barbers.some((b) => b.id === prev) ? prev : details.barbers[0]?.id ?? ''
      );
      setSelectedServiceId((prev) =>
        details.services.some((s) => s.id === prev) ? prev : details.services[0]?.id ?? ''
      );
      setWalkinServiceId((prev) =>
        details.services.some((s) => s.id === prev) ? prev : details.services[0]?.id ?? ''
      );
    },
    []
  );

  const refreshActiveSalon = useCallback(
    async (salonId: string) => {
      if (!isSupabaseConfigured || !supabase) return;
      activeSalonIdRef.current = salonId;
      const details = await fetchSalonDetails(salonId, myIdsRef.current);
      if (activeSalonIdRef.current === salonId) {
        applySalonDetails(details);
      }
    },
    [applySalonDetails]
  );

  const refreshSalonsDirectory = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return [];
    const [list, counts] = await Promise.all([fetchSalons(), fetchWaitingCounts()]);
    setSalonsList(list);
    setWaitingCounts(counts);
    return list;
  }, []);

  const loadInitialData = useCallback(async () => {
    const list = await refreshSalonsDirectory();
    const storedSalonId =
      typeof window !== 'undefined'
        ? window.localStorage.getItem(BARBER_SALON_STORAGE_KEY)
        : null;
    const preferred =
      (storedSalonId && list.find((s) => s.id === storedSalonId)) || list[0];

    if (preferred) {
      await refreshActiveSalon(preferred.id);
      if (storedSalonId && preferred.id === storedSalonId) {
        setBarberLoggedIn(true);
      }
    }
  }, [refreshActiveSalon, refreshSalonsDirectory]);

  const bootstrapDatabase = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      setDbStatus('preview');
      setDbError(null);
      return;
    }

    setDbStatus('connecting');
    setDbError(null);
    try {
      await loadInitialData();
      setDbStatus('connected');
    } catch (err) {
      setDbStatus('error');
      setDbError(formatDbErrorHint(err));
    }
  }, [loadInitialData]);

  useEffect(() => {
    registerServiceWorker();
    if (!isSupabaseConfigured || !supabase) return;

    let cancelled = false;
    loadInitialData()
      .then(() => {
        if (!cancelled) setDbStatus('connected');
      })
      .catch((err) => {
        if (!cancelled) {
          setDbStatus('error');
          setDbError(formatDbErrorHint(err));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [loadInitialData]);

  // Global realtime channel for salon directory & waiting counts
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || dbStatus !== 'connected') return;

    const dirChannel = supabase
      .channel('halaqi-directory')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'salons' },
        () => {
          void refreshSalonsDirectory().catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'appointments' },
        () => {
          void refreshSalonsDirectory().catch(() => {});
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(dirChannel);
    };
  }, [dbStatus, refreshSalonsDirectory]);

  // Active salon realtime channel
  const activeSalonId = isSupabaseConfigured && dbStatus === 'connected' ? salon.id : '';
  useEffect(() => {
    if (
      !isSupabaseConfigured ||
      !supabase ||
      !activeSalonId ||
      activeSalonId === DEFAULT_SALON.id
    ) {
      return;
    }

    const channel = supabase
      .channel(`halaqi-salon-${activeSalonId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'salons',
          filter: `id=eq.${activeSalonId}`,
        },
        () => {
          void refreshActiveSalon(activeSalonId).catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'barbers',
          filter: `salon_id=eq.${activeSalonId}`,
        },
        () => {
          void refreshActiveSalon(activeSalonId).catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'services',
          filter: `salon_id=eq.${activeSalonId}`,
        },
        () => {
          void refreshActiveSalon(activeSalonId).catch(() => {});
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'appointments',
          filter: `salon_id=eq.${activeSalonId}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
            const incoming = normalizeAppointment(
              payload.new as Record<string, unknown>,
              myIdsRef.current
            );
            setAppointments((prev) => {
              const exists = prev.some((a) => a.id === incoming.id);
              const next = exists
                ? prev.map((a) => (a.id === incoming.id ? incoming : a))
                : [...prev, incoming];
              return next.sort((a, b) => a.ticket_number - b.ticket_number);
            });
            setSalon((prev) =>
              prev.id === incoming.salon_id && incoming.ticket_number >= prev.next_ticket
                ? { ...prev, next_ticket: incoming.ticket_number + 1 }
                : prev
            );
          } else if (payload.eventType === 'DELETE' && payload.old?.id) {
            const removedId = String(payload.old.id);
            setAppointments((prev) => prev.filter((a) => a.id !== removedId));
          } else {
            void refreshActiveSalon(activeSalonId).catch(() => {});
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `salon_id=eq.${activeSalonId}`,
        },
        (payload) => {
          const item = normalizeNotification(payload.new as Record<string, unknown>);
          setNotifications((prev) =>
            prev.some((n) => n.id === item.id) ? prev : [item, ...prev]
          );
          if (!ownNotifIdsRef.current.has(item.id)) {
            triggerDeviceNotification(item.title, item.body);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'notifications',
          filter: `salon_id=eq.${activeSalonId}`,
        },
        (payload) => {
          const item = normalizeNotification(payload.new as Record<string, unknown>);
          setNotifications((prev) => prev.map((n) => (n.id === item.id ? item : n)));
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'notifications',
          filter: `salon_id=eq.${activeSalonId}`,
        },
        () => {
          void refreshActiveSalon(activeSalonId).catch(() => {});
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [activeSalonId, refreshActiveSalon]);

  const handleSelectSalon = async (selected: Salon) => {
    if (!isSupabaseConfigured || dbStatus !== 'connected') {
      setCustScreen('salon');
      return;
    }
    setIsBusy(true);
    try {
      await refreshActiveSalon(selected.id);
      setCustScreen('salon');
      setCustTab('book');
    } catch (err) {
      showToast(`تعذر تحميل بيانات الصالون: ${formatDbErrorHint(err)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const pushNotification = async (
    target: 'barber' | 'customer',
    title: string,
    body: string,
    appointmentId?: string | null
  ) => {
    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      try {
        const saved = await insertNotificationInDb(
          salon.id,
          target,
          title,
          body,
          appointmentId
        );
        ownNotifIdsRef.current.add(saved.id);
        setNotifications((prev) =>
          prev.some((n) => n.id === saved.id) ? prev : [saved, ...prev]
        );
        triggerDeviceNotification(title, body);
      } catch {
        // Keep booking flow smooth even if notification insert fails
      }
      return;
    }

    const newItem: NotificationItem = {
      id: `n-${Date.now()}-${Math.random()}`,
      salon_id: salon.id,
      target_role: target,
      appointment_id: appointmentId ?? null,
      title,
      body,
      is_read: false,
      created_at: new Date().toISOString(),
    };
    setNotifications((prev) => [newItem, ...prev]);
    triggerDeviceNotification(title, body);
  };

  const selectedService = useMemo(
    () => services.find((s) => s.id === selectedServiceId) || services[0],
    [services, selectedServiceId]
  );

  const selectedBarber = useMemo(
    () => barbers.find((b) => b.id === selectedBarberId) || barbers[0],
    [barbers, selectedBarberId]
  );

  const waitingAppointments = useMemo(
    () => appointments.filter((a) => a.status === 'waiting'),
    [appointments]
  );

  const totalEstWait = useMemo(
    () => waitingAppointments.reduce((sum, a) => sum + a.duration_minutes, 0),
    [waitingAppointments]
  );

  const doneAppointments = useMemo(
    () => appointments.filter((a) => a.status === 'done'),
    [appointments]
  );

  const totalRevenue = useMemo(
    () => doneAppointments.reduce((sum, a) => sum + a.total_price, 0),
    [doneAppointments]
  );

  const myAppointments = useMemo(
    () => appointments.filter((a) => a.is_mine),
    [appointments]
  );

  const filteredQueue = useMemo(() => {
    if (queueFilter === 'all') return appointments;
    return appointments.filter((a) => a.status === queueFilter);
  }, [appointments, queueFilter]);

  const statusMeta = SALON_STATUS_META[salon.status];
  const isBookingOpen = salon.status === 'open';

  const handleConfirmBooking = async () => {
    if (!isBookingOpen) {
      showToast(statusMeta.notice || 'الحجز متوقف حاليا');
      return;
    }
    if (!custName.trim()) {
      showToast('يرجى إدخال اسمك أولاً');
      return;
    }
    if (!selectedService || !selectedBarber) {
      showToast('لا توجد خدمات أو حلاقون متاحون حالياً');
      return;
    }

    const totalPrice = selectedService.price + kidsCount * salon.kids_price;
    const duration = selectedService.duration + kidsCount * salon.kids_duration;

    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      setIsBusy(true);
      try {
        const { appointment, nextTicket } = await bookAppointmentInDb({
          salonId: salon.id,
          barberId: selectedBarber.id,
          serviceId: selectedService.id,
          serviceName: selectedService.name,
          barberName: selectedBarber.name,
          customerName: custName.trim(),
          customerPhone: custPhone.trim() || '—',
          kidsCount,
          totalPrice,
          durationMinutes: duration,
          fallbackTicket: salon.next_ticket,
          myIds: myIdsRef.current,
        });
        myIdsRef.current.add(appointment.id);
        saveStoredMyIds(myIdsRef.current);
        const mineAppt = { ...appointment, is_mine: true };
        setAppointments((prev) => {
          const exists = prev.some((a) => a.id === mineAppt.id);
          const next = exists
            ? prev.map((a) => (a.id === mineAppt.id ? mineAppt : a))
            : [...prev, mineAppt];
          return next.sort((a, b) => a.ticket_number - b.ticket_number);
        });
        setSalon((prev) => ({
          ...prev,
          next_ticket: Math.max(prev.next_ticket, nextTicket),
        }));
        setCustName('');
        setCustPhone('');
        setKidsCount(0);
        setCustTab('my');

        await pushNotification(
          'barber',
          `حجز جديد #${mineAppt.ticket_number}`,
          `${mineAppt.customer_name} — ${mineAppt.service_name}${
            mineAppt.kids_count > 0 ? ` (${kidsLabel(mineAppt.kids_count)})` : ''
          }`,
          mineAppt.id
        );
        showToast(
          `تم حجز دورك #${mineAppt.ticket_number} — يرجى الحضور قبل 10 دقائق (مهلة التأخير 10 دقائق)`
        );
      } catch (err) {
        showToast(`تعذر حفظ الحجز: ${formatDbErrorHint(err)}`);
      } finally {
        setIsBusy(false);
      }
      return;
    }

    const ticket = salon.next_ticket;
    const newAppt: Appointment = {
      id: `a-${Date.now()}`,
      salon_id: salon.id,
      barber_id: selectedBarber.id,
      service_id: selectedService.id,
      service_name: selectedService.name,
      barber_name: selectedBarber.name,
      ticket_number: ticket,
      customer_name: custName.trim(),
      customer_phone: custPhone.trim() || '—',
      kids_count: kidsCount,
      total_price: totalPrice,
      duration_minutes: duration,
      status: 'waiting',
      is_mine: true,
      created_at: new Date().toISOString(),
    };
    setAppointments((prev) => [...prev, newAppt]);
    setSalon((prev) => ({ ...prev, next_ticket: prev.next_ticket + 1 }));
    setCustName('');
    setCustPhone('');
    setKidsCount(0);
    setCustTab('my');

    await pushNotification(
      'barber',
      `حجز جديد #${ticket}`,
      `${newAppt.customer_name} — ${newAppt.service_name}${
        newAppt.kids_count > 0 ? ` (${kidsLabel(newAppt.kids_count)})` : ''
      }`
    );
    showToast(`تم حجز دورك #${ticket} — يرجى الحضور قبل 10 دقائق (مهلة التأخير 10 دقائق)`);
  };

  const handleCancelAppointment = async (id: string) => {
    const target = appointments.find((a) => a.id === id);
    if (!target) return;

    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      try {
        await updateAppointmentStatusInDb(id, 'cancelled');
      } catch (err) {
        showToast(`تعذر إلغاء الدور: ${formatDbErrorHint(err)}`);
        return;
      }
    }

    setAppointments((prev) =>
      prev.map((a) => (a.id === id ? { ...a, status: 'cancelled' } : a))
    );
    await pushNotification(
      'barber',
      `إلغاء دور #${target.ticket_number}`,
      `قام ${target.customer_name} بإلغاء دوره في الطابور`,
      target.id
    );
    showToast('تم إلغاء دورك');
  };

  const handleUpdateStatus = async (id: string, nextStatus: AppointmentStatus) => {
    const current = appointments.find((a) => a.id === id);
    if (!current) return;

    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      try {
        await updateAppointmentStatusInDb(id, nextStatus);
      } catch (err) {
        showToast(`تعذر تحديث الحالة: ${formatDbErrorHint(err)}`);
        return;
      }
    }

    const updated = appointments.map((a) =>
      a.id === id ? { ...a, status: nextStatus } : a
    );
    setAppointments(updated);

    if (nextStatus === 'in_progress') {
      const nextInLine = updated
        .filter((a) => a.status === 'waiting')
        .sort((a, b) => a.ticket_number - b.ticket_number)[0];
      if (nextInLine) {
        await pushNotification(
          'customer',
          `أنت التالي! دور #${nextInLine.ticket_number}`,
          `بدأت خدمة الزبون الذي قبلك (#${current.ticket_number})، يرجى التوجه إلى ${salon.name} — مهلة التأخير 10 دقائق.`,
          nextInLine.id
        );
        showToast(
          `تم بدء خدمة #${current.ticket_number} وإشعار التالي (#${nextInLine.ticket_number} - ${nextInLine.customer_name})`
        );
        return;
      }
    }
    showToast('تم تحديث الحالة');
  };

  const handleSetSalonStatus = async (st: SalonStatus) => {
    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      try {
        const updated = await updateSalonInDb(salon.id, { status: st });
        setSalon(updated);
      } catch (err) {
        showToast(`تعذر تحديث حالة الصالون: ${formatDbErrorHint(err)}`);
        return;
      }
    } else {
      setSalon((prev) => ({ ...prev, status: st }));
    }
    showToast(st === 'open' ? 'تم إعادة فتح الحجز للزبائن' : SALON_STATUS_META[st].notice);
  };

  const handleBarberLogin = async () => {
    if (!loginSalonName.trim()) {
      showToast('يرجى كتابة اسم الصالون');
      return;
    }

    const barberNames =
      loginMode === 'solo'
        ? [loginBarberName.trim() || 'الحلاق']
        : loginBarbersDraft.filter((n) => n.trim());

    if (isSupabaseConfigured && dbStatus === 'connected') {
      setIsBusy(true);
      try {
        const savedSalon = await loginOrCreateSalon({
          name: loginSalonName.trim(),
          phone: loginSalonPhone.trim() || DEFAULT_SALON.phone,
          mode: loginMode,
          barberNames,
        });
        await refreshActiveSalon(savedSalon.id);
        await refreshSalonsDirectory();
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(BARBER_SALON_STORAGE_KEY, savedSalon.id);
        }
        setBarberLoggedIn(true);
        showToast(`مرحباً بك في ${savedSalon.name}`);
      } catch (err) {
        showToast(`تعذر الدخول إلى قاعدة البيانات: ${formatDbErrorHint(err)}`);
      } finally {
        setIsBusy(false);
      }
      return;
    }

    const newBarbers: Barber[] =
      loginMode === 'solo'
        ? [
            {
              id: 'b1',
              salon_id: salon.id,
              name: loginBarberName.trim() || 'الحلاق',
              role: 'حلاق',
              rating: 4.9,
            },
          ]
        : loginBarbersDraft.map((name, i) => ({
            id: `b${i + 1}`,
            salon_id: salon.id,
            name,
            role: 'حلاق في الصالون',
            rating: 4.9,
          }));

    setSalon((prev) => ({
      ...prev,
      name: loginSalonName.trim(),
      phone: loginSalonPhone.trim() || prev.phone,
      mode: loginMode,
    }));
    setSettingsName(loginSalonName.trim());
    setSettingsPhone(loginSalonPhone.trim() || salon.phone);
    setBarbers(newBarbers);
    setSelectedBarberId(newBarbers[0].id);
    setBarberLoggedIn(true);
    showToast(`مرحباً بك في ${loginSalonName.trim()}`);
  };

  const handleSaveService = async () => {
    const price = parseFloat(svcPrice);
    const duration = parseInt(svcDuration, 10) || 20;
    if (!svcName.trim() || isNaN(price) || price <= 0) {
      showToast('أدخل اسم الخدمة وسعراً صحيحاً');
      return;
    }

    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      setIsBusy(true);
      try {
        if (editingServiceId) {
          const updated = await updateServiceInDb(
            editingServiceId,
            svcName.trim(),
            price,
            duration
          );
          setServices((prev) =>
            prev.map((s) => (s.id === editingServiceId ? updated : s))
          );
          showToast('تم تعديل الخدمة');
        } else {
          const created = await createServiceInDb(
            salon.id,
            svcName.trim(),
            price,
            duration
          );
          setServices((prev) => [...prev, created]);
          showToast('تمت إضافة الخدمة');
        }
      } catch (err) {
        showToast(`تعذر حفظ الخدمة: ${formatDbErrorHint(err)}`);
        setIsBusy(false);
        return;
      } finally {
        setIsBusy(false);
      }
    } else if (editingServiceId) {
      setServices((prev) =>
        prev.map((s) =>
          s.id === editingServiceId ? { ...s, name: svcName.trim(), price, duration } : s
        )
      );
      showToast('تم تعديل الخدمة');
    } else {
      setServices((prev) => [
        ...prev,
        { id: `s-${Date.now()}`, salon_id: salon.id, name: svcName.trim(), price, duration },
      ]);
      showToast('تمت إضافة الخدمة');
    }

    setEditingServiceId(null);
    setSvcName('');
    setSvcPrice('');
    setSvcDuration('');
  };

  const handleDeleteService = async (id: string) => {
    if (services.length <= 1) return;
    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      try {
        await deleteServiceInDb(id);
      } catch (err) {
        showToast(`تعذر حذف الخدمة: ${formatDbErrorHint(err)}`);
        return;
      }
    }
    setServices((prev) => prev.filter((x) => x.id !== id));
    showToast('تم حذف الخدمة');
  };

  const handleAddWalkin = async () => {
    if (!walkinName.trim()) {
      showToast('أدخل اسم الزبون');
      return;
    }
    const svc = services.find((s) => s.id === walkinServiceId) || services[0];
    const primaryBarber = barbers[0];
    if (!svc || !primaryBarber) {
      showToast('أضف خدمة وحلاقاً أولاً');
      return;
    }

    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      setIsBusy(true);
      try {
        const { appointment, nextTicket } = await bookAppointmentInDb({
          salonId: salon.id,
          barberId: primaryBarber.id,
          serviceId: svc.id,
          serviceName: svc.name,
          barberName: primaryBarber.name,
          customerName: walkinName.trim(),
          customerPhone: 'حضوري',
          kidsCount: 0,
          totalPrice: svc.price,
          durationMinutes: svc.duration,
          fallbackTicket: salon.next_ticket,
          myIds: myIdsRef.current,
        });
        setAppointments((prev) => {
          const exists = prev.some((a) => a.id === appointment.id);
          const next = exists
            ? prev.map((a) => (a.id === appointment.id ? appointment : a))
            : [...prev, appointment];
          return next.sort((a, b) => a.ticket_number - b.ticket_number);
        });
        setSalon((prev) => ({
          ...prev,
          next_ticket: Math.max(prev.next_ticket, nextTicket),
        }));
        setWalkinName('');
        setWalkinOpen(false);
        showToast(`تمت إضافة ${appointment.customer_name} برقم #${appointment.ticket_number}`);
      } catch (err) {
        showToast(`تعذر إضافة الزبون: ${formatDbErrorHint(err)}`);
      } finally {
        setIsBusy(false);
      }
      return;
    }

    const ticket = salon.next_ticket;
    setAppointments((prev) => [
      ...prev,
      {
        id: `a-${Date.now()}`,
        salon_id: salon.id,
        barber_id: primaryBarber.id,
        service_id: svc.id,
        service_name: svc.name,
        barber_name: primaryBarber.name,
        ticket_number: ticket,
        customer_name: walkinName.trim(),
        customer_phone: 'حضوري',
        kids_count: 0,
        total_price: svc.price,
        duration_minutes: svc.duration,
        status: 'waiting',
        created_at: new Date().toISOString(),
      },
    ]);
    setSalon((prev) => ({ ...prev, next_ticket: prev.next_ticket + 1 }));
    setWalkinName('');
    setWalkinOpen(false);
    showToast(`تمت إضافة ${walkinName.trim()} برقم #${ticket}`);
  };

  const handleSaveSettings = async () => {
    const nextName = settingsName.trim() || salon.name;
    const nextPhone = settingsPhone.trim().replace(/\s+/g, '') || salon.phone;

    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      setIsBusy(true);
      try {
        const updated = await updateSalonInDb(salon.id, {
          name: nextName,
          phone: nextPhone,
        });
        setSalon(updated);
        setSalonsList((prev) =>
          prev.map((s) => (s.id === updated.id ? updated : s))
        );
        showToast('تم حفظ الإعدادات');
      } catch (err) {
        showToast(`تعذر حفظ الإعدادات: ${formatDbErrorHint(err)}`);
      } finally {
        setIsBusy(false);
      }
      return;
    }

    setSalon((prev) => ({ ...prev, name: nextName, phone: nextPhone }));
    showToast('تم حفظ الإعدادات');
  };

  const handleMarkNotificationsRead = () => {
    const hasUnread = notifications.some((n) => n.target_role === role && !n.is_read);
    if (!hasUnread) return;
    setNotifications((prev) =>
      prev.map((n) => (n.target_role === role ? { ...n, is_read: true } : n))
    );
    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      void markNotificationsReadInDb(salon.id, role).catch(() => {});
    }
  };

  const handleClearNotifications = () => {
    setNotifications((prev) => prev.filter((n) => n.target_role !== role));
    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      void clearNotificationsInDb(salon.id, role).catch(() => {});
    }
  };

  const handleLogout = () => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(BARBER_SALON_STORAGE_KEY);
    }
    setBarberLoggedIn(false);
  };

  const visibleSalons = useMemo(() => {
    const source = isSupabaseConfigured && dbStatus === 'connected' ? salonsList : [salon];
    const query = searchPhone.trim();
    if (!query) return source;
    const compact = query.replace(/\s+/g, '');
    return source.filter(
      (s) =>
        s.phone.replace(/\s+/g, '').includes(compact) ||
        s.name.toLowerCase().includes(query.toLowerCase())
    );
  }, [dbStatus, salon, salonsList, searchPhone]);

  const dbStatusMeta = {
    preview: { text: 'وضع المعاينة المحلية (جاهز للربط)', color: 'text-slate-400' },
    connecting: { text: 'جاري الاتصال بقاعدة البيانات...', color: 'text-amber-400' },
    connected: { text: 'متصل بقاعدة البيانات الفورية', color: 'text-emerald-400' },
    error: { text: 'تعذر الاتصال بقاعدة البيانات', color: 'text-rose-400' },
  }[dbStatus];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-10">
      <div className="max-w-lg mx-auto px-4 py-5 space-y-5">
        {/* Header */}
        <header className="flex items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-lg shadow-amber-400/20">
              <Scissors className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-tight truncate">
                {role === 'customer' && custScreen === 'search' ? 'حلاقي' : salon.name}
              </h1>
              <p className={`text-xs truncate flex items-center gap-1 ${dbStatusMeta.color}`}>
                <Database className="w-3 h-3 shrink-0" />
                {dbStatusMeta.text}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <NotificationBell
              role={role}
              notifications={notifications}
              onMarkRead={handleMarkNotificationsRead}
              onClear={handleClearNotifications}
              onNotifyEnabled={(ok) =>
                showToast(ok ? 'تم تفعيل إشعارات الهاتف الفورية' : 'لم يتم منح إذن الإشعارات')
              }
            />
            <div className="inline-flex p-1 rounded-xl bg-slate-900 border border-slate-800">
              <button
                onClick={() => setRole('customer')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  role === 'customer' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'
                }`}
              >
                الزبون
              </button>
              <button
                onClick={() => setRole('barber')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  role === 'barber' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'
                }`}
              >
                الحلاق
              </button>
            </div>
          </div>
        </header>

        {/* DB Error Diagnostic Banner */}
        {dbStatus === 'error' && dbError && (
          <div className="bg-rose-500/10 border border-rose-500/40 rounded-2xl p-3.5 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <p className="text-xs text-rose-200 leading-relaxed">{dbError}</p>
            </div>
            <button
              onClick={() => void bootstrapDatabase()}
              className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-rose-500/40 text-rose-300 text-xs font-bold shrink-0 flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              إعادة
            </button>
          </div>
        )}

        {/* QR Modal */}
        {qrOpen && (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
            <div className="w-full max-w-xs bg-slate-900 border border-slate-700 rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">مسح رمز QR للحلاق</h3>
                <button onClick={() => setQrOpen(false)} className="text-xs text-slate-400">
                  إغلاق
                </button>
              </div>
              <div className="mx-auto w-44 h-44 rounded-2xl border-2 border-amber-400 bg-slate-950 flex items-center justify-center p-4">
                <QrCode className="w-24 h-24 text-slate-600" />
              </div>
              <button
                onClick={() => {
                  const target = visibleSalons[0] || salon;
                  setQrOpen(false);
                  void handleSelectSalon(target);
                  showToast(`تم العثور على ${target.name} عبر QR`);
                }}
                className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold"
              >
                محاكاة مسح كود الصالون
              </button>
            </div>
          </div>
        )}

        {/* Toast */}
        {toast && (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 max-w-sm w-[90%] text-center px-4 py-3 rounded-2xl bg-amber-400 text-slate-950 text-xs font-bold shadow-2xl">
            {toast}
          </div>
        )}

        {/* ==================== CUSTOMER VIEW ==================== */}
        {role === 'customer' && (
          <main className="space-y-4">
            {custScreen === 'search' ? (
              <section className="space-y-4">
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
                  <div>
                    <h2 className="text-base font-bold">اعثر على حلاقك المفضل</h2>
                    <p className="text-xs text-slate-400 mt-1">
                      أدخل رقم هاتف الصالون أو امسح رمز QR للدخول مباشرة إلى طابوره.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        value={searchPhone}
                        onChange={(e) => setSearchPhone(e.target.value)}
                        placeholder="مثال: 0912345678"
                        className="w-full pr-9 pl-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <button
                      onClick={() => setQrOpen(true)}
                      className="px-3.5 py-2.5 rounded-xl bg-amber-400 text-slate-950 flex items-center gap-1.5 text-xs font-bold shrink-0"
                    >
                      <QrCode className="w-4 h-4" />
                      QR
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold text-slate-400 px-1">صالونات متاحة للبحث</h3>
                  {visibleSalons.length > 0 ? (
                    visibleSalons.map((item) => {
                      const itemMeta = SALON_STATUS_META[item.status] || SALON_STATUS_META.open;
                      const waitingCount =
                        isSupabaseConfigured && dbStatus === 'connected'
                          ? waitingCounts[item.id] ?? 0
                          : waitingAppointments.length;
                      return (
                        <button
                          key={item.id}
                          disabled={isBusy}
                          onClick={() => void handleSelectSalon(item)}
                          className="w-full text-right bg-slate-900 border border-slate-800 hover:border-amber-400/60 rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors disabled:opacity-60"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold">{item.name}</span>
                              <span className={`text-xs font-semibold ${itemMeta.colorClass}`}>
                                • {itemMeta.badge}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400 font-mono" dir="ltr">
                              {item.phone}
                            </p>
                            <p className="text-xs text-slate-400">
                              في الانتظار الآن: {waitingCount} زبائن
                            </p>
                          </div>
                          <span className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold">
                            دخول
                          </span>
                        </button>
                      );
                    })
                  ) : (
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 text-center text-xs text-slate-400">
                      {dbStatus === 'connecting'
                        ? 'جاري تحميل الصالونات من قاعدة البيانات...'
                        : 'لم يتم العثور على صالون مطابق.'}
                    </div>
                  )}
                </div>
              </section>
            ) : (
              <section className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <button
                    onClick={() => setCustScreen('search')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                    بحث آخر
                  </button>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => setCustTab('book')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                        custTab === 'book'
                          ? 'bg-slate-900 border border-slate-700 text-slate-100'
                          : 'text-slate-400'
                      }`}
                    >
                      الطابور
                    </button>
                    <button
                      onClick={() => setCustTab('my')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 ${
                        custTab === 'my'
                          ? 'bg-slate-900 border border-slate-700 text-slate-100'
                          : 'text-slate-400'
                      }`}
                    >
                      حجوزاتي
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-950 border border-slate-800">
                        {myAppointments.filter((a) => a.status !== 'cancelled').length}
                      </span>
                    </button>
                  </div>
                </div>

                {custTab === 'book' ? (
                  <div className="space-y-4">
                    <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h2 className="text-base font-bold">{salon.name}</h2>
                          <p className="text-xs text-slate-400 font-mono mt-0.5" dir="ltr">
                            {salon.phone}
                          </p>
                        </div>
                        <span
                          className={`px-3 py-1 rounded-full text-xs font-semibold bg-slate-950 border border-slate-800 ${statusMeta.colorClass}`}
                        >
                          {statusMeta.badge}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800">
                        <div className="bg-slate-950 rounded-2xl p-2.5 text-center">
                          <p className="text-xs text-slate-400">في الانتظار</p>
                          <p className="text-lg font-bold tabular-nums mt-0.5">
                            {waitingAppointments.length}
                          </p>
                        </div>
                        <div className="bg-slate-950 rounded-2xl p-2.5 text-center">
                          <p className="text-xs text-slate-400">الانتظار المتوقع</p>
                          <p className="text-lg font-bold tabular-nums text-amber-400 mt-0.5">
                            {waitingAppointments.length === 0 ? 'فوري' : `~${totalEstWait} د`}
                          </p>
                        </div>
                      </div>
                    </div>

                    {!isBookingOpen && (
                      <div
                        className={`bg-slate-900 border ${statusMeta.borderClass} rounded-2xl p-4 text-center`}
                      >
                        <p className={`text-sm font-bold ${statusMeta.colorClass}`}>
                          {statusMeta.notice}
                        </p>
                      </div>
                    )}

                    <div className="space-y-2">
                      <h3 className="text-sm font-bold px-1">1. اختر الخدمة</h3>
                      <div className="grid grid-cols-2 gap-2.5">
                        {services.map((s) => (
                          <button
                            key={s.id}
                            onClick={() => setSelectedServiceId(s.id)}
                            className={`text-right p-3.5 rounded-2xl border transition-all ${
                              s.id === selectedService?.id
                                ? 'bg-slate-900 border-amber-400'
                                : 'bg-slate-900 border-slate-800'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-bold">{s.name}</span>
                              <span className="text-xs font-bold text-amber-400 tabular-nums">
                                {s.price} د.ل
                              </span>
                            </div>
                            <p className="text-xs text-slate-400 mt-1">{s.duration} دقيقة</p>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h3 className="text-sm font-bold px-1">2. اختر الحلاق</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {barbers.map((b) => (
                          <button
                            key={b.id}
                            onClick={() => setSelectedBarberId(b.id)}
                            className={`text-right p-3.5 rounded-2xl border flex items-center justify-between gap-2 transition-all ${
                              b.id === selectedBarber?.id
                                ? 'bg-slate-900 border-amber-400'
                                : 'bg-slate-900 border-slate-800'
                            }`}
                          >
                            <div>
                              <p className="text-sm font-bold">{b.name}</p>
                              <p className="text-xs text-slate-400">{b.role}</p>
                            </div>
                            <span className="text-xs font-semibold text-amber-400">
                              ★ {b.rating}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Kids counter */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold">هل تصطحب أطفالاً للحلاقة؟</p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          قص شعر أطفال • {salon.kids_price} د.ل • {salon.kids_duration} دقيقة
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => setKidsCount((c) => Math.max(0, c - 1))}
                          className="w-8 h-8 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-5 text-center text-sm font-bold tabular-nums">
                          {kidsCount}
                        </span>
                        <button
                          onClick={() => setKidsCount((c) => Math.min(4, c + 1))}
                          className="w-8 h-8 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-3">
                      <h3 className="text-sm font-bold">3. بياناتك للانضمام للطابور</h3>
                      <div className="space-y-2.5">
                        <input
                          type="text"
                          value={custName}
                          onChange={(e) => setCustName(e.target.value)}
                          placeholder="الاسم الكامل"
                          className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
                        />
                        <input
                          type="tel"
                          value={custPhone}
                          onChange={(e) => setCustPhone(e.target.value)}
                          placeholder="رقم الهاتف (09X XXX XXXX)"
                          className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
                        />
                      </div>

                      <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs">
                        <span className="text-slate-400">الملخص</span>
                        <span className="font-semibold">
                          {selectedService?.name}
                          {kidsCount > 0 ? ` • ${kidsLabel(kidsCount)}` : ''} •{' '}
                          {selectedBarber?.name} (
                          {(selectedService?.price || 0) + kidsCount * salon.kids_price} د.ل)
                        </span>
                      </div>

                      <div className="p-3 rounded-2xl bg-amber-400/10 border border-amber-400/30 text-xs text-slate-300 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          يرجى الحضور إلى الصالون <strong>قبل 10 دقائق</strong> من دورك. مهلة
                          التأخير <strong>10 دقائق</strong> فقط.
                        </span>
                      </div>

                      <button
                        disabled={!isBookingOpen || isBusy}
                        onClick={() => void handleConfirmBooking()}
                        className="w-full py-3 rounded-2xl bg-amber-400 text-slate-950 text-sm font-bold disabled:opacity-40"
                      >
                        {isBusy ? 'جاري تأكيد الحجز...' : 'احجز دورك الآن'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {myAppointments.length === 0 ? (
                      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-1">
                        <p className="text-sm font-bold">لا توجد حجوزات بعد</p>
                        <p className="text-xs text-slate-400">
                          اختر خدمة وانضم إلى الطابور المباشر.
                        </p>
                      </div>
                    ) : (
                      myAppointments.map((a) => {
                        const aheadList = appointments.filter(
                          (x) => x.status === 'waiting' && x.ticket_number < a.ticket_number
                        );
                        const estMins = aheadList.reduce((s, x) => s + x.duration_minutes, 0);
                        return (
                          <TicketCard
                            key={a.id}
                            appointment={a}
                            salonName={salon.name}
                            aheadCount={aheadList.length}
                            estMinutes={estMins}
                            onCancel={(id) => void handleCancelAppointment(id)}
                          />
                        );
                      })
                    )}
                  </div>
                )}
              </section>
            )}
          </main>
        )}

        {/* ==================== BARBER VIEW ==================== */}
        {role === 'barber' && !barberLoggedIn && (
          <main className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
            <div>
              <h2 className="text-lg font-bold">تسجيل دخول الحلاق</h2>
              <p className="text-xs text-slate-400 mt-1">
                اختر نوع الحساب واسم صالونك ورقم هاتفك.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setLoginMode('solo')}
                className={`py-2.5 rounded-xl text-xs font-bold border ${
                  loginMode === 'solo'
                    ? 'bg-amber-400 text-slate-950 border-amber-400'
                    : 'bg-slate-950 border-slate-800'
                }`}
              >
                حلاق واحد
              </button>
              <button
                onClick={() => setLoginMode('salon')}
                className={`py-2.5 rounded-xl text-xs font-bold border ${
                  loginMode === 'salon'
                    ? 'bg-amber-400 text-slate-950 border-amber-400'
                    : 'bg-slate-950 border-slate-800'
                }`}
              >
                صالون (عدة حلاقين)
              </button>
            </div>

            <div className="space-y-2.5">
              <input
                type="text"
                value={loginSalonName}
                onChange={(e) => setLoginSalonName(e.target.value)}
                placeholder="اسم الصالون"
                className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
              />
              <input
                type="tel"
                value={loginSalonPhone}
                onChange={(e) => setLoginSalonPhone(e.target.value)}
                placeholder="رقم هاتف الصالون"
                className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
              />

              {loginMode === 'solo' ? (
                <input
                  type="text"
                  value={loginBarberName}
                  onChange={(e) => setLoginBarberName(e.target.value)}
                  placeholder="اسم الحلاق"
                  className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
                />
              ) : (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newBarberDraft}
                      onChange={(e) => setNewBarberDraft(e.target.value)}
                      placeholder="اسم الحلاق"
                      className="flex-1 px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                    />
                    <button
                      onClick={() => {
                        if (!newBarberDraft.trim()) return;
                        setLoginBarbersDraft((p) => [...p, newBarberDraft.trim()]);
                        setNewBarberDraft('');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold"
                    >
                      + إضافة
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {loginBarbersDraft.map((name, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                      >
                        <span className="font-semibold">{name}</span>
                        <button
                          onClick={() =>
                            setLoginBarbersDraft((p) => p.filter((_, idx) => idx !== i))
                          }
                          className="text-rose-400 font-bold"
                        >
                          حذف
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <button
                disabled={isBusy}
                onClick={() => void handleBarberLogin()}
                className="w-full py-3 rounded-2xl bg-amber-400 text-slate-950 text-sm font-bold disabled:opacity-50"
              >
                {isBusy ? 'جاري الدخول...' : 'دخول وفتح لوحة التحكم'}
              </button>
            </div>
          </main>
        )}

        {role === 'barber' && barberLoggedIn && (
          <main className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
              <div className="flex gap-1.5 tab-scroll overflow-x-auto">
                {[
                  { id: 'queue', label: 'الطابور' },
                  { id: 'services', label: 'الخدمات' },
                  { id: 'qr', label: 'رمز QR' },
                  { id: 'settings', label: 'الإعدادات' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setBarberTab(t.id as typeof barberTab)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                      barberTab === t.id
                        ? 'bg-slate-900 border border-slate-700 text-slate-100'
                        : 'text-slate-400'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                onClick={() => void handleSetSalonStatus(isBookingOpen ? 'paused' : 'open')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  isBookingOpen
                    ? 'border-rose-500/50 text-rose-400'
                    : 'border-emerald-500/50 text-emerald-400'
                }`}
              >
                {isBookingOpen ? 'إيقاف الحجز' : 'إعادة الفتح'}
              </button>
            </div>

            {barberTab === 'queue' && (
              <div className="space-y-4">
                {/* Quick Statuses */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold">حالة الصالون للزبائن</p>
                    <span className={`text-xs font-semibold ${statusMeta.colorClass}`}>
                      {statusMeta.badge}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'open', label: 'مفتوح الآن' },
                        { id: 'prayer', label: '🕌 في الصلاة' },
                        { id: 'meal', label: '🍽️ في الأكل' },
                        { id: 'left', label: '🌙 غادر حتى الغد' },
                        { id: 'off_today', label: '🚫 لا يوجد عمل اليوم' },
                      ] as { id: SalonStatus; label: string }[]
                    ).map((s) => (
                      <button
                        key={s.id}
                        onClick={() => void handleSetSalonStatus(s.id)}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                          salon.status === s.id
                            ? 'bg-amber-400 text-slate-950 border-amber-400'
                            : 'bg-slate-950 border-slate-800 text-slate-200'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* KPIs */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                    <p className="text-xs text-slate-400">اليوم</p>
                    <p className="text-xl font-bold mt-1 tabular-nums">
                      {appointments.filter((a) => a.status !== 'cancelled').length}
                    </p>
                  </div>
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                    <p className="text-xs text-slate-400">انتظار</p>
                    <p className="text-xl font-bold mt-1 tabular-nums text-amber-400">
                      {waitingAppointments.length}
                    </p>
                  </div>
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                    <p className="text-xs text-slate-400">مكتمل</p>
                    <p className="text-xl font-bold mt-1 tabular-nums text-emerald-400">
                      {doneAppointments.length}
                    </p>
                  </div>
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                    <p className="text-xs text-slate-400">الدخل (د.ل)</p>
                    <p className="text-xl font-bold mt-1 tabular-nums">{totalRevenue}</p>
                  </div>
                </div>

                {/* Filter + Walk-in */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-1.5 tab-scroll overflow-x-auto">
                    {[
                      { id: 'all', label: 'الكل' },
                      { id: 'waiting', label: 'انتظار' },
                      { id: 'in_progress', label: 'جاري' },
                      { id: 'done', label: 'مكتمل' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        onClick={() => setQueueFilter(f.id as typeof queueFilter)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                          queueFilter === f.id
                            ? 'bg-slate-900 border border-slate-700 text-slate-100'
                            : 'text-slate-400'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => setWalkinOpen((o) => !o)}
                    className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    زبون حضوري
                  </button>
                </div>

                {walkinOpen && (
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={walkinName}
                        onChange={(e) => setWalkinName(e.target.value)}
                        placeholder="اسم الزبون"
                        className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                      />
                      <select
                        value={walkinServiceId}
                        onChange={(e) => setWalkinServiceId(e.target.value)}
                        className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                      >
                        {services.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.price} د.ل)
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      disabled={isBusy}
                      onClick={() => void handleAddWalkin()}
                      className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
                    >
                      {isBusy ? 'جاري الإضافة...' : 'إضافة إلى الطابور'}
                    </button>
                  </div>
                )}

                <div className="space-y-2.5">
                  {filteredQueue.length === 0 ? (
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 text-center text-xs text-slate-400">
                      لا توجد حجوزات في هذه القائمة حالياً.
                    </div>
                  ) : (
                    filteredQueue.map((a) => (
                      <div
                        key={a.id}
                        className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold flex items-center gap-2 flex-wrap">
                              <span>
                                #{a.ticket_number} • {a.customer_name}
                              </span>
                              {a.kids_count > 0 && (
                                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-400/10 border border-amber-400/40 text-amber-300">
                                  {kidsLabel(a.kids_count)}
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-slate-400 mt-0.5">
                              {a.service_name} ({a.total_price} د.ل) • {a.customer_phone}
                            </p>
                          </div>
                          <span className="text-xs font-semibold text-amber-400">
                            {a.status === 'waiting'
                              ? 'انتظار'
                              : a.status === 'in_progress'
                              ? 'جاري الآن'
                              : a.status === 'done'
                              ? 'مكتمل'
                              : 'ملغي'}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {a.status === 'waiting' && (
                            <>
                              <button
                                onClick={() => void handleUpdateStatus(a.id, 'in_progress')}
                                className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold"
                              >
                                بدء الحلاقة
                              </button>
                              <button
                                onClick={() => void handleUpdateStatus(a.id, 'cancelled')}
                                className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-rose-400 text-xs font-semibold"
                              >
                                إلغاء
                              </button>
                            </>
                          )}
                          {a.status === 'in_progress' && (
                            <button
                              onClick={() => void handleUpdateStatus(a.id, 'done')}
                              className="px-3 py-1.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold"
                            >
                              إتمام الخدمة
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {barberTab === 'services' && (
              <div className="space-y-4">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <h3 className="text-sm font-bold">
                    {editingServiceId ? 'تعديل الخدمة' : 'إضافة خدمة جديدة'}
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={svcName}
                      onChange={(e) => setSvcName(e.target.value)}
                      placeholder="اسم الخدمة"
                      className="col-span-2 px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                    />
                    <input
                      type="number"
                      value={svcPrice}
                      onChange={(e) => setSvcPrice(e.target.value)}
                      placeholder="السعر (د.ل)"
                      className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                    />
                    <input
                      type="number"
                      value={svcDuration}
                      onChange={(e) => setSvcDuration(e.target.value)}
                      placeholder="المدة (دقيقة)"
                      className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                    />
                  </div>
                  <button
                    disabled={isBusy}
                    onClick={() => void handleSaveService()}
                    className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
                  >
                    {isBusy ? 'جاري الحفظ...' : 'حفظ الخدمة'}
                  </button>
                </div>
                <div className="space-y-2.5">
                  {services.map((s) => (
                    <div
                      key={s.id}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-bold">{s.name}</p>
                        <p className="text-xs text-slate-400">
                          {s.price} د.ل • {s.duration} دقيقة
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => {
                            setEditingServiceId(s.id);
                            setSvcName(s.name);
                            setSvcPrice(String(s.price));
                            setSvcDuration(String(s.duration));
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs font-semibold"
                        >
                          تعديل
                        </button>
                        <button
                          onClick={() => void handleDeleteService(s.id)}
                          className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs font-semibold text-rose-400"
                        >
                          حذف
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {barberTab === 'qr' && (
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 text-center space-y-4">
                <div>
                  <h3 className="text-base font-bold">{salon.name}</h3>
                  <p className="text-xs text-slate-400 mt-1">
                    اطبع الكود أو شارك رقم الهاتف لينضم الزبائن مباشرة إلى طابورك
                  </p>
                </div>
                <div className="mx-auto w-44 h-44 bg-white p-3 rounded-2xl">
                  <QrCodeSvg />
                </div>
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-xs text-slate-400">رقم البحث:</span>
                  <span className="text-sm font-bold font-mono" dir="ltr">
                    {salon.phone}
                  </span>
                </div>
              </div>
            )}

            {barberTab === 'settings' && (
              <div className="space-y-4">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <h3 className="text-sm font-bold">إعدادات الصالون</h3>
                  <input
                    type="text"
                    value={settingsName}
                    onChange={(e) => setSettingsName(e.target.value)}
                    placeholder="اسم الصالون"
                    className="w-full px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                  />
                  <input
                    type="tel"
                    value={settingsPhone}
                    onChange={(e) => setSettingsPhone(e.target.value)}
                    placeholder="رقم هاتف الصالون"
                    className="w-full px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                  />
                  <button
                    disabled={isBusy}
                    onClick={() => void handleSaveSettings()}
                    className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
                  >
                    {isBusy ? 'جاري الحفظ...' : 'حفظ التغييرات'}
                  </button>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-bold">تسجيل الخروج</p>
                    <p className="text-xs text-slate-400">العودة لشاشة دخول الحلاق</p>
                  </div>
                  <button
                    onClick={handleLogout}
                    className="px-3 py-1.5 rounded-xl border border-rose-500/50 text-rose-400 text-xs font-bold flex items-center gap-1"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    خروج
                  </button>
                </div>
              </div>
            )}
          </main>
        )}
      </div>
      <SpeedInsights />
      <Analytics />
    </div>
  );
}
