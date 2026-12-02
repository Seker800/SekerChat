import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { apiBaseUrl, fetchApi } from '../../lib/api-core';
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

/** Detection is cheap but not free: one lookup every half hour is plenty. */
export const NETWORK_STATUS_REFRESH_MS = 30 * 60 * 1000;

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

// Lives above the workspace routes so the badge survives navigation and the
// 30 minute schedule keeps running while the user moves around the app.
export function NetworkStatusProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<NetworkStatus | null>(null);
  const lastLoadedAt = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    let disposed = false;

    const load = async () => {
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
        if (disposed || controller.signal.aborted) return;
        lastLoadedAt.current = Date.now();
        // A failed or empty response keeps the previous reading instead of flashing.
        if (parsed) setStatus(parsed);
      } catch {
        // This indicator is advisory; a failed detection must not interrupt chat.
      }
    };

    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void load();
    }, NETWORK_STATUS_REFRESH_MS);

    // Coming back after a long break should not wait for the next tick.
    const refreshWhenStale = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastLoadedAt.current < NETWORK_STATUS_REFRESH_MS) return;
      void load();
    };
    document.addEventListener('visibilitychange', refreshWhenStale);
    window.addEventListener('online', refreshWhenStale);

    return () => {
      disposed = true;
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhenStale);
      window.removeEventListener('online', refreshWhenStale);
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
