import React, { useEffect, useRef, useState } from 'react';
import { Camera, QrCode, X } from 'lucide-react';
import { extractSalonSlugFromUrl } from '../lib/phone';

interface Props {
  open: boolean;
  onClose: () => void;
  onDetected: (slugOrPhone: string) => void;
}

interface BarcodeResult {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<BarcodeResult[]>;
}

export const QrScannerModal: React.FC<Props> = ({ open, onClose, onDetected }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    if (!open) return;

    let stream: MediaStream | null = null;
    let rafId = 0;
    let stopped = false;

    const startCamera = async () => {
      setCameraError(null);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('المتصفح لا يدعم فتح الكاميرا مباشرة. يمكنك إلصاق رابط أو رقم الصالون أدناه.');
        return;
      }

      const Detector = (
        window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike }
      ).BarcodeDetector;

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        if (!Detector) {
          setCameraError(
            'الكاميرا تعمل ولكن متصفحك لا يدعم قراءة QR تلقائياً. افتح الرمز من تطبيق الكاميرا في هاتفك أو أدخل الرقم أدناه.'
          );
          return;
        }

        const detector = new Detector({ formats: ['qr_code'] });
        setScanning(true);

        const scanLoop = async () => {
          if (stopped || !videoRef.current) return;
          try {
            const barcodes = await detector.detect(videoRef.current);
            const raw = barcodes.find((b) => b.rawValue)?.rawValue;
            if (raw) {
              const slug = extractSalonSlugFromUrl(raw);
              if (slug) {
                stopped = true;
                onDetected(slug);
                onClose();
                return;
              }
            }
          } catch {
            // Keep scanning
          }
          rafId = window.setTimeout(() => void scanLoop(), 300);
        };
        void scanLoop();
      } catch {
        setCameraError('تعذر الوصول للكاميرا. تأكد من منح الإذن أو أدخل رابط/رقم الصالون يدوياً.');
      }
    };

    void startCamera();

    return () => {
      stopped = true;
      setScanning(false);
      if (rafId) window.clearTimeout(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [open, onClose, onDetected]);

  if (!open) return null;

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const slug = extractSalonSlugFromUrl(manualInput);
    if (!slug) return;
    onDetected(slug);
    setManualInput('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-3xl p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-bold">مسح رمز QR للصالون</h3>
          </div>
          <button
            onClick={onClose}
            aria-label="إغلاق"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative mx-auto w-full aspect-square max-w-[240px] rounded-2xl border-2 border-amber-400 bg-slate-950 overflow-hidden flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full h-full object-cover"
          />
          {!scanning && cameraError && (
            <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center p-4 text-center gap-2">
              <QrCode className="w-10 h-10 text-slate-600" />
              <p className="text-xs text-slate-300 leading-relaxed">{cameraError}</p>
            </div>
          )}
        </div>

        <form onSubmit={handleManualSubmit} className="space-y-2">
          <label className="block text-xs text-slate-400">
            أو ألصق رابط الصالون أو رقم هاتفه مباشرة:
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="مثال: 0912345678 أو رابط QR"
              className="flex-1 px-3 py-2 rounded-xl text-xs bg-slate-950 border border-slate-800 focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold shrink-0"
            >
              فتح
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
