import { useEffect, useState } from 'react';

/** Live "m:ss" until `iso` (ticks every second); null when there is no deadline. */
export default function useCountdown(iso) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!iso) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [iso]);
  if (!iso) return null;
  const ms = new Date(iso).getTime() - now;
  if (!Number.isFinite(ms)) return null;
  if (ms <= 0) return { expired: true, text: '0:00' };
  const total = Math.floor(ms / 1000);
  return { expired: false, text: `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}` };
}
