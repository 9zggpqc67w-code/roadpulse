import { Globe, Layers, LayoutDashboard, Map as MapIcon } from 'lucide-react';
import { LayoutGroup, motion } from 'motion/react';
import type { ExplorationMode, NavSection } from '../types/roadpulse';
import { PulseBeaconDot } from './motion/MotionPrimitives';
import {
  RP_EASE,
  RP_SPRING_MICRO,
  RP_SPRING_NAV,
} from '../utils/motionPresets';

interface TopBarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  mode: ExplorationMode;
  onChangeMode: (mode: ExplorationMode) => void;
  uiOpacity: number;
  criticalCount: number;
  activeZoneName?: string;
  onBackToPlatform?: () => void;
}

const NAV_ITEMS: { id: NavSection; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'corridors', label: 'Corridors' },
  { id: 'incidents', label: 'Incidents' },
  { id: 'atmosphere', label: 'Layers' },
];

const MODE_ITEMS: {
  id: ExplorationMode;
  label: string;
  hideOnXs?: boolean;
  icon: 'twin' | 'sat' | 'google';
}[] = [
  { id: 'digital-twin', label: 'Digital Twin', icon: 'twin' },
  { id: 'satellite-twin', label: 'Satellite', hideOnXs: true, icon: 'sat' },
  { id: 'google-3d', label: 'Google 3D', icon: 'google' },
];

export function TopBar({
  activeSection,
  onSelectSection,
  mode,
  onChangeMode,
  uiOpacity,
  criticalCount,
  activeZoneName = 'RNSIT Campus & Surroundings',
  onBackToPlatform,
}: TopBarProps) {
  const revealed = uiOpacity > 0.12;

  return (
    <motion.header
      initial={false}
      animate={{
        opacity: uiOpacity,
        y: revealed ? 0 : -14,
      }}
      transition={{ duration: 0.6, ease: RP_EASE }}
      className="pointer-events-none fixed top-0 left-0 right-0 z-30 flex items-center justify-between gap-4 px-4 pt-4 md:px-6 md:pt-5"
    >
      {/* Zone 1: Minimal RoadPulse wordmark */}
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: revealed ? 1 : 0, y: revealed ? 0 : -12 }}
        transition={{ duration: 0.5, delay: 0.04, ease: RP_EASE }}
        className="pointer-events-auto flex items-center gap-3"
      >
        <motion.button
          type="button"
          onClick={() => onSelectSection('overview')}
          aria-label="RoadPulse overview"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          transition={RP_SPRING_MICRO}
          className="group flex items-center gap-2.5 rounded-xl px-3 py-2 rp-glass hover:border-teal-300/35 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-teal-300 shrink-0"
          >
            <motion.path
              d="M2.5 13h4.2l2.6-6.8 4.4 11.6 2.7-4.8h5.1"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1.0, ease: RP_EASE }}
            />
          </svg>
          <span className="title-3 text-white tracking-tight whitespace-nowrap shrink-0">
            RoadPulse
          </span>
        </motion.button>

        {onBackToPlatform && (
          <motion.button
            type="button"
            onClick={onBackToPlatform}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            transition={RP_SPRING_MICRO}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2 rp-glass text-teal-200 hover:text-white hover:border-teal-300/35 button-xsm whitespace-nowrap shrink-0 transition-colors"
            title="Return to RoadPulse Management Platform"
          >
            <LayoutDashboard className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Platform</span>
          </motion.button>
        )}

        <div className="hidden xl:flex items-center gap-2 caption-4 text-slate-300/85 whitespace-nowrap max-w-[260px]">
          <span className="truncate">{activeZoneName}</span>
        </div>
      </motion.div>

      {/* Zone 2: Floating centered navigation with spring layoutId indicator */}
      <LayoutGroup id="rp-primary-nav">
        <motion.nav
          aria-label="Primary navigation"
          initial={{ opacity: 0, y: -14 }}
          animate={{ opacity: revealed ? 1 : 0, y: revealed ? 0 : -14 }}
          transition={{ duration: 0.55, delay: 0.1, ease: RP_EASE }}
          className="pointer-events-auto hidden md:flex items-center gap-1 rounded-xl p-1 rp-glass"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                onClick={() => onSelectSection(item.id)}
                aria-current={isActive ? 'page' : undefined}
                whileHover={{ y: -0.5 }}
                whileTap={{ scale: 0.97 }}
                transition={RP_SPRING_MICRO}
                className={`relative px-3.5 py-2 rounded-lg button-xsm whitespace-nowrap shrink-0 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 ${
                  isActive ? 'text-teal-100' : 'text-slate-300 hover:text-white'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="rp-nav-active-pill"
                    transition={RP_SPRING_NAV}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-lg bg-teal-400/18 border border-teal-300/35"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <span>{item.label}</span>
                  {item.id === 'incidents' && criticalCount > 0 ? (
                    <span className="inline-flex items-center gap-1.5 ml-0.5">
                      <PulseBeaconDot severity="critical" size="sm" />
                      <span className="rp-mono text-red-400">
                        {criticalCount}
                      </span>
                    </span>
                  ) : null}
                </span>
              </motion.button>
            );
          })}
        </motion.nav>
      </LayoutGroup>

      {/* Zone 3: Exploration mode switch with spring layoutId glide */}
      <LayoutGroup id="rp-exploration-mode">
        <motion.div
          role="group"
          aria-label="Exploration mode"
          initial={{ opacity: 0, y: -14 }}
          animate={{ opacity: revealed ? 1 : 0, y: revealed ? 0 : -14 }}
          transition={{ duration: 0.55, delay: 0.16, ease: RP_EASE }}
          className="pointer-events-auto flex items-center gap-1 rounded-xl p-1 rp-glass"
        >
          {MODE_ITEMS.map((item) => {
            const isSelected = mode === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                onClick={() => onChangeMode(item.id)}
                aria-pressed={isSelected}
                whileTap={{ scale: 0.97 }}
                transition={RP_SPRING_MICRO}
                className={`relative ${
                  item.hideOnXs ? 'hidden sm:flex' : 'flex'
                } items-center gap-1.5 px-3 py-2 rounded-lg button-xsm whitespace-nowrap shrink-0 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 ${
                  isSelected
                    ? 'text-teal-100'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {isSelected && (
                  <motion.span
                    layoutId="rp-mode-active-pill"
                    transition={RP_SPRING_NAV}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-lg bg-teal-400/20 border border-teal-300/38"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  {item.icon === 'twin' ? (
                    <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : item.icon === 'sat' ? (
                    <MapIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{item.label}</span>
                </span>
              </motion.button>
            );
          })}
        </motion.div>
      </LayoutGroup>
    </motion.header>
  );
}

