import { isIP } from 'node:net';
import * as ipaddr from 'ipaddr.js';
import { IP2Region } from 'ip2region/node';

/** Everything the client needs to show where the current connection exits. */
export interface NetworkStatus {
  /** The client address resolved through the trusted proxy chain; never client-supplied. */
  ip: string;
  /** ISO alpha-2 country code, `null` when the address is private or unknown. */
  country: string | null;
  countryName: string | null;
  /** First-level subdivision (e.g. 山东省, 香港特别行政区); `null` outside China. */
  province: string | null;
  city: string | null;
  isp: string | null;
  /** True when the exit is outside the operator's home province. */
  showWarning: boolean;
}

/** Anything not resolved cleanly stays silent instead of accusing a local user. */
const HOME_PROVINCE_PREFIX = '山东';
/** Distinct public addresses are bounded: a single process never grows without limit. */
const CACHE_LIMIT = 4096;

let reader: IP2Region | undefined;
let readerUnavailable = false;
const cache = new Map<string, Omit<NetworkStatus, 'ip'>>();

const UNKNOWN = {
  country: null,
  countryName: null,
  province: null,
  city: null,
  isp: null,
  showWarning: false,
} as const;

function getReader(): IP2Region | undefined {
  if (reader) return reader;
  if (readerUnavailable) return undefined;
  try {
    // The bundled snapshot is read once and reused; queries never touch the network.
    reader = new IP2Region();
    return reader;
  } catch {
    readerUnavailable = true;
    return undefined;
  }
}

/** Warm the bundled snapshot before the first request instead of blocking it. */
export async function preloadNetworkStatus(): Promise<void> {
  if (reader || readerUnavailable) return;
  try {
    reader = await IP2Region.open();
  } catch {
    // A missing snapshot only disables the badge; the app must still start.
    readerUnavailable = true;
  }
}

function isForeignExit(country: string | null, province: string | null): boolean {
  if (!country) return false;
  if (country !== 'CN') return true;
  // A Chinese address without subdivision data is indistinguishable from a local
  // one, so it stays quiet rather than warning every user with a sparse record.
  if (!province) return false;
  return !province.startsWith(HOME_PROVINCE_PREFIX);
}

function lookup(ip: string): Omit<NetworkStatus, 'ip'> {
  const region = getReader();
  if (!region) return UNKNOWN;
  try {
    const result = region.lookup(ip);
    const country = result?.country?.code ?? null;
    const countryName = result?.country?.name ?? null;
    const province = result?.subdivisions?.[0]?.name ?? null;
    const city = result?.city?.name ?? null;
    const isp = result?.isp ?? null;
    return {
      country,
      countryName,
      province,
      city,
      isp,
      showWarning: isForeignExit(country, province),
    };
  } catch {
    return UNKNOWN;
  }
}

function remember(ip: string, location: Omit<NetworkStatus, 'ip'>): void {
  if (cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(ip, location);
}

export function getNetworkStatus(ip: string | undefined): NetworkStatus {
  // Unparseable input is reported without an address so callers can skip it.
  if (!ip || !isIP(ip)) return { ip: '', ...UNKNOWN };

  let address: ipaddr.IPv4 | ipaddr.IPv6;
  try {
    address = ipaddr.process(ip);
  } catch {
    return { ip, ...UNKNOWN };
  }
  // Private, loopback, link-local and other special ranges never warn.
  if (address.range() !== 'unicast') return { ip: address.toString(), ...UNKNOWN };

  const normalized = address.toString();
  const cached = cache.get(normalized);
  if (cached) return { ip: normalized, ...cached };

  const location = lookup(normalized);
  remember(normalized, location);
  return { ip: normalized, ...location };
}
