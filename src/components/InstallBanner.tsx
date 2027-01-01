import React, { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'halaqi_install_dismissed_v1';

export const InstallBanner: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showIosHint, setShowIosHint] = useState(() => {
    if (dismissed || typeof window === 'undefined') return false;
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as { standalone?: boolean }).standalone);
    if (isStandalone) return false;
    const ua = window.navigator.userAgent.toLowerCase();
    return /iphone|ipad|ipod/.test(ua) && !/crios|fxios/.test(ua);
  });

  useEffect(() => {
    if (dismissed || showIosHint || typeof window === 'undefined') return;
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as { standalone?: boolean }).standalone);
    if (isStandalone) return;

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, [dismissed, showIosHint]);

  const handleDismiss = () => {
    setDismissed(true);
    setDeferredPrompt(null);
    setShowIosHint(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore
    }
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      handleDismiss();
    } else {
      setDeferredPrompt(null);
    }
  };

  if (dismissed || (!deferredPrompt && !showIosHint)) return null;

  return (
    <div className="bg-slate-900 border border-amber-400/40 rounded-2xl p-3 flex items-center justify-between gap-3 print:hidden">
      <div className="min-w-0">
        <p className="text-xs font-bold text-slate-100">ثبّت تطبيق حلاقي على هاتفك</p>
        <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
          {showIosHint
            ? 'اضغط زر المشاركة بالأسفل ثم «إضافة إلى الشاشة الرئيسية».'
            : 'وصول أسرع لطابورك واستقبال الإشعارات الفورية.'}
        </p>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {deferredPrompt && (
          <button
            type="button"
            onClick={() => void handleInstall()}
            className="px-3 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" />
            تثبيت
          </button>
        )}
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="إخفاء رسالة التثبيت"
          className="p-1.5 rounded-xl text-slate-400 hover:text-slate-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
