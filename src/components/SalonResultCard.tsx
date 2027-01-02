import React from 'react';
import type { Salon } from '../types';
import { SALON_STATUS_META, waitingCountLabel } from '../types';

interface Props {
  salon: Salon;
  waitingCount: number;
  isRecent?: boolean;
  disabled?: boolean;
  onSelect: (salon: Salon) => void;
}

export const SalonResultCard: React.FC<Props> = ({
  salon,
  waitingCount,
  isRecent = false,
  disabled = false,
  onSelect,
}) => {
  const itemMeta = SALON_STATUS_META[salon.status] || SALON_STATUS_META.open;
  const isOpen = salon.status === 'open';

  return (
    <button
      disabled={disabled}
      onClick={() => onSelect(salon)}
      className={`w-full text-right bg-slate-900 border rounded-2xl p-4 flex items-center justify-between gap-3 transition-colors disabled:opacity-60 ${
        isRecent
          ? 'border-amber-400/30 hover:border-amber-400/70'
          : 'border-slate-800 hover:border-amber-400/60'
      }`}
    >
      <div className="space-y-1.5 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-bold">{salon.name}</span>
          <span
            className={`text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-950 border border-slate-800 ${itemMeta.colorClass}`}
          >
            {itemMeta.badge}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap text-xs text-slate-400">
          <span className="font-mono inline-block" dir="ltr">
            {salon.phone}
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
