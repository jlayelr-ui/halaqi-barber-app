import React, { useEffect, useState } from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';

export const OfflineBanner: React.FC = () => {
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => setIsOffline(false);

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-slate-900 border border-rose-500/40 rounded-2xl p-3 flex items-center justify-between gap-3 print:hidden"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="w-8 h-8 rounded-xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-center shrink-0">
          <WifiOff className="w-4 h-4 text-rose-400" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-bold text-rose-200">لا يوجد اتصال بالإنترنت</p>
          <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
            تحقق من الشبكة — ستتحدث البيانات تلقائياً فور عودة الاتصال.
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="shrink-0 px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-rose-500/40 text-slate-200 text-xs font-semibold flex items-center gap-1"
      >
        <RefreshCw className="w-3 h-3" />
        تحديث
      </button>
    </div>
  );
};
