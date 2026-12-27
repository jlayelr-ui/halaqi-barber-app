import React from 'react';

export const QrCodeSvg: React.FC<{ className?: string }> = ({
  className = 'w-full h-full text-slate-950',
}) => (
  <svg viewBox="0 0 100 100" className={className} fill="currentColor">
    <path d="M5 5h26v26H5zM9 9v18h18V9zM13 13h10v10H13z" />
    <path d="M69 5h26v26H69zM73 9v18h18V9zM77 13h10v10H77z" />
    <path d="M5 69h26v26H5zM9 73v18h18V73zM13 77h10v10H13z" />
    <rect x="37" y="5" width="6" height="6" />
    <rect x="49" y="5" width="6" height="6" />
    <rect x="37" y="17" width="12" height="6" />
    <rect x="55" y="11" width="6" height="12" />
    <rect x="5" y="37" width="6" height="12" />
    <rect x="17" y="37" width="12" height="6" />
    <rect x="37" y="37" width="12" height="12" />
    <rect x="55" y="37" width="6" height="6" />
    <rect x="69" y="37" width="12" height="6" />
    <rect x="87" y="37" width="8" height="12" />
    <rect x="5" y="55" width="18" height="6" />
    <rect x="31" y="55" width="6" height="6" />
    <rect x="43" y="55" width="12" height="6" />
    <rect x="61" y="49" width="12" height="12" />
    <rect x="79" y="55" width="6" height="12" />
    <rect x="89" y="61" width="6" height="6" />
    <rect x="37" y="69" width="6" height="12" />
    <rect x="49" y="69" width="12" height="6" />
    <rect x="67" y="69" width="6" height="6" />
    <rect x="79" y="75" width="16" height="6" />
    <rect x="37" y="87" width="18" height="8" />
    <rect x="61" y="81" width="12" height="14" />
    <rect x="81" y="87" width="14" height="8" />
  </svg>
);
