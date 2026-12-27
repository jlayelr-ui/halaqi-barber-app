import React from 'react';
import { AlertCircle } from 'lucide-react';
import type { Appointment } from '../types';
import { kidsLabel } from '../types';

interface Props {
  appointment: Appointment;
  salonName: string;
  aheadCount: number;
  estMinutes: number;
  onCancel: (id: string) => void;
}

const statusMap = {
  waiting: {
    label: 'في الانتظار',
    color: 'text-amber-400',
    dot: 'bg-amber-400',
  },
  in_progress: {
    label: 'جاري الآن',
    color: 'text-sky-400',
    dot: 'bg-sky-400',
  },
  done: {
    label: 'مكتمل',
    color: 'text-emerald-400',
    dot: 'bg-emerald-400',
  },
  cancelled: {
    label: 'ملغي',
    color: 'text-rose-400',
    dot: 'bg-rose-400',
  },
};

export const TicketCard: React.FC<Props> = ({
  appointment,
  salonName,
  aheadCount,
  estMinutes,
  onCancel,
}) => {
  const st = statusMap[appointment.status];

  return (
    <div className="relative bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
      {/* Top Accent Header */}
      <div className="px-5 py-3 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-2 h-2 rounded-full ${st.dot} shrink-0`} />
          <span className="text-xs font-bold text-slate-200 truncate">
            {salonName}
          </span>
        </div>
        <span
          className={`text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-900 border border-slate-700 ${st.color} shrink-0`}
        >
          {st.label}
        </span>
      </div>

      {/* Big Ticket Number */}
      <div className="px-5 pt-6 pb-4 text-center space-y-2">
        <p className="text-xs text-slate-400 font-medium">رقم دورك في الطابور</p>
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
      </div>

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
                <p className="text-xs text-slate-400">أمامك في الطابور</p>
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
                الحضور قبل <strong>10 دقائق</strong> من دورك، ومهلة التأخير{' '}
                <strong>10 دقائق</strong> فقط.
              </span>
            </div>
            <button
              onClick={() => onCancel(appointment.id)}
              className="w-full py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-rose-400 text-xs font-bold hover:border-rose-500/40 transition-colors"
            >
              إلغاء الحجز
            </button>
          </>
        )}
      </div>
    </div>
  );
};
