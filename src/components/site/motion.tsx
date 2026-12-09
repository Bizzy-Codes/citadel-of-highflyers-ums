import { Fragment, useRef } from 'react';
import type { ReactNode, CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';
import type { MotionValue } from 'framer-motion';

/* ------------------------------------------------------------------ */
/* Shared motion helpers for the public website only.                  */
/* Nothing in the portal imports from here.                            */
/* ------------------------------------------------------------------ */

const SPRING = { stiffness: 90, damping: 20, mass: 0.6 };

/** Words that rise up out of a mask, one after another, when scrolled to. */
export const SplitWords = ({
  text,
  className = '',
  delay = 0,
  as: Tag = 'span',
}: {
  text: string;
  className?: string;
  delay?: number;
  as?: 'span' | 'h1' | 'h2' | 'h3';
}) => {
  const reduce = useReducedMotion();
  const words = text.split(' ');
  const Wrapper = motion[Tag] as typeof motion.span;
  return (
    <Wrapper
      className={`cx-split ${className}`}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, amount: 0.2 }}
      transition={{ staggerChildren: 0.07, delayChildren: delay }}
      aria-label={text}
    >
      {words.map((w, i) => (
        <Fragment key={`${w}-${i}`}>
        <span className="cx-split-mask" aria-hidden="true">
          <motion.span
            className="cx-split-word"
            variants={{
              hidden: reduce ? { opacity: 1 } : { y: '115%', rotate: 6 },
              show: { y: '0%', rotate: 0, opacity: 1 },
            }}
            transition={{ type: 'spring', stiffness: 160, damping: 18 }}
          >
            {w}
          </motion.span>
        </span>
        {i < words.length - 1 ? ' ' : ''}
        </Fragment>
      ))}
    </Wrapper>
  );
};

type Dir = 'left' | 'right' | 'up' | 'down' | 'zoom' | 'spin';

const FROM: Record<Dir, { x: number; y: number; rotate: number; scale: number }> = {
  left: { x: -220, y: 0, rotate: -14, scale: 0.9 },
  right: { x: 220, y: 0, rotate: 14, scale: 0.9 },
  up: { x: 0, y: 160, rotate: 0, scale: 0.92 },
  down: { x: 0, y: -160, rotate: 0, scale: 0.92 },
  zoom: { x: 0, y: 60, rotate: 0, scale: 0.4 },
  spin: { x: 0, y: 80, rotate: -35, scale: 0.6 },
};

/**
 * Flies in from off to the side *as you scroll* -- the element is
 * scrubbed by scroll position (scroll down: it arrives, scroll up: it
 * leaves again), then settles at rest once it is mid-screen.
 */
export const ScrubIn = ({
  children,
  from = 'up',
  className = '',
  style,
  rotate,
  distance = 1,
}: {
  children: ReactNode;
  from?: Dir;
  className?: string;
  style?: CSSProperties;
  /** extra rest-state tilt, in degrees (polaroid look) */
  rotate?: number;
  distance?: number;
}) => {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start 98%', 'start 58%'],
  });
  const p = useSpring(scrollYProgress, SPRING);
  const f = FROM[from];
  const x = useTransform(p, [0, 1], [f.x * distance, 0]);
  const y = useTransform(p, [0, 1], [f.y * distance, 0]);
  const r = useTransform(p, [0, 1], [f.rotate + (rotate ?? 0), rotate ?? 0]);
  const s = useTransform(p, [0, 1], [f.scale, 1]);
  const o = useTransform(p, [0, 0.45, 1], [0, 1, 1]);

  if (reduce) {
    return (
      <div className={className} style={{ ...style, rotate: rotate ? `${rotate}deg` : undefined }}>
        {children}
      </div>
    );
  }
  return (
    <motion.div ref={ref} className={className} style={{ ...style, x, y, rotate: r, scale: s, opacity: o }}>
      {children}
    </motion.div>
  );
};

/** A simple fade-and-pop on first sight (not scrubbed). */
export const Pop = ({
  children,
  className = '',
  delay = 0,
  style,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  style?: CSSProperties;
}) => {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      style={style}
      initial={reduce ? false : { opacity: 0, y: 36, scale: 0.92 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.35 }}
      transition={{ type: 'spring', stiffness: 140, damping: 16, delay }}
    >
      {children}
    </motion.div>
  );
};

/** Card that leans toward the pointer. Touch devices simply get no tilt. */
export const Tilt = ({
  children,
  className = '',
  max = 9,
}: {
  children: ReactNode;
  className?: string;
  max?: number;
}) => {
  const reduce = useReducedMotion();
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 220, damping: 18 });
  const sry = useSpring(ry, { stiffness: 220, damping: 18 });

  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (reduce || e.pointerType === 'touch') return;
    const b = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - b.left) / b.width - 0.5;
    const py = (e.clientY - b.top) / b.height - 0.5;
    ry.set(px * max * 2);
    rx.set(-py * max * 2);
  };
  const onLeave = () => {
    rx.set(0);
    ry.set(0);
  };

  return (
    <motion.div
      className={className}
      style={{ rotateX: srx, rotateY: sry, transformPerspective: 800 }}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      whileTap={{ scale: 0.97 }}
    >
      {children}
    </motion.div>
  );
};

/**
 * A decorative shape that drifts with the mouse AND with page scroll at
 * its own speed (depth), so the background feels layered.
 */
export const DriftShape = ({
  children,
  className = '',
  depth = 1,
  scroll,
  mx,
  my,
  style,
  bob = 0,
}: {
  children: ReactNode;
  className?: string;
  depth?: number;
  scroll: MotionValue<number>;
  mx: MotionValue<number>;
  my: MotionValue<number>;
  style?: CSSProperties;
  /** seconds for one idle bob cycle (0 = none) */
  bob?: number;
}) => {
  const reduce = useReducedMotion();
  const sy = useTransform(scroll, [0, 1], [0, -260 * depth]);
  const sr = useTransform(scroll, [0, 1], [0, 80 * depth]);
  const px = useTransform(mx, (v) => v * 26 * depth);
  const py = useTransform(my, (v) => v * 26 * depth);
  if (reduce) {
    return (
      <div className={className} style={style} aria-hidden="true">
        {children}
      </div>
    );
  }
  return (
    <motion.div className={className} style={{ ...style, x: px, y: sy, rotate: sr }} aria-hidden="true">
      <motion.div
        style={{ y: py }}
        animate={bob ? { y: [0, -14, 0] } : undefined}
        transition={bob ? { duration: bob, repeat: Infinity, ease: 'easeInOut' } : undefined}
      >
        {children}
      </motion.div>
    </motion.div>
  );
};
