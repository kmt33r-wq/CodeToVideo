// Screen Wake Lock helper to keep mobile screens awake during long client-side video exports.

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

export function acquireExportWakeLock(): () => void {
  let active = true;
  let sentinel: WakeLockSentinelLike | null = null;

  const requestLock = async () => {
    if (!active || typeof navigator === 'undefined') return;
    if (typeof document !== 'undefined' && document.hidden) return;
    const wakeLock = (
      navigator as unknown as {
        wakeLock?: { request?: (type: 'screen') => Promise<WakeLockSentinelLike> };
      }
    ).wakeLock;
    if (!wakeLock || typeof wakeLock.request !== 'function') return;
    try {
      const next = await wakeLock.request('screen');
      if (!active) {
        await next.release().catch(() => {});
        return;
      }
      sentinel = next;
    } catch {
      // Unsupported browser, low battery mode, or permission declined
    }
  };

  const onVisibilityChange = () => {
    if (active && !document.hidden) {
      void requestLock();
    }
  };

  void requestLock();
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  return () => {
    active = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (sentinel) {
      const current = sentinel;
      sentinel = null;
      void current.release().catch(() => {});
    }
  };
}
