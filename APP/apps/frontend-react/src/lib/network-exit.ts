/**
 * Exit address signalled by the backend on responses the app already makes.
 * Keeping this store free of imports lets `api-core` and the badge share it
 * without an import cycle.
 */
export const NETWORK_EXIT_HEADER = 'x-sekerchat-network-exit';

export interface NetworkExitSignal {
  ip: string;
  showWarning: boolean;
}

let current: NetworkExitSignal | null = null;
const listeners = new Set<(signal: NetworkExitSignal) => void>();

export function parseNetworkExitHeader(value: string | null | undefined): NetworkExitSignal | null {
  if (!value) return null;
  const [ip, flag] = value.split('|');
  if (!ip || (flag !== '0' && flag !== '1')) return null;
  return { ip, showWarning: flag === '1' };
}

/** Emits only on change, so a chatty client never causes repeated re-renders. */
export function publishNetworkExit(signal: NetworkExitSignal | null): void {
  if (!signal) return;
  if (current && current.ip === signal.ip && current.showWarning === signal.showWarning) return;
  current = signal;
  for (const listener of listeners) listener(signal);
}

export function subscribeNetworkExit(listener: (signal: NetworkExitSignal) => void): () => void {
  listeners.add(listener);
  if (current) listener(current);
  return () => {
    listeners.delete(listener);
  };
}

export function getNetworkExit(): NetworkExitSignal | null {
  return current;
}

/** Test isolation only: production code never needs to forget the last signal. */
export function resetNetworkExitStore(): void {
  current = null;
  listeners.clear();
}
