import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { MessageMediaScheduler, type MediaLoadPriority } from './messageMediaScheduler';

interface ScheduledMediaLoad {
  id: string;
  element: Element;
  run: (signal: AbortSignal) => Promise<void>;
}

type ScheduleMediaLoad = (load: ScheduledMediaLoad) => () => void;

const MessageMediaContext = createContext<ScheduleMediaLoad | null>(null);

// Prefetch only half a viewport above the stream. A full viewport pulled in
// extra offscreen thumbnails that were never seen before the user scrolled.
const PREFETCH_VIEWPORT_RATIO = 0.5;

interface MessageMediaProviderProps {
  children: ReactNode;
  rootRef: RefObject<HTMLElement | null>;
  scopeKey: string;
}

function getPriority(element: Element, root: HTMLElement): MediaLoadPriority | null {
  const elementRect = element.getBoundingClientRect();
  const rootRect = root.getBoundingClientRect();
  if (elementRect.bottom >= rootRect.top && elementRect.top <= rootRect.bottom) {
    return 'visible';
  }

  const rootHeight = rootRect.bottom - rootRect.top;
  const prefetchDistance = rootHeight * PREFETCH_VIEWPORT_RATIO;
  return elementRect.bottom >= rootRect.top - prefetchDistance && elementRect.top < rootRect.top
    ? 'prefetch'
    : null;
}

export function MessageMediaProvider({ children, rootRef, scopeKey }: MessageMediaProviderProps) {
  const scheduler = useMemo(() => new MessageMediaScheduler(), [scopeKey]);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const pendingFrameRef = useRef<number | null>(null);
  const registrationsRef = useRef(new Map<Element, ScheduledMediaLoad & {
    observed?: boolean;
    cancelQueued?: () => void;
  }>());
  const schedule = useMemo<ScheduleMediaLoad>(() => (load) => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') {
      return scheduler.enqueue({
        ...load,
        priority: 'immediate',
        bottom: load.element.getBoundingClientRect().bottom,
      });
    }

    const registration = { ...load, cancelQueued: undefined as (() => void) | undefined };
    registrationsRef.current.set(load.element, registration);
    observerRef.current?.observe(load.element);

    return () => {
      observerRef.current?.unobserve(load.element);
      registration.cancelQueued?.();
      registrationsRef.current.delete(load.element);
    };
  }, [rootRef, scheduler]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return undefined;

    // Observer entries can describe the old virtual layout. Reconcile mounted
    // shells against the current pane after its scroll position settles.
    const flushEntries = () => {
      pendingFrameRef.current = null;
      for (const registration of registrationsRef.current.values()) {
        if (!registration.observed) continue;
        const priority = getPriority(registration.element, root);
        if (!priority) {
          registration.cancelQueued?.();
          registration.cancelQueued = undefined;
          continue;
        }
        if (registration.cancelQueued) continue;
        registration.cancelQueued = scheduler.enqueue({
          ...registration,
          priority,
          bottom: registration.element.getBoundingClientRect().bottom,
        });
      }
    };
    const scheduleCheck = () => {
      if (pendingFrameRef.current !== null) window.cancelAnimationFrame(pendingFrameRef.current);
      pendingFrameRef.current = window.requestAnimationFrame(() => {
        pendingFrameRef.current = window.requestAnimationFrame(flushEntries);
      });
    };
    const observer = new IntersectionObserver(entries => {
      for (const { target } of entries) {
        const registration = registrationsRef.current.get(target);
        if (registration) registration.observed = true;
      }
      scheduleCheck();
    }, {
      root,
      rootMargin: `${PREFETCH_VIEWPORT_RATIO * 100}% 0px 0px 0px`,
      threshold: 0,
    });
    root.addEventListener('scroll', scheduleCheck, { passive: true });
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleCheck);
    resize?.observe(root);
    observerRef.current = observer;
    for (const element of registrationsRef.current.keys()) observer.observe(element);

    return () => {
      observer.disconnect();
      observerRef.current = null;
      root.removeEventListener('scroll', scheduleCheck);
      resize?.disconnect();
      if (pendingFrameRef.current !== null) {
        window.cancelAnimationFrame(pendingFrameRef.current);
        pendingFrameRef.current = null;
      }
    };
  }, [rootRef, scheduler]);

  useEffect(() => () => {
    scheduler.clear({ abortActive: true });
    registrationsRef.current.clear();
  }, [scheduler]);

  return (
    <MessageMediaContext.Provider value={schedule}>
      {children}
    </MessageMediaContext.Provider>
  );
}

export function useMessageMediaScheduler() {
  return useContext(MessageMediaContext);
}
