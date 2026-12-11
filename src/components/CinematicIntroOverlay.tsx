import { AnimatePresence, motion } from 'motion/react';
import { HolographicTextReveal } from './motion/MotionPrimitives';
import { RP_EASE, RP_SPRING_MICRO } from '../utils/motionPresets';

interface CinematicIntroOverlayProps {
  visible: boolean;
  phase: string;
  onSkip: () => void;
}

const PHASE_COPY: Record<string, string> = {
  bengaluru: 'Descending over Bengaluru metropolitan corridor',
  descent: 'Illuminating OpenStreetMap architectural geometry',
  telemetry: 'Activating road surface condition telemetry',
};

export function CinematicIntroOverlay({
  visible,
  phase,
  onSkip,
}: CinematicIntroOverlayProps) {
  const phaseLabel =
    PHASE_COPY[phase] ?? 'Activating road surface condition telemetry';

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="intro-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.02 }}
          transition={{ duration: 0.75, ease: RP_EASE }}
          className="pointer-events-none fixed inset-0 z-40 flex flex-col items-center justify-center px-6"
        >
          <div className="max-w-[700px] text-center space-y-5 flex flex-col items-center">
            {/* Animated RoadPulse SVG waveform trace */}
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.6, ease: RP_EASE }}
              className="flex items-center gap-2.5"
            >
              <svg
                width="28"
                height="22"
                viewBox="0 0 28 22"
                fill="none"
                aria-hidden="true"
                className="text-teal-300"
              >
                <motion.path
                  d="M2 12H7.2L10.4 4.2L15.6 17.8L18.8 12H26"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0, opacity: 0.25 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ duration: 1.15, ease: RP_EASE }}
                />
              </svg>
              <motion.p
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.65, delay: 0.12, ease: RP_EASE }}
                className="caption-4 rp-mono text-teal-300/90 tracking-[0.2em] uppercase"
              >
                RNSIT · Channasandra, Bengaluru
              </motion.p>
            </motion.div>

            {/* Kinetic masked word-by-word tagline reveal */}
            <HolographicTextReveal
              as="h1"
              text="See beyond the surface."
              delay={0.2}
              stagger={0.08}
              className="heading-3 md:heading-1 bg-gradient-to-r from-white via-slate-100 to-[#93b4bc] bg-clip-text text-transparent"
            />

            {/* Restrained holographic scanning hairline */}
            <div className="relative w-52 h-px bg-white/12 overflow-hidden">
              <motion.div
                aria-hidden="true"
                className="absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-teal-300 to-transparent"
                initial={{ x: '-110%' }}
                animate={{ x: '260%' }}
                transition={{
                  duration: 2.1,
                  repeat: Infinity,
                  ease: 'easeInOut',
                }}
              />
            </div>

            {/* Smooth cross-fading phase narrative */}
            <div className="h-6 flex items-center justify-center overflow-hidden">
              <AnimatePresence mode="wait">
                <motion.p
                  key={phaseLabel}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 0.88, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={{ duration: 0.42, ease: RP_EASE }}
                  className="body-5 text-slate-300"
                >
                  {phaseLabel}
                </motion.p>
              </AnimatePresence>
            </div>
          </div>

          <motion.button
            type="button"
            onClick={onSkip}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              opacity: { duration: 0.5, delay: 0.4, ease: RP_EASE },
              y: RP_SPRING_MICRO,
              scale: RP_SPRING_MICRO,
            }}
            whileHover={{ scale: 1.03, y: -1 }}
            whileTap={{ scale: 0.97 }}
            className="pointer-events-auto fixed bottom-8 right-8 rounded-xl px-4 py-2 rp-glass button-xsm text-slate-200 hover:text-white hover:border-teal-300/40 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300"
          >
            Skip intro
          </motion.button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

