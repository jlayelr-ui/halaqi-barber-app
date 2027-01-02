import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Bell, Clock, MessageCircle, Star, CheckCircle2 } from 'lucide-react';
import type { Appointment } from '../types';
import { APPOINTMENT_STATUS_META, kidsLabel } from '../types';
import { buildWhatsAppUrl } from '../lib/phone';
import { requestNotificationPermission, triggerDeviceNotification } from '../lib/notifications';
import { CUSTOMER_NOTIF_KEYS, loadStringSet, saveStringSet } from '../lib/storage';

function playAlertChime() {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([200, 100, 200]);
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch {
    // Ignore autoplay or audio errors
  }
}

interface Props {
  appointment: Appointment;
  salonName: string;
  salonPhone?: string;
  graceMinutes?: number;
  aheadCount: number;
  estMinutes: number;
  hasServerNotifications?: boolean;
  onCancel: (appointment: Appointment) => void;
  onSubmitReview: (appointment: Appointment, rating: number, comment: string) => Promise<void>;
}

function useCountdown(calledAt: string | null | undefined, graceMinutes: number, active: boolean) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!active || !calledAt) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [calledAt, active]);

  if (!active || !calledAt) return null;
  const deadline = new Date(calledAt).getTime() + graceMinutes * 60 * 1000;
  return Math.floor((deadline - nowMs) / 1000);
}

