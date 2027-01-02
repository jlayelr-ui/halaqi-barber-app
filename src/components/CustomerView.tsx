import React, { useMemo, useState } from 'react';
import {
  Search,
  QrCode,
  ChevronRight,
  Plus,
  Minus,
  AlertCircle,
  Check,
  Sparkles,
  KeyRound,
  Star,
  Clock,
} from 'lucide-react';
import type {
  Appointment,
  Barber,
  QueueItemPublic,
  ReviewItem,
  Salon,
  Service,
} from '../types';
import { DAY_OFF_LABELS, SALON_STATUS_META, formatTimeAr, kidsLabel, waitingCountLabel } from '../types';
import { normalizeLibyanPhone } from '../lib/phone';
import {
  loadCustomerProfile,
  loadRecentSalonIds,
  saveCustomerProfile,
  saveRecentSalonId,
} from '../lib/storage';
import { TicketCard } from './TicketCard';

interface Props {
  screen: 'search' | 'salon';
  tab: 'book' | 'my';
  onScreenChange: (s: 'search' | 'salon') => void;
  onTabChange: (t: 'book' | 'my') => void;
  salons: Salon[];
  waitingCounts: Record<string, number>;
  isConnecting: boolean;
  isBusy: boolean;
  salon: Salon;
  barbers: Barber[];
  services: Service[];
  publicQueue: QueueItemPublic[];
  reviews: ReviewItem[];
  myAppointments: Appointment[];
  hasServerNotifications?: boolean;
  onSelectSalon: (salon: Salon) => void;
  onOpenQrScanner: () => void;
  onBook: (payload: {
    barberId: string | 'any';
    serviceIds: string[];
    kidsCount: number;
    customerName: string;
    customerPhone: string;
  }) => Promise<boolean>;
  onCancel: (appointment: Appointment) => void;
  onLookupTicket: (phone: string, ticketNumber: number) => Promise<boolean>;
  onSubmitReview: (appointment: Appointment, rating: number, comment: string) => Promise<void>;
}

