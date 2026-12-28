import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface Props {
  value: string;
  size?: number;
  className?: string;
}

export const QrCodeSvg: React.FC<Props> = ({
  value,
  size = 176,
  className = 'w-full h-full',
}) => {
  const [svgMarkup, setSvgMarkup] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    QRCode.toString(value, {
      type: 'svg',
      margin: 1,
      width: size,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#020617',
        light: '#ffffff',
      },
    })
      .then((svg) => {
        if (active) {
          setSvgMarkup(svg);
          setFailed(false);
        }
      })
      .catch(() => {
        if (active) {
          setSvgMarkup('');
          setFailed(true);
        }
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (failed) {
    return (
      <div className="w-full h-full flex items-center justify-center text-xs text-slate-600 text-center p-2">
        تعذر إنشاء رمز QR
      </div>
    );
  }

  if (!svgMarkup) {
    return (
      <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
        جاري التوليد...
      </div>
    );
  }

  return (
    <div
      className={className}
      aria-label={`رمز QR للرابط ${value}`}
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  );
};
