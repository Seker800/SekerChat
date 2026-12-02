import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { apiBaseUrl, fetchApi } from '../../lib/api-core';
import { subscribeNetworkExit } from '../../lib/network-exit';
import styles from './NetworkStatusBadge.module.css';

export interface NetworkStatus {
  ip: string;
  country: string | null;
  countryName: string | null;
  province: string | null;
  city: string | null;
  isp: string | null;
  showWarning: boolean;
}

/**
 * A response carrying the exit header only says "this is your IP, warning on/off".
 * Details (province/city) are fetched once per exit address, never on a timer.
 * The visible fallback below covers pages that stay open without any request.
 */
export const VISIBILITY_RECHECK_MS = 60_000;

const NetworkStatusContext = createContext<NetworkStatus | null>(null);

function readText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function parseStatus(value: unknown): NetworkStatus | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Record<string, unknown>;
  if (typeof input.showWarning !== 'boolean' || typeof input.ip !== 'string') return null;
  return {
    ip: input.ip,
    country: readText(input.country),
    countryName: readText(input.countryName),
    province: readText(input.province),
    city: readText(input.city),
    isp: readText(input.isp),
    showWarning: input.showWarning,
  };
}

// Lives above the workspace routes so the badge survives navigation. Every
// authenticated response already carries the exit address, so there is no timer:
// the badge follows the app's own traffic and refreshes as soon as it changes.
export function NetworkStatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<NetworkStatus | null>(null);
  const detailIp = useRef<string | null>(null);
  const lastCheckAt = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;
    // Per-mount, so a StrictMode remount always starts a fresh request.
    let loading = false;
    let pendingReload = false;

    const loadDetail = async () => {
      if (loading) {
        pendingReload = true;
        return;
      }
      loading = true;
      lastCheckAt.current = Date.now();
      try {
        const response = await fetchApi(
          `${apiBaseUrl}/network/status`,
          { signal: controller.signal, cache: 'no-store' },
          5_000,
        );
        if (!response.ok) {
          await response.body?.cancel();
          return;
        }
        const parsed = parseStatus(await response.json());
        if (disposed || controller.signal.aborted || !parsed) return;
        detailIp.current = parsed.ip;
        setStatus(parsed);
      } catch {
        // This indicator is advisory; a failed detection must not interrupt chat.
      } finally {
        loading = false;
        if (pendingReload) {
          pendingReload = false;
          void loadDetail();
        }
      }
    };

    void loadDetail();

    // A new address on any response updates the badge immediately. A local exit
    // hides it right away without asking the server for details.
    const unsubscribe = subscribeNetworkExit((signal) => {
      if (disposed) return;
      if (!signal.showWarning) {
        detailIp.current = null;
        setStatus(null);
        return;
      }
      if (signal.ip !== detailIp.current) void loadDetail();
    });

    // Pages without background traffic still catch up when the user comes back.
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastCheckAt.current < VISIBILITY_RECHECK_MS) return;
      void loadDetail();
    };
    document.addEventListener('visibilitychange', refreshWhenVisible);
    window.addEventListener('online', refreshWhenVisible);

    return () => {
      disposed = true;
      unsubscribe();
      controller.abort();
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      window.removeEventListener('online', refreshWhenVisible);
    };
  }, []);

  return <NetworkStatusContext.Provider value={status}>{children}</NetworkStatusContext.Provider>;
}

export function useNetworkStatus(): NetworkStatus | null {
  return useContext(NetworkStatusContext);
}

function countryLabel(
  code: string | null,
  fallback: string | null,
  language: string,
): string | null {
  if (code) {
    try {
      const display = new Intl.DisplayNames([language], { type: 'region' }).of(code);
      if (display && display !== code) return display;
    } catch {
      // Older engines simply fall back to the bundled English name.
    }
  }
  return fallback;
}

export function describeNetworkLocation(status: NetworkStatus, language = 'zh-CN'): string | null {
  const parts =
    status.country === 'CN'
      ? [status.province ?? status.countryName, status.city]
      : [countryLabel(status.country, status.countryName, language), status.city];
  const filled = parts.filter((part): part is string => !!part);
  // 「北京市 北京市」reads badly; keep the first occurrence only.
  return filled.filter((part, index) => part !== filled[index - 1]).join(' ') || null;
}

/**
 * Fixed badge in the top-right corner. It sits above every route and uses
 * viewport positioning so window resizing or page zoom cannot push it away.
 */
export function NetworkStatusBadge() {
  const status = useNetworkStatus();
  const { t, i18n } = useTranslation();
  if (!status?.showWarning || !status.ip) return null;
  const location = describeNetworkLocation(status, i18n.language);
  return (
    <div className={styles.badge} role="status" aria-label={t('networkStatus.label')}>
      <span className={styles.ip}>{status.ip}</span>
      {location ? <span className={styles.location}>{location}</span> : null}
    </div>
  );
}
