import { useEffect, useState } from 'react';
import styles from './UnreadBadge.module.css';

export function UnreadBadge({
  count,
  className,
  cap = false,
}: {
  count: number;
  className: string;
  cap?: boolean;
}) {
  const [shown, setShown] = useState(count);
  useEffect(() => {
    if (count > 0) {
      setShown(count);
    } else if (shown > 0) {
      const timer = setTimeout(() => setShown(0), 350);
      return () => clearTimeout(timer);
    }
  }, [count, shown]);
  if (!count && !shown) return null;
  return (
    <span
      className={count ? className : className + ' ' + styles.leaving}
      data-unread={count || undefined}
      aria-hidden={!count}
    >
      {cap && (count || shown) > 99 ? '99+' : count || shown}
    </span>
  );
}