export const CustomerView: React.FC<Props> = ({
  screen,
  tab,
  onScreenChange,
  onTabChange,
  salons,
  waitingCounts,
  isConnecting,
  isBusy,
  salon,
  barbers,
  services,
  publicQueue,
  reviews,
  myAppointments,
  hasServerNotifications = false,
  onSelectSalon,
  onOpenQrScanner,
  onBook,
  onCancel,
  onLookupTicket,
  onSubmitReview,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [selectedBarberId, setSelectedBarberId] = useState<string>('any');
  const [kidsCount, setKidsCount] = useState(0);
  const [custName, setCustName] = useState(() => loadCustomerProfile().name);
  const [custPhone, setCustPhone] = useState(() => loadCustomerProfile().phone);
  const [formError, setFormError] = useState<string | null>(null);

  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverPhone, setRecoverPhone] = useState('');
  const [recoverTicket, setRecoverTicket] = useState('');
  const [recentSalonIds, setRecentSalonIds] = useState<string[]>(() => loadRecentSalonIds());
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handlePickSalon = (item: Salon) => {
    setRecentSalonIds(saveRecentSalonId(item.id));
    onSelectSalon(item);
  };

  const activeBarbers = useMemo(() => barbers.filter((b) => b.active), [barbers]);
  const activeServices = useMemo(() => services.filter((s) => s.active), [services]);

  const effectiveServiceIds = useMemo(() => {
    const valid = selectedServiceIds.filter((id) => activeServices.some((s) => s.id === id));
    if (valid.length > 0) return valid;
    return activeServices[0] ? [activeServices[0].id] : [];
  }, [selectedServiceIds, activeServices]);

  const selectedServices = useMemo(
    () => activeServices.filter((s) => effectiveServiceIds.includes(s.id)),
    [activeServices, effectiveServiceIds]
  );

  const toggleService = (id: string) => {
    setSelectedServiceIds((prev) => {
      const base = prev.length > 0 ? prev.filter((x) => activeServices.some((s) => s.id === x)) : effectiveServiceIds;
      if (base.includes(id)) {
        if (base.length <= 1) return base;
        return base.filter((x) => x !== id);
      }
      return [...base, id];
    });
  };

  // Accurate per-barber waiting count & duration
  const perBarberStats = useMemo(() => {
    const map: Record<string, { waitingCount: number; waitMinutes: number }> = {};
    for (const b of activeBarbers) {
      map[b.id] = { waitingCount: 0, waitMinutes: 0 };
    }
    for (const q of publicQueue) {
      if (q.status !== 'waiting') continue;
      if (q.barber_id && map[q.barber_id]) {
        map[q.barber_id].waitingCount += 1;
        map[q.barber_id].waitMinutes += q.duration_minutes;
      }
    }
    return map;
  }, [activeBarbers, publicQueue]);

  const totalWaiting = useMemo(
    () => publicQueue.filter((q) => q.status === 'waiting').length,
    [publicQueue]
  );

  // Realistic estimated wait in multi-barber salon = minimum wait across active barbers
  const salonEstWait = useMemo(() => {
    if (totalWaiting === 0) return 0;
    if (activeBarbers.length <= 1) {
      return publicQueue
        .filter((q) => q.status === 'waiting')
        .reduce((sum, q) => sum + q.duration_minutes, 0);
    }
    return Math.min(...activeBarbers.map((b) => perBarberStats[b.id]?.waitMinutes ?? 0));
  }, [activeBarbers, perBarberStats, publicQueue, totalWaiting]);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const normSearchPhone = normalizeLibyanPhone(searchQuery);
  const isFullPhoneEntered = normSearchPhone.length >= 9;
  const isNameSearch = trimmedQuery.length >= 2 && !/^\d[\d\s\-+]*$/.test(trimmedQuery);
  const isSearchActive = isFullPhoneEntered || isNameSearch;

  const visibleSalons = useMemo(() => {
    if (isFullPhoneEntered) {
      return salons.filter((s) => normalizeLibyanPhone(s.phone) === normSearchPhone);
    }
    if (isNameSearch) {
      return salons.filter((s) => s.name.toLowerCase().includes(trimmedQuery));
    }
    return [];
  }, [salons, isFullPhoneEntered, normSearchPhone, isNameSearch, trimmedQuery]);

  const recentSalons = useMemo(
    () =>
      recentSalonIds
        .map((id) => salons.find((s) => s.id === id))
        .filter((s): s is Salon => Boolean(s))
        .slice(0, 2),
    [recentSalonIds, salons]
  );

  const activeMyTickets = useMemo(
    () => myAppointments.filter((a) => a.status === 'waiting' || a.status === 'in_progress'),
    [myAppointments]
  );

  const statusMeta = SALON_STATUS_META[salon.status] || SALON_STATUS_META.open;
  const isBookingOpen = salon.status === 'open';
  const totalPrice =
    selectedServices.reduce((sum, s) => sum + s.price, 0) + kidsCount * salon.kids_price;
  const totalDuration =
    selectedServices.reduce((sum, s) => sum + s.duration, 0) + kidsCount * salon.kids_duration;

  const selectedBarberObj = useMemo(() => {
    if (selectedBarberId === 'any') return null;
    return activeBarbers.find((b) => b.id === selectedBarberId) || activeBarbers[0] || null;
  }, [selectedBarberId, activeBarbers]);

  const handleOpenConfirm = () => {
    const trimmedName = custName.trim();
    const normalizedPhone = normalizeLibyanPhone(custPhone);
    if (!trimmedName) {
      setFormError('يرجى إدخال اسمك الكامل قبل تأكيد الحجز.');
      return;
    }
    if (normalizedPhone.length < 9) {
      setFormError('يرجى إدخال رقم هاتف صحيح (مثال: 09XXXXXXXX).');
      return;
    }
    setFormError(null);
    setConfirmOpen(true);
  };

  const handleConfirm = async () => {
    const ok = await onBook({
      barberId: selectedBarberId === 'any' && activeBarbers.length > 1 ? 'any' : selectedBarberObj?.id ?? 'any',
      serviceIds: effectiveServiceIds,
      kidsCount,
      customerName: custName,
      customerPhone: custPhone,
    });
    if (ok) {
      saveCustomerProfile({ name: custName, phone: custPhone });
      setKidsCount(0);
      setSelectedServiceIds([]);
      setFormError(null);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(recoverTicket, 10);
    if (!recoverPhone.trim() || Number.isNaN(num)) return;
    const ok = await onLookupTicket(recoverPhone, num);
    if (ok) {
      setRecoverOpen(false);
      setRecoverPhone('');
      setRecoverTicket('');
      onTabChange('my');
    }
  };

  const computeTicketWait = (appt: Appointment) => {
    if (appt.ahead_count !== undefined && appt.est_minutes !== undefined) {
      return { aheadCount: appt.ahead_count, estMinutes: appt.est_minutes };
    }
    const ahead = publicQueue.filter(
      (q) =>
        q.status === 'waiting' &&
        (!appt.barber_id || q.barber_id === appt.barber_id) &&
        (q.sort_order < appt.sort_order ||
          (q.sort_order === appt.sort_order && q.ticket_number < appt.ticket_number))
    );
    return {
      aheadCount: ahead.length,
      estMinutes: ahead.reduce((s, q) => s + q.duration_minutes, 0),
    };
  };

  if (screen === 'search') {
    const renderSalonCard = (item: Salon, isRecent = false) => {
      const itemMeta = SALON_STATUS_META[item.status] || SALON_STATUS_META.open;
      const waitingCount = waitingCounts[item.id] ?? item.waiting_count ?? 0;
      const isOpen = item.status === 'open';
      return (
        <button
          key={item.id}
          disabled={isBusy}
          onClick={() => handlePickSalon(item)}
          className={`w-full text-right bg-slate-900 border rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors disabled:opacity-60 ${
            isRecent
              ? 'border-amber-400/30 hover:border-amber-400/70'
              : 'border-slate-800 hover:border-amber-400/60'
          }`}
        >
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold">{item.name}</span>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-950 border border-slate-800 ${itemMeta.colorClass}`}
              >
                {itemMeta.badge}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap text-xs text-slate-400">
              <span className="font-mono inline-block" dir="ltr">
                {item.phone}
              </span>
              <span>•</span>
              <span className="text-amber-300 font-semibold">
                {waitingCount === 0 ? 'متاح فوراً' : `المنتظرين: ${waitingCountLabel(waitingCount)}`}
              </span>
            </div>
          </div>
          <span
            className={`shrink-0 px-3 py-2 rounded-xl text-xs font-bold ${
              isRecent && isOpen
                ? 'bg-amber-400 text-slate-950'
                : 'bg-slate-950 border border-slate-800 text-slate-100'
            }`}
          >
            {isRecent && isOpen ? 'حجز فوري' : 'دخول'}
          </span>
        </button>
      );
    };

    return (
      <section className="space-y-4">
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold">إبحث على حلاقك المفضل</h2>
            <p className="text-xs text-slate-400 mt-1">
              أدخل رقم هاتف الحلاق أو اسم الصالون أو امسح رمز QR للدخول مباشرة إلى طابوره.
            </p>
          </div>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="رقم الهاتف أو اسم الصالون"
                className="w-full pr-9 pl-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
              />
            </div>
            <button
              onClick={onOpenQrScanner}
              className="px-3.5 py-2.5 rounded-xl bg-amber-400 text-slate-950 flex items-center gap-1.5 text-xs font-bold shrink-0"
            >
              <QrCode className="w-4 h-4" />
              QR
            </button>
          </div>
        </div>

        {!isSearchActive && recentSalons.length > 0 && (
          <div className="space-y-2.5">
            <p className="text-xs font-bold text-slate-400 px-1 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              آخر صالون زرته
            </p>
            {recentSalons.map((item) => renderSalonCard(item, true))}
          </div>
        )}

        {isSearchActive && (
          <div className="space-y-2.5">
            {visibleSalons.length > 0 ? (
              visibleSalons.map((item) => renderSalonCard(item, false))
            ) : (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 text-center text-xs text-slate-400">
                {isConnecting
                  ? 'جاري البحث في قاعدة البيانات...'
                  : 'لم يتم العثور على صالون مطابق لبحثك.'}
              </div>
            )}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={() => onScreenChange('search')}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs font-semibold"
        >
          <ChevronRight className="w-3.5 h-3.5" />
          بحث آخر
        </button>
        <div className="flex gap-1.5">
          <button
            onClick={() => onTabChange('book')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
              tab === 'book'
                ? 'bg-slate-900 border border-slate-700 text-slate-100'
                : 'text-slate-400'
            }`}
          >
            الطابور
          </button>
          <button
            onClick={() => onTabChange('my')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 ${
              tab === 'my'
                ? 'bg-slate-900 border border-slate-700 text-slate-100'
                : 'text-slate-400'
            }`}
          >
            تذكرتي
            {activeMyTickets.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-amber-400 text-slate-950 font-bold">
                {activeMyTickets.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {tab === 'book' ? (
        <div className="space-y-4">
          {/* Salon summary card */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1.5">
                <div>
                  <h2 className="text-base font-bold leading-snug">{salon.name}</h2>
                  <p className="text-xs text-slate-400 font-mono mt-0.5 inline-block" dir="ltr">
                    {salon.phone}
                  </p>
                </div>
                {salon.working_hours && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
                      <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                      <span>الدوام:</span>
                      <span dir="ltr" className="tabular-nums">
                        {salon.working_hours.open} - {salon.working_hours.close}
                      </span>
                    </span>
                    {salon.working_hours.day_off && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-300">
                        عطلة: {DAY_OFF_LABELS[salon.working_hours.day_off] || salon.working_hours.day_off}
                      </span>
                    )}
                    {salon.working_hours.day_off !== 'friday' &&
                      salon.working_hours.friday_open &&
                      salon.working_hours.friday_close && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300">
                          <span>الجمعة:</span>
                          <span dir="ltr" className="tabular-nums">
                            {salon.working_hours.friday_open} - {salon.working_hours.friday_close}
                          </span>
                        </span>
                      )}
                  </div>
                )}
              </div>
              <span
                className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold bg-slate-950 border border-slate-800 ${statusMeta.colorClass}`}
              >
                {statusMeta.badge}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800">
              <div className="bg-slate-950 rounded-2xl p-2.5 text-center">
                <p className="text-xs text-slate-400">في الانتظار</p>
                <p className="text-lg font-bold tabular-nums mt-0.5">{totalWaiting}</p>
              </div>
              <div className="bg-slate-950 rounded-2xl p-2.5 text-center">
                <p className="text-xs text-slate-400">
                  {activeBarbers.length > 1 ? 'أقرب دور متاح' : 'الانتظار المتوقع'}
                </p>
                <p className="text-lg font-bold tabular-nums text-amber-400 mt-0.5">
                  {totalWaiting === 0 || salonEstWait === 0 ? 'فوري' : `~${salonEstWait} د`}
                </p>
              </div>
            </div>
          </div>

          {!isBookingOpen && (
            <div className={`bg-slate-900 border ${statusMeta.borderClass} rounded-2xl p-4 text-center space-y-1`}>
              <p className={`text-sm font-bold ${statusMeta.colorClass}`}>{statusMeta.notice}</p>
              {salon.status_until && (
                <p className="text-xs text-slate-300">
                  العودة المتوقعة: الساعة{' '}
                  <strong className="tabular-nums">{formatTimeAr(salon.status_until)}</strong>
                </p>
              )}
            </div>
          )}

          {/* 1. Multi-service selection */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-sm font-bold">1. اختر الخدمة (يمكن اختيار أكثر من خدمة)</h3>
              <span className="text-[11px] text-amber-400 font-semibold">
                {selectedServices.length} محددة
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {activeServices.map((s) => {
                const selected = effectiveServiceIds.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleService(s.id)}
                    className={`relative text-right p-3.5 rounded-2xl border transition-all ${
                      selected
                        ? 'bg-amber-400/10 border-amber-400'
                        : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold flex items-center gap-1.5">
                        {selected && <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                        {s.name}
                      </span>
                      <span className="text-xs font-bold text-amber-400 tabular-nums">
                        {s.price} د.ل
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">{s.duration} دقيقة</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Barber selection + Any available (only for multi-barber salons) */}
          {activeBarbers.length > 1 && (
            <div className="space-y-2">
              <h3 className="text-sm font-bold px-1">2. اختر الحلاق</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedBarberId('any')}
                  className={`text-right p-3.5 rounded-2xl border flex items-center justify-between gap-2 transition-all sm:col-span-2 ${
                    selectedBarberId === 'any'
                      ? 'bg-amber-400/10 border-amber-400'
                      : 'bg-slate-900 border-slate-800'
                  }`}
                >
                  <div>
                    <p className="text-sm font-bold flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      أي حلاق متاح (الأسرع)
                    </p>
                    <p className="text-xs text-slate-400">
                      يتم توجيهك تلقائياً للحلاق الأقل انتظاراً الآن
                    </p>
                  </div>
                  <span className="text-xs font-bold text-amber-400 tabular-nums">
                    {salonEstWait === 0 ? 'فوري' : `~${salonEstWait} د`}
                  </span>
                </button>

                {activeBarbers.map((b) => {
                  const stats = perBarberStats[b.id] ?? { waitingCount: 0, waitMinutes: 0 };
                  const isSelected = selectedBarberId === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setSelectedBarberId(b.id)}
                      className={`text-right p-3.5 rounded-2xl border flex items-center justify-between gap-2 transition-all ${
                        isSelected
                          ? 'bg-amber-400/10 border-amber-400'
                          : 'bg-slate-900 border-slate-800'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-bold">{b.name}</p>
                        <p className="text-xs text-slate-400">
                          {b.role} • {stats.waitingCount} انتظار (
                          {stats.waitMinutes === 0 ? 'متاح' : `~${stats.waitMinutes} د`})
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-amber-400 shrink-0">
                        {(b.rating_count ?? 0) > 0 ? `★ ${Number(b.rating).toFixed(1)}` : 'جديد'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Kids counter (shown only when enabled by salon) */}
          {salon.kids_price > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold">هل تصطحب أطفالاً للحلاقة؟</p>
                <p className="text-xs text-slate-400 mt-0.5">
                  حلاقة الأطفال • {salon.kids_price} د.ل • {salon.kids_duration} دقيقة
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-label="إنقاص عدد الأطفال"
                  onClick={() => setKidsCount((c) => Math.max(0, c - 1))}
                  className="w-8 h-8 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-center"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-5 text-center text-sm font-bold tabular-nums">{kidsCount}</span>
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
          )}

          {/* 3. Customer info & confirm */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-3">
            <h3 className="text-sm font-bold">
              {activeBarbers.length > 1 ? '3.' : '2.'} بياناتك للانضمام للطابور
            </h3>
            <div className="space-y-2.5">
              <input
                type="text"
                value={custName}
                onChange={(e) => {
                  setCustName(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="الاسم الكامل"
                className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
              />
              <input
                type="tel"
                value={custPhone}
                onChange={(e) => {
                  setCustPhone(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="رقم الهاتف (09XXXXXXXX) — لاسترجاع تذكرتك"
                className="w-full px-3 py-2.5 rounded-xl text-sm bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
              />
              {formError && (
                <p className="text-xs text-rose-400 flex items-center gap-1.5 pt-0.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{formError}</span>
                </p>
              )}
            </div>

            <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-400 shrink-0">الملخص</span>
              <span className="font-semibold text-left">
                {selectedServices.map((s) => s.name).join(' + ')}
                {kidsCount > 0 ? ` • ${kidsLabel(kidsCount)}` : ''} •{' '}
                {selectedBarberId === 'any' && activeBarbers.length > 1
                  ? 'أي حلاق متاح'
                  : selectedBarberObj?.name}{' '}
                ({totalPrice} د.ل • ~{totalDuration} د)
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-slate-950/90 border border-amber-400/25 flex items-center gap-3">
              <span className="w-8 h-8 rounded-xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center shrink-0">
                <AlertCircle className="w-4 h-4 text-amber-400" />
              </span>
              <p className="text-xs text-slate-300 leading-relaxed">
                يرجى الحضور إلى الصالون{' '}
                <strong className="text-amber-300">قبل {salon.grace_minutes} دقائق</strong> من
                موعد دورك لضمان انسيابية الطابور.
              </p>
            </div>

            <button
              disabled={!isBookingOpen || isBusy}
              onClick={handleOpenConfirm}
              className="w-full py-3 rounded-2xl bg-amber-400 text-slate-950 text-sm font-bold disabled:opacity-40"
            >
              {isBusy ? 'جاري تأكيد الحجز...' : 'احجز دورك الآن'}
            </button>
          </div>

          {confirmOpen && (
            <div
              className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
              onClick={() => {
                if (!isBusy) setConfirmOpen(false);
              }}
              role="dialog"
              aria-modal="true"
              aria-labelledby="booking-confirm-title"
            >
              <div
                className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-2xl space-y-4 text-right"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="space-y-1">
                  <h3 id="booking-confirm-title" className="text-sm font-bold text-slate-100">
                    تأكيد الحجز
                  </h3>
                  <p className="text-xs text-slate-400">
                    راجع تفاصيل اختيارك قبل الانضمام إلى الطابور:
                  </p>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-slate-400 shrink-0">الصالون</span>
                    <span className="font-bold text-slate-100 text-left">{salon.name}</span>
                  </div>
                  <div className="flex items-start justify-between gap-3 pt-2 border-t border-slate-800/80">
                    <span className="text-slate-400 shrink-0">الخدمات</span>
                    <span className="font-semibold text-slate-100 text-left">
                      {selectedServices.map((s) => s.name).join(' + ')}
                      {kidsCount > 0 ? ` • ${kidsLabel(kidsCount)}` : ''}
                    </span>
                  </div>
                  {activeBarbers.length > 1 && (
                    <div className="flex items-start justify-between gap-3 pt-2 border-t border-slate-800/80">
                      <span className="text-slate-400 shrink-0">الحلاق</span>
                      <span className="font-semibold text-slate-100 text-left">
                        {selectedBarberId === 'any'
                          ? 'أي حلاق متاح (الأسرع)'
                          : selectedBarberObj?.name}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
                    <span className="text-slate-400 shrink-0">الإجمالي</span>
                    <span className="font-bold text-amber-400 tabular-nums">
                      {totalPrice} د.ل • ~{totalDuration} دقيقة
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      void handleConfirm().finally(() => setConfirmOpen(false));
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
                  >
                    {isBusy ? 'جاري التأكيد...' : 'تأكيد الحجز'}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setConfirmOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-300 hover:text-slate-100 disabled:opacity-50"
                  >
                    رجوع
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Recent Reviews */}
          {reviews.length > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 space-y-2.5">
              <h3 className="text-xs font-bold text-slate-300">آراء الزبائن</h3>
              <div className="space-y-2">
                {reviews.slice(0, 4).map((r) => (
                  <div key={r.id} className="p-3 rounded-2xl bg-slate-950 border border-slate-800 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-200">{r.barber_name || 'الحلاق'}</span>
                      <span className="text-amber-400 flex items-center gap-0.5 font-bold">
                        <Star className="w-3 h-3 fill-amber-400" />
                        {r.rating}
                      </span>
                    </div>
                    {r.comment && <p className="text-xs text-slate-400">{r.comment}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <p className="text-xs text-slate-400">تذاكرك المحفوظة</p>
            <button
              onClick={() => setRecoverOpen((o) => !o)}
              className="text-xs font-bold text-amber-400 flex items-center gap-1"
            >
              <KeyRound className="w-3.5 h-3.5" />
              استرجاع تذكرة
            </button>
          </div>

          {recoverOpen && (
            <form
              onSubmit={(e) => void handleRecover(e)}
              className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2.5"
            >
              <p className="text-xs text-slate-300 font-semibold">
                استرجع تذكرتك من جهاز آخر برقم هاتفك ورقم التذكرة:
              </p>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="tel"
                  value={recoverPhone}
                  onChange={(e) => setRecoverPhone(e.target.value)}
                  placeholder="09XXXXXXXX"
                  className="col-span-2 px-3 py-2 rounded-xl text-xs bg-slate-950 border border-slate-800"
                />
                <input
                  type="number"
                  value={recoverTicket}
                  onChange={(e) => setRecoverTicket(e.target.value)}
                  placeholder="#1"
                  className="px-3 py-2 rounded-xl text-xs bg-slate-950 border border-slate-800"
                />
              </div>
              <button
                type="submit"
                disabled={isBusy}
                className="w-full py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
              >
                بحث عن التذكرة
              </button>
            </form>
          )}

          {activeMyTickets.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-1">
              <p className="text-sm font-bold">لا توجد تذكرة حجز نشطة حالياً</p>
              <p className="text-xs text-slate-400">
                اختر خدمة وانضم إلى الطابور المباشر للحصول على تذكرتك.
              </p>
            </div>
          ) : (
            activeMyTickets.map((a) => {
              const { aheadCount, estMinutes } = computeTicketWait(a);
              return (
                <TicketCard
                  key={a.id}
                  appointment={a}
                  salonName={a.salon_name || salon.name}
                  salonPhone={a.salon_phone || salon.phone}
                  graceMinutes={a.grace_minutes ?? salon.grace_minutes}
                  aheadCount={aheadCount}
                  estMinutes={estMinutes}
                  hasServerNotifications={hasServerNotifications}
                  onCancel={onCancel}
                  onSubmitReview={onSubmitReview}
                />
              );
            })
          )}
        </div>
      )}
    </section>
  );
};
