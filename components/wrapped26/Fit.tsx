'use client';

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';

import { fitFontSize } from '@/lib/wrapped26/story';

/**
 * A hero number that never runs off its card (Arthur, 26 November 2026,
 * iPhone: "1,118" on the authorities card cut at the right edge). It is drawn
 * at the kit's size and made smaller only when its final text (the count-up's
 * last value, not the 0 it starts from) would be wider than the room its
 * parent gives it, less `reserve` for what sits beside it. Measured in the
 * real display font once the fonts have loaded; the size is written straight
 * onto the element, so nothing re-renders.
 */
export function Fit({
  text,
  max,
  reserve = 0,
  className,
  style,
  children,
  ...rest
}: {
  /** The text the number ends on, e.g. "1,118" or "Top 100%". */
  text: string;
  /** The kit's size on the 1080 canvas, the largest it is drawn. */
  max: number;
  /** Canvas px beside it in the same row ("times"), kept free. */
  reserve?: number;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
  'data-a'?: string;
  'aria-label'?: string;
  'aria-hidden'?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let gone = false;
    const fit = () => {
      const box = el.parentElement;
      const pen = document.createElement('canvas').getContext('2d');
      if (gone || !box || !pen) return;
      const look = getComputedStyle(el);
      pen.font = `${look.fontStyle} ${look.fontWeight} 100px ${look.fontFamily}`;
      const own = parseFloat(look.paddingLeft) + parseFloat(look.paddingRight) + parseFloat(look.borderLeftWidth) + parseFloat(look.borderRightWidth);
      const room = box.clientWidth - parseFloat(getComputedStyle(box).paddingLeft) - parseFloat(getComputedStyle(box).paddingRight) - reserve - own;
      el.style.fontSize = `${fitFontSize(pen.measureText(text).width, parseFloat(look.letterSpacing) || 0, [...text].length, room, max)}px`;
    };
    fit();
    void document.fonts?.ready.then(fit);
    return () => {
      gone = true;
    };
  }, [text, max, reserve]);
  return (
    <div ref={ref} className={className} style={{ ...style, fontSize: max }} {...rest}>
      {children}
    </div>
  );
}
