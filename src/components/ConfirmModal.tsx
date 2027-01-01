import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface ConfirmModalState {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning';
  onConfirm: () => void | Promise<void>;
}

interface Props {
  state: ConfirmModalState | null;
  busy?: boolean;
  onClose: () => void;
}

export const ConfirmModal: React.FC<Props> = ({ state, busy = false, onClose }) => {
  useEffect(() => {
    if (!state) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [state, busy, onClose]);

  if (!state) return null;

  const isDanger = (state.tone ?? 'danger') === 'danger';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        if (!busy) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div
        className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-3xl p-5 shadow-2xl space-y-4 text-right"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 border ${
                isDanger
                  ? 'bg-rose-500/10 border-rose-500/25 text-rose-400'
                  : 'bg-amber-400/10 border-amber-400/25 text-amber-400'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
            </span>
            <h3 id="confirm-modal-title" className="text-sm font-bold text-slate-100">
              {state.title}
            </h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-100 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">
          {state.message}
        </p>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              void Promise.resolve(state.onConfirm()).finally(() => {
                onClose();
              });
            }}
            className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-opacity disabled:opacity-50 ${
              isDanger
                ? 'bg-rose-500 hover:bg-rose-400 text-white'
                : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
            }`}
          >
            {busy ? 'جاري التنفيذ...' : (state.confirmLabel ?? 'تأكيد')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-300 hover:text-slate-100 disabled:opacity-50"
          >
            {state.cancelLabel ?? 'إلغاء'}
          </button>
        </div>
      </div>
    </div>
  );
};
