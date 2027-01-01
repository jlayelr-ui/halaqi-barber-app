import React, { useState } from 'react';
import { Bell, X, Trash2, BellRing } from 'lucide-react';
import type { NotificationItem } from '../types';
import { formatTimeAr } from '../types';
import { requestNotificationPermission } from '../lib/notifications';

interface Props {
  role: 'customer' | 'barber';
  notifications: NotificationItem[];
  onMarkRead: () => void;
  onClear: () => void;
  onEnablePush?: () => Promise<boolean>;
  onNotifyEnabled?: (granted: boolean) => void;
}

export const NotificationBell: React.FC<Props> = ({
  role,
  notifications,
  onMarkRead,
  onClear,
  onEnablePush,
  onNotifyEnabled,
}) => {
  const [open, setOpen] = useState(false);
  const filtered = notifications.filter((n) => n.target_role === role);
  const unread = filtered.filter((n) => !n.is_read).length;

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) onMarkRead();
  };

  const handleEnablePush = async () => {
    const granted = onEnablePush
      ? await onEnablePush()
      : await requestNotificationPermission();
    onNotifyEnabled?.(granted);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleToggle}
        title="الإشعارات"
        aria-label="الإشعارات"
        className="relative w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center hover:border-amber-400/60 transition-colors"
      >
        <Bell className="w-4 h-4 text-slate-100" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
            {unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute left-4 right-4 sm:left-0 sm:right-auto top-20 sm:top-12 sm:w-80 z-50 bg-slate-900 border border-slate-700/80 rounded-2xl p-3.5 shadow-2xl space-y-2.5">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
            <p className="text-xs font-bold text-slate-100">
              {role === 'barber' ? 'إشعارات الحلاق' : 'إشعارات تذاكري'}
            </p>
            <div className="flex items-center gap-2">
              {filtered.length > 0 && (
                <button
                  type="button"
                  onClick={onClear}
                  className="text-xs text-slate-400 hover:text-rose-400 flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  مسح
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="إغلاق الإشعارات"
                className="text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

                    {typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission !== 'denied' && (
              <button
                type="button"
                onClick={() => void handleEnablePush()}
                className="w-full py-2 rounded-xl bg-amber-400/15 border border-amber-400/40 text-amber-300 text-xs font-bold hover:bg-amber-400/25 transition-colors flex items-center justify-center gap-1.5"
              >
                <BellRing className="w-3.5 h-3.5" />
                {Notification.permission === 'granted'
                  ? 'إعادة تفعيل إشعارات الخلفية'
                  : 'تفعيل إشعارات الهاتف الفورية'}
              </button>
            )}

          <div className="space-y-2 max-h-64 overflow-y-auto">
            {filtered.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">
                لا توجد إشعارات جديدة.
              </p>
            ) : (
              filtered.map((n) => (
                <div
                  key={n.id}
                  className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-100">{n.title}</p>
                    <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                      {n.body}
                    </p>
                  </div>
                  <span className="text-[10px] text-slate-500 shrink-0 tabular-nums">
                    {formatTimeAr(n.created_at) || 'الآن'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
