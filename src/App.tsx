import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Scissors, AlertCircle, Database, RefreshCw } from 'lucide-react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { Analytics } from '@vercel/analytics/react';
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
} from './types';
import { SALON_STATUS_META, getTripoliToday, kidsLabel } from './types';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import type { SchemaVersion } from './lib/db';
import {
  barberAddWalkin,
  barberCallAppointment,
  barberClearNotifs,
  barberDeleteService,
  barberGetReports,
  barberLoginOrRegister,
  barberLogout,
  barberMarkNotifsRead,
  barberPostponeAppointment,
  barberResetCounter,
  barberToggleBarber,
  barberUpdateSalon,
  barberUpdateStatus,
  barberUpsertBarber,
  barberUpsertService,
  bookAppointment,
  cancelMyAppointment,
  fetchBarberDashboard,
  fetchDirectory,
  fetchMyTickets,
  fetchSalonPublicSnapshot,
  findSalonBySlugOrPhone,
  formatDbErrorHint,
  lookupTicket,
  savePushSubscription,
  submitAppointmentReview,
} from './lib/db';
import {
  DEFAULT_BARBERS,
  DEFAULT_NOTIFS,
  DEFAULT_REVIEWS,
  DEFAULT_SALON,
  DEFAULT_SALON_ID,
  DEFAULT_SERVICES,
  createDefaultAppointments,
} from './lib/demoData';
import {
  CUSTOMER_NOTIF_KEYS,
  loadBarberSession,
  loadLegacyMyIds,
  loadStringSet,
  loadTicketTokens,
  saveBarberSession,
  saveLegacyMyIds,
  saveStringSet,
  saveTicketTokens,
} from './lib/storage';
import {
  extractSalonSlugFromUrl,
  normalizeLibyanPhone,
} from './lib/phone';
import {
  registerServiceWorker,
  requestNotificationPermission,
  subscribeWebPush,
  triggerDeviceNotification,
} from './lib/notifications';
import { NotificationBell } from './components/NotificationBell';
import { InstallBanner } from './components/InstallBanner';
import { OfflineBanner } from './components/OfflineBanner';

import { CustomerView } from './components/CustomerView';
import { QrScannerModal } from './components/QrScannerModal';

const BarberDashboard = lazy(() =>
  import('./components/BarberDashboard').then((m) => ({ default: m.BarberDashboard }))
);

type DbStatus = 'preview' | 'connecting' | 'connected' | 'error';

