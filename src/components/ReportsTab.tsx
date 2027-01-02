import React from 'react';
import { BarChart3, Download, MessageCircle } from 'lucide-react';
import type { SalonReports } from '../types';
import { getTripoliToday } from '../types';

interface Props {
  salonName: string;
  isV2: boolean;
  reportDays: number;
  reports: SalonReports | null;
  doneCount: number;
  totalRevenue: number;
  onChangeReportDays: (days: number) => void;
  onExportCsv: () => void;
}

export const ReportsTab: React.FC<Props> = ({
  salonName,
  isV2,
  reportDays,
  reports,
  doneCount,
  totalRevenue,
  onChangeReportDays,
  onExportCsv,
}) => {
  const waSummaryUrl = `https://wa.me/?text=${encodeURIComponent(
    `ملخص اليوم — ${salonName}\nالتاريخ: ${getTripoliToday()}\nالزبائن المكتملون: ${doneCount}\nإجمالي الدخل: ${totalRevenue} د.ل`
  )}`;

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-bold">تقارير المبيعات والطابور</h3>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={reportDays}
            onChange={(e) => onChangeReportDays(Number(e.target.value))}
            className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs"
          >
            <option value={7}>آخر 7 أيام</option>
            <option value={14}>آخر 14 يوماً</option>
            <option value={30}>آخر 30 يوماً</option>
          </select>
          <a
            href={waSummaryUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center gap-1 hover:bg-emerald-500/25 transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            واتساب
          </a>
          <button
            onClick={onExportCsv}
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
  );
};
