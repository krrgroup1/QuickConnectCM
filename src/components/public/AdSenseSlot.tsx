import React, { useEffect, useRef } from 'react';

const ADSENSE_SCRIPT_ID = 'qcvpn-adsense-script';
const ADSENSE_CLIENT_PATTERN = /^ca-pub-\d{10,20}$/;
const ADSENSE_SLOT_PATTERN = /^\d{6,20}$/;

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

export function isValidAdSenseClientId(clientId?: string | null): boolean {
  return Boolean(clientId && ADSENSE_CLIENT_PATTERN.test(clientId.trim()));
}

export function ensureAdSenseScript(enabled?: boolean, clientId?: string | null): boolean {
  if (typeof document === 'undefined') return false;
  const trimmed = (clientId || '').trim();
  if (!enabled || !isValidAdSenseClientId(trimmed)) {
    return false;
  }

  const existing = document.getElementById(ADSENSE_SCRIPT_ID) as HTMLScriptElement | null;
  const desiredSrc = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(trimmed)}`;
  if (existing) {
    return true;
  }

  const script = document.createElement('script');
  script.id = ADSENSE_SCRIPT_ID;
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = desiredSrc;
  document.head.appendChild(script);
  return true;
}

interface AdSenseSlotProps {
  enabled?: boolean;
  clientId?: string | null;
  slotId?: string | null;
  format?: 'auto' | 'fluid' | 'rectangle' | 'horizontal';
  className?: string;
}

/**
 * Policy-compliant responsive Google AdSense container.
 * Renders nothing when AdSense is disabled or unconfigured (zero fake placeholders),
 * and must only be placed on content-rich public pages — never auth, error, or empty views.
 */
export const AdSenseSlot: React.FC<AdSenseSlotProps> = ({
  enabled,
  clientId,
  slotId,
  format = 'auto',
  className = '',
}) => {
  const pushedRef = useRef(false);
  const cleanClientId = (clientId || '').trim();
  const cleanSlotId = (slotId || '').trim();
  const ready =
    Boolean(enabled) &&
    isValidAdSenseClientId(cleanClientId) &&
    ADSENSE_SLOT_PATTERN.test(cleanSlotId);

  useEffect(() => {
    if (!ready || pushedRef.current) return;
    if (!ensureAdSenseScript(enabled, cleanClientId)) return;
    try {
      window.adsbygoogle = window.adsbygoogle || [];
      window.adsbygoogle.push({});
      pushedRef.current = true;
    } catch {
      // Ignore ad-blocker or duplicate-push exceptions gracefully
    }
  }, [ready, enabled, cleanClientId, cleanSlotId]);

  if (!ready) return null;

  return (
    <aside
      aria-label="Advertisement"
      className={`my-6 rounded-xl border border-zinc-800/80 bg-[#0E1116]/80 px-3 py-2 text-center ${className}`}
    >
      <div className="mb-1.5 text-[10px] font-mono uppercase tracking-widest text-zinc-500">
        Advertisement
      </div>
      <div className="min-h-[90px] w-full overflow-hidden">
        <ins
          className="adsbygoogle"
          style={{ display: 'block' }}
          data-ad-client={cleanClientId}
          data-ad-slot={cleanSlotId}
          data-ad-format={format}
          data-full-width-responsive="true"
        />
      </div>
    </aside>
  );
};
