import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface Props {
  value: string;
  size?: number;
  className?: string;
  onDataUrlReady?: (url: string) => void;
}

export const QrCodeSvg: React.FC<Props> = ({
  value,
  size = 240,
  className = 'w-full h-full object-contain',
  onDataUrlReady,
}) => {
  const targetValue = value || 'https://www.hallaqi-app.com';
  const [result, setResult] = useState<{ value: string; dataUrl: string; failed: boolean }>({
    value: '',
    dataUrl: '',
    failed: false,
  });

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(targetValue, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#020617',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!active) return;
        setResult({ value: targetValue, dataUrl: url, failed: false });
        onDataUrlReady?.(url);
      })
      .catch(() => {
        if (active) setResult({ value: targetValue, dataUrl: '', failed: true });
      });

    return () => {
      active = false;
    };
  }, [targetValue, size, onDataUrlReady]);

  const isCurrent = result.value === targetValue;
  const failed = isCurrent && result.failed;
  const dataUrl = isCurrent ? result.dataUrl : '';

  if (failed) {
    return (
      <div className="w-full h-full flex items-center justify-center text-xs text-slate-600 text-center p-2">
        تعذر توليد رمز QR
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div className="w-full h-full rounded-xl bg-slate-200 animate-pulse" />
    );
  }

  return (
    <img
      src={dataUrl}
      alt={`رمز QR لرابط ${value}`}
      className={className}
    />
  );
};
