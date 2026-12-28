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
  Copy,
  Check,
  Camera,
  Trash2,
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
import { SALON_STATUS_META, kidsLabel, waitingCountLabel } from './types';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import {
  addBarberInDb,
  bookAppointmentInDb,
  clearNotificationsInDb,
  createServiceInDb,
  deactivateBarberInDb,
  deleteServiceInDb,
  fetchSalonDetails,
  fetchSalons,
  fetchWaitingCounts,
  findSalonByPhone,
  insertNotificationInDb,
  markNotificationsReadInDb,
  normalizeAppointment,
  normalizeNotification,
  normalizePhone,
  registerSalonInDb,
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

interface BarcodeDetectorInstance {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
}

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

function getLocalDayKey(input: string | Date): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function getAheadAppointments(
  target: Appointment,
  allAppointments: Appointment[],
  mode: SalonMode
): Appointment[] {
  return allAppointments.filter((x) => {
    if (x.status !== 'waiting' || x.ticket_number >= target.ticket_number) return false;
    if (mode === 'salon' && target.barber_id) {
      return x.barber_id === target.barber_id;
    }
    return true;
  });
}

function extractSalonIdentifier(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.searchParams.get('salon') ||
      parsed.searchParams.get('phone') ||
      parsed.searchParams.get('salon_id') ||
      trimmed
    ).trim();
  } catch {
    return trimmed;
  }
}

function getErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return 'خطأ غير معروف في قاعدة البيانات';
}

function getErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as { code: unknown }).code);
  }
  return '';
}

