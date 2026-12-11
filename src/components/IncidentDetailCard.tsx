import { useEffect, useState } from 'react';
import { ChevronDown, Crosshair, Navigation, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { RoadIncident } from '../types/roadpulse';
import {
  AnimatedCounter,
  HolographicTextReveal,
  PulseBeaconDot,
  ScanlineBeam,
} from './motion/MotionPrimitives';
import {
  RP_EASE,
  RP_SPRING_MICRO,
  RP_SPRING_PANEL,
} from '../utils/motionPresets';

interface IncidentDetailCardProps {
  incident: RoadIncident | null;
  cameraFlying?: boolean;
  onClose: () => void;
  onRecenter: (incident: RoadIncident) => void;
}

export function IncidentDetailCard({
  incident,
  cameraFlying = false,
  onClose,
  onRecenter,
}: IncidentDetailCardProps) {
  const [diagnosticsExpanded, setDiagnosticsExpanded] = useState(false);
  const [imageMode, setImageMode] = useState<'annotated' | 'original'>('annotated');

  // Collapse extra diagnostics cleanly when switching to another incident
  useEffect(() => {
    setDiagnosticsExpanded(false);
    setImageMode('annotated');
  }, [incident?.id]);

  const hasVisionImage = Boolean(incident?.annotatedImageUrl || incident?.imageUrl);
  const displayedImageUrl =
    imageMode === 'annotated'
      ? incident?.annotatedImageUrl || incident?.imageUrl
      : incident?.imageUrl || incident?.annotatedImageUrl;

  return (
    <AnimatePresence mode="wait">
      {incident && (
        <motion.section
          key={incident.id}
          layout
          aria-label={`Incident details for ${incident.title}`}
          initial={{ opacity: 0, y: 20, x: 14, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, x: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, x: 14, scale: 0.97 }}
          transition={RP_SPRING_PANEL}
          className="pointer-events-auto fixed top-32 right-4 md:right-6 z-25 w-[calc(100vw-2rem)] sm:w-[376px] max-h-[calc(100vh-14.5rem)] overflow-y-auto rp-scroll rounded-2xl rp-glass-elevated p-4 space-y-4"
        >
          <ScanlineBeam triggerKey={incident.id} />

          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 caption-4">
                <PulseBeaconDot severity={incident.severity} size="md" />
                <span
                  className={`capitalize ${
                    incident.severity === 'critical'
                      ? 'text-red-400'
                      : incident.severity === 'severe'
                        ? 'text-orange-400'
                        : 'text-amber-300'
                  }`}
                >
                  {incident.severity} priority
                </span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span className="text-slate-400 truncate">
                  {incident.detectedAt}
                </span>
              </div>

              <HolographicTextReveal
                as="h2"
                text={incident.title}
                delay={0.04}
                stagger={0.04}
                className="title-2 text-white"
              />
              <p className="caption-4 text-teal-200/85">
                {incident.corridorName} · {incident.locality}
              </p>
            </div>

            <motion.button
              type="button"
              onClick={onClose}
              aria-label="Close incident details"
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              transition={RP_SPRING_MICRO}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300 shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </motion.button>
          </div>

          {/* YOLOv8 Original / Annotated Image Inspection Preview */}
          {hasVisionImage && displayedImageUrl && (
            <div className="rounded-xl overflow-hidden border border-teal-300/25 bg-[#040911] space-y-0">
              <div className="px-2.5 py-1.5 border-b border-white/10 flex items-center justify-between gap-2">
                <span className="caption-5 text-teal-200 truncate">
                  {incident.source === 'ai-vision'
                    ? incident.isDemoDetection
                      ? 'YOLOv8 Demo Capture'
                      : 'YOLOv8 Verified Capture'
                    : 'Inspection Frame'}
                </span>
                {incident.annotatedImageUrl && incident.imageUrl && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setImageMode('annotated')}
                      className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                        imageMode === 'annotated'
                          ? 'bg-teal-400/25 text-teal-100'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Annotated
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageMode('original')}
                      className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                        imageMode === 'original'
                          ? 'bg-teal-400/25 text-teal-100'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Original
                    </button>
                  </div>
                )}
              </div>
              <div className="aspect-[16/9] bg-[#040911] overflow-hidden">
                <img
                  src={displayedImageUrl}
                  alt={`${imageMode === 'annotated' ? 'Annotated YOLOv8' : 'Original'} frame for ${incident.title}`}
                  className="w-full h-full object-contain"
                />
              </div>
            </div>
          )}

          {/* Summary prose */}
          <motion.p
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.1, ease: RP_EASE }}
            className="body-6 text-slate-300"
          >
            {incident.summary}
          </motion.p>

          {/* Compact telemetry grid with animated numerical counters */}
          <div className="grid grid-cols-3 gap-3 py-3 border-y border-white/10">
            <div>
              <p className="caption-5 text-slate-400">Roughness IRI</p>
              <p className="title-3 text-white mt-0.5">
                <AnimatedCounter
                  value={incident.iriScore}
                  decimals={1}
                  duration={0.7}
                />
              </p>
            </div>
            <div>
              <p className="caption-5 text-slate-400">
                {incident.source === 'ai-vision' ? 'Est. severity' : 'Max depth'}
              </p>
              <p className="title-3 text-white mt-0.5 capitalize">
                {incident.source === 'ai-vision' ? (
                  incident.severity
                ) : (
                  <AnimatedCounter
                    value={incident.depthMm}
                    suffix=" mm"
                    duration={0.75}
                  />
                )}
              </p>
            </div>
            <div>
              <p className="caption-5 text-slate-400">
                {incident.source === 'ai-vision' ? 'YOLOv8 conf' : 'Affected area'}
              </p>
              <p className="title-3 text-teal-200 mt-0.5">
                {incident.source === 'ai-vision' ? (
                  <AnimatedCounter
                    value={incident.yoloConfidencePct ?? incident.confidencePct}
                    decimals={1}
                    suffix="%"
                    duration={0.75}
                  />
                ) : (
                  <AnimatedCounter
                    value={incident.affectedAreaSqm}
                    decimals={1}
                    suffix=" m²"
                    duration={0.8}
                  />
                )}
              </p>
            </div>
          </div>

          {/* Coordinates & recommended intervention */}
          <div className="space-y-2">
            <div className="flex items-center justify-between caption-5">
              <span className="text-slate-400">Map-matched GPS</span>
              <span className="rp-mono text-slate-200">
                {incident.coordinates[1].toFixed(5)} N,{' '}
                {incident.coordinates[0].toFixed(5)} E
              </span>
            </div>
            {incident.rawCoordinates && (
              <div className="flex items-center justify-between caption-5">
                <span className="text-slate-400">Recorded GPS</span>
                <span className="rp-mono text-slate-400">
                  {incident.rawCoordinates[1].toFixed(5)} N,{' '}
                  {incident.rawCoordinates[0].toFixed(5)} E
                  {incident.gpsAccuracyM ? ` · ±${incident.gpsAccuracyM}m` : ''}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between caption-5">
              <span className="text-slate-400">
                {incident.source === 'ai-vision'
                  ? 'YOLOv8 confidence'
                  : 'Simulated confidence'}
              </span>
              <AnimatedCounter
                value={incident.yoloConfidencePct ?? incident.confidencePct}
                decimals={1}
                suffix="%"
                duration={0.7}
                className="text-teal-200"
              />
            </div>
            {incident.maintenanceStatus && (
              <div className="flex items-center justify-between caption-5">
                <span className="text-slate-400">Maintenance status</span>
                <span className="capitalize text-slate-200">
                  {incident.maintenanceStatus.replace('-', ' ')}
                </span>
              </div>
            )}
            <div className="pt-1">
              <p className="caption-5 text-slate-400">Recommended maintenance</p>
              <p className="body-5 text-slate-100 mt-0.5">
                {incident.recommendedAction}
              </p>
            </div>
          </div>

          {/* Smooth contextual panel expansion for inspection diagnostics */}
          <motion.div layout className="border-t border-white/10 pt-2.5">
            <button
              type="button"
              onClick={() => setDiagnosticsExpanded((prev) => !prev)}
              aria-expanded={diagnosticsExpanded}
              className="w-full flex items-center justify-between caption-4 text-slate-300 hover:text-teal-200 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 rounded py-0.5"
            >
              <span>Inspection telemetry</span>
              <motion.span
                animate={{ rotate: diagnosticsExpanded ? 180 : 0 }}
                transition={RP_SPRING_MICRO}
                className="inline-flex"
              >
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </motion.span>
            </button>

            <AnimatePresence initial={false}>
              {diagnosticsExpanded && (
                <motion.div
                  key="diagnostics-drawer"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.34, ease: RP_EASE }}
                  className="overflow-hidden"
                >
                  <div className="pt-2.5 space-y-2.5">
                    {(incident.deviceId || incident.surveyId || incident.yoloModelVersion) && (
                      <div className="space-y-1 caption-5">
                        {incident.yoloModelVersion && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Model version</span>
                            <span className="rp-mono text-teal-200">
                              {incident.yoloModelVersion}
                            </span>
                          </div>
                        )}
                        {incident.deviceId && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Device ID</span>
                            <span className="rp-mono text-slate-200">{incident.deviceId}</span>
                          </div>
                        )}
                        {incident.surveyId && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Survey ID</span>
                            <span className="rp-mono text-slate-200">{incident.surveyId}</span>
                          </div>
                        )}
                        {typeof incident.vehicleSpeedKmh === 'number' && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Vehicle speed</span>
                            <span className="rp-mono text-slate-200">
                              {incident.vehicleSpeedKmh} km/h
                            </span>
                          </div>
                        )}
                        {typeof incident.accelerometerZ === 'number' && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Accelerometer X/Y/Z</span>
                            <span className="rp-mono text-slate-200">
                              {incident.accelerometerX ?? 0}g · {incident.accelerometerY ?? 0}g ·{' '}
                              {incident.accelerometerZ}g
                            </span>
                          </div>
                        )}
                        {incident.timestampIso && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Timestamp</span>
                            <span className="rp-mono text-slate-300">
                              {incident.timestampIso.slice(0, 19).replace('T', ' ')}Z
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="space-y-1">
                      <div className="flex items-center justify-between caption-5">
                        <span className="text-slate-400">
                          Surface deterioration index
                        </span>
                        <span className="rp-mono text-slate-200">
                          {Math.min(100, Math.round((incident.iriScore / 8.5) * 100))}%
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <motion.div
                          initial={{ width: '0%' }}
                          animate={{
                            width: `${Math.min(100, Math.round((incident.iriScore / 8.5) * 100))}%`,
                          }}
                          transition={{ duration: 0.65, ease: RP_EASE }}
                          className={`h-full rounded-full ${
                            incident.severity === 'critical'
                              ? 'bg-red-400'
                              : incident.severity === 'severe'
                                ? 'bg-orange-400'
                                : 'bg-amber-300'
                          }`}
                        />
                      </div>
                    </div>
                    <p className="caption-5 text-slate-400">
                      {incident.source === 'ai-vision'
                        ? incident.isDemoDetection
                          ? 'YOLOv8 Demonstration Pipeline capture · Engineer verified & published.'
                          : 'YOLOv8 computer vision detection · Engineer verified & published.'
                        : incident.isSimulated === false
                          ? 'Uploaded GPS telemetry record · Raw coordinates preserved.'
                          : 'Simulated lidar & vibration pass · Snapped to OSM road geometry.'}
                    </p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>

          {/* Actions */}
          <div className="flex items-center gap-2 pt-0.5">
            <motion.button
              type="button"
              onClick={() => onRecenter(incident)}
              whileHover={{ scale: 1.015 }}
              whileTap={{ scale: 0.97 }}
              transition={RP_SPRING_MICRO}
              className="flex-1 flex items-center justify-center gap-2 rounded-xl px-3 py-2 bg-teal-400/18 border border-teal-300/35 text-teal-100 hover:bg-teal-400/26 button-xsm whitespace-nowrap transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300"
            >
              <motion.span
                animate={cameraFlying ? { rotate: 180 } : { rotate: 0 }}
                transition={{ duration: 0.6, ease: RP_EASE }}
                className="inline-flex"
              >
                <Crosshair className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </motion.span>
              <span>Refocus camera</span>
            </motion.button>
            <motion.button
              type="button"
              onClick={onClose}
              whileHover={{ scale: 1.015 }}
              whileTap={{ scale: 0.97 }}
              transition={RP_SPRING_MICRO}
              className="flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 bg-white/[0.04] border border-white/10 text-slate-300 hover:text-white hover:bg-white/[0.08] button-xsm whitespace-nowrap transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300"
            >
              <Navigation className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Dismiss</span>
            </motion.button>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}

