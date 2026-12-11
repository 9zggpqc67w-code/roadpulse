import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  Home,
  Loader2,
  MapPin,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Route,
  Satellite,
  SlidersHorizontal,
  Target,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ExplorationMode, LayerControls } from '../types/roadpulse';
import { CONDITION_COLORS, CONDITION_LABELS } from '../utils/geoMath';
import {
  HolographicSwitch,
  PulseBeaconDot,
  ScanlineBeam,
} from './motion/MotionPrimitives';
import {
  RP_EASE,
  RP_SPRING_MICRO,
  RP_SPRING_PANEL,
} from '../utils/motionPresets';

interface ControlDockProps {
  mode: ExplorationMode;
  controls: LayerControls;
  onUpdateControls: (patch: Partial<LayerControls>) => void;
  layersOpen: boolean;
  onToggleLayers: () => void;
  zoneDrawerOpen: boolean;
  onToggleZoneDrawer: () => void;
  dockCollapsed: boolean;
  onToggleDockCollapsed: () => void;
  flyoverActive: boolean;
  onToggleFlyover: () => void;
  onCameraAction: (
    type:
      | 'reset'
      | 'zoom-in'
      | 'zoom-out'
      | 'tilt-up'
      | 'tilt-down'
      | 'rotate-left'
      | 'rotate-right'
  ) => void;
  onReturnToRnsit: () => void;
  onLocateUser: () => void;
  locatingUser: boolean;
  onFitToSurvey: () => void;
  onFitToIncidents: () => void;
  onOpenIncidents: () => void;
  criticalCount: number;
  uiOpacity: number;
}

const LEGEND_ORDER = [
  'healthy',
  'moderate',
  'severe',
  'critical',
  'unmonitored',
] as const;

