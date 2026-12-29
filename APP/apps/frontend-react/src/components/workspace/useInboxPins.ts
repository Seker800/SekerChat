import { useCallback, useState } from 'react';

export function useInboxPins(userId: string) {
  const key = 'sekerchat.inbox.pins.' + userId;
  const [pins, setPins] = useState(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
      if (Array.isArray(saved)) return new Set<string>(saved.filter(id => typeof id === 'string'));
    } catch {
      // Private browsing can disable storage.
    }
    return new Set<string>();
  });

  const togglePin = useCallback((id: string) => {
    const next = new Set(pins);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPins(next);
    try {
      localStorage.setItem(key, JSON.stringify([...next]));
    } catch {
      // Keep pins usable for this session.
    }
  }, [key, pins]);
  return { pins, togglePin };
}
