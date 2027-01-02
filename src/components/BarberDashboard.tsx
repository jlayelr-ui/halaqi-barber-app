import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  UserPlus,
  LogOut,
  MessageCircle,
  PhoneCall,
  ArrowDown,
  RotateCcw,
  Download,
  Printer,
  Copy,
  Check,
  Users,
  BarChart3,
  Star,
  Clock,
  Lock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  Appointment,
  AppointmentStatus,
  Barber,
  Salon,
  SalonMode,
  SalonReports,
  SalonStatus,
  Service,
  WorkingHours,
} from '../types';
import {
  APPOINTMENT_STATUS_META,
  SALON_STATUS_META,
    DAY_OFF_LABELS,
  formatTimeAr,
  getTripoliToday,
  kidsLabel,
} from '../types';
import { buildSalonShareUrl, buildWhatsAppUrl } from '../lib/phone';
import { QrCodeSvg } from './QrCodeSvg';
import { ConfirmModal, type ConfirmModalState } from './ConfirmModal';

interface Props {
  isLoggedIn: boolean;
  isBusy: boolean;
  isV2: boolean;
  salon: Salon;
  barbers: Barber[];
  services: Service[];
  appointments: Appointment[];
  queueDate: string;
  reports: SalonReports | null;
  onChangeQueueDate: (date: string) => void;
  onLogin: (params: {
    salonName: string;
    phone: string;
    pin: string;
    mode: SalonMode;
    barberNames: string[];
  }) => Promise<void>;
  onLogout: () => void;
  onSetStatus: (status: SalonStatus, statusUntil: string | null) => Promise<void>;
  onUpdateStatus: (id: string, status: AppointmentStatus) => Promise<void>;
  onCallAppointment: (id: string) => Promise<void>;
  onPostponeAppointment: (id: string) => Promise<void>;
  onAddWalkin: (params: {
    barberId: string | 'any';
    serviceIds: string[];
    customerName: string;
    customerPhone: string;
    kidsCount: number;
  }) => Promise<boolean>;
  onSaveService: (id: string | null, name: string, price: number, duration: number) => Promise<boolean>;
  onDeleteService: (id: string) => Promise<void>;
  onSaveBarber: (id: string | null, name: string, role: string) => Promise<boolean>;
  onToggleBarber: (id: string, active: boolean) => Promise<void>;
  onSaveSettings: (patch: {
    name: string;
    phone: string;
    kids_price: number;
    kids_duration: number;
    grace_minutes: number;
    working_hours: WorkingHours;
    new_pin?: string;
  }) => Promise<void>;
  onLoadReports: (days: number) => Promise<void>;
  onResetCounter: () => Promise<void>;
  onToast: (msg: string) => void;
}

type BarberTab = 'queue' | 'barbers' | 'services' | 'reports' | 'qr' | 'settings';