export const TicketCard: React.FC<Props> = ({
  appointment,
  salonName,
  salonPhone,
  graceMinutes = 10,
  aheadCount,
  estMinutes,
  hasServerNotifications = false,
  onCancel,
  onSubmitReview,
}) => {
  const st = APPOINTMENT_STATUS_META[appointment.status];
  const effectiveGrace = appointment.grace_minutes ?? graceMinutes;
  const remainingSec = useCountdown(
    appointment.called_at,
    effectiveGrace,
    appointment.status === 'waiting'
  );

  const alertedKeysRef = useRef<Set<string>>(loadStringSet(CUSTOMER_NOTIF_KEYS.alertedTickets));
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  useEffect(() => {
    if (appointment.status !== 'waiting') return;
    const alerted = alertedKeysRef.current;

    if (appointment.called_at) {
      const calledKey = `called:${appointment.id}:${appointment.called_at}`;
      if (!alerted.has(calledKey)) {
        alerted.add(calledKey);
        saveStringSet(CUSTOMER_NOTIF_KEYS.alertedTickets, alerted);
        playAlertChime();
        if (!hasServerNotifications) {
          triggerDeviceNotification(
            'دورك جاهز! ✂️',
            'تذكير بدورك عند الحلاق .',
            '/',
            `ticket-${appointment.id}`
          );
        }
      }
    } else if (aheadCount === 1) {
      const nextKey = `next:${appointment.id}`;
      if (!alerted.has(nextKey)) {
        alerted.add(nextKey);
        saveStringSet(CUSTOMER_NOTIF_KEYS.alertedTickets, alerted);
        playAlertChime();
        triggerDeviceNotification(
          'قريب دورك ✨',
          'يا غالي اللي قبلك بدأ في الحلاقة ، حاول ما تتأخرش على دورك',
          '/',
          `ticket-next-${appointment.id}`
        );
      }
    }
  }, [
    appointment.id,
    appointment.status,
    appointment.called_at,
    appointment.ticket_number,
    appointment.salon_name,
    salonName,
    aheadCount,
    hasServerNotifications,
  ]);

  const handleEnableNotifications = async () => {
    const granted = await requestNotificationPermission();
    setNotifPerm(granted ? 'granted' : 'denied');
  };

  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const waUrl = salonPhone
    ? buildWhatsAppUrl(
        salonPhone,
        `مرحباً ${salonName}، بخصوص تذكرتي رقم #${appointment.ticket_number} (${appointment.customer_name}).`
      )
    : null;

  const formatCountdown = (sec: number) => {
    const abs = Math.abs(sec);
    const m = Math.floor(abs / 60);
    const s = abs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleReview = async () => {
    setSubmitting(true);
    try {
      await onSubmitReview(appointment, rating, comment.trim());
    } finally {
      setSubmitting(false);
    }
  };

  const isNextUp = appointment.status === 'waiting' && aheadCount === 0;
  const isOneAhead = appointment.status === 'waiting' && aheadCount === 1;
  const isInProgress = appointment.status === 'in_progress';

  const cardBorderClass = isInProgress
    ? 'border-emerald-500/60 shadow-emerald-500/10'
    : isNextUp
      ? 'border-amber-400/70 shadow-amber-400/10'
      : isOneAhead
        ? 'border-amber-400/40'
        : 'border-slate-800';

  return (
    <div
      className={`relative bg-slate-900 border rounded-3xl overflow-hidden shadow-xl transition-colors ${cardBorderClass}`}
    >
      {/* Prominent Turn Alert Banner */}
      {(isInProgress || isNextUp || isOneAhead) && (
        <div
          className={`px-4 py-2 text-center text-xs font-bold border-b ${
            isInProgress
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
              : isNextUp
                ? 'bg-amber-400/20 border-amber-400/40 text-amber-200'
                : 'bg-amber-400/10 border-amber-400/25 text-amber-300'
          }`}
        >
          {isInProgress
            ? 'دورك الآن — حلاقة سعيدة!'
            : isNextUp
              ? 'دورك هو التالي! يُرجى الاستعداد والتوجه إلى الصالون.'
              : 'اقترب دورك — أمامك زبون واحد فقط.'}
        </div>
      )}

      {/* Top Accent Header */}
      <div className="px-5 py-3 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-2 h-2 rounded-full ${st.dotClass} shrink-0`} />
          <span className="text-xs font-bold text-slate-200 truncate">
            {appointment.salon_name || salonName}
          </span>
        </div>
        <span
          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-900 border border-slate-700 ${st.colorClass} shrink-0`}
        >
          {st.label}
        </span>
      </div>

      {/* Big Ticket Number */}
      <div className="px-5 pt-6 pb-4 text-center space-y-2">
        <p className="text-xs text-slate-400 font-medium">رقم دورك • {appointment.queue_date}</p>
        <p className="text-5xl font-black tracking-tight tabular-nums text-amber-400 leading-none">
          #{appointment.ticket_number}
        </p>
        <div className="pt-2 flex items-center justify-center gap-1.5 flex-wrap">
          <span className="text-xs font-bold px-3 py-1 rounded-full bg-slate-950 border border-slate-800 text-slate-200">
            {appointment.service_name}
          </span>
          {appointment.kids_count > 0 && (
            <span className="text-xs font-bold px-3 py-1 rounded-full bg-amber-400/10 border border-amber-400/40 text-amber-300">
              {kidsLabel(appointment.kids_count)}
            </span>
          )}
        </div>
        {appointment.status === 'waiting' && notifPerm === 'default' && (
          <div className="pt-2">
            <button
              type="button"
              onClick={() => void handleEnableNotifications()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400/10 border border-amber-400/40 text-amber-300 text-[11px] font-bold hover:bg-amber-400/20 transition-colors"
            >
              <Bell className="w-3.5 h-3.5" />
              تفعيل إشعارات المتصفح ليصلك تنبيه دورك
            </button>
          </div>
        )}
      </div>

      {/* Grace Countdown when called */}
      {appointment.status === 'waiting' && remainingSec !== null && (
        <div className="px-5 pb-2">
          <div
            className={`p-3 rounded-2xl border flex items-center justify-between gap-2 ${
              remainingSec <= 0
                ? 'bg-rose-500/15 border-rose-500/50 text-rose-300'
                : 'bg-sky-500/15 border-sky-500/50 text-sky-200'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-bold">
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                {remainingSec <= 0
                  ? 'انتهت مهلة الحضور! تواصل مع الحلاق فوراً'
                  : 'حان وقت التوجه للصالون — المتبقي من المهلة:'}
              </span>
            </div>
            <span className="text-sm font-black tabular-nums shrink-0" dir="ltr">
              {remainingSec <= 0 ? '00:00' : formatCountdown(remainingSec)}
            </span>
          </div>
        </div>
      )}

      {/* Perforated Divider */}
      <div className="relative flex items-center my-1">
        <div className="w-4 h-7 rounded-l-full bg-slate-950 border border-r-0 border-slate-800 -mr-px shrink-0" />
        <div className="flex-1 border-t border-dashed border-slate-700" />
        <div className="w-4 h-7 rounded-r-full bg-slate-950 border border-l-0 border-slate-800 -ml-px shrink-0" />
      </div>

      {/* Details Grid */}
      <div className="px-5 py-4 space-y-3">
        <div className="grid grid-cols-2 gap-2.5 text-center">
          <div className="p-2.5 rounded-2xl bg-slate-950 border border-slate-800">
            <p className="text-xs text-slate-400">الحلاق</p>
            <p className="text-xs font-bold text-slate-100 mt-0.5 truncate">
              {appointment.barber_name}
            </p>
          </div>
          <div className="p-2.5 rounded-2xl bg-slate-950 border border-slate-800">
            <p className="text-xs text-slate-400">الإجمالي</p>
            <p className="text-xs font-bold text-slate-100 mt-0.5 tabular-nums">
              {appointment.total_price} د.ل
            </p>
          </div>
          {appointment.status === 'waiting' && (
            <>
              <div className="p-2.5 rounded-2xl bg-slate-950 border border-slate-800">
                <p className="text-xs text-slate-400">أمامك عند {appointment.barber_name}</p>
                <p className="text-sm font-black text-slate-100 mt-0.5 tabular-nums">
                  {aheadCount}
                </p>
              </div>
              <div className="p-2.5 rounded-2xl bg-slate-950 border border-slate-800">
                <p className="text-xs text-slate-400">الانتظار المتوقع</p>
                <p className="text-sm font-black text-amber-400 mt-0.5 tabular-nums">
                  {aheadCount === 0 ? 'التالي' : `~${estMinutes} د`}
                </p>
              </div>
            </>
          )}
        </div>

        {appointment.status === 'waiting' && (
          <>
            <div className="p-3 rounded-2xl bg-amber-400/10 border border-amber-400/30 text-xs text-slate-300 leading-relaxed flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                <strong className="text-amber-300">تذكير الحضور:</strong> يرجى
                الحضور قبل <strong>{effectiveGrace} دقائق</strong> من دورك، ومهلة التأخير{' '}
                <strong>{effectiveGrace} دقائق</strong> فقط.
              </span>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => onCancel(appointment)}
                className="flex-1 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-rose-400 text-xs font-bold hover:border-rose-500/40 transition-colors"
              >
                إلغاء الحجز
              </button>
              {waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  واتساب
                </a>
              )}
            </div>
          </>
        )}

        {appointment.status === 'done' && !appointment.rating_submitted && (
          <div className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5">
            <p className="text-xs font-bold text-slate-200">
              كيف كانت تجربتك مع {appointment.barber_name}؟
            </p>
            <div className="flex items-center justify-center gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  aria-label={`تقييم ${star} من 5`}
                  className="p-1"
                >
                  <Star
                    className={`w-6 h-6 transition-colors ${
                      star <= rating
                        ? 'text-amber-400 fill-amber-400'
                        : 'text-slate-600'
                    }`}
                  />
                </button>
              ))}
            </div>
            <input
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="ملاحظة اختيارية عن الخدمة..."
              maxLength={280}
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-900 border border-slate-800 focus:outline-none focus:border-amber-400"
            />
            <button
              disabled={submitting}
              onClick={() => void handleReview()}
              className="w-full py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
            >
              {submitting ? 'جاري إرسال التقييم...' : 'إرسال التقييم'}
            </button>
          </div>
        )}

        {appointment.status === 'done' && appointment.rating_submitted && (
          <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            شكراً لك! تم تسجيل تقييمك بنجاح.
          </div>
        )}
      </div>
    </div>
  );
};