export function ControlDock({
  mode,
  controls,
  onUpdateControls,
  layersOpen,
  onToggleLayers,
  zoneDrawerOpen,
  onToggleZoneDrawer,
  dockCollapsed,
  onToggleDockCollapsed,
  flyoverActive,
  onToggleFlyover,
  onCameraAction,
  onReturnToRnsit,
  onLocateUser,
  locatingUser,
  onFitToSurvey,
  onFitToIncidents,
  onOpenIncidents,
  criticalCount,
  uiOpacity,
}: ControlDockProps) {
  const isTwinMode = mode !== 'google-3d';
  const revealed = uiOpacity > 0.12;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: uiOpacity, y: revealed ? 0 : 20 }}
      transition={{
        opacity: { duration: 0.55, delay: 0.24, ease: RP_EASE },
        y: { duration: 0.55, delay: 0.24, ease: RP_EASE },
        layout: RP_SPRING_PANEL,
      }}
      className="pointer-events-none fixed bottom-4 md:bottom-5 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 max-w-[95vw]"
    >
      {/* Expandable Layers & Atmosphere Tuning Drawer */}
      <AnimatePresence>
        {layersOpen && !dockCollapsed && (
          <motion.section
            key="layers-drawer"
            layout
            aria-label="Layer visibility and atmosphere controls"
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={RP_SPRING_PANEL}
            className="pointer-events-auto relative w-[min(640px,92vw)] rounded-2xl rp-glass-elevated p-4 space-y-4 overflow-hidden"
          >
            <ScanlineBeam triggerKey={mode} />

            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-3">
              <div>
                <h2 className="title-4 text-white">Layers & atmosphere</h2>
                <p className="caption-5 text-slate-400">
                  {isTwinMode
                    ? 'Tune wireframe architecture, road luminance, fog, and satellite blending'
                    : 'Toggle road condition polylines and 3D defect pins on Google Maps 3D'}
                </p>
              </div>
              <motion.button
                type="button"
                onClick={onToggleLayers}
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.95 }}
                transition={RP_SPRING_MICRO}
                className="caption-4 text-teal-300 hover:text-teal-200 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-teal-300 rounded px-2 py-1"
              >
                Done
              </motion.button>
            </div>

            {/* Animated layer visibility switches */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {isTwinMode && (
                <HolographicSwitch
                  checked={controls.satelliteVisible}
                  label="Satellite imagery"
                  onToggle={() =>
                    onUpdateControls({
                      satelliteVisible: !controls.satelliteVisible,
                    })
                  }
                />
              )}

              <HolographicSwitch
                checked={controls.roadsVisible}
                label="Road conditions"
                onToggle={() =>
                  onUpdateControls({ roadsVisible: !controls.roadsVisible })
                }
              />

              <HolographicSwitch
                checked={controls.incidentsVisible}
                label="Incident markers"
                onToggle={() =>
                  onUpdateControls({
                    incidentsVisible: !controls.incidentsVisible,
                  })
                }
              />
            </div>

            {/* Intensity sliders for Digital Twin WebGL shaders */}
            <AnimatePresence initial={false}>
              {isTwinMode && (
                <motion.div
                  key="twin-sliders"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.3, ease: RP_EASE }}
                  className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 pt-1 overflow-hidden"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between caption-5">
                      <label
                        htmlFor="slider-building-outline"
                        className="text-slate-300"
                      >
                        Building outline intensity
                      </label>
                      <span className="rp-mono text-teal-200">
                        {Math.round(controls.buildingOutlineIntensity * 100)}%
                      </span>
                    </div>
                    <input
                      id="slider-building-outline"
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={controls.buildingOutlineIntensity}
                      onChange={(e) =>
                        onUpdateControls({
                          buildingOutlineIntensity: Number(e.target.value),
                        })
                      }
                      className="rp-slider"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between caption-5">
                      <label
                        htmlFor="slider-road-illumination"
                        className="text-slate-300"
                      >
                        Road illumination intensity
                      </label>
                      <span className="rp-mono text-teal-200">
                        {Math.round(controls.roadIlluminationIntensity * 100)}%
                      </span>
                    </div>
                    <input
                      id="slider-road-illumination"
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={controls.roadIlluminationIntensity}
                      onChange={(e) =>
                        onUpdateControls({
                          roadIlluminationIntensity: Number(e.target.value),
                        })
                      }
                      className="rp-slider"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between caption-5">
                      <label htmlFor="slider-fog" className="text-slate-300">
                        Atmospheric fog intensity
                      </label>
                      <span className="rp-mono text-teal-200">
                        {Math.round(controls.fogIntensity * 100)}%
                      </span>
                    </div>
                    <input
                      id="slider-fog"
                      type="range"
                      min={0}
                      max={1.2}
                      step={0.05}
                      value={controls.fogIntensity}
                      onChange={(e) =>
                        onUpdateControls({
                          fogIntensity: Number(e.target.value),
                        })
                      }
                      className="rp-slider"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between caption-5">
                      <label htmlFor="slider-satellite" className="text-slate-300">
                        Satellite ground blend
                      </label>
                      <span className="rp-mono text-teal-200">
                        {Math.round(controls.satelliteOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      id="slider-satellite"
                      type="range"
                      min={0.15}
                      max={1}
                      step={0.05}
                      value={controls.satelliteOpacity}
                      onChange={(e) =>
                        onUpdateControls({
                          satelliteOpacity: Number(e.target.value),
                        })
                      }
                      className="rp-slider"
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Clean inline road condition legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 border-t border-white/10">
              {LEGEND_ORDER.map((cond) => (
                <div
                  key={cond}
                  className="flex items-center gap-1.5 caption-5 text-slate-300"
                >
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-1 rounded-full shrink-0"
                    style={{ backgroundColor: CONDITION_COLORS[cond] }}
                  />
                  <span>{CONDITION_LABELS[cond]}</span>
                </div>
              ))}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Cinema Mode Collapse / Expand Toggle */}
      <motion.button
        layout
        type="button"
        onClick={onToggleDockCollapsed}
        aria-expanded={!dockCollapsed}
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.97 }}
        transition={RP_SPRING_MICRO}
        className="pointer-events-auto flex items-center gap-1.5 rounded-xl px-3 py-1.5 rp-glass caption-4 text-slate-300 hover:text-white hover:border-teal-300/35 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={dockCollapsed ? 'show' : 'hide'}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: RP_EASE }}
            className="inline-flex items-center gap-1.5"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Show controls</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Hide controls</span>
              </>
            )}
          </motion.span>
        </AnimatePresence>
      </motion.button>

      {/* Unified Floating Map Control Dock */}
      <AnimatePresence initial={false}>
        {!dockCollapsed && (
          <motion.div
            key="control-toolbar"
            layout
            role="toolbar"
            aria-label="Map camera and layer controls"
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={RP_SPRING_PANEL}
            className="pointer-events-auto flex items-center gap-1.5 rounded-2xl p-1.5 rp-glass overflow-x-auto max-w-[94vw]"
          >
            {/* Mobile quick Incidents feed button */}
            <motion.button
              type="button"
              onClick={onOpenIncidents}
              whileTap={{ scale: 0.95 }}
              transition={RP_SPRING_MICRO}
              className="md:hidden flex items-center gap-1.5 px-2.5 py-2 rounded-xl button-xsm text-slate-200 hover:bg-white/8 whitespace-nowrap shrink-0 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300"
            >
              <AlertTriangle
                className="w-3.5 h-3.5 text-red-400 shrink-0"
                aria-hidden="true"
              />
              <span>Incidents</span>
              <PulseBeaconDot severity="critical" size="sm" />
              <span className="rp-mono text-red-400">{criticalCount}</span>
            </motion.button>

            {/* Cinematic Flyover toggle */}
            <motion.button
              type="button"
              onClick={onToggleFlyover}
              aria-pressed={flyoverActive}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              transition={RP_SPRING_MICRO}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl button-xsm whitespace-nowrap shrink-0 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300 ${
                flyoverActive
                  ? 'bg-teal-400/20 text-teal-100 border border-teal-300/40'
                  : 'text-slate-200 hover:bg-white/8 border border-transparent'
              }`}
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={flyoverActive ? 'pause' : 'play'}
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.85 }}
                  transition={{ duration: 0.18, ease: RP_EASE }}
                  className="inline-flex items-center gap-1.5"
                >
                  {flyoverActive ? (
                    <Pause className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Play className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{flyoverActive ? 'Pause flyover' : 'Flyover'}</span>
                </motion.span>
              </AnimatePresence>
            </motion.button>

            <div aria-hidden="true" className="h-5 w-px bg-white/10 shrink-0" />

            {/* Zoom */}
            <motion.button
              type="button"
              onClick={() => onCameraAction('zoom-in')}
              aria-label="Zoom in"
              title="Zoom in"
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.92 }}
              transition={RP_SPRING_MICRO}
              className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/8 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </motion.button>
            <motion.button
              type="button"
              onClick={() => onCameraAction('zoom-out')}
              aria-label="Zoom out"
              title="Zoom out"
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.92 }}
              transition={RP_SPRING_MICRO}
              className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/8 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 shrink-0"
            >
              <Minus className="w-4 h-4" aria-hidden="true" />
            </motion.button>

            {/* Camera Tilt */}
            <div aria-hidden="true" className="h-5 w-px bg-white/10 shrink-0" />
            <motion.button
              type="button"
              onClick={() => onCameraAction('tilt-up')}
              aria-label="Increase camera tilt"
              title="Tilt higher"
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.95 }}
              transition={RP_SPRING_MICRO}
              className="px-2.5 py-2 rounded-xl caption-4 text-slate-300 hover:text-white hover:bg-white/8 whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 shrink-0"
            >
              Tilt +
            </motion.button>
            <motion.button
              type="button"
              onClick={() => onCameraAction('tilt-down')}
              aria-label="Decrease camera tilt"
              title="Tilt flatter"
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.95 }}
              transition={RP_SPRING_MICRO}
              className="px-2.5 py-2 rounded-xl caption-4 text-slate-300 hover:text-white hover:bg-white/8 whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 shrink-0"
            >
              Tilt -
            </motion.button>

            {/* Camera Rotation */}
            <div aria-hidden="true" className="h-5 w-px bg-white/10 shrink-0" />
            <motion.button
              type="button"
              onClick={() => onCameraAction('rotate-left')}
              aria-label="Rotate camera counter clockwise"
              title="Rotate left"
              whileHover={{ scale: 1.08, rotate: -10 }}
              whileTap={{ scale: 0.92, rotate: -22 }}
              transition={RP_SPRING_MICRO}
              className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/8 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 shrink-0"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </motion.button>
            <motion.button
              type="button"
              onClick={() => onCameraAction('rotate-right')}
              aria-label="Rotate camera clockwise"
              title="Rotate right"
              whileHover={{ scale: 1.08, rotate: 10 }}
              whileTap={{ scale: 0.92, rotate: 22 }}
              transition={RP_SPRING_MICRO}
              className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-white/8 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 shrink-0"
            >
              <RotateCw className="w-4 h-4" aria-hidden="true" />
            </motion.button>

            <div aria-hidden="true" className="h-5 w-px bg-white/10 shrink-0" />

            {/* Return to RNSIT Home */}
            <motion.button
              type="button"
              onClick={onReturnToRnsit}
              title="Return to RNSIT campus default view"
              aria-label="Return to RNSIT"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              transition={RP_SPRING_MICRO}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl button-xsm text-teal-200 hover:text-white hover:bg-teal-400/15 whitespace-nowrap shrink-0 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300"
            >
              <Home className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>RNSIT</span>
            </motion.button>

            {/* Use Current Location */}
            <motion.button
              type="button"
              onClick={onLocateUser}
              disabled={locatingUser}
              title="Center map on your current GPS location"
              aria-label="Use current location"
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.94 }}
              transition={RP_SPRING_MICRO}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl button-xsm text-slate-200 hover:text-white hover:bg-white/8 whitespace-nowrap shrink-0 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 disabled:opacity-60"
            >
              {locatingUser ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-300 shrink-0" aria-hidden="true" />
              ) : (
                <Crosshair className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="hidden lg:inline">My location</span>
            </motion.button>

            {/* Set Monitoring Area Drawer */}
            <motion.button
              type="button"
              onClick={onToggleZoneDrawer}
              aria-expanded={zoneDrawerOpen}
              title="Manage or set monitoring area"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              transition={RP_SPRING_MICRO}
              className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl button-xsm whitespace-nowrap shrink-0 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 ${
                zoneDrawerOpen
                  ? 'bg-teal-400/20 text-teal-100 border border-teal-300/40'
                  : 'text-slate-200 hover:text-white hover:bg-white/8 border border-transparent'
              }`}
            >
              <Target className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Zone</span>
            </motion.button>

            <div aria-hidden="true" className="h-5 w-px bg-white/10 shrink-0" />

            {/* Fit to Survey Route & Incidents */}
            <motion.button
              type="button"
              onClick={onFitToSurvey}
              title="Fit map to survey routes"
              aria-label="Fit map to survey route"
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.94 }}
              transition={RP_SPRING_MICRO}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl button-xsm text-slate-300 hover:text-white hover:bg-white/8 whitespace-nowrap shrink-0 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300"
            >
              <Route className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline">Fit survey</span>
            </motion.button>

            <motion.button
              type="button"
              onClick={onFitToIncidents}
              title="Fit map to uploaded and active incidents"
              aria-label="Fit map to incidents"
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.94 }}
              transition={RP_SPRING_MICRO}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl button-xsm text-slate-300 hover:text-white hover:bg-white/8 whitespace-nowrap shrink-0 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300"
            >
              <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline">Fit incidents</span>
            </motion.button>

            <div aria-hidden="true" className="h-5 w-px bg-white/10 shrink-0" />

            {/* Quick Satellite toggle (Digital Twin modes) */}
            {isTwinMode && (
              <motion.button
                type="button"
                onClick={() =>
                  onUpdateControls({
                    satelliteVisible: !controls.satelliteVisible,
                  })
                }
                aria-pressed={controls.satelliteVisible}
                aria-label="Toggle satellite imagery"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.96 }}
                transition={RP_SPRING_MICRO}
                className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl button-xsm whitespace-nowrap shrink-0 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300 ${
                  controls.satelliteVisible
                    ? 'text-teal-200 bg-teal-400/12 border border-teal-300/25'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                <Satellite className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Satellite</span>
              </motion.button>
            )}

            {/* Layers & Atmosphere drawer button */}
            <motion.button
              type="button"
              onClick={onToggleLayers}
              aria-expanded={layersOpen}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              transition={RP_SPRING_MICRO}
              className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl button-xsm whitespace-nowrap shrink-0 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300 ${
                layersOpen
                  ? 'bg-teal-400/20 text-teal-100 border border-teal-300/40'
                  : 'text-slate-200 hover:bg-white/8 border border-transparent'
              }`}
            >
              <SlidersHorizontal
                className="w-3.5 h-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>Layers</span>
            </motion.button>

            {/* Reset Camera */}
            <motion.button
              type="button"
              onClick={() => onCameraAction('reset')}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              transition={RP_SPRING_MICRO}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl button-xsm text-slate-300 hover:text-white hover:bg-white/8 whitespace-nowrap shrink-0 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300"
            >
              <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Reset</span>
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

