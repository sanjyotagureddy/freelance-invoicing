import React, { useEffect, useRef, useState } from 'react';

interface AnimatedNumberProps {
  value: number;
  format: (n: number) => string;
  durationMs?: number;
  animateOnMount?: boolean;
  className?: string;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  format,
  durationMs = 280,
  animateOnMount = true,
  className,
}) => {
  const initial = animateOnMount && !prefersReducedMotion() && value !== 0 ? 0 : value;
  const [displayValue, setDisplayValue] = useState<number>(initial);
  const currentRef = useRef<number>(initial);

  useEffect(() => {
    const startValue = currentRef.current;
    if (startValue === value) return;

    if (prefersReducedMotion() || durationMs <= 0 || typeof requestAnimationFrame === 'undefined') {
      currentRef.current = value;
      setDisplayValue(value);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(startValue + (value - startValue) * eased);
      currentRef.current = next;
      setDisplayValue(next);

      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentRef.current = value;
        setDisplayValue(value);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [value, durationMs]);

  return <span className={className}>{format(displayValue)}</span>;
};