function formatDbErrorHint(err: unknown): string {
  const msg = getErrorMessage(err);
  const code = getErrorCode(err);
  const lower = msg.toLowerCase();

  if (msg.startsWith('DUPLICATE_PHONE:')) {
    return msg.slice('DUPLICATE_PHONE:'.length);
  }
  if (code === '23505' || lower.includes('duplicate key')) {
    return 'رقم الهاتف مسجّل مسبقاً لصالون آخر. يرجى استخدام رقم مختلف.';
  }
  if (code === '42501' || lower.includes('permission denied')) {
    return 'لا توجد صلاحية وصول للجداول (42501). يرجى إعادة تشغيل schema.sql المحدّث الذي يتضمن أوامر GRANT.';
  }
  if (
    lower.includes('relation') ||
    lower.includes('schema cache') ||
    lower.includes('does not exist')
  ) {
    return 'الجداول غير موجودة بعد في Supabase. يرجى تشغيل ملف schema.sql في SQL Editor.';
  }
  if (
    lower.includes('jwt') ||
    lower.includes('invalid api key') ||
    lower.includes('no api key') ||
    lower.includes('401')
  ) {
    return 'مفتاح Supabase غير صالح. يرجى التأكد من VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY.';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror')) {
    return 'تعذر الوصول إلى الخادم. يرجى التحقق من اتصال الإنترنت والمحاولة مجدداً.';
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
  const [barberSalonId, setBarberSalonId] = useState<string>('');
  const [customerSalonId, setCustomerSalonId] = useState<string>('');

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
  const [myIds, setMyIds] = useState<Set<string>>(() => loadStoredMyIds());
  const [todayKey, setTodayKey] = useState<string>(() => getLocalDayKey(new Date()));

  const myIdsRef = useRef<Set<string>>(myIds);
  useEffect(() => {
    myIdsRef.current = myIds;
  }, [myIds]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTodayKey(getLocalDayKey(new Date()));
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);
  const ownNotifIdsRef = useRef<Set<string>>(new Set());
  const activeSalonIdRef = useRef<string>(DEFAULT_SALON.id);
  const roleRef = useRef<'customer' | 'barber'>(role);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  // Customer UI state
  const [searchPhone, setSearchPhone] = useState('');
  const [qrOpen, setQrOpen] = useState(false);
  const [qrInput, setQrInput] = useState('');
  const [qrCameraActive, setQrCameraActive] = useState(false);
  const [qrCameraError, setQrCameraError] = useState<string | null>(null);
  const qrVideoRef = useRef<HTMLVideoElement | null>(null);
  const qrStreamRef = useRef<MediaStream | null>(null);

  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    isSupabaseConfigured ? '' : 's1'
  );
  const [selectedBarberId, setSelectedBarberId] = useState<string>(
    isSupabaseConfigured ? '' : 'b1'
  );
  const [kidsCount, setKidsCount] = useState(0);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');

  // Barber Auth & Forms
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [loginPhoneInput, setLoginPhoneInput] = useState('');
  const [loginMode, setLoginMode] = useState<SalonMode>('solo');
  const [loginSalonName, setLoginSalonName] = useState('');
  const [loginSalonPhone, setLoginSalonPhone] = useState('');
  const [loginBarberName, setLoginBarberName] = useState('');
  const [loginBarbersDraft, setLoginBarbersDraft] = useState<string[]>([]);
  const [newBarberDraft, setNewBarberDraft] = useState('');

  const [queueFilter, setQueueFilter] = useState<'all' | 'waiting' | 'in_progress' | 'done'>('all');
  const [walkinOpen, setWalkinOpen] = useState(false);
  const [walkinName, setWalkinName] = useState('');
  const [walkinServiceId, setWalkinServiceId] = useState(
    isSupabaseConfigured ? '' : 's1'
  );
  const [walkinBarberId, setWalkinBarberId] = useState(
    isSupabaseConfigured ? '' : 'b1'
  );

  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [svcName, setSvcName] = useState('');
  const [svcPrice, setSvcPrice] = useState('');
  const [svcDuration, setSvcDuration] = useState('');

  const [settingsName, setSettingsName] = useState(DEFAULT_SALON.name);
  const [settingsPhone, setSettingsPhone] = useState(DEFAULT_SALON.phone);
  const [settingsKidsPrice, setSettingsKidsPrice] = useState(String(DEFAULT_SALON.kids_price));
  const [settingsKidsDuration, setSettingsKidsDuration] = useState(
    String(DEFAULT_SALON.kids_duration)
  );
  const [settingsNewBarberName, setSettingsNewBarberName] = useState('');
  const [settingsNewBarberRole, setSettingsNewBarberRole] = useState('');
  const [copiedQrLink, setCopiedQrLink] = useState(false);

  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const stopQrCamera = useCallback(() => {
    if (qrStreamRef.current) {
      qrStreamRef.current.getTracks().forEach((track) => track.stop());
      qrStreamRef.current = null;
    }
    if (qrVideoRef.current) {
      qrVideoRef.current.srcObject = null;
    }
    setQrCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      if (qrStreamRef.current) {
        qrStreamRef.current.getTracks().forEach((track) => track.stop());
        qrStreamRef.current = null;
      }
    };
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
      setSettingsKidsPrice(String(details.salon.kids_price));
      setSettingsKidsDuration(String(details.salon.kids_duration));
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
      setWalkinBarberId((prev) =>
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

    let urlSalon: Salon | undefined;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const paramValue =
        params.get('salon') || params.get('phone') || params.get('salon_id');
      if (paramValue) {
        const clean = normalizePhone(paramValue);
        urlSalon = list.find(
          (s) => s.id === paramValue.trim() || normalizePhone(s.phone) === clean
        );
      }
    }

    const storedSalon =
      storedSalonId && list.find((s) => s.id === storedSalonId);
    if (storedSalon) {
      setBarberLoggedIn(true);
      setBarberSalonId(storedSalon.id);
    }

    const target = urlSalon || storedSalon || list[0];
    if (target) {
      await refreshActiveSalon(target.id);
      if (urlSalon) {
        setCustomerSalonId(urlSalon.id);
        setRole('customer');
        setCustScreen('salon');
        setCustTab('book');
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
    void (async () => {
      try {
        await loadInitialData();
        if (!cancelled) setDbStatus('connected');
      } catch (err) {
        if (!cancelled) {
          setDbStatus('error');
          setDbError(formatDbErrorHint(err));
        }
      }
    })();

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
          const isForThisRole = item.target_role === roleRef.current;
          const isMyCustomerNotif =
            item.target_role === 'barber' ||
            !item.appointment_id ||
            myIdsRef.current.has(item.appointment_id);
          if (isForThisRole && isMyCustomerNotif && !ownNotifIdsRef.current.has(item.id)) {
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

  const handleRoleSwitch = (nextRole: 'customer' | 'barber') => {
    setRole(nextRole);
    if (!isSupabaseConfigured || dbStatus !== 'connected') return;

    if (nextRole === 'barber' && barberLoggedIn && barberSalonId && salon.id !== barberSalonId) {
      void refreshActiveSalon(barberSalonId).catch((err) => {
        showToast(`تعذر تحميل صالونك: ${formatDbErrorHint(err)}`);
      });
    } else if (
      nextRole === 'customer' &&
      custScreen === 'salon' &&
      customerSalonId &&
      salon.id !== customerSalonId
    ) {
      void refreshActiveSalon(customerSalonId).catch((err) => {
        showToast(`تعذر تحميل بيانات الصالون: ${formatDbErrorHint(err)}`);
      });
    }
  };

  const handleSelectSalon = async (selected: Salon): Promise<boolean> => {
    setCustomerSalonId(selected.id);
    if (!isSupabaseConfigured || dbStatus !== 'connected') {
      setCustScreen('salon');
      setCustTab('book');
      return true;
    }
    setIsBusy(true);
    try {
      await refreshActiveSalon(selected.id);
      setCustScreen('salon');
      setCustTab('book');
      return true;
    } catch (err) {
      showToast(`تعذر تحميل بيانات الصالون: ${formatDbErrorHint(err)}`);
      return false;
    } finally {
      setIsBusy(false);
    }
  };

  const resolveQrValueAndOpen = async (rawValue: string) => {
    const token = extractSalonIdentifier(rawValue);
    if (!token) {
      showToast('يرجى إدخال رابط الصالون أو رقم هاتفه');
      return;
    }
    const cleanPhone = normalizePhone(token);
    const source = isSupabaseConfigured && dbStatus === 'connected' ? salonsList : [salon];
    let matched = source.find(
      (s) => s.id === token || normalizePhone(s.phone) === cleanPhone
    );
    if (!matched && isSupabaseConfigured && dbStatus === 'connected') {
      try {
        const fetched = await findSalonByPhone(cleanPhone);
        if (fetched) matched = fetched;
      } catch {
        // Handled below
      }
    }
    if (!matched) {
      showToast('لم يتم العثور على صالون مطابق لهذا الرمز أو الرقم');
      return;
    }
    stopQrCamera();
    setQrOpen(false);
    setQrInput('');
    const ok = await handleSelectSalon(matched);
    if (ok) {
      showToast(`تم فتح طابور ${matched.name}`);
    }
  };

  const handleStartQrCamera = async () => {
    setQrCameraError(null);
    const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor })
      .BarcodeDetector;
    if (!navigator.mediaDevices?.getUserMedia || !Detector) {
      setQrCameraError(
        'المتصفح لا يدعم المسح المباشر بالكاميرا. استخدم كاميرا الهاتف لمسح رمز QR أو الصق الرابط أدناه.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      qrStreamRef.current = stream;
      setQrCameraActive(true);
      const detector = new Detector({ formats: ['qr_code'] });

      window.setTimeout(() => {
        if (qrVideoRef.current) {
          qrVideoRef.current.srcObject = stream;
          void qrVideoRef.current.play().catch(() => {});
        }
        const scanLoop = async () => {
          if (!qrStreamRef.current || !qrVideoRef.current) return;
          try {
            const results = await detector.detect(qrVideoRef.current);
            const value = results[0]?.rawValue;
            if (value) {
              await resolveQrValueAndOpen(value);
              return;
            }
          } catch {
            // Keep scanning
          }
          if (qrStreamRef.current) {
            window.requestAnimationFrame(() => void scanLoop());
          }
        };
        void scanLoop();
      }, 100);
    } catch {
      stopQrCamera();
      setQrCameraError('لم يتم منح إذن الكاميرا. يمكنك لصق رابط الصالون أو إدخال رقمه أدناه.');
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
        if (target === roleRef.current) {
          triggerDeviceNotification(title, body);
        }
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
    if (target === roleRef.current) {
      triggerDeviceNotification(title, body);
    }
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

  const totalEstWait = useMemo(() => {
    if (waitingAppointments.length === 0) return 0;
    if (salon.mode === 'salon' && barbers.length > 1) {
      const relevant = selectedBarber
        ? waitingAppointments.filter(
            (a) => !a.barber_id || a.barber_id === selectedBarber.id
          )
        : waitingAppointments;
      return relevant.reduce((sum, a) => sum + a.duration_minutes, 0);
    }
    return waitingAppointments.reduce((sum, a) => sum + a.duration_minutes, 0);
  }, [waitingAppointments, salon.mode, barbers.length, selectedBarber]);

  const todayAppointments = useMemo(
    () => appointments.filter((a) => getLocalDayKey(a.created_at) === todayKey),
    [appointments, todayKey]
  );

  const doneTodayAppointments = useMemo(
    () => todayAppointments.filter((a) => a.status === 'done'),
    [todayAppointments]
  );

  const totalRevenueToday = useMemo(
    () => doneTodayAppointments.reduce((sum, a) => sum + a.total_price, 0),
    [doneTodayAppointments]
  );

  const myAppointments = useMemo(
    () => appointments.filter((a) => a.is_mine || myIds.has(a.id)),
    [appointments, myIds]
  );

  const visibleNotifications = useMemo(() => {
    const byRole = notifications.filter((n) => n.target_role === role);
    if (role === 'barber') return byRole;
    return byRole.filter(
      (n) => !n.appointment_id || myIds.has(n.appointment_id)
    );
  }, [notifications, role, myIds]);

  const filteredQueue = useMemo(() => {
    if (queueFilter === 'all') return appointments;
    return appointments.filter((a) => a.status === queueFilter);
  }, [appointments, queueFilter]);

  const statusMeta = SALON_STATUS_META[salon.status] || SALON_STATUS_META.open;
  const isBookingOpen = salon.status === 'open';

  const qrShareUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://schema-wine-iota.vercel.app';
    return `${origin}/?salon=${encodeURIComponent(salon.phone)}`;
  }, [salon.phone]);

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
        const nextMyIds = new Set(myIdsRef.current);
        nextMyIds.add(appointment.id);
        myIdsRef.current = nextMyIds;
        saveStoredMyIds(nextMyIds);
        setMyIds(nextMyIds);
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
    const nextMyIds = new Set(myIdsRef.current);
    nextMyIds.add(newAppt.id);
    myIdsRef.current = nextMyIds;
    saveStoredMyIds(nextMyIds);
    setMyIds(nextMyIds);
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
      }`,
      newAppt.id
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
    const nextInLine =
      nextStatus === 'in_progress'
        ? updated
            .filter((a) => {
              if (a.status !== 'waiting') return false;
              if (salon.mode === 'salon' && current.barber_id) {
                return a.barber_id === current.barber_id;
              }
              return true;
            })
            .sort((a, b) => a.ticket_number - b.ticket_number)[0]
        : undefined;
    setAppointments(updated);

    if (nextStatus === 'in_progress' && nextInLine) {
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
    showToast('تم تحديث الحالة');
  };

  const handleSetSalonStatus = async (st: SalonStatus) => {
    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      try {
        const updated = await updateSalonInDb(salon.id, { status: st });
        setSalon(updated);
        setSalonsList((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      } catch (err) {
        showToast(`تعذر تحديث حالة الصالون: ${formatDbErrorHint(err)}`);
        return;
      }
    } else {
      setSalon((prev) => ({ ...prev, status: st }));
    }
    showToast(st === 'open' ? 'تم إعادة فتح الحجز للزبائن' : SALON_STATUS_META[st].notice);
  };

  const handleBarberAuth = async () => {
    if (authMode === 'login') {
      const cleanPhone = normalizePhone(loginPhoneInput);
      if (!cleanPhone) {
        showToast('يرجى إدخال رقم هاتف الصالون');
        return;
      }

      if (isSupabaseConfigured && dbStatus === 'connected') {
        setIsBusy(true);
        try {
          const found = await findSalonByPhone(cleanPhone);
          if (!found) {
            showToast('لم يتم العثور على صالون بهذا الرقم. يمكنك تسجيل صالون جديد.');
            return;
          }
          await refreshActiveSalon(found.id);
          await refreshSalonsDirectory();
          setBarberSalonId(found.id);
          if (typeof window !== 'undefined') {
            window.localStorage.setItem(BARBER_SALON_STORAGE_KEY, found.id);
          }
          setBarberLoggedIn(true);
          setBarberTab('queue');
          showToast(`مرحباً بك في ${found.name}`);
        } catch (err) {
          showToast(`تعذر تسجيل الدخول: ${formatDbErrorHint(err)}`);
        } finally {
          setIsBusy(false);
        }
        return;
      }

      if (normalizePhone(salon.phone) !== cleanPhone) {
        showToast(`في وضع المعاينة استخدم الرقم ${salon.phone} أو سجّل صالوناً جديداً`);
        return;
      }
      setBarberSalonId(salon.id);
      setBarberLoggedIn(true);
      setBarberTab('queue');
      showToast(`مرحباً بك في ${salon.name}`);
      return;
    }

    // Register new salon
    const cleanName = loginSalonName.trim();
    const cleanPhone = normalizePhone(loginSalonPhone);
    if (!cleanName) {
      showToast('يرجى كتابة اسم الصالون');
      return;
    }
    if (!cleanPhone) {
      showToast('يرجى إدخال رقم هاتف الصالون');
      return;
    }

    const barberNames =
      loginMode === 'solo'
        ? [loginBarberName.trim() || 'الحلاق']
        : loginBarbersDraft.map((n) => n.trim()).filter(Boolean);

    if (loginMode === 'salon' && barberNames.length === 0) {
      showToast('أضف اسم حلاق واحد على الأقل');
      return;
    }

    if (isSupabaseConfigured && dbStatus === 'connected') {
      setIsBusy(true);
      try {
        const createdSalon = await registerSalonInDb({
          name: cleanName,
          phone: cleanPhone,
          mode: loginMode,
          barberNames,
        });
        await refreshActiveSalon(createdSalon.id);
        await refreshSalonsDirectory();
        setBarberSalonId(createdSalon.id);
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(BARBER_SALON_STORAGE_KEY, createdSalon.id);
        }
        setBarberLoggedIn(true);
        setBarberTab('queue');
        setLoginSalonName('');
        setLoginSalonPhone('');
        setLoginBarberName('');
        setLoginBarbersDraft([]);
        showToast(`تم تسجيل ${createdSalon.name} بنجاح`);
      } catch (err) {
        showToast(`تعذر تسجيل الصالون: ${formatDbErrorHint(err)}`);
      } finally {
        setIsBusy(false);
      }
      return;
    }

    const newBarbers: Barber[] = barberNames.map((name, i) => ({
      id: `b${i + 1}`,
      salon_id: salon.id,
      name,
      role: loginMode === 'solo' ? 'حلاق' : 'حلاق في الصالون',
      rating: 4.9,
    }));

    setSalon((prev) => ({
      ...prev,
      name: cleanName,
      phone: cleanPhone,
      mode: loginMode,
    }));
    setSettingsName(cleanName);
    setSettingsPhone(cleanPhone);
    setBarbers(newBarbers);
    setSelectedBarberId(newBarbers[0].id);
    setWalkinBarberId(newBarbers[0].id);
    setBarberSalonId(salon.id);
    setBarberLoggedIn(true);
    setBarberTab('queue');
    showToast(`مرحباً بك في ${cleanName}`);
  };

  const handleSaveService = async () => {
    const price = parseFloat(svcPrice);
    const duration = parseInt(svcDuration, 10);
    if (!svcName.trim() || Number.isNaN(price) || price <= 0) {
      showToast('أدخل اسم الخدمة وسعراً صحيحاً');
      return;
    }
    const safeDuration = Number.isNaN(duration) || duration <= 0 ? 20 : duration;

    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      setIsBusy(true);
      try {
        if (editingServiceId) {
          const updated = await updateServiceInDb(
            editingServiceId,
            svcName.trim(),
            price,
            safeDuration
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
            safeDuration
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
          s.id === editingServiceId
            ? { ...s, name: svcName.trim(), price, duration: safeDuration }
            : s
        )
      );
      showToast('تم تعديل الخدمة');
    } else {
      setServices((prev) => [
        ...prev,
        {
          id: `s-${Date.now()}`,
          salon_id: salon.id,
          name: svcName.trim(),
          price,
          duration: safeDuration,
        },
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
    if (editingServiceId === id) {
      setEditingServiceId(null);
      setSvcName('');
      setSvcPrice('');
      setSvcDuration('');
    }
    showToast('تم حذف الخدمة');
  };

  const handleAddWalkin = async () => {
    const name = walkinName.trim();
    if (!name) {
      showToast('أدخل اسم الزبون');
      return;
    }
    const svc = services.find((s) => s.id === walkinServiceId) || services[0];
    const assignedBarber =
      barbers.find((b) => b.id === walkinBarberId) || barbers[0];
    if (!svc || !assignedBarber) {
      showToast('أضف خدمة وحلاقاً أولاً');
      return;
    }

    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      setIsBusy(true);
      try {
        const { appointment, nextTicket } = await bookAppointmentInDb({
          salonId: salon.id,
          barberId: assignedBarber.id,
          serviceId: svc.id,
          serviceName: svc.name,
          barberName: assignedBarber.name,
          customerName: name,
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
        barber_id: assignedBarber.id,
        service_id: svc.id,
        service_name: svc.name,
        barber_name: assignedBarber.name,
        ticket_number: ticket,
        customer_name: name,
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
    showToast(`تمت إضافة ${name} برقم #${ticket}`);
  };

  const handleSaveSettings = async () => {
    const nextName = settingsName.trim() || salon.name;
    const nextPhone = normalizePhone(settingsPhone) || salon.phone;
    const parsedKidsPrice = parseFloat(settingsKidsPrice);
    const parsedKidsDuration = parseInt(settingsKidsDuration, 10);
    const nextKidsPrice =
      Number.isNaN(parsedKidsPrice) || parsedKidsPrice < 0 ? salon.kids_price : parsedKidsPrice;
    const nextKidsDuration =
      Number.isNaN(parsedKidsDuration) || parsedKidsDuration <= 0
        ? salon.kids_duration
        : parsedKidsDuration;

    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      setIsBusy(true);
      try {
        const updated = await updateSalonInDb(salon.id, {
          name: nextName,
          phone: nextPhone,
          kids_price: nextKidsPrice,
          kids_duration: nextKidsDuration,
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

    setSalon((prev) => ({
      ...prev,
      name: nextName,
      phone: nextPhone,
      kids_price: nextKidsPrice,
      kids_duration: nextKidsDuration,
    }));
    showToast('تم حفظ الإعدادات');
  };

  const handleAddBarber = async () => {
    const name = settingsNewBarberName.trim();
    const barberRole = settingsNewBarberRole.trim() || 'حلاق في الصالون';
    if (!name) {
      showToast('أدخل اسم الحلاق');
      return;
    }

    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      setIsBusy(true);
      try {
        const created = await addBarberInDb(salon.id, name, barberRole);
        setBarbers((prev) => [...prev, created]);
        if (salon.mode !== 'salon') {
          const updated = await updateSalonInDb(salon.id, { mode: 'salon' });
          setSalon(updated);
        }
        setSettingsNewBarberName('');
        setSettingsNewBarberRole('');
        showToast(`تمت إضافة الحلاق ${created.name}`);
      } catch (err) {
        showToast(`تعذر إضافة الحلاق: ${formatDbErrorHint(err)}`);
      } finally {
        setIsBusy(false);
      }
      return;
    }

    const newBarber: Barber = {
      id: `b-${Date.now()}`,
      salon_id: salon.id,
      name,
      role: barberRole,
      rating: 4.9,
    };
    setBarbers((prev) => [...prev, newBarber]);
    setSalon((prev) => ({ ...prev, mode: 'salon' }));
    setSettingsNewBarberName('');
    setSettingsNewBarberRole('');
    showToast(`تمت إضافة الحلاق ${name}`);
  };

  const handleRemoveBarber = async (id: string) => {
    if (barbers.length <= 1) {
      showToast('يجب الإبقاء على حلاق واحد على الأقل');
      return;
    }
    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      try {
        await deactivateBarberInDb(id);
      } catch (err) {
        showToast(`تعذر حذف الحلاق: ${formatDbErrorHint(err)}`);
        return;
      }
    }
    setBarbers((prev) => {
      const next = prev.filter((b) => b.id !== id);
      if (selectedBarberId === id) setSelectedBarberId(next[0]?.id ?? '');
      if (walkinBarberId === id) setWalkinBarberId(next[0]?.id ?? '');
      return next;
    });
    showToast('تم إزالة الحلاق');
  };

  const handleMarkNotificationsRead = () => {
    const unreadIds = visibleNotifications.filter((n) => !n.is_read).map((n) => n.id);
    if (unreadIds.length === 0) return;
    const idSet = new Set(unreadIds);
    setNotifications((prev) =>
      prev.map((n) => (idSet.has(n.id) ? { ...n, is_read: true } : n))
    );
    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      void markNotificationsReadInDb(
        salon.id,
        role,
        role === 'customer' ? unreadIds : undefined
      ).catch(() => {});
    }
  };

  const handleClearNotifications = () => {
    const targetIds = visibleNotifications.map((n) => n.id);
    if (targetIds.length === 0) return;
    const idSet = new Set(targetIds);
    setNotifications((prev) => prev.filter((n) => !idSet.has(n.id)));
    if (isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON.id) {
      void clearNotificationsInDb(
        salon.id,
        role,
        role === 'customer' ? targetIds : undefined
      ).catch(() => {});
    }
  };

  const handleCopyQrLink = async () => {
    try {
      await navigator.clipboard.writeText(qrShareUrl);
      setCopiedQrLink(true);
      showToast('تم نسخ رابط الصالون');
      window.setTimeout(() => setCopiedQrLink(false), 2000);
    } catch {
      showToast('تعذر النسخ التلقائي. انسخ الرابط يدوياً.');
    }
  };

  const handleLogout = () => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(BARBER_SALON_STORAGE_KEY);
    }
    setBarberLoggedIn(false);
    setBarberSalonId('');
    setBarberTab('queue');
    setLoginPhoneInput('');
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
    preview: {
      shortText: 'معاينة محلية',
      fullText: 'وضع المعاينة المحلية (جاهز للربط)',
      color: 'text-slate-400',
    },
    connecting: {
      shortText: 'جاري الاتصال...',
      fullText: 'جاري الاتصال بقاعدة البيانات...',
      color: 'text-amber-400',
    },
    connected: {
      shortText: 'متصل الآن',
      fullText: 'متصل بقاعدة البيانات الفورية',
      color: 'text-emerald-400',
    },
    error: {
      shortText: 'خطأ اتصال',
      fullText: 'تعذر الاتصال بقاعدة البيانات',
      color: 'text-rose-400',
    },
  }[dbStatus];

  const showAppBrand =
    (role === 'customer' && custScreen === 'search') ||
    (role === 'barber' && !barberLoggedIn);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-10">
      <div className="max-w-lg mx-auto px-3.5 sm:px-4 py-4 sm:py-5 space-y-5">
        {/* Header */}
        <header className="flex items-center justify-between gap-2 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-lg shadow-amber-400/20">
              <Scissors className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold tracking-tight truncate">
                {showAppBrand ? 'حلاقي' : salon.name}
              </h1>
              <p
                title={dbStatusMeta.fullText}
                className={`text-[11px] sm:text-xs truncate flex items-center gap-1 ${dbStatusMeta.color}`}
              >
                <Database className="w-3 h-3 shrink-0" />
                <span className="sm:hidden">{dbStatusMeta.shortText}</span>
                <span className="hidden sm:inline">{dbStatusMeta.fullText}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <NotificationBell
              role={role}
              notifications={visibleNotifications}
              onMarkRead={handleMarkNotificationsRead}
              onClear={handleClearNotifications}
              onNotifyEnabled={(ok) =>
                showToast(ok ? 'تم تفعيل إشعارات الهاتف الفورية' : 'لم يتم منح إذن الإشعارات')
              }
            />
            <div className="inline-flex p-0.5 sm:p-1 rounded-xl bg-slate-900 border border-slate-800">
              <button
                type="button"
                onClick={() => handleRoleSwitch('customer')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  role === 'customer' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'
                }`}
              >
                الزبون
              </button>
              <button
                type="button"
                onClick={() => handleRoleSwitch('barber')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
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
              type="button"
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
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
            <div className="w-full max-w-xs bg-slate-900 border border-slate-700 rounded-3xl p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">الدخول برمز QR أو الرابط</h3>
                <button
                  type="button"
                  onClick={() => {
                    stopQrCamera();
                    setQrOpen(false);
                  }}
                  className="text-xs text-slate-400 hover:text-slate-100"
                >
                  إغلاق
                </button>
              </div>

              {qrCameraActive ? (
                <div className="relative overflow-hidden mx-auto w-full aspect-square rounded-2xl border-2 border-amber-400 bg-slate-950">
                  <video
                    ref={qrVideoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStartQrCamera()}
                  className="w-full py-6 rounded-2xl border-2 border-dashed border-amber-400/60 bg-slate-950 flex flex-col items-center justify-center gap-2 text-amber-300 hover:border-amber-400 transition-colors"
                >
                  <Camera className="w-8 h-8" />
                  <span className="text-xs font-bold">فتح الكاميرا لمسح رمز QR</span>
                </button>
              )}

              {qrCameraError && (
                <p className="text-[11px] text-amber-300 leading-relaxed text-center">
                  {qrCameraError}
                </p>
              )}

              <div className="space-y-2 pt-1 border-t border-slate-800">
                <input
                  type="text"
                  dir="ltr"
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                  placeholder="رابط الصالون أو رقم الهاتف"
                  className="w-full px-3 py-2 rounded-xl text-xs bg-slate-950 border border-slate-800 text-right focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void resolveQrValueAndOpen(qrInput)}
                  className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
                >
                  فتح الصالون
                </button>
              </div>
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
                      أدخل رقم هاتف الصالون أو اسمه أو امسح رمز QR للدخول مباشرة إلى طابوره.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={searchPhone}
                        onChange={(e) => setSearchPhone(e.target.value)}
                        placeholder="مثال: 0912345678"
                        className="w-full pr-9 pl-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setQrCameraError(null);
                        setQrOpen(true);
                      }}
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
                          type="button"
                          key={item.id}
                          disabled={isBusy}
                          onClick={() => void handleSelectSalon(item)}
                          className="w-full text-right bg-slate-900 border border-slate-800 hover:border-amber-400/60 rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors disabled:opacity-60"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold">{item.name}</span>
                              <span className={`text-xs font-semibold ${itemMeta.colorClass}`}>
                                • {itemMeta.badge}
                              </span>
                            </div>
                            <p className="text-xs text-slate-400 font-mono text-right" dir="ltr">
                              {item.phone}
                            </p>
                            <p className="text-xs text-slate-400">
                              في الانتظار الآن: {waitingCountLabel(waitingCount)}
                            </p>
                          </div>
                          <span className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold shrink-0">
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
                    type="button"
                    onClick={() => setCustScreen('search')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                    بحث آخر
                  </button>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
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
                      type="button"
                      onClick={() => setCustTab('my')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 ${
                        custTab === 'my'
                          ? 'bg-slate-900 border border-slate-700 text-slate-100'
                          : 'text-slate-400'
                      }`}
                    >
                      حجوزاتي
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-950 border border-slate-800 tabular-nums">
                        {myAppointments.filter((a) => a.status !== 'cancelled').length}
                      </span>
                    </button>
                  </div>
                </div>

                {custTab === 'book' ? (
                  <div className="space-y-4">
                    <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h2 className="text-base font-bold truncate">{salon.name}</h2>
                          <p className="text-xs text-slate-400 font-mono mt-0.5 text-right" dir="ltr">
                            {salon.phone}
                          </p>
                        </div>
                        <span
                          className={`px-3 py-1 rounded-full text-xs font-semibold bg-slate-950 border border-slate-800 shrink-0 ${statusMeta.colorClass}`}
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
                            {totalEstWait === 0 ? 'فوري' : `~${totalEstWait} د`}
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
                      {services.length === 0 ? (
                        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center text-xs text-slate-400">
                          لا توجد خدمات مضافة لهذا الصالون حالياً.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {services.map((s) => (
                            <button
                              type="button"
                              key={s.id}
                              onClick={() => setSelectedServiceId(s.id)}
                              className={`text-right p-3.5 rounded-2xl border transition-all ${
                                s.id === selectedService?.id
                                  ? 'bg-slate-900 border-amber-400'
                                  : 'bg-slate-900 border-slate-800'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-sm font-bold leading-snug">{s.name}</span>
                                <span className="text-xs font-bold text-amber-400 tabular-nums whitespace-nowrap shrink-0">
                                  {s.price} د.ل
                                </span>
                              </div>
                              <p className="text-xs text-slate-400 mt-1 whitespace-nowrap">
                                {s.duration} دقيقة
                              </p>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <h3 className="text-sm font-bold px-1">2. اختر الحلاق</h3>
                      {barbers.length === 0 ? (
                        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center text-xs text-slate-400">
                          لا يوجد حلاقون متاحون حالياً.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {barbers.map((b) => (
                            <button
                              type="button"
                              key={b.id}
                              onClick={() => setSelectedBarberId(b.id)}
                              className={`text-right p-3.5 rounded-2xl border flex items-center justify-between gap-2 transition-all ${
                                b.id === selectedBarber?.id
                                  ? 'bg-slate-900 border-amber-400'
                                  : 'bg-slate-900 border-slate-800'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-bold truncate">{b.name}</p>
                                <p className="text-xs text-slate-400 truncate">{b.role}</p>
                              </div>
                              <span className="text-xs font-semibold text-amber-400 whitespace-nowrap shrink-0">
                                ★ {b.rating}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Kids counter */}
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold">هل تصطحب أطفالاً للحلاقة؟</p>
                        <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                          قص شعر أطفال •{' '}
                          <span className="whitespace-nowrap">{salon.kids_price} د.ل</span> •{' '}
                          <span className="whitespace-nowrap">{salon.kids_duration} دقيقة</span>
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          aria-label="تقليل عدد الأطفال"
                          onClick={() => setKidsCount((c) => Math.max(0, c - 1))}
                          className="w-8 h-8 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-5 text-center text-sm font-bold tabular-nums">
                          {kidsCount}
                        </span>
                        <button
                          type="button"
                          aria-label="زيادة عدد الأطفال"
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
                          dir="ltr"
                          value={custPhone}
                          onChange={(e) => setCustPhone(e.target.value)}
                          placeholder="رقم الهاتف (09X XXX XXXX)"
                          className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 text-right focus:outline-none focus:border-amber-400"
                        />
                      </div>

                      <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-400 shrink-0">الملخص</span>
                        <span className="font-semibold text-left">
                          {selectedService?.name ?? '—'}
                          {kidsCount > 0 ? ` • ${kidsLabel(kidsCount)}` : ''} •{' '}
                          {selectedBarber?.name ?? '—'} (
                          <span className="whitespace-nowrap">
                            {(selectedService?.price || 0) + kidsCount * salon.kids_price} د.ل
                          </span>
                          )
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
                        type="button"
                        disabled={!isBookingOpen || isBusy || !selectedService || !selectedBarber}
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
                        const aheadList = getAheadAppointments(a, appointments, salon.mode);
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
              <h2 className="text-lg font-bold">لوحة تحكم الحلاق</h2>
              <p className="text-xs text-slate-400 mt-1">
                سجّل دخولك برقم صالونك أو أنشئ صالوناً جديداً.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className={`py-2.5 rounded-xl text-xs font-bold border ${
                  authMode === 'login'
                    ? 'bg-amber-400 text-slate-950 border-amber-400'
                    : 'bg-slate-950 border-slate-800 text-slate-300'
                }`}
              >
                دخول لصالون مسجّل
              </button>
              <button
                type="button"
                onClick={() => setAuthMode('register')}
                className={`py-2.5 rounded-xl text-xs font-bold border ${
                  authMode === 'register'
                    ? 'bg-amber-400 text-slate-950 border-amber-400'
                    : 'bg-slate-950 border-slate-800 text-slate-300'
                }`}
              >
                تسجيل صالون جديد
              </button>
            </div>

            {authMode === 'login' ? (
              <div className="space-y-3">
                <input
                  type="tel"
                  dir="ltr"
                  value={loginPhoneInput}
                  onChange={(e) => setLoginPhoneInput(e.target.value)}
                  placeholder="رقم هاتف الصالون (مثال: 0912345678)"
                  className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 text-right focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleBarberAuth()}
                  className="w-full py-3 rounded-2xl bg-amber-400 text-slate-950 text-sm font-bold disabled:opacity-50"
                >
                  {isBusy ? 'جاري الدخول...' : 'دخول وفتح لوحة التحكم'}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setLoginMode('solo')}
                    className={`py-2 rounded-xl text-xs font-bold border ${
                      loginMode === 'solo'
                        ? 'bg-slate-800 text-amber-300 border-amber-400/60'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    حلاق واحد
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoginMode('salon')}
                    className={`py-2 rounded-xl text-xs font-bold border ${
                      loginMode === 'salon'
                        ? 'bg-slate-800 text-amber-300 border-amber-400/60'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    صالون (عدة حلاقين)
                  </button>
                </div>

                <input
                  type="text"
                  value={loginSalonName}
                  onChange={(e) => setLoginSalonName(e.target.value)}
                  placeholder="اسم الصالون"
                  className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
                />
                <input
                  type="tel"
                  dir="ltr"
                  value={loginSalonPhone}
                  onChange={(e) => setLoginSalonPhone(e.target.value)}
                  placeholder="رقم هاتف الصالون (مثال: 092XXXXXXX)"
                  className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 text-right focus:outline-none focus:border-amber-400"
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
                        placeholder="أضف اسم حلاق"
                        className="flex-1 px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newBarberDraft.trim()) return;
                          setLoginBarbersDraft((p) => [...p, newBarberDraft.trim()]);
                          setNewBarberDraft('');
                        }}
                        className="px-3.5 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold shrink-0"
                      >
                        + إضافة
                      </button>
                    </div>
                    {loginBarbersDraft.length > 0 && (
                      <div className="space-y-1.5">
                        {loginBarbersDraft.map((name, i) => (
                          <div
                            key={`${name}-${i}`}
                            className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                          >
                            <span className="font-semibold">{name}</span>
                            <button
                              type="button"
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
                    )}
                  </div>
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleBarberAuth()}
                  className="w-full py-3 rounded-2xl bg-amber-400 text-slate-950 text-sm font-bold disabled:opacity-50"
                >
                  {isBusy ? 'جاري التسجيل...' : 'إنشاء الصالون وفتح لوحة التحكم'}
                </button>
              </div>
            )}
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
                    type="button"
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
                type="button"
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
                        type="button"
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
                      {todayAppointments.filter((a) => a.status !== 'cancelled').length}
                    </p>
                  </div>
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                    <p className="text-xs text-slate-400">انتظار</p>
                    <p className="text-xl font-bold mt-1 tabular-nums text-amber-400">
                      {waitingAppointments.length}
                    </p>
                  </div>
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                    <p className="text-xs text-slate-400">مكتمل اليوم</p>
                    <p className="text-xl font-bold mt-1 tabular-nums text-emerald-400">
                      {doneTodayAppointments.length}
                    </p>
                  </div>
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
                    <p className="text-xs text-slate-400">دخل اليوم (د.ل)</p>
                    <p className="text-xl font-bold mt-1 tabular-nums">{totalRevenueToday}</p>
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
                        type="button"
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
                    type="button"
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
                      {barbers.length > 1 && (
                        <select
                          value={walkinBarberId}
                          onChange={(e) => setWalkinBarberId(e.target.value)}
                          className="sm:col-span-2 px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                        >
                          {barbers.map((b) => (
                            <option key={b.id} value={b.id}>
                              الحلاق: {b.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <button
                      type="button"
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
                          <div className="min-w-0">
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
                            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                              {a.service_name} ({a.total_price} د.ل)
                              {barbers.length > 1 ? ` • ${a.barber_name}` : ''} •{' '}
                              {a.customer_phone !== 'حضوري' && a.customer_phone !== '—' ? (
                                <span dir="ltr" className="inline-block font-mono whitespace-nowrap">
                                  {a.customer_phone}
                                </span>
                              ) : (
                                a.customer_phone
                              )}
                            </p>
                          </div>
                          <span className="text-xs font-semibold text-amber-400 shrink-0">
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
                                type="button"
                                onClick={() => void handleUpdateStatus(a.id, 'in_progress')}
                                className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold"
                              >
                                بدء الحلاقة
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleUpdateStatus(a.id, 'cancelled')}
                                className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-rose-400 text-xs font-semibold"
                              >
                                إلغاء
                              </button>
                            </>
                          )}
                          {a.status === 'in_progress' && (
                            <button
                              type="button"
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
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold">
                      {editingServiceId ? 'تعديل الخدمة' : 'إضافة خدمة جديدة'}
                    </h3>
                    {editingServiceId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingServiceId(null);
                          setSvcName('');
                          setSvcPrice('');
                          setSvcDuration('');
                        }}
                        className="text-xs text-slate-400 hover:text-slate-100"
                      >
                        إلغاء التعديل
                      </button>
                    )}
                  </div>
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
                      min="0.5"
                      step="0.5"
                      value={svcPrice}
                      onChange={(e) => setSvcPrice(e.target.value)}
                      placeholder="السعر (د.ل)"
                      className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                    />
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={svcDuration}
                      onChange={(e) => setSvcDuration(e.target.value)}
                      placeholder="المدة (دقيقة)"
                      className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSaveService()}
                    className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
                  >
                    {isBusy ? 'جاري الحفظ...' : editingServiceId ? 'حفظ التعديل' : 'حفظ الخدمة'}
                  </button>
                </div>
                <div className="space-y-2.5">
                  {services.map((s) => (
                    <div
                      key={s.id}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold">{s.name}</p>
                        <p className="text-xs text-slate-400 whitespace-nowrap">
                          {s.price} د.ل • {s.duration} دقيقة
                        </p>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <button
                          type="button"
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
                          type="button"
                          disabled={services.length <= 1}
                          onClick={() => void handleDeleteService(s.id)}
                          className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs font-semibold text-rose-400 disabled:opacity-40"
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
                    اطبع الكود أو شارك الرابط المباشر لينضم الزبائن فوراً إلى طابورك
                  </p>
                </div>
                <div className="mx-auto w-48 h-48 bg-white p-3 rounded-2xl flex items-center justify-center shadow-lg">
                  <QrCodeSvg value={qrShareUrl} size={172} />
                </div>
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-xs text-slate-400">رقم البحث:</span>
                  <span className="text-sm font-bold font-mono" dir="ltr">
                    {salon.phone}
                  </span>
                </div>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyQrLink()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold"
                  >
                    {copiedQrLink ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        تم النسخ
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        نسخ رابط الصالون
                      </>
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 break-all font-mono" dir="ltr">
                  {qrShareUrl}
                </p>
              </div>
            )}

            {barberTab === 'settings' && (
              <div className="space-y-4">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <h3 className="text-sm font-bold">إعدادات الصالون</h3>
                  <div className="space-y-2.5">
                    <label className="block space-y-1">
                      <span className="text-xs text-slate-400">اسم الصالون</span>
                      <input
                        type="text"
                        value={settingsName}
                        onChange={(e) => setSettingsName(e.target.value)}
                        placeholder="اسم الصالون"
                        className="w-full px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs text-slate-400">رقم هاتف الصالون</span>
                      <input
                        type="tel"
                        dir="ltr"
                        value={settingsPhone}
                        onChange={(e) => setSettingsPhone(e.target.value)}
                        placeholder="رقم هاتف الصالون"
                        className="w-full px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800 text-right"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="block space-y-1">
                        <span className="text-xs text-slate-400">سعر قص الأطفال (د.ل)</span>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={settingsKidsPrice}
                          onChange={(e) => setSettingsKidsPrice(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs text-slate-400">مدة قص الأطفال (دقيقة)</span>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={settingsKidsDuration}
                          onChange={(e) => setSettingsKidsDuration(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                        />
                      </label>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSaveSettings()}
                    className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
                  >
                    {isBusy ? 'جاري الحفظ...' : 'حفظ التغييرات'}
                  </button>
                </div>

                {/* Barbers team management */}
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
                  <h3 className="text-sm font-bold">إدارة الحلاقين</h3>
                  <div className="space-y-2">
                    {barbers.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate">{b.name}</p>
                          <p className="text-[11px] text-slate-400 truncate">{b.role}</p>
                        </div>
                        <button
                          type="button"
                          disabled={barbers.length <= 1}
                          onClick={() => void handleRemoveBarber(b.id)}
                          aria-label={`إزالة ${b.name}`}
                          className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 disabled:opacity-30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-800">
                    <input
                      type="text"
                      value={settingsNewBarberName}
                      onChange={(e) => setSettingsNewBarberName(e.target.value)}
                      placeholder="اسم الحلاق الجديد"
                      className="px-3 py-2 rounded-xl text-xs bg-slate-950 border border-slate-800"
                    />
                    <input
                      type="text"
                      value={settingsNewBarberRole}
                      onChange={(e) => setSettingsNewBarberRole(e.target.value)}
                      placeholder="التخصص (اختياري)"
                      className="px-3 py-2 rounded-xl text-xs bg-slate-950 border border-slate-800"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleAddBarber()}
                    className="w-full py-2 rounded-xl bg-slate-950 border border-amber-400/50 text-amber-300 text-xs font-bold hover:bg-amber-400/10 disabled:opacity-50"
                  >
                    + إضافة حلاق للصالون
                  </button>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-bold">تسجيل الخروج</p>
                    <p className="text-xs text-slate-400">العودة لشاشة دخول الحلاق</p>
                  </div>
                  <button
                    type="button"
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
