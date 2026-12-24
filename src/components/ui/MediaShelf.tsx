"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface MediaShelfProps {
  children: React.ReactNode;
  className?: string;
}

export function MediaShelf({ children, className = "" }: MediaShelfProps) {
  const railRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollState();
    const el = railRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateScrollState);
    ro.observe(el);
    window.addEventListener("resize", updateScrollState);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateScrollState);
    };
  }, [children, updateScrollState]);

  const scrollByAmount = (direction: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    const step = Math.max(240, Math.floor(el.clientWidth * 0.78));
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  return (
    <div className="media-shelf-wrap">
      {canLeft && (
        <>
          <div className="shelf-edge-fade-left" aria-hidden="true" />
          <button
            type="button"
            className="shelf-nav-btn shelf-nav-btn-left"
            aria-label="Scroll left"
            onClick={() => scrollByAmount(-1)}
          >
            <ChevronLeft size={18} />
          </button>
        </>
      )}

      <div
        ref={railRef}
        className={`media-shelf ${className}`.trim()}
        onScroll={updateScrollState}
      >
        {children}
      </div>

      {canRight && (
        <>
          <div className="shelf-edge-fade-right" aria-hidden="true" />
          <button
            type="button"
            className="shelf-nav-btn shelf-nav-btn-right"
            aria-label="Scroll right"
            onClick={() => scrollByAmount(1)}
          >
            <ChevronRight size={18} />
          </button>
        </>
      )}
    </div>
  );
}
