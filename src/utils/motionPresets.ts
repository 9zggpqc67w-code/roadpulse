import type { IncidentSeverity } from '../types/roadpulse';

/** Weighted cinematic easing matching dark holographic brand feel */
export const RP_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

/** Crisp spring for shared-layout navigation pills and tabs */
export const RP_SPRING_NAV = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
  mass: 0.85,
};

/** Smooth fluid spring for smoked glass panels and contextual expansions */
export const RP_SPRING_PANEL = {
  type: 'spring' as const,
  stiffness: 310,
  damping: 32,
  mass: 0.92,
};

/** Tactile micro-interaction spring for buttons and layer switches */
export const RP_SPRING_MICRO = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 34,
  mass: 0.7,
};

export interface SeverityPulseSpec {
  durationSec: number;
  maxScale: number;
  ringColor: string;
  coreClass: string;
  glowShadow: string;
}

/**
 * Pure mapping from incident severity to restrained holographic pulse cadence.
 * Critical defects ping more urgently; moderate defects breathe gently.
 */
export function getSeverityPulseSpec(
  severity: IncidentSeverity
): SeverityPulseSpec {
  switch (severity) {
    case 'critical':
      return {
        durationSec: 1.55,
        maxScale: 2.8,
        ringColor: 'rgba(248, 113, 113, 0.72)',
        coreClass: 'bg-red-500',
        glowShadow: '0 0 10px rgba(239, 68, 68, 0.75)',
      };
    case 'severe':
      return {
        durationSec: 2.15,
        maxScale: 2.35,
        ringColor: 'rgba(251, 146, 60, 0.62)',
        coreClass: 'bg-orange-500',
        glowShadow: '0 0 8px rgba(249, 115, 22, 0.6)',
      };
    case 'moderate':
    default:
      return {
        durationSec: 2.8,
        maxScale: 1.95,
        ringColor: 'rgba(251, 191, 36, 0.5)',
        coreClass: 'bg-amber-400',
        glowShadow: '0 0 6px rgba(245, 158, 11, 0.5)',
      };
  }
}

/**
 * Formats an interpolated numeric counter value safely without flicker or -0.
 */
export function formatAnimatedValue(
  value: number,
  decimals = 0,
  prefix = '',
  suffix = ''
): string {
  const safeVal = Number.isFinite(value) ? value : 0;
  const factor = Math.pow(10, Math.max(0, decimals));
  const rounded = Math.round(safeVal * factor) / factor;
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  const formatted =
    decimals > 0
      ? normalized.toFixed(decimals)
      : Math.round(normalized).toString();
  return `${prefix}${formatted}${suffix}`;
}

/**
 * Computes bounded staggered entrance delay so long lists never feel sluggish.
 */
export function computeStaggerDelay(
  index: number,
  stepSec = 0.04,
  maxDelaySec = 0.32
): number {
  if (index <= 0) return 0;
  return Math.min(maxDelaySec, Number((index * stepSec).toFixed(4)));
}

/**
 * Splits a headline into trimmed words for staggered kinetic typography reveal.
 */
export function splitHeadlineWords(text: string): string[] {
  return text
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);
}
