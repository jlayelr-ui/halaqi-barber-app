import React, { useEffect, useRef, useState } from 'react';
import { Bell, X, Trash2 } from 'lucide-react';
import type { NotificationItem } from '../types';
import { requestNotificationPermission } from '../lib/notifications';

interface Props {
  role: 'customer' | 'barber';
  notifications: NotificationItem[];
  onMarkRead: () => void;
  onClear: () => void;
  onNotifyEnabled?: (granted: boolean) => void;
}

export const NotificationBell: React.FC<Props> = ({
  role,
  notifications,
  onMarkRead,
  onClear,
  onNotifyEnabled,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const unread = notifications.filter((n) => !n.is_read).length;

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) onMarkRead();
  };

  const handleEnablePush = async () => {
    const granted = await requestNotificationPermission();
    onNotifyEnabled?.(granted);
  };

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString('ar-LY', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return 'الآن';
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        title="الإشعارات"
        aria-label="الإشعارات"
        aria-expanded={open}
        className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center hover:border-amber-400/60 transition-colors"
      >
        <Bell className="w-4 h-4 text-slate-100" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
            {unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed sm:absolute left-4 right-4 sm:left-0 sm:right-auto top-18 sm:top-12 sm:w-80 z-50 bg-slate-900 border border-slate-700/80 rounded-2xl p-3.5 shadow-2xl space-y-2.5">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800">
            <p className="text-xs font-bold text-slate-100">
              {role === 'barber' ? 'إشعارات الحلاق' : 'إشعارات الزبون'}
            </p>
            <div className="flex items-center gap-2">
              {notifications.length > 0 && (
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
            Notification.permission === 'default' && (
              <button
                type="button"
                onClick={handleEnablePush}
                className="w-full py-2 rounded-xl bg-amber-400/15 border border-amber-400/40 text-amber-300 text-xs font-bold hover:bg-amber-400/25 transition-colors"
              >
                تفعيل إشعارات الهاتف الفورية
              </button>
            )}

          <div className="space-y-2 max-h-64 overflow-y-auto">
            {notifications.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">
                لا توجد إشعارات جديدة.
              </p>
            ) : (
              notifications.map((n) => (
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
                    {formatTime(n.created_at)}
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