export const BarberDashboard: React.FC<Props> = ({
  isLoggedIn,
  isBusy,
  isV2,
  salon,
  barbers,
  services,
  appointments,
  queueDate,
  reports,
  onChangeQueueDate,
  onLogin,
  onLogout,
  onSetStatus,
  onUpdateStatus,
  onCallAppointment,
  onPostponeAppointment,
  onAddWalkin,
  onSaveService,
  onDeleteService,
  onSaveBarber,
  onToggleBarber,
  onSaveSettings,
  onLoadReports,
  onResetCounter,
  onToast,
}) => {
  const [tab, setTab] = useState<BarberTab>('queue');

  // Login state
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [loginMode, setLoginMode] = useState<SalonMode>('solo');
  const [loginSalonName, setLoginSalonName] = useState('');
  const [loginSalonPhone, setLoginSalonPhone] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [loginBarberName, setLoginBarberName] = useState('');
  const [loginBarbersDraft, setLoginBarbersDraft] = useState<string[]>([
    'محمود السالم',
    'طارق المنصور',
  ]);
  const [newBarberDraft, setNewBarberDraft] = useState('');

  // Queue state
  const [queueFilter, setQueueFilter] = useState<
    'all' | 'waiting' | 'in_progress' | 'done' | 'no_show'
  >('all');
  const [barberFilter, setBarberFilter] = useState<string>('all');
  const [breakMinutes, setBreakMinutes] = useState<number>(15);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Walk-in state
  const [walkinOpen, setWalkinOpen] = useState(false);
  const [walkinName, setWalkinName] = useState('');
  const [walkinPhone, setWalkinPhone] = useState('');
  const [walkinBarberId, setWalkinBarberId] = useState<string>('any');
  const [walkinServiceIds, setWalkinServiceIds] = useState<string[]>([]);
  const [walkinKids, setWalkinKids] = useState(0);

  // Barber management state
  const [editingBarberId, setEditingBarberId] = useState<string | null>(null);
  const [barberNameInput, setBarberNameInput] = useState('');
  const [barberRoleInput, setBarberRoleInput] = useState('حلاق');

  // Services state
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [svcName, setSvcName] = useState('');
  const [svcPrice, setSvcPrice] = useState('');
  const [svcDuration, setSvcDuration] = useState('');

  // Reports state
  const [reportDays, setReportDays] = useState<number>(14);

  // QR state
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  // Settings state (derived from salon props + local unsaved overrides)
  const [settingsDraft, setSettingsDraft] = useState<Partial<{
    name: string;
    phone: string;
    kidsPrice: string;
    kidsDuration: string;
    grace: string;
        openTime: string;
    closeTime: string;
    dayOff: string;
    fridayOpen: string;
    fridayClose: string;
  }>>({});
  const [settingsNewPin, setSettingsNewPin] = useState('');
  const [confirmState, setConfirmState] = useState<ConfirmModalState | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('halaqi_sound_alert_v1') === '1';
    } catch {
      return false;
    }
  });
  const lastKidsPriceRef = useRef<number>(salon.kids_price > 0 ? salon.kids_price : 15);
  const prevWaitingCountRef = useRef<number | null>(null);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('halaqi_sound_alert_v1', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const playChime = () => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const playTone = (freq: number, start: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + duration);
      };
      playTone(660, now, 0.16);
      playTone(880, now + 0.14, 0.22);
    } catch {
      // Ignore audio autoplay errors
    }
  };

  const settingsName = settingsDraft.name ?? salon.name;
  const settingsPhone = settingsDraft.phone ?? salon.phone;
  const settingsKidsPrice = settingsDraft.kidsPrice ?? String(salon.kids_price);
  const settingsKidsDuration = settingsDraft.kidsDuration ?? String(salon.kids_duration);
  const settingsGrace = settingsDraft.grace ?? String(salon.grace_minutes);
  const settingsOpenTime = settingsDraft.openTime ?? (salon.working_hours?.open ?? '09:00');
  const settingsCloseTime = settingsDraft.closeTime ?? (salon.working_hours?.close ?? '23:00');
  const settingsDayOff = settingsDraft.dayOff ?? (salon.working_hours?.day_off ?? '');
  const settingsFridayOpen = settingsDraft.fridayOpen ?? (salon.working_hours?.friday_open ?? '');
  const settingsFridayClose = settingsDraft.fridayClose ?? (salon.working_hours?.friday_close ?? '');

  const setSettingsField = (key: keyof typeof settingsDraft, val: string) =>
    setSettingsDraft((prev) => ({ ...prev, [key]: val }));

  useEffect(() => {
    if (!isLoggedIn) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, [isLoggedIn]);

  useEffect(() => {
    if (tab === 'reports' && isLoggedIn && isV2) {
      void onLoadReports(reportDays);
    }
  }, [tab, isLoggedIn, isV2, reportDays, onLoadReports]);

  const activeBarbers = useMemo(() => barbers.filter((b) => b.active), [barbers]);
  const activeServices = useMemo(() => services.filter((s) => s.active), [services]);

  const scopedAppointments = useMemo(() => {
    if (barberFilter === 'all') return appointments;
    return appointments.filter((a) => a.barber_id === barberFilter);
  }, [appointments, barberFilter]);

  const waitingCount = scopedAppointments.filter((a) => a.status === 'waiting').length;
  const doneAppointments = scopedAppointments.filter((a) => a.status === 'done');
  const totalRevenue = doneAppointments.reduce((sum, a) => sum + a.total_price, 0);

  useEffect(() => {
    const prev = prevWaitingCountRef.current;
    prevWaitingCountRef.current = waitingCount;
    if (prev !== null && soundEnabled && isLoggedIn && waitingCount > prev) {
      playChime();
    }
  }, [waitingCount, soundEnabled, isLoggedIn]);

  const filteredQueue = useMemo(() => {
    const base =
      queueFilter === 'all'
        ? scopedAppointments
        : scopedAppointments.filter((a) => a.status === queueFilter);
    return [...base].sort((a, b) => a.sort_order - b.sort_order || a.ticket_number - b.ticket_number);
  }, [scopedAppointments, queueFilter]);

  const statusMeta = SALON_STATUS_META[salon.status] || SALON_STATUS_META.open;
  const isBookingOpen = salon.status === 'open';
  const shareUrl = buildSalonShareUrl(salon.slug || salon.phone);

  if (!isLoggedIn) {
    const canSubmitLogin = loginSalonPhone.trim().length > 0 && loginPin.trim().length >= 4;
    const canSubmitRegister =
      loginSalonName.trim().length > 0 &&
      loginSalonPhone.trim().length > 0 &&
      loginPin.trim().length >= 4;

    return (
      <main className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
        <div>
          <h2 className="text-lg font-bold">
            {authTab === 'login' ? 'تسجيل دخول الحلاق' : 'تسجيل صالون جديد'}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            {authTab === 'login'
              ? 'أدخل رقم هاتف صالونك ورمز PIN السري للوصول الآمن إلى لوحة التحكم الخاصة بك.'
              : 'أنشئ حساباً جديداً لصالونك محمياً برمز PIN سري لا يمكن لأحد غيرك الدخول إليه.'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 bg-slate-950 p-1 rounded-2xl border border-slate-800">
          <button
            type="button"
            onClick={() => setAuthTab('login')}
            className={`py-2 rounded-xl text-xs font-bold transition-colors ${
              authTab === 'login' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'
            }`}
          >
            تسجيل الدخول
          </button>
          <button
            type="button"
            onClick={() => setAuthTab('register')}
            className={`py-2 rounded-xl text-xs font-bold transition-colors ${
              authTab === 'register' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'
            }`}
          >
            إنشاء صالون
          </button>
        </div>

        <div className="space-y-2.5">
          {authTab === 'register' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLoginMode('solo')}
                  className={`py-2.5 rounded-xl text-xs font-bold border ${
                    loginMode === 'solo'
                      ? 'bg-amber-400/15 text-amber-300 border-amber-400/60'
                      : 'bg-slate-950 border-slate-800 text-slate-300'
                  }`}
                >
                  حلاق واحد
                </button>
                <button
                  type="button"
                  onClick={() => setLoginMode('salon')}
                  className={`py-2.5 rounded-xl text-xs font-bold border ${
                    loginMode === 'salon'
                      ? 'bg-amber-400/15 text-amber-300 border-amber-400/60'
                      : 'bg-slate-950 border-slate-800 text-slate-300'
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
            </>
          )}

          <input
            type="tel"
            value={loginSalonPhone}
            onChange={(e) => setLoginSalonPhone(e.target.value)}
            placeholder="رقم هاتف الصالون (09X XXX XXXX)"
            className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
          />
          <div className="relative">
            <Lock className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              value={loginPin}
              onChange={(e) => setLoginPin(e.target.value)}
              placeholder="رمز PIN السري (4 أرقام أو أكثر)"
              autoComplete={authTab === 'login' ? 'current-password' : 'new-password'}
              className="w-full pr-9 pl-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
            />
          </div>

          {authTab === 'register' && (
            loginMode === 'solo' ? (
              <input
                type="text"
                value={loginBarberName}
                onChange={(e) => setLoginBarberName(e.target.value)}
                placeholder="اسم الحلاق"
                className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
              />
            ) : (
              <div className="space-y-2">
                <p className="text-[11px] text-slate-400">أسماء الحلاقين في الصالون:</p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newBarberDraft}
                    onChange={(e) => setNewBarberDraft(e.target.value)}
                    placeholder="اسم الحلاق"
                    className="flex-1 px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                  />
                  <button
                    type="button"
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
              </div>
            )
          )}

          <button
            disabled={isBusy || (authTab === 'login' ? !canSubmitLogin : !canSubmitRegister)}
            onClick={() =>
              void onLogin({
                salonName: authTab === 'register' ? loginSalonName : '',
                phone: loginSalonPhone,
                pin: loginPin,
                mode: loginMode,
                barberNames:
                  loginMode === 'solo'
                    ? [loginBarberName.trim() || 'الحلاق']
                    : loginBarbersDraft.filter((n) => n.trim()),
              })
            }
            className="w-full py-3 rounded-2xl bg-amber-400 text-slate-950 text-sm font-bold disabled:opacity-50"
          >
            {isBusy
              ? 'جاري المعالجة...'
              : authTab === 'login'
              ? 'دخول آمن إلى لوحة التحكم'
              : 'إنشاء الصالون والدخول'}
          </button>

          <p className="text-[11px] text-slate-400 text-center leading-relaxed flex items-center justify-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
  {authTab === 'login'
    ? 'لوحة التحكم خاصة بك ومحمية برمز PIN ولا تظهر لأي مستخدم آخر.'
    : 'بعد التسجيل ستحصل فوراً على رابط مباشر ورمز QR خاص بصالونك محمي برمز PIN.'}
</span>
          </p>

          {!isV2 && (
            <p className="text-[11px] text-amber-300/90 text-center leading-relaxed">
              تنبيه أمني: لتفعيل الحماية الكاملة برمز PIN، تأكد من تشغيل ملف supabase/schema.sql المحدّث في Supabase SQL Editor.
            </p>
          )}
        </div>
      </main>
    );
  }

  const handleBreakStatus = (st: SalonStatus) => {
    if (st === 'open' || st === 'off_today' || st === 'left') {
      void onSetStatus(st, null);
      return;
    }
    const untilIso = breakMinutes > 0 ? new Date(Date.now() + breakMinutes * 60_000).toISOString() : null;
    void onSetStatus(st, untilIso);
  };

  const toggleWalkinService = (id: string) => {
    setWalkinServiceIds((prev) => {
      const base = prev.length > 0 ? prev : activeServices[0] ? [activeServices[0].id] : [];
      if (base.includes(id)) {
        return base.length <= 1 ? base : base.filter((x) => x !== id);
      }
      return [...base, id];
    });
  };

  const submitWalkin = async () => {
    const chosenServices =
      walkinServiceIds.length > 0
        ? walkinServiceIds
        : activeServices[0]
        ? [activeServices[0].id]
        : [];
    const ok = await onAddWalkin({
      barberId: walkinBarberId === 'any' ? 'any' : walkinBarberId,
      serviceIds: chosenServices,
      customerName: walkinName,
      customerPhone: walkinPhone,
      kidsCount: walkinKids,
    });
    if (ok) {
      setWalkinName('');
      setWalkinPhone('');
      setWalkinKids(0);
      setWalkinServiceIds([]);
      setWalkinOpen(false);
    }
  };

  const submitBarber = async () => {
    const ok = await onSaveBarber(editingBarberId, barberNameInput, barberRoleInput);
    if (ok) {
      setEditingBarberId(null);
      setBarberNameInput('');
      setBarberRoleInput('حلاق');
    }
  };

  const submitService = async () => {
    const price = parseFloat(svcPrice);
    const duration = parseInt(svcDuration, 10) || 20;
    const ok = await onSaveService(editingServiceId, svcName, price, duration);
    if (ok) {
      setEditingServiceId(null);
      setSvcName('');
      setSvcPrice('');
      setSvcDuration('');
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onToast('تم نسخ رابط الصالون المباشر');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast('تعذر النسخ التلقائي — يمكنك نسخ الرابط يدوياً');
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `halaqi-qr-${salon.slug || salon.phone}.png`;
    a.click();
  };

  const handleExportCsv = () => {
    const sourceRows = reports?.rows ?? appointments.map((a) => ({
      queue_date: a.queue_date,
      ticket_number: a.ticket_number,
      customer_name: a.customer_name,
      barber_name: a.barber_name,
      service_name: a.service_name,
      kids_count: a.kids_count,
      total_price: a.total_price,
      status: a.status,
    }));
    const header = ['التاريخ', 'التذكرة', 'الزبون', 'الحلاق', 'الخدمة', 'الأطفال', 'الإجمالي (د.ل)', 'الحالة'];
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      header.map(escape).join(','),
      ...sourceRows.map((r) =>
        [
          r.queue_date,
          r.ticket_number,
          r.customer_name,
          r.barber_name,
          r.service_name,
          r.kids_count,
          r.total_price,
          APPOINTMENT_STATUS_META[r.status]?.label ?? r.status,
        ]
          .map(escape)
          .join(',')
      ),
    ];
    // Add UTF-8 BOM so Excel displays Arabic cleanly
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `halaqi-report-${queueDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('تم تصدير التقرير بصيغة CSV');
  };

  const getRemainingMin = (calledAt: string | null) => {
    if (!calledAt) return null;
    const calledMs = new Date(calledAt).getTime();
    const end = calledMs + salon.grace_minutes * 60_000;
    const effectiveNow = Math.max(nowMs, calledMs);
    return Math.min(salon.grace_minutes, Math.ceil((end - effectiveNow) / 60_000));
  };

  return (
    <main className="space-y-4">
      {/* Tabs + pause toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
        <div className="flex gap-1.5 tab-scroll overflow-x-auto">
          {(
            [
              { id: 'queue', label: 'الطابور' },
              { id: 'barbers', label: 'الحلاقون' },
              { id: 'services', label: 'الخدمات' },
              { id: 'reports', label: 'التقارير' },
              { id: 'qr', label: 'رمز QR' },
              { id: 'settings', label: 'الإعدادات' },
            ] as { id: BarberTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                tab === t.id
                  ? 'bg-slate-900 border border-slate-700 text-slate-100'
                  : 'text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button
          onClick={() => void onSetStatus(isBookingOpen ? 'paused' : 'open', null)}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
            isBookingOpen
              ? 'border-rose-500/50 text-rose-400'
              : 'border-emerald-500/50 text-emerald-400'
          }`}
        >
          {isBookingOpen ? 'إيقاف الحجز' : 'إعادة الفتح'}
        </button>
      </div>

      {/* QUEUE TAB */}
      {tab === 'queue' && (
        <div className="space-y-4">
          {/* Quick Statuses + Return Timer */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold">حالة الصالون للزبائن</p>
              <span className={`text-xs font-semibold ${statusMeta.colorClass}`}>
                {statusMeta.badge}
                {salon.status_until ? (() => {
                  const diffMin = Math.max(0, Math.ceil((new Date(salon.status_until).getTime() - nowMs) / 60_000));
                  return ` (يعود ${formatTimeAr(salon.status_until)} • بعد ${diffMin} د)`;
                })() : ''}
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
                  onClick={() => handleBreakStatus(s.id)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                    salon.status === s.id
                      ? 'bg-amber-400 text-slate-950 border-amber-400'
                      : 'bg-slate-950 border-slate-800 text-slate-200'
                  }`}
                >
                  {s.label}
                </button>
              ))}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setConfirmState({
                    title: 'إنهاء اليوم وإغلاق الصالون',
                    message: `ملخص اليوم:\n• مكتمل: ${doneAppointments.length} زبائن\n• إجمالي الدخل: ${totalRevenue} د.ل\n\nسيتم تغيير الحالة إلى «غادر حتى الغد» وتصفير العداد ليبدأ غداً من #1.`,
                    confirmLabel: 'إنهاء اليوم',
                    tone: 'danger',
                    onConfirm: async () => {
                      await onSetStatus('left', null);
                      await onResetCounter();
                      onToast(
                        `تم إنهاء اليوم (${doneAppointments.length} مكتمل • ${totalRevenue} د.ل) وتصفير العداد لـ #1`
                      );
                    },
                  });
                }}
                className="px-2.5 py-1.5 rounded-xl text-xs font-bold border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 transition-all disabled:opacity-50"
              >
                إنهاء اليوم
              </button>
            </div>
            <div className="flex items-center gap-2 pt-1 text-[11px] text-slate-400">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>مدة الاستراحة المتوقعة عند اختيار صلاة/أكل:</span>
              <select
                value={breakMinutes}
                onChange={(e) => setBreakMinutes(Number(e.target.value))}
                className="px-2 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 text-[11px]"
              >
                <option value={0}>غير محدد</option>
                <option value={15}>15 دقيقة</option>
                <option value={30}>30 دقيقة</option>
                <option value={45}>45 دقيقة</option>
                <option value={60}>ساعة</option>
              </select>
            </div>
          </div>

          {/* Date selector + barber filter */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-400">تاريخ الطابور:</span>
              <input
                type="date"
                value={queueDate}
                max={getTripoliToday()}
                onChange={(e) => onChangeQueueDate(e.target.value || getTripoliToday())}
                className="px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-100"
              />
            </div>

            {activeBarbers.length > 1 && (
              <select
                value={barberFilter}
                onChange={(e) => setBarberFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-100"
              >
                <option value="all">كل الحلاقين</option>
                {barbers.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
              <p className="text-xs text-slate-400">الحجوزات</p>
              <p className="text-xl font-bold mt-1 tabular-nums">
                {scopedAppointments.filter((a) => a.status !== 'cancelled').length}
              </p>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3">
              <p className="text-xs text-slate-400">انتظار</p>
              <p className="text-xl font-bold mt-1 tabular-nums text-amber-400">{waitingCount}</p>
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
                { id: 'no_show', label: 'لم يحضر' },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setQueueFilter(f.id as typeof queueFilter)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
                    queueFilter === f.id
                      ? 'bg-slate-900 border border-slate-700 text-slate-100'
                      : 'text-slate-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleSound}
                title={soundEnabled ? 'كتم التنبيه الصوتي' : 'تفعيل التنبيه الصوتي'}
                aria-label={soundEnabled ? 'كتم التنبيه الصوتي' : 'تفعيل التنبيه الصوتي'}
                className={`px-2 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1 transition-colors ${
                  soundEnabled
                    ? 'bg-amber-400/15 border-amber-400/50 text-amber-300'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
              >
                {soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setConfirmState({
                    title: 'تصفير عداد التذاكر',
                    message: 'هل تريد تصفير عداد التذاكر ليبدأ من الرقم 1؟',
                    confirmLabel: 'تصفير العداد',
                    tone: 'warning',
                    onConfirm: () => onResetCounter(),
                  });
                }}
                className="px-2.5 py-1.5 rounded-xl bg-slate-900 border border-slate-700 hover:border-amber-400/60 text-slate-200 text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
                title="تصفير عداد التذاكر ليبدأ من 1"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                تصفير العداد
              </button>
              <button
                onClick={() => setWalkinOpen((o) => !o)}
                className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1"
              >
                <UserPlus className="w-3.5 h-3.5" />
                زبون حضوري
              </button>
            </div>
          </div>

          {/* Walk-in panel */}
          {walkinOpen && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
              <p className="text-xs font-bold">إضافة زبون حضوري للطابور</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={walkinName}
                  onChange={(e) => setWalkinName(e.target.value)}
                  placeholder="اسم الزبون"
                  className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                />
                <input
                  type="tel"
                  value={walkinPhone}
                  onChange={(e) => setWalkinPhone(e.target.value)}
                  placeholder="رقم الهاتف (اختياري)"
                  className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                />
                <select
                  value={walkinBarberId}
                  onChange={(e) => setWalkinBarberId(e.target.value)}
                  className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                >
                  <option value="any">أي حلاق متاح (الأسرع)</option>
                  {activeBarbers.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                  <span>عدد الأطفال:</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setWalkinKids((c) => Math.max(0, c - 1))}
                      className="w-6 h-6 rounded-lg bg-slate-900 border border-slate-700"
                    >
                      -
                    </button>
                    <span className="font-bold tabular-nums">{walkinKids}</span>
                    <button
                      type="button"
                      onClick={() => setWalkinKids((c) => Math.min(4, c + 1))}
                      className="w-6 h-6 rounded-lg bg-amber-400 text-slate-950 font-bold"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeServices.map((s) => {
                  const chosen = (
                    walkinServiceIds.length > 0
                      ? walkinServiceIds
                      : activeServices[0]
                      ? [activeServices[0].id]
                      : []
                  ).includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleWalkinService(s.id)}
                      className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border ${
                        chosen
                          ? 'bg-amber-400/20 border-amber-400 text-amber-300'
                          : 'bg-slate-950 border-slate-800 text-slate-300'
                      }`}
                    >
                      {s.name} ({s.price} د.ل)
                    </button>
                  );
                })}
              </div>
              <button
                disabled={isBusy}
                onClick={() => void submitWalkin()}
                className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
              >
                {isBusy ? 'جاري الإضافة...' : 'إضافة إلى الطابور'}
              </button>
            </div>
          )}

          {/* Queue cards */}
          <div className="space-y-2.5">
            {filteredQueue.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 text-center text-xs text-slate-400">
                لا توجد حجوزات في هذه القائمة لهذا اليوم.
              </div>
            ) : (
              filteredQueue.map((a) => {
                const st = APPOINTMENT_STATUS_META[a.status];
                const remMin = a.status === 'waiting' ? getRemainingMin(a.called_at) : null;
                const waUrl = buildWhatsAppUrl(
                  a.customer_phone,
                  `مرحباً ${a.customer_name}، من ${salon.name}: حان دورك الآن (تذكرة #${a.ticket_number}) لدى ${a.barber_name}. مهلة الحضور ${salon.grace_minutes} دقائق.`
                );
                return (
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
                          {a.is_walkin && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                              حضوري
                            </span>
                          )}
                          {a.kids_count > 0 && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-amber-400/10 border border-amber-400/40 text-amber-300">
                              {kidsLabel(a.kids_count)}
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {a.service_name} ({a.total_price} د.ل) • الحلاق: {a.barber_name} •{' '}
                          <span dir="ltr">{a.customer_phone}</span>
                        </p>
                        {remMin !== null && (
                          <p
                            className={`text-[11px] font-bold mt-1 ${
                              remMin <= 0 ? 'text-rose-400' : 'text-sky-400'
                            }`}
                          >
                            {remMin <= 0
                              ? 'انتهت مهلة الحضور!'
                              : `تم النداء — متبقي ~${remMin} د من المهلة`}
                          </p>
                        )}
                      </div>
                      <span className={`text-xs font-semibold shrink-0 ${st.colorClass}`}>
                        {st.label}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {a.status === 'waiting' && (
                        <>
                          <button
                            onClick={() => void onUpdateStatus(a.id, 'in_progress')}
                            className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold"
                          >
                            بدء الحلاقة
                          </button>
                          {isV2 && (
                            <>
                              <button
                                onClick={() => void onCallAppointment(a.id)}
                                className="px-2.5 py-1.5 rounded-xl bg-sky-500/15 border border-sky-500/40 text-sky-300 text-xs font-semibold flex items-center gap-1"
                              >
                                <PhoneCall className="w-3 h-3" />
                                نداء
                              </button>
                              <button
                                onClick={() => void onPostponeAppointment(a.id)}
                                className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-200 text-xs font-semibold flex items-center gap-1"
                              >
                                <ArrowDown className="w-3 h-3" />
                                تأجيل
                              </button>
                              <button
                                onClick={() => void onUpdateStatus(a.id, 'no_show')}
                                className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-orange-500/40 text-orange-400 text-xs font-semibold"
                              >
                                لم يحضر
                              </button>
                            </>
                          )}
                          <button
                            onClick={() => void onUpdateStatus(a.id, 'cancelled')}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-rose-400 text-xs font-semibold"
                          >
                            إلغاء
                          </button>
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center gap-1"
                            >
                              <MessageCircle className="w-3 h-3" />
                              واتساب
                            </a>
                          )}
                          {a.customer_phone && (
                            <>
                              <a
                                href={`tel:${a.customer_phone}`}
                                className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-sky-400/50 text-sky-300 text-xs font-semibold flex items-center gap-1"
                              >
                                <PhoneCall className="w-3 h-3" />
                                اتصال
                              </a>
                              <button
                                type="button"
                                onClick={() => {
                                  if (navigator.clipboard) {
                                    void navigator.clipboard.writeText(a.customer_phone).then(() => {
                                      onToast('تم نسخ رقم الهاتف');
                                    });
                                  }
                                }}
                                title="نسخ رقم الهاتف"
                                className="px-2 py-1.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-amber-400/50 text-slate-300 text-xs font-semibold flex items-center gap-1"
                              >
                                <Copy className="w-3 h-3" />
                                نسخ
                              </button>
                            </>
                          )}
                        </>
                      )}

                      {a.status === 'in_progress' && (
                        <>
                          <button
                            onClick={() => void onUpdateStatus(a.id, 'done')}
                            className="px-3 py-1.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold"
                          >
                            إتمام الخدمة
                          </button>
                          <button
                            onClick={() => void onUpdateStatus(a.id, 'waiting')}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-slate-300 text-xs font-semibold flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" />
                            إرجاع للانتظار
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* BARBERS TAB */}
      {tab === 'barbers' && (
        <div className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-400" />
              {editingBarberId ? 'تعديل بيانات الحلاق' : 'إضافة حلاق جديد'}
            </h3>
            {!isV2 && (
              <p className="text-xs text-amber-300">
                تتطلب إدارة الحلاقين تشغيل ملف supabase/schema.sql المحدّث في Supabase.
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={barberNameInput}
                onChange={(e) => setBarberNameInput(e.target.value)}
                placeholder="اسم الحلاق"
                className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
              />
              <input
                type="text"
                value={barberRoleInput}
                onChange={(e) => setBarberRoleInput(e.target.value)}
                placeholder="التخصص (مثلاً: حلاق أول)"
                className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
              />
            </div>
            <div className="flex gap-2">
              <button
                disabled={isBusy}
                onClick={() => void submitBarber()}
                className="flex-1 py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
              >
                {editingBarberId ? 'حفظ التعديل' : 'إضافة الحلاق'}
              </button>
              {editingBarberId && (
                <button
                  onClick={() => {
                    setEditingBarberId(null);
                    setBarberNameInput('');
                    setBarberRoleInput('حلاق');
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                >
                  إلغاء
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            {barbers.map((b) => (
              <div
                key={b.id}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="text-sm font-bold flex items-center gap-2">
                    <span>{b.name}</span>
                    {!b.active && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400">
                        موقوف
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                    <span>{b.role}</span>
                    <span>•</span>
                    <span className="text-amber-400 inline-flex items-center gap-0.5">
                      <Star className="w-3 h-3 fill-amber-400" />
                      {(b.rating_count ?? 0) > 0
  ? `${Number(b.rating).toFixed(1)} (${b.rating_count})`
  : 'جديد'}
                    </span>
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setEditingBarberId(b.id);
                      setBarberNameInput(b.name);
                      setBarberRoleInput(b.role);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs font-semibold"
                  >
                    تعديل
                  </button>
                  <button
                    onClick={() => void onToggleBarber(b.id, !b.active)}
                    className={`px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs font-semibold ${
                      b.active ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    {b.active ? 'إيقاف' : 'تفعيل'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SERVICES TAB */}
      {tab === 'services' && (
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
                min="1"
                value={svcPrice}
                onChange={(e) => setSvcPrice(e.target.value)}
                placeholder="السعر (د.ل)"
                className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
              />
              <input
                type="number"
                min="1"
                value={svcDuration}
                onChange={(e) => setSvcDuration(e.target.value)}
                placeholder="المدة (دقيقة)"
                className="px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
              />
            </div>
            <div className="flex gap-2">
              <button
                disabled={isBusy}
                onClick={() => void submitService()}
                className="flex-1 py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
              >
                {isBusy ? 'جاري الحفظ...' : 'حفظ الخدمة'}
              </button>
              {editingServiceId && (
                <button
                  onClick={() => {
                    setEditingServiceId(null);
                    setSvcName('');
                    setSvcPrice('');
                    setSvcDuration('');
                  }}
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                >
                  إلغاء
                </button>
              )}
            </div>
          </div>

          {/* Kids haircut pricing (stored on salon settings) */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold">حلاقة الأطفال</h3>
                <p className="text-[11px] text-slate-400">
                  {salon.kids_price > 0
                    ? 'تظهر للزبون كعدّاد مستقل عند الحجز'
                    : 'معطّلة — لا تظهر للزبون عند الحجز'}
                </p>
              </div>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  const isCurrentlyEnabled = salon.kids_price > 0;
                  if (isCurrentlyEnabled) {
                    lastKidsPriceRef.current = salon.kids_price;
                  }
                  void onSaveSettings({
                    name: salon.name,
                    phone: salon.phone,
                    kids_price: isCurrentlyEnabled ? 0 : Math.max(1, lastKidsPriceRef.current),
                    kids_duration: Math.max(1, Number(settingsKidsDuration) || 15),
                    grace_minutes: salon.grace_minutes,
                    working_hours: salon.working_hours ?? {
                      open: settingsOpenTime,
                      close: settingsCloseTime,
                    },
                  });
                  setSettingsDraft((prev) => {
                    const next = { ...prev };
                    delete next.kidsPrice;
                    return next;
                  });
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors disabled:opacity-50 ${
                  salon.kids_price > 0
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-950 border-slate-700 text-slate-400'
                }`}
              >
                {salon.kids_price > 0 ? 'مفعّلة' : 'معطّلة'}
              </button>
            </div>
            {salon.kids_price > 0 && (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">سعر حلاقة الأطفال (د.ل)</label>
                    <input
                      type="number"
                      min="1"
                      value={settingsKidsPrice}
                      onChange={(e) => setSettingsField('kidsPrice', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400 block mb-1">مدة حلاقة الطفل (دقيقة)</label>
                    <input
                      type="number"
                      min="1"
                      value={settingsKidsDuration}
                      onChange={(e) => setSettingsField('kidsDuration', e.target.value)}
                      className="w-full px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                    />
                  </div>
                </div>
                <button
                  disabled={isBusy}
                  onClick={() => {
                    const nextPrice = Math.max(1, Number(settingsKidsPrice) || 15);
                    lastKidsPriceRef.current = nextPrice;
                    void onSaveSettings({
                      name: salon.name,
                      phone: salon.phone,
                      kids_price: nextPrice,
                      kids_duration: Math.max(1, Number(settingsKidsDuration) || 15),
                      grace_minutes: salon.grace_minutes,
                      working_hours: salon.working_hours ?? {
                        open: settingsOpenTime,
                        close: settingsCloseTime,
                      },
                    });
                    setSettingsDraft((prev) => {
                      const next = { ...prev };
                      delete next.kidsPrice;
                      delete next.kidsDuration;
                      return next;
                    });
                  }}
                  className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
                >
                  {isBusy ? 'جاري الحفظ...' : 'حفظ سعر ومدة الأطفال'}
                </button>
              </>
            )}
          </div>

          <div className="space-y-2.5">
            {activeServices.map((s) => (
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
                    onClick={() => {
                      setConfirmState({
                        title: 'حذف الخدمة',
                        message: `هل تريد حذف خدمة «${s.name}»؟`,
                        confirmLabel: 'حذف',
                        tone: 'danger',
                        onConfirm: () => onDeleteService(s.id),
                      });
                    }}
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

      {/* REPORTS TAB */}
      {tab === 'reports' && (
        <div className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-bold">تقارير المبيعات والطابور</h3>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={reportDays}
                onChange={(e) => setReportDays(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
              >
                <option value={7}>آخر 7 أيام</option>
                <option value={14}>آخر 14 يوماً</option>
                <option value={30}>آخر 30 يوماً</option>
              </select>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `ملخص اليوم — ${salon.name}\nالتاريخ: ${getTripoliToday()}\nالزبائن المكتملون: ${doneAppointments.length}\nإجمالي الدخل: ${totalRevenue} د.ل`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-1 hover:bg-emerald-500/25 transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                واتساب
              </a>
              <button
                onClick={handleExportCsv}
                className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            </div>
          </div>

          {!isV2 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 text-xs text-slate-300 text-center space-y-2">
              <p>يتم تصدير حجوزات اليوم المعروضة حالياً بصيغة CSV.</p>
              <p className="text-amber-300">
                لتفعيل التقارير التاريخية اليومية وحسب الحلاق، شغّل ملف supabase/schema.sql المحدّث في Supabase.
              </p>
            </div>
          ) : reports ? (
            <>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
                <h4 className="text-xs font-bold text-slate-300">الإيراد حسب الحلاق</h4>
                {reports.by_barber.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد بيانات مكتملة خلال هذه الفترة.</p>
                ) : (
                  reports.by_barber.map((b) => (
                    <div
                      key={b.barber_name}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                    >
                      <div>
                        <p className="font-bold">{b.barber_name}</p>
                        <p className="text-slate-400">
                          {b.done_count} مكتمل • {b.no_show_count} لم يحضر
                        </p>
                      </div>
                      <span className="font-black text-amber-400 tabular-nums">{b.revenue} د.ل</span>
                    </div>
                  ))
                )}
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5">
                <h4 className="text-xs font-bold text-slate-300">ملخص الأيام</h4>
                {reports.daily.length === 0 ? (
                  <p className="text-xs text-slate-500">لا توجد بيانات بعد.</p>
                ) : (
                  reports.daily.map((d) => (
                    <div
                      key={d.queue_date}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs"
                    >
                      <div>
                        <p className="font-bold tabular-nums">{d.queue_date}</p>
                        <p className="text-slate-400">
                          مكتمل: {d.done_count} • ملغي: {d.cancelled_count} • لم يحضر: {d.no_show_count}
                        </p>
                      </div>
                      <span className="font-black text-emerald-400 tabular-nums">
                        {d.revenue} د.ل
                      </span>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 text-center text-xs text-slate-400">
              جاري تحميل التقارير...
            </div>
          )}
        </div>
      )}

      {/* REAL QR TAB */}
      {tab === 'qr' && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 text-center space-y-4 print:bg-white print:text-black">
          <div>
            <h3 className="text-base font-bold">{salon.name}</h3>
            <p className="text-xs text-slate-400 mt-1">
              اطبع الرمز وضعه في الصالون لينضم الزبائن مباشرة لطابورك بكاميرا الهاتف
            </p>
          </div>
          <div className="mx-auto w-52 h-52 bg-white p-3 rounded-2xl shadow-lg">
            <QrCodeSvg value={shareUrl} size={320} onDataUrlReady={setQrDataUrl} />
          </div>
          <p className="text-xs text-slate-400 font-mono break-all" dir="ltr">
            {shareUrl}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 print:hidden">
            <button
              onClick={() => void handleCopyLink()}
              className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold flex items-center gap-1.5"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'تم النسخ' : 'نسخ الرابط'}
            </button>
            <button
              onClick={handleDownloadQr}
              className="px-3.5 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              تحميل PNG
            </button>
            <button
              onClick={() => window.print()}
              className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              طباعة
            </button>
          </div>
        </div>
      )}

      {/* SETTINGS TAB */}
      {tab === 'settings' && (
        <div className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold">إعدادات الصالون</h3>
            <div className="space-y-2.5">
              <div>
                <label className="text-xs text-slate-400 block mb-1">اسم الصالون</label>
                <input
                  type="text"
                  value={settingsName}
                  onChange={(e) => setSettingsField('name', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">رقم هاتف الصالون</label>
                <input
                  type="tel"
                  value={settingsPhone}
                  onChange={(e) => setSettingsField('phone', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="text-xs text-slate-400 block mb-1">مهلة التأخير (د)</label>
                  <input
                    type="number"
                    min="1"
                    max="60"
                    value={settingsGrace}
                    onChange={(e) => setSettingsField('grace', e.target.value)}
                    className="w-full px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">بداية الدوام</label>
                  <input
                    type="time"
                    value={settingsOpenTime}
                    onChange={(e) => setSettingsField('openTime', e.target.value)}
                    className="w-full px-2 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">نهاية الدوام</label>
                  <input
                    type="time"
                    value={settingsCloseTime}
                    onChange={(e) => setSettingsField('closeTime', e.target.value)}
                    className="w-full px-2 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                  />
                </div>
              </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label htmlFor="settings-day-off" className="text-xs text-slate-400 block mb-1">
                    يوم العطلة الأسبوعية
                  </label>
                  <select
                    id="settings-day-off"
                    value={settingsDayOff}
                    onChange={(e) => setSettingsField('dayOff', e.target.value)}
                    className="w-full px-2.5 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                  >
                    {Object.entries(DAY_OFF_LABELS).map(([key, label]) => (
                      <option key={key || 'none'} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                {settingsDayOff !== 'friday' && (
                  <>
                    <div>
                      <label htmlFor="settings-fri-open" className="text-xs text-slate-400 block mb-1">
                        بداية دوام الجمعة (اختياري)
                      </label>
                      <input
                        id="settings-fri-open"
                        type="time"
                        value={settingsFridayOpen}
                        onChange={(e) => setSettingsField('fridayOpen', e.target.value)}
                        className="w-full px-2 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                      />
                    </div>
                    <div>
                      <label htmlFor="settings-fri-close" className="text-xs text-slate-400 block mb-1">
                        نهاية دوام الجمعة (اختياري)
                      </label>
                      <input
                        id="settings-fri-close"
                        type="time"
                        value={settingsFridayClose}
                        onChange={(e) => setSettingsField('fridayClose', e.target.value)}
                        className="w-full px-2 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                      />
                    </div>
                  </>
                )}
              </div>
              {isV2 && (
                <div>
                  <label className="text-xs text-slate-400 block mb-1">
                    تغيير رمز PIN السري (اتركه فارغاً للإبقاء على الحالي)
                  </label>
                  <input
                    type="password"
                    value={settingsNewPin}
                    onChange={(e) => setSettingsNewPin(e.target.value)}
                    placeholder="رمز PIN جديد (4 خانات على الأقل)"
                    className="w-full px-3 py-2 rounded-xl text-sm bg-slate-950 border border-slate-800"
                  />
                </div>
              )}
            </div>
            <button
              disabled={isBusy}
              onClick={() => {
                void onSaveSettings({
                  name: settingsName.trim() || salon.name,
                  phone: settingsPhone.trim() || salon.phone,
                  kids_price: Math.max(0, Number(settingsKidsPrice) || 0),
                  kids_duration: Math.max(1, Number(settingsKidsDuration) || 15),
                  grace_minutes: Math.min(60, Math.max(1, Number(settingsGrace) || 10)),
                  working_hours: {
  open: settingsOpenTime,
  close: settingsCloseTime,
  ...(settingsDayOff ? { day_off: settingsDayOff } : {}),
  ...(settingsDayOff !== 'friday' && settingsFridayOpen && settingsFridayClose
    ? { friday_open: settingsFridayOpen, friday_close: settingsFridayClose }
    : {}),
},
                  new_pin: settingsNewPin.trim() || undefined,
                });
                setSettingsDraft({});
                setSettingsNewPin('');
              }}
              className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
            >
              {isBusy ? 'جاري الحفظ...' : 'حفظ التغييرات'}
            </button>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-bold">تسجيل الخروج</p>
              <p className="text-xs text-slate-400">إنهاء الجلسة والعودة لشاشة دخول الحلاق</p>
            </div>
            <button
              onClick={onLogout}
              className="px-3 py-1.5 rounded-xl border border-rose-500/50 text-rose-400 text-xs font-bold flex items-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              خروج
            </button>
          </div>
        </div>
      )}
      <ConfirmModal
        state={confirmState}
        busy={isBusy}
        onClose={() => setConfirmState(null)}
      />
    </main>
  );
};
