import React from 'react';

interface Props {
  open: boolean;
  isBusy: boolean;
  salonName: string;
  servicesSummary: string;
  barberSummary?: string | null;
  totalPrice: number;
  totalDuration: number;
  onConfirm: () => void;
  onClose: () => void;
}

export const BookingConfirmModal: React.FC<Props> = ({
  open,
  isBusy,
  salonName,
  servicesSummary,
  barberSummary,
  totalPrice,
  totalDuration,
  onConfirm,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        if (!isBusy) onClose();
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
            <span className="font-bold text-slate-100 text-left">{salonName}</span>
          </div>
          <div className="flex items-start justify-between gap-3 pt-2 border-t border-slate-800/80">
            <span className="text-slate-400 shrink-0">الخدمات</span>
            <span className="font-semibold text-slate-100 text-left">{servicesSummary}</span>
          </div>
          {barberSummary && (
            <div className="flex items-start justify-between gap-3 pt-2 border-t border-slate-800/80">
              <span className="text-slate-400 shrink-0">الحلاق</span>
              <span className="font-semibold text-slate-100 text-left">{barberSummary}</span>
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
            onClick={onConfirm}
            className="flex-1 py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold disabled:opacity-50"
          >
            {isBusy ? 'جاري التأكيد...' : 'تأكيد الحجز'}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-300 hover:text-slate-100 disabled:opacity-50"
          >
            رجوع
          </button>
        </div>
      </div>
    </div>
  );
};
