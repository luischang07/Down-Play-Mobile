import React, { useEffect, useRef, useState } from 'react';

interface MarqueeTextProps {
  text: string;
  className?: string;
}

/**
 * Smooth horizontal marquee that only scrolls when the text overflows its container.
 */
export const MarqueeText: React.FC<MarqueeTextProps> = ({ text, className = '' }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const check = () => {
      if (cancelled) return;
      const container = containerRef.current;
      const measure = measureRef.current;
      if (!container || !measure) return;
      setOverflows(measure.scrollWidth > container.clientWidth + 2);
    };
    check();
    const raf = requestAnimationFrame(check);
    const ro = new ResizeObserver(check);
    if (containerRef.current) ro.observe(containerRef.current);
    document.fonts?.ready?.then(check);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [text]);

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden whitespace-nowrap ${className}`.trim()}
    >
      {/* Hidden single-copy measurer */}
      <span
        ref={measureRef}
        aria-hidden="true"
        className="invisible absolute pointer-events-none whitespace-nowrap"
      >
        {text}
      </span>

      {overflows ? (
        <div className="marquee-track inline-flex items-center whitespace-nowrap">
          <span className="pr-10">{text}</span>
          <span className="pr-10" aria-hidden="true">
            {text}
          </span>
        </div>
      ) : (
        <span className="block truncate">{text}</span>
      )}
    </div>
  );
};
