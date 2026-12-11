import { useEffect, useRef } from 'react';
import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
} from 'motion/react';
import type { IncidentSeverity } from '../../types/roadpulse';
import {
  RP_EASE,
  RP_SPRING_MICRO,
  formatAnimatedValue,
  getSeverityPulseSpec,
  splitHeadlineWords,
} from '../../utils/motionPresets';

interface AnimatedCounterProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  className?: string;
}

/**
 * Smoothly animates numerical telemetry values using Motion's imperative
 * `animate()` + `useMotionValue` without causing 60fps React re-renders.
 */
export function AnimatedCounter({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  duration = 0.65,
  className = '',
}: AnimatedCounterProps) {
  const prefersReduced = useReducedMotion();
  const motionVal = useMotionValue(prefersReduced ? value : 0);
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    const node = spanRef.current;
    if (!node) return;

    if (prefersReduced) {
      motionVal.set(value);
      node.textContent = formatAnimatedValue(value, decimals, prefix, suffix);
      hasMountedRef.current = true;
      return;
    }

    const fromVal = hasMountedRef.current
      ? motionVal.get()
      : Math.max(0, value * 0.65);
    hasMountedRef.current = true;
    motionVal.set(fromVal);

    const controls = animate(motionVal, value, {
      duration,
      ease: RP_EASE,
      onUpdate: (latest) => {
        if (spanRef.current) {
          spanRef.current.textContent = formatAnimatedValue(
            latest,
            decimals,
            prefix,
            suffix
          );
        }
      },
    });

    return () => {
      controls.stop();
    };
  }, [value, decimals, prefix, suffix, duration, motionVal, prefersReduced]);

  return (
    <span ref={spanRef} className={`rp-mono ${className}`}>
      {formatAnimatedValue(value, decimals, prefix, suffix)}
    </span>
  );
}

interface PulseBeaconDotProps {
  severity: IncidentSeverity;
  size?: 'sm' | 'md';
  active?: boolean;
}

/**
 * Pulsating holographic road incident indicator with expanding radar ring.
 */
