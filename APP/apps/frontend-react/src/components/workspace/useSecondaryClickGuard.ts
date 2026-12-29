import { useCallback, useRef } from 'react';

const SUPPRESS_WINDOW_MS = 400;

export function useSecondaryClickGuard() {
  const lastSecondaryClickAtRef = useRef(0);

  const markSecondaryClick = useCallback(() => {
    lastSecondaryClickAtRef.current = Date.now();
  }, []);

  // A fresh primary press starts a new gesture, even within the fallback window.
  const markPrimaryPress = useCallback(() => {
    lastSecondaryClickAtRef.current = 0;
  }, []);

  const shouldSuppressClick = useCallback(() => {
    return Date.now() - lastSecondaryClickAtRef.current < SUPPRESS_WINDOW_MS;
  }, []);

  return {
    markPrimaryPress,
    markSecondaryClick,
    shouldSuppressClick,
  };
}