export default function App() {
  const [role, setRole] = useState<'customer' | 'barber'>('customer');
  const [custScreen, setCustScreen] = useState<'search' | 'salon'>('search');
  const [custTab, setCustTab] = useState<'book' | 'my'>('book');
  const [qrOpen, setQrOpen] = useState(false);

  const [dbStatus, setDbStatus] = useState<DbStatus>(
    isSupabaseConfigured ? 'connecting' : 'preview'
  );
  const [schemaVersion, setSchemaVersion] = useState<SchemaVersion>('v2');
  const [dbError, setDbError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [salonsList, setSalonsList] = useState<Salon[]>(
    isSupabaseConfigured ? [] : [DEFAULT_SALON]
  );
  const [waitingCounts, setWaitingCounts] = useState<Record<string, number>>(
    isSupabaseConfigured? {} : { [DEFAULT_SALON_ID]: 2 }
  );

  const [salon, setSalon] = useState<Salon>(DEFAULT_SALON);
  const [barbers, setBarbers] = useState<Barber[]>(
    isSupabaseConfigured ? [] : DEFAULT_BARBERS
  );
  const [services, setServices] = useState<Service[]>(
    isSupabaseConfigured ? [] : DEFAULT_SERVICES
  );
  const [publicQueue, setPublicQueue] = useState<QueueItemPublic[]>(() =>
    isSupabaseConfigured
      ? []
      : createDefaultAppointments()
          .filter((a) => a.status === 'waiting' || a.status === 'in_progress')
          .map((a) => ({
            id: a.id,
            barber_id: a.barber_id,
            ticket_number: a.ticket_number,
            sort_order: a.sort_order,
            duration_minutes: a.duration_minutes,
            status: a.status,
            called_at: a.called_at,
          }))
  );
  const [appointments, setAppointments] = useState<Appointment[]>(
    isSupabaseConfigured ? [] : createDefaultAppointments()
  );
  const [myTickets, setMyTickets] = useState<Appointment[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>(
    isSupabaseConfigured ? [] : DEFAULT_REVIEWS
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>(
    isSupabaseConfigured ? [] : DEFAULT_NOTIFS
  );
  const [reports, setReports] = useState<SalonReports | null>(null);
  const [queueDate, setQueueDate] = useState<string>(() => getTripoliToday());

  const [barberSession, setBarberSession] = useState(() => loadBarberSession());
  const barberLoggedIn = Boolean(barberSession);

  const ticketTokensRef = useRef<TicketToken[]>(loadTicketTokens());
  const legacyMyIdsRef = useRef<Set<string>>(loadLegacyMyIds());
  const clearedCustNotifsRef = useRef<Set<string>>(loadStringSet(CUSTOMER_NOTIF_KEYS.cleared));
  const readCustNotifsRef = useRef<Set<string>>(loadStringSet(CUSTOMER_NOTIF_KEYS.read));
  const seenNotifIdsRef = useRef<Set<string>>(loadStringSet(CUSTOMER_NOTIF_KEYS.seen));
  const activeSalonIdRef = useRef<string>(DEFAULT_SALON_ID);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const isLive = isSupabaseConfigured && dbStatus === 'connected' && salon.id !== DEFAULT_SALON_ID;
  const isV2Active = !isSupabaseConfigured || dbStatus === 'preview' || schemaVersion === 'v2';

  const applyCustomerNotifFilters = useCallback(
    (items: NotificationItem[]): NotificationItem[] =>
      items
        .filter((n) => n.target_role !== 'customer' || !clearedCustNotifsRef.current.has(n.id))
        .map((n) =>
          n.target_role === 'customer' && readCustNotifsRef.current.has(n.id)
            ? { ...n, is_read: true }
            : n
        ),
    []
  );

  const syncPublicSnapshot = useCallback(
    async (salonId: string, ver: SchemaVersion) => {
      if (!isSupabaseConfigured || !supabase) return;
      activeSalonIdRef.current = salonId;
      const snap = await fetchSalonPublicSnapshot(salonId, ver, legacyMyIdsRef.current);
      if (activeSalonIdRef.current !== salonId) return;

      setSalon(snap.salon);
      setBarbers(snap.barbers);
      setServices(snap.services);
      setPublicQueue(snap.publicQueue);
      setReviews(snap.reviews);

      if (ver === 'v1' && snap.legacyAppointments) {
        setAppointments(snap.legacyAppointments);
        setMyTickets(snap.legacyAppointments.filter((a) => a.is_mine));
      }
      if (ver === 'v1' && snap.legacyNotifications) {
        const filtered = applyCustomerNotifFilters(snap.legacyNotifications);
        setNotifications(filtered);
      }
    },
    [applyCustomerNotifFilters]
  );

  const syncMyTickets = useCallback(
    async (ver: SchemaVersion): Promise<Appointment[]> => {
      if (!isSupabaseConfigured || !supabase || ver !== 'v2') return [];
      const tokens = ticketTokensRef.current;
      if (tokens.length === 0) {
        setMyTickets([]);
        return [];
      }
      const res = await fetchMyTickets(tokens);
      setMyTickets(res.appointments);

      const custNotifs = applyCustomerNotifFilters(res.notifications);
      const now = Date.now();
      let seenDirty = false;
      for (const n of custNotifs) {
        if (!seenNotifIdsRef.current.has(n.id)) {
          seenNotifIdsRef.current.add(n.id);
          seenDirty = true;
          const isFresh = now - new Date(n.created_at).getTime() < 15 * 60 * 1000;
          if (!n.is_read && isFresh) {
            triggerDeviceNotification(
              n.title,
              n.body,
              '/',
              n.appointment_id ? `ticket-${n.appointment_id}` : n.id
            );
          }
        }
      }
      if (seenDirty) {
        saveStringSet(CUSTOMER_NOTIF_KEYS.seen, seenNotifIdsRef.current);
      }
      setNotifications((prev) => {
        const barberSide = prev.filter((n) => n.target_role === 'barber');
        return [...custNotifs, ...barberSide].sort((a, b) =>
          b.created_at.localeCompare(a.created_at)
        );
      });
      return res.appointments;
    },
    [applyCustomerNotifFilters]
  );

  const syncBarberDashboard = useCallback(
    async (salonId: string, token: string, ver: SchemaVersion, dateStr?: string) => {
      if (!isSupabaseConfigured || !supabase) return;
      const targetDate = dateStr || queueDate;
      const dash = await fetchBarberDashboard(ver, salonId, token, targetDate);
      setSalon(dash.salon);
      setBarbers(dash.barbers);
      setServices(dash.services);
      setAppointments(dash.appointments);
      setQueueDate(dash.queueDate);
      setPublicQueue(
        dash.appointments
          .filter((a) => a.status === 'waiting' || a.status === 'in_progress')
          .map((a) => ({
            id: a.id,
            barber_id: a.barber_id,
            ticket_number: a.ticket_number,
            sort_order: a.sort_order,
            duration_minutes: a.duration_minutes,
            status: a.status,
            called_at: a.called_at,
          }))
      );
      const now = Date.now();
      let seenDirty = false;
      for (const n of dash.notifications) {
        if (!seenNotifIdsRef.current.has(n.id)) {
          seenNotifIdsRef.current.add(n.id);
          seenDirty = true;
          const isFresh = now - new Date(n.created_at).getTime() < 15 * 60 * 1000;
          if (!n.is_read && isFresh) {
            triggerDeviceNotification(n.title, n.body, '/', n.id);
          }
        }
      }
      if (seenDirty) {
        saveStringSet(CUSTOMER_NOTIF_KEYS.seen, seenNotifIdsRef.current);
      }
      setNotifications((prev) => {
        const custSide = prev.filter((n) => n.target_role === 'customer');
        return [...dash.notifications, ...custSide].sort((a, b) =>
          b.created_at.localeCompare(a.created_at)
        );
      });
    },
    [queueDate]
  );

  const refreshDirectory = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) return { salons: [] as Salon[], schemaVersion: 'v2' as SchemaVersion };
    const dir = await fetchDirectory();
    setSalonsList(dir.salons);
    setWaitingCounts(dir.waitingCounts);
    setSchemaVersion(dir.schemaVersion);
    return dir;
  }, []);

  const loadInitial = useCallback(async () => {
    const dir = await refreshDirectory();
    const ver = dir.schemaVersion;

    // Check URL deep-link (/s/:slug or ?salon=...)
    const pathSlugMatch =
      typeof window !== 'undefined' ? window.location.pathname.match(/^\/s\/([^/]+)/i) : null;
    const urlParam =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('salon') ||
          new URLSearchParams(window.location.search).get('s')
        : null;
    const requestedSlug = pathSlugMatch?.[1]
      ? decodeURIComponent(pathSlugMatch[1])
      : urlParam;

    const storedSession = loadBarberSession();
    let targetSalon: Salon | null = null;

    if (requestedSlug) {
      targetSalon = await findSalonBySlugOrPhone(requestedSlug, ver);
      if (targetSalon) {
        await syncPublicSnapshot(targetSalon.id, ver);
        setRole('customer');
        setCustScreen('salon');
        setCustTab('book');
      } else {
        showToast('لم يتم العثور على الصالون من رابط QR');
      }
    }

    if (!targetSalon && storedSession) {
      try {
        await syncBarberDashboard(storedSession.salonId, storedSession.token, ver);
        targetSalon = dir.salons.find((s) => s.id === storedSession.salonId) || null;
      } catch {
        // Session expired or invalid after schema upgrade
        saveBarberSession(null);
        setBarberSession(null);
      }
    }

    if (!targetSalon && dir.salons[0]) {
      await syncPublicSnapshot(dir.salons[0].id, ver);
    }

    const fetchedTickets = await syncMyTickets(ver);
    const activeTicket = fetchedTickets.find(
      (a) => a.status === 'waiting' || a.status === 'in_progress'
    );
    if (!requestedSlug && !storedSession && activeTicket) {
      await syncPublicSnapshot(activeTicket.salon_id, ver);
      setRole('customer');
      setCustScreen('salon');
      setCustTab('my');
    }
  }, [refreshDirectory, showToast, syncBarberDashboard, syncMyTickets, syncPublicSnapshot]);

  const bootstrap = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      setDbStatus('preview');
      setDbError(null);
      return;
    }
    setDbStatus('connecting');
    setDbError(null);
    try {
      await loadInitial();
      setDbStatus('connected');
    } catch (err) {
      setDbStatus('error');
      setDbError(formatDbErrorHint(err));
    }
  }, [loadInitial]);

  useEffect(() => {
    void registerServiceWorker();
    if (!isSupabaseConfigured || !supabase) return;
    let cancelled = false;
    void Promise.resolve()
      .then(() => loadInitial())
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
  }, [loadInitial]);

  // Realtime sync: PII-free `queue_events` on v2, table listeners on v1
  const activeSalonId = isLive ? salon.id : '';
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || dbStatus !== 'connected') return;

    if (schemaVersion === 'v2') {
      const channel = supabase
        .channel(`halaqi-events-${activeSalonId || 'global'}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'queue_events' },
          (payload) => {
            const changedSalon = String(
              (payload.new as { salon_id?: string } | undefined)?.salon_id ?? ''
            );
            void refreshDirectory().catch(() => {});
            if (activeSalonId && (!changedSalon || changedSalon === activeSalonId)) {
              if (barberSession && barberSession.salonId === activeSalonId) {
                void syncBarberDashboard(activeSalonId, barberSession.token, 'v2').catch(() => {});
              } else {
                void syncPublicSnapshot(activeSalonId, 'v2').catch(() => {});
              }
              void syncMyTickets('v2').catch(() => {});
            }
          }
        )
        .subscribe();

      return () => {
        void supabase?.removeChannel(channel);
      };
    }

    // Legacy v1 realtime listeners
    const channel = supabase
      .channel(`halaqi-v1-${activeSalonId || 'dir'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'salons' }, () => {
        void refreshDirectory().catch(() => {});
        if (activeSalonId) void syncPublicSnapshot(activeSalonId, 'v1').catch(() => {});
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, () => {
        void refreshDirectory().catch(() => {});
        if (activeSalonId) void syncPublicSnapshot(activeSalonId, 'v1').catch(() => {});
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, () => {
        if (activeSalonId) void syncPublicSnapshot(activeSalonId, 'v1').catch(() => {});
      })
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [
    activeSalonId,
    barberSession,
    dbStatus,
    refreshDirectory,
    schemaVersion,
    syncBarberDashboard,
    syncMyTickets,
    syncPublicSnapshot,
  ]);

  // ---------- Preview helpers ----------
  const pickLocalBarber = useCallback(
    (barberId: string | 'any'): Barber | null => {
      const active = barbers.filter((b) => b.active);
      if (active.length === 0) return null;
      if (barberId !== 'any') return active.find((b) => b.id === barberId) ?? active[0];
      return [...active].sort((a, b) => {
        const wa = appointments
          .filter((x) => x.barber_id === a.id && (x.status === 'waiting' || x.status === 'in_progress'))
          .reduce((s, x) => s + x.duration_minutes, 0);
        const wb = appointments
          .filter((x) => x.barber_id === b.id && (x.status === 'waiting' || x.status === 'in_progress'))
          .reduce((s, x) => s + x.duration_minutes, 0);
        return wa - wb;
      })[0];
    },
    [appointments, barbers]
  );

  const syncLocalPublicQueue = useCallback((nextAppts: Appointment[]) => {
    setPublicQueue(
      nextAppts
        .filter((a) => a.status === 'waiting' || a.status === 'in_progress')
        .map((a) => ({
          id: a.id,
          barber_id: a.barber_id,
          ticket_number: a.ticket_number,
          sort_order: a.sort_order,
          duration_minutes: a.duration_minutes,
          status: a.status,
          called_at: a.called_at,
        }))
    );
    setWaitingCounts((prev) => ({
      ...prev,
      [salon.id]: nextAppts.filter((a) => a.status === 'waiting').length,
    }));
  }, [salon.id]);

  // ---------- Handlers ----------

  const handleSelectSalon = async (selected: Salon) => {
    if (!isSupabaseConfigured || dbStatus !== 'connected') {
      setCustScreen('salon');
      setCustTab('book');
      return;
    }
    setIsBusy(true);
    try {
      await syncPublicSnapshot(selected.id, schemaVersion);
      await syncMyTickets(schemaVersion);
      setCustScreen('salon');
      setCustTab('book');
      window.history.replaceState({}, '', `/s/${encodeURIComponent(selected.slug || selected.phone)}`);
    } catch (err) {
      showToast(`تعذر تحميل بيانات الصالون: ${formatDbErrorHint(err)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const handleQrDetected = useCallback(
    async (slugOrPhone: string) => {
      const cleaned = extractSalonSlugFromUrl(slugOrPhone) || slugOrPhone;
      if (isSupabaseConfigured && dbStatus === 'connected') {
        try {
          const found = await findSalonBySlugOrPhone(cleaned, schemaVersion);
          if (found) {
            await syncPublicSnapshot(found.id, schemaVersion);
            setCustScreen('salon');
            setCustTab('book');
            showToast(`تم فتح طابور ${found.name}`);
            return;
          }
          showToast('لم يتم العثور على صالون بهذا الرمز');
        } catch (err) {
          showToast(formatDbErrorHint(err));
        }
        return;
      }
      const norm = normalizeLibyanPhone(cleaned);
      if (!norm || normalizeLibyanPhone(salon.phone).includes(norm) || salon.slug === cleaned) {
        setCustScreen('salon');
        setCustTab('book');
        showToast(`تم العثور على ${salon.name} عبر QR`);
      } else {
        showToast('لم يتم العثور على صالون مطابق في الوضع المحلي');
      }
    },
    [dbStatus, salon.name, salon.phone, salon.slug, schemaVersion, showToast, syncPublicSnapshot]
  );

  const handleBook = async (payload: {
    barberId: string | 'any';
    serviceIds: string[];
    kidsCount: number;
    customerName: string;
    customerPhone: string;
  }): Promise<boolean> => {
    if (salon.status !== 'open') {
      showToast(SALON_STATUS_META[salon.status].notice || 'الحجز متوقف حالياً');
      return false;
    }
    if (!payload.customerName.trim()) {
      showToast('يرجى إدخال اسمك أولاً');
      return false;
    }
    const chosenServices = services.filter((s) => s.active && payload.serviceIds.includes(s.id));
    if (chosenServices.length === 0) {
      showToast('يرجى اختيار خدمة واحدة على الأقل');
      return false;
    }
    const fallbackBarber = pickLocalBarber(payload.barberId);
    if (!fallbackBarber) {
      showToast('لا يوجد حلاق متاح حالياً');
      return false;
    }

    if (isLive) {
      setIsBusy(true);
      try {
        const res = await bookAppointment({
          schemaVersion,
          salonId: salon.id,
          barberId: payload.barberId === 'any' ? null : payload.barberId,
          serviceIds: chosenServices.map((s) => s.id),
          servicesFallback: chosenServices,
          barberFallback: fallbackBarber,
          customerName: payload.customerName,
          customerPhone: payload.customerPhone,
          kidsCount: payload.kidsCount,
          kidsPriceFallback: salon.kids_price,
          kidsDurationFallback: salon.kids_duration,
        });
        const appt = res.appointment;
        if (appt.cancel_token) {
          const nextTokens = [
            ...ticketTokensRef.current.filter((t) => t.id !== appt.id),
            { id: appt.id, cancel_token: appt.cancel_token, salon_id: appt.salon_id },
          ];
          ticketTokensRef.current = nextTokens;
          saveTicketTokens(nextTokens);
        }
        legacyMyIdsRef.current.add(appt.id);
        saveLegacyMyIds(legacyMyIdsRef.current);

        setMyTickets((prev) => [appt, ...prev.filter((t) => t.id !== appt.id)]);
        await syncPublicSnapshot(salon.id, schemaVersion);
        if (schemaVersion === 'v2') await syncMyTickets('v2');
        setCustTab('my');
        showToast(
          `تم حجز دورك #${appt.ticket_number} لدى ${appt.barber_name} — مهلة التأخير ${salon.grace_minutes} دقائق`
        );
        return true;
      } catch (err) {
        showToast(`تعذر حفظ الحجز: ${formatDbErrorHint(err)}`);
        return false;
      } finally {
        setIsBusy(false);
      }
    }

    // Local preview mode
    const ticket = salon.next_ticket;
    const totalPrice =
      chosenServices.reduce((sum, s) => sum + s.price, 0) +
      payload.kidsCount * salon.kids_price;
    const duration =
      chosenServices.reduce((sum, s) => sum + s.duration, 0) +
      payload.kidsCount * salon.kids_duration;
    const newAppt: Appointment = {
      id: `a-${Date.now()}`,
      salon_id: salon.id,
      salon_name: salon.name,
      salon_phone: salon.phone,
      grace_minutes: salon.grace_minutes,
      barber_id: fallbackBarber.id,
      service_id: chosenServices[0].id,
      service_name: chosenServices.map((s) => s.name).join(' + '),
      services_json: chosenServices.map((s) => ({
        id: s.id,
        name: s.name,
        price: s.price,
        duration: s.duration,
      })),
      barber_name: fallbackBarber.name,
      ticket_number: ticket,
      sort_order: ticket * 10,
      queue_date: getTripoliToday(),
      customer_name: payload.customerName.trim(),
      customer_phone: normalizeLibyanPhone(payload.customerPhone) || '—',
      kids_count: payload.kidsCount,
      total_price: totalPrice,
      duration_minutes: duration,
      status: 'waiting',
      called_at: null,
      started_at: null,
      completed_at: null,
      is_walkin: false,
      rating_submitted: false,
      cancel_token: `local-${Date.now()}`,
      is_mine: true,
      created_at: new Date().toISOString(),
    };
    const nextAppts = [...appointments, newAppt];
    setAppointments(nextAppts);
    setMyTickets((prev) => [newAppt, ...prev]);
    setSalon((prev) => ({ ...prev, next_ticket: prev.next_ticket + 1 }));
    syncLocalPublicQueue(nextAppts);
    setNotifications((prev) => [
      {
        id: `n-${Date.now()}`,
        salon_id: salon.id,
        target_role: 'barber',
        appointment_id: newAppt.id,
        title: `حجز جديد #${ticket}`,
        body: `${newAppt.customer_name} — ${newAppt.service_name}${
          newAppt.kids_count > 0 ? ` (${kidsLabel(newAppt.kids_count)})` : ''
        } • ${newAppt.barber_name}`,
        is_read: false,
        created_at: new Date().toISOString(),
      },
      ...prev,
    ]);
    setCustTab('my');
    showToast(`تم حجز دورك #${ticket} لدى ${fallbackBarber.name}`);
    return true;
  };

  const handleCancelAppointment = async (appt: Appointment) => {
    if (isLive) {
      try {
        const token =
          appt.cancel_token || ticketTokensRef.current.find((t) => t.id === appt.id)?.cancel_token;
        await cancelMyAppointment(schemaVersion, appt.id, token);
        await syncPublicSnapshot(salon.id, schemaVersion);
        if (schemaVersion === 'v2') await syncMyTickets('v2');
        showToast('تم إلغاء دورك');
      } catch (err) {
        showToast(formatDbErrorHint(err));
      }
      return;
    }

    const nextAppts = appointments.map((a) =>
      a.id === appt.id ? { ...a, status: 'cancelled' as const } : a
    );
    setAppointments(nextAppts);
    setMyTickets((prev) => prev.map((a) => (a.id === appt.id ? { ...a, status: 'cancelled' } : a)));
    syncLocalPublicQueue(nextAppts);
    showToast('تم إلغاء دورك');
  };

  const handleLookupTicket = async (phone: string, ticketNumber: number): Promise<boolean> => {
    if (isLive && schemaVersion === 'v2') {
      setIsBusy(true);
      try {
        const found = await lookupTicket(salon.id, phone, ticketNumber);
        if (!found || !found.cancel_token) {
          showToast('لم يتم العثور على تذكرة مطابقة لرقم الهاتف والرقم المدخل.');
          return false;
        }
        const nextTokens = [
          ...ticketTokensRef.current.filter((t) => t.id !== found.id),
          { id: found.id, cancel_token: found.cancel_token, salon_id: found.salon_id },
        ];
        ticketTokensRef.current = nextTokens;
        saveTicketTokens(nextTokens);
        await syncMyTickets('v2');
        showToast(`تم استرجاع تذكرتك #${found.ticket_number}`);
        return true;
      } catch (err) {
        showToast(formatDbErrorHint(err));
        return false;
      } finally {
        setIsBusy(false);
      }
    }

    const norm = normalizeLibyanPhone(phone);
    const localFound = appointments.find(
      (a) => a.ticket_number === ticketNumber && normalizeLibyanPhone(a.customer_phone) === norm
    );
    if (!localFound) {
      showToast('لم يتم العثور على تذكرة مطابقة.');
      return false;
    }
    setMyTickets((prev) => [
      { ...localFound, is_mine: true },
      ...prev.filter((x) => x.id !== localFound.id),
    ]);
    showToast(`تم استرجاع تذكرتك #${localFound.ticket_number}`);
    return true;
  };

  const handleSubmitReview = async (
    appt: Appointment,
    rating: number,
    comment: string
  ): Promise<void> => {
    if (isLive && schemaVersion === 'v2' && appt.cancel_token) {
      try {
        await submitAppointmentReview(appt.id, appt.cancel_token, rating, comment);
        await syncMyTickets('v2');
        await syncPublicSnapshot(salon.id, 'v2');
        showToast('شكراً لتقييمك!');
      } catch (err) {
        showToast(formatDbErrorHint(err));
      }
      return;
    }

    const newRev: ReviewItem = {
      id: `rev-${Date.now()}`,
      barber_id: appt.barber_id,
      barber_name: appt.barber_name,
      rating,
      comment,
      created_at: new Date().toISOString(),
    };
    setReviews((prev) => [newRev, ...prev]);
    setMyTickets((prev) =>
      prev.map((a) => (a.id === appt.id ? { ...a, rating_submitted: true } : a))
    );
    setAppointments((prev) =>
      prev.map((a) => (a.id === appt.id ? { ...a, rating_submitted: true } : a))
    );
    if (appt.barber_id) {
      setBarbers((prev) =>
        prev.map((b) => {
          if (b.id !== appt.barber_id) return b;
          const cnt = (b.rating_count ?? 0) + 1;
          const avg = Number((((b.rating * (cnt - 1)) + rating) / cnt).toFixed(1));
          return { ...b, rating: avg, rating_count: cnt };
        })
      );
    }
    showToast('شكراً لتقييمك!');
  };

  const handleBarberLogin = async (params: {
    salonName: string;
    phone: string;
    pin: string;
    mode: SalonMode;
    barberNames: string[];
  }) => {
    if (!params.phone.trim()) {
      showToast('يرجى إدخال رقم هاتف الصالون');
      return;
    }
    if (isSupabaseConfigured && dbStatus === 'connected' && schemaVersion === 'v2' && params.pin.trim().length < 4) {
      showToast('يجب أن يكون رمز PIN مكوناً من 4 خانات على الأقل');
      return;
    }

    if (isSupabaseConfigured && dbStatus === 'connected') {
      setIsBusy(true);
      try {
        const res = await barberLoginOrRegister({
          schemaVersion,
          ...params,
        });
        const session = { salonId: res.salon.id, token: res.sessionToken };
        saveBarberSession(session);
        setBarberSession(session);
        await syncBarberDashboard(res.salon.id, res.sessionToken, schemaVersion);
        await refreshDirectory();
        showToast(`مرحباً بك في ${res.salon.name}`);
      } catch (err) {
        showToast(formatDbErrorHint(err));
      } finally {
        setIsBusy(false);
      }
      return;
    }

    const nextSalon: Salon = {
      ...salon,
      name: params.salonName.trim() || salon.name,
      phone: normalizeLibyanPhone(params.phone) || salon.phone,
      slug: normalizeLibyanPhone(params.phone) || salon.slug,
      mode: params.mode,
    };
    setSalon(nextSalon);
    const localSession = { salonId: nextSalon.id, token: 'local-demo-token' };
    saveBarberSession(localSession);
    setBarberSession(localSession);
    showToast(`مرحباً بك في ${nextSalon.name}`);
  };

  const handleLogout = async () => {
    if (barberSession && isLive) {
      await barberLogout(schemaVersion, barberSession.salonId, barberSession.token).catch(() => {});
    }
    saveBarberSession(null);
    setBarberSession(null);
    setReports(null);
  };

  const handleSetSalonStatus = async (status: SalonStatus, statusUntil: string | null) => {
    if (isLive && barberSession) {
      try {
        const updated = await barberUpdateSalon(schemaVersion, salon.id, barberSession.token, {
          status,
          status_until: status === 'open' ? null : statusUntil,
        });
        setSalon(updated);
      } catch (err) {
        showToast(formatDbErrorHint(err));
        return;
      }
    } else {
      setSalon((prev) => ({
        ...prev,
        status,
        status_until: status === 'open' ? null : statusUntil,
      }));
    }
    showToast(status === 'open' ? 'تم إعادة فتح الحجز للزبائن' : SALON_STATUS_META[status].notice);
  };

  const handleUpdateStatus = async (id: string, status: AppointmentStatus) => {
    if (isLive && barberSession) {
      try {
        const res = await barberUpdateStatus(
          schemaVersion,
          salon.id,
          barberSession.token,
          id,
          status
        );
        await syncBarberDashboard(salon.id, barberSession.token, schemaVersion);
        if (res.notifiedTicket) {
          showToast(`تم البدء وإشعار الدور التالي (#${res.notifiedTicket} - ${res.notifiedCustomer})`);
        } else {
          showToast('تم تحديث الحالة');
        }
      } catch (err) {
        showToast(formatDbErrorHint(err));
      }
      return;
    }

    const curr = appointments.find((a) => a.id === id);
    if (!curr) return;
    let nextCalledId: string | null = null;
    if (status === 'in_progress') {
      const nextWaiting = appointments
        .filter(
          (a) =>
            a.status === 'waiting' &&
            a.id !== id &&
            (!curr.barber_id || a.barber_id === curr.barber_id)
        )
        .sort((a, b) => a.sort_order - b.sort_order || a.ticket_number - b.ticket_number)[0];
      if (nextWaiting && !nextWaiting.called_at) nextCalledId = nextWaiting.id;
    }

    const nextAppts = appointments.map((a) => {
      if (a.id === id) {
        return {
          ...a,
          status,
          called_at: status === 'waiting' ? null : a.called_at,
          started_at: status === 'in_progress' ? new Date().toISOString() : a.started_at,
          completed_at: status === 'done' ? new Date().toISOString() : null,
        };
      }
      if (a.id === nextCalledId) {
        return { ...a, called_at: new Date().toISOString() };
      }
      return a;
    });
    setAppointments(nextAppts);
    setMyTickets((prev) =>
      prev.map((mt) => nextAppts.find((x) => x.id === mt.id) || mt)
    );
    syncLocalPublicQueue(nextAppts);

    if (nextCalledId) {
      const nextObj = nextAppts.find((x) => x.id === nextCalledId);
      if (nextObj) {
        setNotifications((prev) => [
          {
            id: `n-${Date.now()}`,
            salon_id: salon.id,
            target_role: 'customer',
            appointment_id: nextObj.id,
            title: 'قريب دورك ✨',
            body: 'يا غالي اللي قبلك بدأ في الحلاقة ، حاول ما تتأخرش على دورك',
            is_read: false,
            created_at: new Date().toISOString(),
          },
          ...prev,
        ]);
        showToast(`تم البدء وإشعار التالي (#${nextObj.ticket_number})`);
        return;
      }
    }
    showToast('تم تحديث الحالة');
  };

  const handleCallAppointment = async (id: string) => {
    if (isLive && barberSession && schemaVersion === 'v2') {
      try {
        const appt = await barberCallAppointment(salon.id, barberSession.token, id);
        await syncBarberDashboard(salon.id, barberSession.token, 'v2');
        showToast(`تم نداء التذكرة #${appt.ticket_number} وبدء مهلة ${salon.grace_minutes} دقائق`);
      } catch (err) {
        showToast(formatDbErrorHint(err));
      }
      return;
    }

    const nowIso = new Date().toISOString();
    const nextAppts = appointments.map((a) => (a.id === id ? { ...a, called_at: nowIso } : a));
    setAppointments(nextAppts);
    setMyTickets((prev) => prev.map((a) => (a.id === id ? { ...a, called_at: nowIso } : a)));
    syncLocalPublicQueue(nextAppts);
    const target = nextAppts.find((a) => a.id === id);
    if (target) showToast(`تم نداء #${target.ticket_number} وبدأت مهلة ${salon.grace_minutes} دقائق`);
  };

  const handlePostponeAppointment = async (id: string) => {
    if (isLive && barberSession && schemaVersion === 'v2') {
      try {
        await barberPostponeAppointment(salon.id, barberSession.token, id);
        await syncBarberDashboard(salon.id, barberSession.token, 'v2');
        showToast('تم تأجيل الدور خطوة واحدة للخلف');
      } catch (err) {
        showToast(formatDbErrorHint(err));
      }
      return;
    }

    const curr = appointments.find((a) => a.id === id && a.status === 'waiting');
    if (!curr) return;
    const after = appointments
      .filter(
        (a) =>
          a.status === 'waiting' &&
          a.id !== curr.id &&
          (!curr.barber_id || a.barber_id === curr.barber_id) &&
          a.sort_order > curr.sort_order
      )
      .sort((a, b) => a.sort_order - b.sort_order)[0];
    if (!after) return;

    const nextAppts = appointments.map((a) => {
      if (a.id === curr.id) return { ...a, sort_order: after.sort_order, called_at: null };
      if (a.id === after.id) return { ...a, sort_order: curr.sort_order };
      return a;
    });
    setAppointments(nextAppts);
    setMyTickets((prev) => prev.map((mt) => nextAppts.find((x) => x.id === mt.id) || mt));
    syncLocalPublicQueue(nextAppts);
    showToast(`تم تأجيل #${curr.ticket_number} خلف #${after.ticket_number}`);
  };

  const handleAddWalkin = async (params: {
    barberId: string | 'any';
    serviceIds: string[];
    customerName: string;
    customerPhone: string;
    kidsCount: number;
  }): Promise<boolean> => {
    if (!params.customerName.trim()) {
      showToast('أدخل اسم الزبون');
      return false;
    }
    const chosenSvcs = services.filter((s) => s.active && params.serviceIds.includes(s.id));
    const fallbackBarber = pickLocalBarber(params.barberId);
    if (chosenSvcs.length === 0 || !fallbackBarber) {
      showToast('أضف خدمة وحلاقاً نشطاً أولاً');
      return false;
    }

    if (isLive && barberSession) {
      setIsBusy(true);
      try {
        const appt = await barberAddWalkin({
          schemaVersion,
          salonId: salon.id,
          sessionToken: barberSession.token,
          barberId: params.barberId === 'any' ? null : params.barberId,
          serviceIds: chosenSvcs.map((s) => s.id),
          servicesFallback: chosenSvcs,
          barberFallback: fallbackBarber,
          customerName: params.customerName,
          customerPhone: params.customerPhone,
          kidsCount: params.kidsCount,
          kidsPriceFallback: salon.kids_price,
          kidsDurationFallback: salon.kids_duration,
        });
        await syncBarberDashboard(salon.id, barberSession.token, schemaVersion);
        showToast(`تمت إضافة ${appt.customer_name} برقم #${appt.ticket_number}`);
        return true;
      } catch (err) {
        showToast(formatDbErrorHint(err));
        return false;
      } finally {
        setIsBusy(false);
      }
    }

    const ticket = salon.next_ticket;
    const newAppt: Appointment = {
      id: `a-${Date.now()}`,
      salon_id: salon.id,
      barber_id: fallbackBarber.id,
      service_id: chosenSvcs[0].id,
      service_name: chosenSvcs.map((s) => s.name).join(' + '),
      barber_name: fallbackBarber.name,
      ticket_number: ticket,
      sort_order: ticket * 10,
      queue_date: queueDate,
      customer_name: params.customerName.trim(),
      customer_phone: normalizeLibyanPhone(params.customerPhone) || 'حضوري',
      kids_count: params.kidsCount,
      total_price:
        chosenSvcs.reduce((sum, s) => sum + s.price, 0) +
        params.kidsCount * salon.kids_price,
      duration_minutes:
        chosenSvcs.reduce((sum, s) => sum + s.duration, 0) +
        params.kidsCount * salon.kids_duration,
      status: 'waiting',
      called_at: null,
      started_at: null,
      completed_at: null,
      is_walkin: true,
      rating_submitted: false,
      created_at: new Date().toISOString(),
    };
    const nextAppts = [...appointments, newAppt];
    setAppointments(nextAppts);
    setSalon((prev) => ({ ...prev, next_ticket: prev.next_ticket + 1 }));
    syncLocalPublicQueue(nextAppts);
    showToast(`تمت إضافة ${newAppt.customer_name} برقم #${ticket}`);
    return true;
  };

  const handleSaveService = async (
    id: string | null,
    name: string,
    price: number,
    duration: number
  ): Promise<boolean> => {
    if (!name.trim() || Number.isNaN(price) || price <= 0) {
      showToast('أدخل اسم الخدمة وسعراً صحيحاً');
      return false;
    }

    if (isLive && barberSession) {
      setIsBusy(true);
      try {
        await barberUpsertService(schemaVersion, salon.id, barberSession.token, id, name, price, duration);
        await syncBarberDashboard(salon.id, barberSession.token, schemaVersion);
        showToast(id ? 'تم تعديل الخدمة' : 'تمت إضافة الخدمة');
        return true;
      } catch (err) {
        showToast(formatDbErrorHint(err));
        return false;
      } finally {
        setIsBusy(false);
      }
    }

    if (id) {
      setServices((prev) => prev.map((s) => (s.id === id ? { ...s, name: name.trim(), price, duration } : s)));
      showToast('تم تعديل الخدمة');
    } else {
      setServices((prev) => [
        ...prev,
        { id: `s-${Date.now()}`, salon_id: salon.id, name: name.trim(), price, duration, active: true },
      ]);
      showToast('تمت إضافة الخدمة');
    }
    return true;
  };

  const handleDeleteService = async (id: string) => {
    if (services.filter((s) => s.active).length <= 1) {
      showToast('يجب الإبقاء على خدمة واحدة على الأقل');
      return;
    }
    if (isLive && barberSession) {
      try {
        await barberDeleteService(schemaVersion, salon.id, barberSession.token, id);
        await syncBarberDashboard(salon.id, barberSession.token, schemaVersion);
        showToast('تم حذف الخدمة');
      } catch (err) {
        showToast(formatDbErrorHint(err));
      }
      return;
    }
    setServices((prev) => prev.filter((s) => s.id !== id));
    showToast('تم حذف الخدمة');
  };

  const handleSaveBarber = async (
    id: string | null,
    name: string,
    roleLabel: string
  ): Promise<boolean> => {
    if (!name.trim()) {
      showToast('يرجى إدخال اسم الحلاق');
      return false;
    }
    if (isLive && barberSession && schemaVersion === 'v2') {
      setIsBusy(true);
      try {
        await barberUpsertBarber(salon.id, barberSession.token, id, name, roleLabel);
        await syncBarberDashboard(salon.id, barberSession.token, 'v2');
        showToast(id ? 'تم تعديل بيانات الحلاق' : 'تمت إضافة الحلاق');
        return true;
      } catch (err) {
        showToast(formatDbErrorHint(err));
        return false;
      } finally {
        setIsBusy(false);
      }
    }

    if (id) {
      setBarbers((prev) =>
        prev.map((b) => (b.id === id ? { ...b, name: name.trim(), role: roleLabel.trim() || 'حلاق' } : b))
      );
      showToast('تم تعديل بيانات الحلاق');
    } else {
      setBarbers((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          salon_id: salon.id,
          name: name.trim(),
          role: roleLabel.trim() || 'حلاق',
          rating: 4.9,
          rating_count: 0,
          active: true,
        },
      ]);
      showToast('تمت إضافة الحلاق');
    }
    return true;
  };

  const handleToggleBarber = async (id: string, active: boolean) => {
    if (!active && barbers.filter((b) => b.active).length <= 1) {
      showToast('يجب الإبقاء على حلاق نشط واحد على الأقل');
      return;
    }
    if (isLive && barberSession && schemaVersion === 'v2') {
      try {
        await barberToggleBarber(salon.id, barberSession.token, id, active);
        await syncBarberDashboard(salon.id, barberSession.token, 'v2');
        showToast(active ? 'تم تفعيل الحلاق' : 'تم إيقاف الحلاق مؤقتاً');
      } catch (err) {
        showToast(formatDbErrorHint(err));
      }
      return;
    }
    setBarbers((prev) => prev.map((b) => (b.id === id ? { ...b, active } : b)));
    showToast(active ? 'تم تفعيل الحلاق' : 'تم إيقاف الحلاق مؤقتاً');
  };

  const handleSaveSettings = async (patch: {
    name: string;
    phone: string;
    kids_price: number;
    kids_duration: number;
    grace_minutes: number;
    working_hours: WorkingHours;
    new_pin?: string;
  }) => {
    if (isLive && barberSession) {
      setIsBusy(true);
      try {
        const updated = await barberUpdateSalon(
          schemaVersion,
          salon.id,
          barberSession.token,
          patch
        );
        setSalon(updated);
        await refreshDirectory();
        showToast('تم حفظ الإعدادات');
      } catch (err) {
        showToast(formatDbErrorHint(err));
      } finally {
        setIsBusy(false);
      }
      return;
    }

    setSalon((prev) => ({
      ...prev,
      ...patch,
      phone: normalizeLibyanPhone(patch.phone) || prev.phone,
      slug: normalizeLibyanPhone(patch.phone) || prev.slug,
    }));
    showToast('تم حفظ الإعدادات');
  };

  const handleLoadReports = useCallback(
    async (days: number) => {
      if (!isLive || !barberSession || schemaVersion !== 'v2') {
        const dailyMap = new Map<string, { queue_date: string; done_count: number; cancelled_count: number; no_show_count: number; revenue: number }>();
        const barberMap = new Map<string, { barber_name: string; done_count: number; no_show_count: number; revenue: number }>();
        for (const a of appointments) {
          const d = dailyMap.get(a.queue_date) ?? {
            queue_date: a.queue_date,
            done_count: 0,
            cancelled_count: 0,
            no_show_count: 0,
            revenue: 0,
          };
          const b = barberMap.get(a.barber_name) ?? {
            barber_name: a.barber_name,
            done_count: 0,
            no_show_count: 0,
            revenue: 0,
          };
          if (a.status === 'done') {
            d.done_count += 1;
            d.revenue += a.total_price;
            b.done_count += 1;
            b.revenue += a.total_price;
          } else if (a.status === 'cancelled') {
            d.cancelled_count += 1;
          } else if (a.status === 'no_show') {
            d.no_show_count += 1;
            b.no_show_count += 1;
          }
          dailyMap.set(a.queue_date, d);
          barberMap.set(a.barber_name, b);
        }
        const today = getTripoliToday();
        setReports({
          since: today,
          until: today,
          daily: [...dailyMap.values()].sort((x, y) => y.queue_date.localeCompare(x.queue_date)),
          by_barber: [...barberMap.values()].sort((x, y) => y.revenue - x.revenue),
          rows: appointments.map((a) => ({
            queue_date: a.queue_date,
            ticket_number: a.ticket_number,
            customer_name: a.customer_name,
            barber_name: a.barber_name,
            service_name: a.service_name,
            kids_count: a.kids_count,
            total_price: a.total_price,
            status: a.status,
          })),
        });
        return;
      }
      try {
        const res = await barberGetReports(salon.id, barberSession.token, days);
        setReports(res);
      } catch (err) {
        showToast(formatDbErrorHint(err));
      }
    },
    [appointments, barberSession, isLive, salon.id, schemaVersion, showToast]
  );

  const handleChangeQueueDate = (date: string) => {
    setQueueDate(date);
    if (isLive && barberSession && schemaVersion === 'v2') {
      void syncBarberDashboard(salon.id, barberSession.token, 'v2', date).catch((err) =>
        showToast(formatDbErrorHint(err))
      );
    }
  };

  const handleMarkNotificationsRead = () => {
    if (role === 'customer') {
      for (const n of notifications) {
        if (n.target_role === 'customer') readCustNotifsRef.current.add(n.id);
      }
      saveStringSet(CUSTOMER_NOTIF_KEYS.read, readCustNotifsRef.current);
      setNotifications((prev) =>
        prev.map((n) => (n.target_role === 'customer' ? { ...n, is_read: true } : n))
      );
      return;
    }
    setNotifications((prev) =>
      prev.map((n) => (n.target_role === 'barber' ? { ...n, is_read: true } : n))
    );
    if (isLive && barberSession) {
      void barberMarkNotifsRead(schemaVersion, salon.id, barberSession.token).catch(() => {});
    }
  };

  const handleClearNotifications = () => {
    if (role === 'customer') {
      // Clear locally ONLY so we never delete other customers' notifications
      for (const n of notifications) {
        if (n.target_role === 'customer') clearedCustNotifsRef.current.add(n.id);
      }
      saveStringSet(CUSTOMER_NOTIF_KEYS.cleared, clearedCustNotifsRef.current);
      setNotifications((prev) => prev.filter((n) => n.target_role !== 'customer'));
      return;
    }
    setNotifications((prev) => prev.filter((n) => n.target_role !== 'barber'));
    if (isLive && barberSession) {
      void barberClearNotifs(schemaVersion, salon.id, barberSession.token).catch(() => {});
    }
  };

  const handleEnablePush = async (): Promise<boolean> => {
    const granted = await requestNotificationPermission();
    if (!granted) return false;
    try {
      const sub = await subscribeWebPush();
      if (sub && isLive && schemaVersion === 'v2') {
        if (role === 'barber' && barberSession) {
          await savePushSubscription({
            salonId: salon.id,
            targetRole: 'barber',
            sessionToken: barberSession.token,
            ...sub,
          });
        } else if (role === 'customer' && myTickets[0]?.cancel_token) {
          await savePushSubscription({
            salonId: myTickets[0].salon_id,
            targetRole: 'customer',
            appointmentId: myTickets[0].id,
            cancelToken: myTickets[0].cancel_token,
            ...sub,
          });
        }
      }
    } catch {
      // Keep local notification permission active even if Web Push isn't configured yet
    }
    return true;
  };
  const pushSyncKeyRef = useRef<string>('');
  useEffect(() => {
    if (!isLive || schemaVersion !== 'v2') return;
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    const barberToken = role === 'barber' ? barberSession?.token ?? '' : '';
    const ticketId = role === 'customer' ? myTickets[0]?.id ?? '' : '';
    const cancelToken = role === 'customer' ? myTickets[0]?.cancel_token ?? '' : '';
    if (!barberToken && (!ticketId || !cancelToken)) return;

    const syncKey = `${role}:${salon.id}:${barberToken}:${ticketId}`;
    if (pushSyncKeyRef.current === syncKey) return;
    pushSyncKeyRef.current = syncKey;

    void subscribeWebPush()
      .then((sub) => {
        if (!sub) {
          pushSyncKeyRef.current = '';
          return;
        }
        if (barberToken) {
          return savePushSubscription({
            salonId: salon.id,
            targetRole: 'barber',
            sessionToken: barberToken,
            ...sub,
          });
        }
        return savePushSubscription({
          salonId: myTickets[0].salon_id,
          targetRole: 'customer',
          appointmentId: ticketId,
          cancelToken,
          ...sub,
        });
      })
      .catch(() => {
        pushSyncKeyRef.current = '';
      });
  }, [barberSession, isLive, myTickets, role, salon.id, schemaVersion]);
  const visibleNotifications = useMemo(() => {
    if (role !== 'customer' || !isV2Active) return notifications;
    const myIds = new Set(myTickets.map((t) => t.id));
    return notifications.filter(
      (n) => n.target_role !== 'customer' || (n.appointment_id ? myIds.has(n.appointment_id) : false)
    );
  }, [isV2Active, myTickets, notifications, role]);

  const dbStatusMeta = useMemo(() => {
    if (dbStatus === 'connected' && schemaVersion === 'v1') {
      return { text: 'متصل (يتطلب ترقية schema.sql v2)', color: 'text-amber-400' };
    }
    return {
      preview: { text: 'وضع المعاينة المحلية', color: 'text-slate-400' },
      connecting: { text: 'جاري الاتصال بقاعدة البيانات...', color: 'text-amber-400' },
      connected: { text: 'متصل وآمن — تحديث فوري', color: 'text-emerald-400' },
      error: { text: 'تعذر الاتصال بقاعدة البيانات', color: 'text-rose-400' },
    }[dbStatus];
  }, [dbStatus, schemaVersion]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 pb-10">
      <div className="max-w-lg mx-auto px-4 py-5 space-y-5">
        {/* Header */}
        <header className="flex items-center justify-between gap-3 pb-4 border-b border-slate-800 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-lg shadow-amber-400/20">
              <Scissors className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-tight truncate">
                {(role === 'customer' && custScreen === 'search') || (role === 'barber' && !barberLoggedIn) ? 'حلاقي' : salon.name}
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
              notifications={visibleNotifications}
              onMarkRead={handleMarkNotificationsRead}
              onClear={handleClearNotifications}
              onEnablePush={handleEnablePush}
              onNotifyEnabled={(ok) =>
                showToast(ok ? 'تم تفعيل إشعارات الهاتف الفورية' : 'لم يتم منح إذن الإشعارات')
              }
            />
            <div className="inline-flex p-1 rounded-xl bg-slate-900 border border-slate-800">
              <button
               type="button"
                onClick={() => setRole('customer')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  role === 'customer' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'
                }`}
              >
                الزبون
              </button>
              <button
               type="button"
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
        <OfflineBanner />
        <InstallBanner />
        
        {/* DB Error Diagnostic Banner */}
        {dbStatus === 'error' && dbError && (
          <div className="bg-rose-500/10 border border-rose-500/40 rounded-2xl p-3.5 flex items-start justify-between gap-3 print:hidden">
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <p className="text-xs text-rose-200 leading-relaxed">{dbError}</p>
            </div>
            <button
             type="button"
              onClick={() => void bootstrap()}
              className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-rose-500/40 text-rose-300 text-xs font-bold shrink-0 flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              إعادة
            </button>
          </div>
        )}

        {/* Upgrade Notice if DB still runs v1 */}
        {dbStatus === 'connected' && schemaVersion === 'v1' && role === 'barber' && (
          <div className="bg-amber-400/10 border border-amber-400/40 rounded-2xl p-3 text-xs text-amber-200 leading-relaxed print:hidden">
            لتفعيل حماية رمز PIN، التصفير اليومي التلقائي، التقارير، التقييمات، ومؤقت النداء، يرجى
            تشغيل ملف <strong>supabase/schema.sql</strong> المحدّث في Supabase SQL Editor.
          </div>
        )}

        {/* Real Camera QR Scanner Modal */}
        <QrScannerModal
          open={qrOpen}
          onClose={() => setQrOpen(false)}
          onDetected={(slug) => void handleQrDetected(slug)}
        />

        {/* Toast */}
        {toast && (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 max-w-sm w-[90%] text-center px-4 py-3 rounded-2xl bg-amber-400 text-slate-950 text-xs font-bold shadow-2xl print:hidden">
            {toast}
          </div>
        )}

        {role === 'customer' ? (
          <CustomerView
            screen={custScreen}
            tab={custTab}
            onScreenChange={setCustScreen}
            onTabChange={setCustTab}
            salons={salonsList}
            waitingCounts={waitingCounts}
            isConnecting={dbStatus === 'connecting'}
            isBusy={isBusy}
            salon={salon}
            barbers={barbers}
            services={services}
            publicQueue={publicQueue}
            reviews={reviews}
            myAppointments={myTickets}
            hasServerNotifications={isLive && schemaVersion === 'v2'}
            onSelectSalon={(s) => void handleSelectSalon(s)}
            onOpenQrScanner={() => setQrOpen(true)}
            onBook={handleBook}
            onCancel={(a) => void handleCancelAppointment(a)}
            onLookupTicket={handleLookupTicket}
            onSubmitReview={handleSubmitReview}
          />
        ) : (
          <Suspense
            fallback={
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-400">
                جاري تحميل لوحة التحكم...
              </div>
            }
          >
            <BarberDashboard
              isLoggedIn={barberLoggedIn}
              isBusy={isBusy}
              isV2={isV2Active}
              salon={salon}
              barbers={barbers}
              services={services}
              appointments={appointments}
              queueDate={queueDate}
              reports={reports}
              onChangeQueueDate={handleChangeQueueDate}
              onLogin={handleBarberLogin}
              onLogout={() => void handleLogout()}
              onSetStatus={handleSetSalonStatus}
              onUpdateStatus={handleUpdateStatus}
              onCallAppointment={handleCallAppointment}
              onPostponeAppointment={handlePostponeAppointment}
              onAddWalkin={handleAddWalkin}
              onSaveService={handleSaveService}
              onDeleteService={handleDeleteService}
              onSaveBarber={handleSaveBarber}
              onToggleBarber={handleToggleBarber}
              onSaveSettings={handleSaveSettings}
              onLoadReports={handleLoadReports}
              onResetCounter={async () => {
                if (isLive && barberSession) {
                  setIsBusy(true);
                  try {
                    await barberResetCounter(schemaVersion, barberSession.salonId, barberSession.token);
                    setSalon((prev) => ({ ...prev, next_ticket: 1 }));
                    showToast('تم تصفير عداد التذاكر — الحجز القادم سيبدأ من #1');
                  } catch (err) {
                    showToast(formatDbErrorHint(err));
                  } finally {
                    setIsBusy(false);
                  }
                  return;
                }
                setSalon((prev) => ({ ...prev, next_ticket: 1 }));
                showToast('تم تصفير عداد التذاكر — الحجز القادم سيبدأ من #1');
              }}
              onToast={showToast}
            />
          </Suspense>
        )}
      </div>
      <SpeedInsights />
      <Analytics />
    </div>
  );
}
