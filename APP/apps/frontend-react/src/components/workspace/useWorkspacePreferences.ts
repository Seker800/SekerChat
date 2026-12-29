import { useState } from 'react';

// One preference per browser, independent of the selected channel/server.
export function useWorkspaceFlag(name: 'light' | 'overview') {
  const key = 'sekerchat.workspace.' + name;
  const [value, setValue] = useState(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) return saved === '1';
    } catch {
      // Storage may be disabled in embedded browsers.
    }
    return false;
  });

  function toggle() {
    setValue(!value);
    try {
      localStorage.setItem(key, value ? '0' : '1');
    } catch {
      // The in-memory preference still works for this workspace.
    }
  }

  return [value, toggle] as const;
}