export function PulseBeaconDot({
  severity,
  size = 'sm',
  active = true,
}: PulseBeaconDotProps) {
  const prefersReduced = useReducedMotion();
  const spec = getSeverityPulseSpec(severity);
  const dims = size === 'md' ? 'w-2.5 h-2.5' : 'w-2 h-2';

  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex items-center justify-center shrink-0 ${dims}`}
    >
      {active && !prefersReduced && (
        <motion.span
          className="absolute inset-0 rounded-full"
          style={{ border: `1px solid ${spec.ringColor}` }}
          initial={{ scale: 0.9, opacity: 0.85 }}
          animate={{ scale: spec.maxScale, opacity: 0 }}
          transition={{
            duration: spec.durationSec,
            repeat: Infinity,
            ease: 'easeOut',
          }}
        />
      )}
      <motion.span
        className={`relative rounded-full ${dims} ${spec.coreClass}`}
        style={{ boxShadow: spec.glowShadow }}
        animate={
          active && !prefersReduced && severity === 'critical'
            ? { scale: [1, 1.18, 1] }
            : undefined
        }
        transition={{
          duration: spec.durationSec,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      />
    </span>
  );
}

interface ScanlineBeamProps {
  triggerKey?: string | number;
  className?: string;
}

/**
 * Subtle single-pass cyan holographic scanning sheen that sweeps across
 * glass panels on entrance or context switches.
 */
export function ScanlineBeam({
  triggerKey = 'scan',
  className = '',
}: ScanlineBeamProps) {
  const prefersReduced = useReducedMotion();
  if (prefersReduced) return null;

  return (
    <motion.div
      key={triggerKey}
      aria-hidden="true"
      initial={{ y: '-120%', opacity: 0 }}
      animate={{ y: '420%', opacity: [0, 0.55, 0.25, 0] }}
      transition={{ duration: 1.05, ease: RP_EASE }}
      className={`pointer-events-none absolute inset-x-0 top-0 h-16 z-10 ${className}`}
      style={{
        background:
          'linear-gradient(180deg, rgba(46,230,197,0) 0%, rgba(46,230,197,0.14) 50%, rgba(46,230,197,0) 100%)',
      }}
    />
  );
}

interface HolographicTextRevealProps {
  text: string;
  className?: string;
  as?: 'h1' | 'h2' | 'p';
  delay?: number;
  stagger?: number;
}

/**
 * Masked kinetic word-by-word text reveal with subtle upward float.
 */
export function HolographicTextReveal({
  text,
  className = '',
  as = 'h2',
  delay = 0,
  stagger = 0.055,
}: HolographicTextRevealProps) {
  const prefersReduced = useReducedMotion();
  const words = splitHeadlineWords(text);
  const Tag = as === 'h1' ? motion.h1 : as === 'h2' ? motion.h2 : motion.p;

  if (prefersReduced) {
    return <Tag className={className}>{text}</Tag>;
  }

  return (
    <Tag
      className={className}
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            delayChildren: delay,
            staggerChildren: stagger,
          },
        },
      }}
    >
      {words.map((word, idx) => (
        <span
          key={`${word}-${idx}`}
          className="inline-block overflow-hidden align-bottom mr-[0.26em] last:mr-0"
        >
          <motion.span
            className="inline-block"
            variants={{
              hidden: { y: '105%', opacity: 0 },
              visible: {
                y: '0%',
                opacity: 1,
                transition: { duration: 0.55, ease: RP_EASE },
              },
            }}
          >
            {word}
          </motion.span>
        </span>
      ))}
    </Tag>
  );
}

interface HolographicSwitchProps {
  checked: boolean;
  label: string;
  onToggle: () => void;
}

/**
 * Spring-animated layer visibility toggle switch for smoked-glass drawers.
 */
export function HolographicSwitch({
  checked,
  label,
  onToggle,
}: HolographicSwitchProps) {
  return (
    <motion.button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      whileHover={{ scale: 1.015 }}
      whileTap={{ scale: 0.98 }}
      transition={RP_SPRING_MICRO}
      className={`flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 border transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300 ${
        checked
          ? 'bg-teal-400/14 border-teal-300/35 text-white'
          : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
      }`}
    >
      <span className="caption-4 whitespace-nowrap">{label}</span>
      <span className="flex items-center gap-2 shrink-0">
        <span
          className={`caption-5 rp-mono ${checked ? 'text-teal-200' : 'text-slate-500'}`}
        >
          {checked ? 'On' : 'Off'}
        </span>
        <span
          aria-hidden="true"
          className={`relative inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors duration-300 ${
            checked ? 'bg-teal-400/35' : 'bg-white/10'
          }`}
        >
          <motion.span
            layout
            transition={RP_SPRING_MICRO}
            className={`h-3 w-3 rounded-full ${
              checked
                ? 'bg-teal-300 shadow-[0_0_8px_rgba(46,230,197,0.85)]'
                : 'bg-slate-400'
            }`}
            style={{ marginLeft: checked ? 'auto' : 0 }}
          />
        </span>
      </span>
    </motion.button>
  );
}

interface CameraFlightBannerProps {
  active: boolean;
  label: string;
  flightId: number;
}

/**
 * Coordinated camera-flight HUD micro-indicator: glides softly below the top bar
 * whenever the 3D camera transitions to an incident, corridor, or viewpoint.
 */
export function CameraFlightBanner({
  active,
  label,
  flightId,
}: CameraFlightBannerProps) {
  return (
    <AnimatePresence>
      {active && label && (
        <motion.div
          key={flightId}
          aria-live="polite"
          initial={{ opacity: 0, y: -10, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.96 }}
          transition={{ duration: 0.35, ease: RP_EASE }}
          className="pointer-events-none fixed top-[4.5rem] left-1/2 -translate-x-1/2 z-30 hidden md:flex items-center gap-2.5 rounded-xl px-3.5 py-1.5 rp-glass border border-teal-300/30 overflow-hidden"
        >
          <motion.span
            aria-hidden="true"
            className="w-1.5 h-1.5 rounded-full bg-teal-300"
            animate={{ opacity: [0.35, 1, 0.35], scale: [0.85, 1.25, 0.85] }}
            transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
          />
          <span className="caption-5 rp-mono text-teal-200/95 tracking-wide whitespace-nowrap">
            {label}
          </span>
          <motion.div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-[1.5px] bg-gradient-to-r from-transparent via-teal-300/80 to-transparent"
            initial={{ x: '-100%' }}
            animate={{ x: '100%' }}
            transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
