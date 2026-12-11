import { AnimatePresence, motion } from 'motion/react';
import type { CameraPose, NetworkHealthSummary } from '../types/roadpulse';
import {
  AnimatedCounter,
  PulseBeaconDot,
  ScanlineBeam,
} from './motion/MotionPrimitives';
import {
  RP_EASE,
  RP_SPRING_MICRO,
  RP_SPRING_PANEL,
} from '../utils/motionPresets';

interface HealthStatsStripProps {
  summary: NetworkHealthSummary;
  cameraPose: CameraPose;
  buildingCount: number;
  osmLive: boolean;
  uiOpacity: number;
  onOpenIncidents: () => void;
}

export function HealthStatsStrip({
  summary,
  cameraPose,
  buildingCount,
  osmLive,
  uiOpacity,
  onOpenIncidents,
}: HealthStatsStripProps) {
  const revealed = uiOpacity > 0.12;

  return (
    <motion.aside
      layout
      aria-label="Road network health summary"
      initial={{ opacity: 0, y: -12 }}
      animate={{
        opacity: uiOpacity,
        y: revealed ? 0 : -12,
      }}
      transition={{
        opacity: { duration: 0.55, delay: 0.18, ease: RP_EASE },
        y: { duration: 0.55, delay: 0.18, ease: RP_EASE },
        layout: RP_SPRING_PANEL,
      }}
      className="pointer-events-auto fixed top-20 left-4 md:left-6 z-20 hidden sm:flex items-center gap-4 rounded-xl px-4 py-2.5 rp-glass overflow-hidden"
    >
      <ScanlineBeam triggerKey={osmLive ? 'osm-live' : 'seed'} />

      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: revealed ? 1 : 0, y: revealed ? 0 : 6 }}
        transition={{ duration: 0.45, delay: 0.22, ease: RP_EASE }}
        className="flex flex-col"
      >
        <span className="caption-5 text-slate-400 whitespace-nowrap">
          Network index
        </span>
        <div className="flex items-baseline gap-1.5">
          <AnimatedCounter
            value={summary.healthIndex}
            decimals={1}
            duration={0.95}
            className="title-3 text-teal-200"
          />
          <span className="caption-5 text-slate-400">/ 100</span>
        </div>
      </motion.div>

      <div aria-hidden="true" className="h-7 w-px bg-white/10" />

      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: revealed ? 1 : 0, y: revealed ? 0 : 6 }}
        transition={{ duration: 0.45, delay: 0.28, ease: RP_EASE }}
        className="flex flex-col"
      >
        <span className="caption-5 text-slate-400 whitespace-nowrap">
          Monitored span
        </span>
        <AnimatedCounter
          value={summary.monitoredKm}
          decimals={summary.monitoredKm % 1 === 0 ? 0 : 1}
          suffix=" km"
          duration={0.85}
          className="title-4 text-white whitespace-nowrap"
        />
      </motion.div>

      <div aria-hidden="true" className="h-7 w-px bg-white/10" />

      <motion.button
        type="button"
        onClick={onOpenIncidents}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: revealed ? 1 : 0, y: revealed ? 0 : 6 }}
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.98 }}
        transition={{
          opacity: { duration: 0.45, delay: 0.34, ease: RP_EASE },
          y: { duration: 0.45, delay: 0.34, ease: RP_EASE },
          scale: RP_SPRING_MICRO,
        }}
        className="flex flex-col text-left rounded-md px-1.5 py-0.5 -mx-1.5 hover:bg-white/5 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300"
      >
        <span className="caption-5 text-slate-400 whitespace-nowrap">
          Critical defects
        </span>
        <div className="flex items-center gap-2">
          <PulseBeaconDot severity="critical" size="sm" />
          <AnimatedCounter
            value={summary.criticalCount}
            duration={0.65}
            className="title-4 text-red-400"
          />
          <span className="caption-5 text-slate-400 whitespace-nowrap">
            <AnimatedCounter value={summary.severeCount} duration={0.7} /> severe
          </span>
        </div>
      </motion.button>

      <div aria-hidden="true" className="hidden lg:block h-7 w-px bg-white/10" />

      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: revealed ? 1 : 0, y: revealed ? 0 : 6 }}
        transition={{ duration: 0.45, delay: 0.4, ease: RP_EASE }}
        className="hidden lg:flex flex-col"
      >
        <span className="caption-5 text-slate-400 whitespace-nowrap">
          3D structures
        </span>
        <div className="flex items-baseline gap-1.5">
          <AnimatedCounter
            value={buildingCount}
            duration={0.9}
            className="title-4 text-slate-100"
          />
          <AnimatePresence mode="wait">
            <motion.span
              key={osmLive ? 'osm-live' : 'osm-seed'}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.28, ease: RP_EASE }}
              className="caption-5 text-teal-300/85 whitespace-nowrap"
            >
              {osmLive ? 'OSM live' : 'OSM footprint'}
            </motion.span>
          </AnimatePresence>
        </div>
      </motion.div>

      <div aria-hidden="true" className="hidden xl:block h-7 w-px bg-white/10" />

      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: revealed ? 1 : 0, y: revealed ? 0 : 6 }}
        transition={{ duration: 0.45, delay: 0.46, ease: RP_EASE }}
        className="hidden xl:flex flex-col"
      >
        <span className="caption-5 text-slate-400 whitespace-nowrap">
          Coordinates
        </span>
        <span className="caption-4 rp-mono text-slate-200 whitespace-nowrap">
          {cameraPose.lat.toFixed(4)} N, {cameraPose.lng.toFixed(4)} E
        </span>
      </motion.div>
    </motion.aside>
  );
}

