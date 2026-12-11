import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  Compass,
  Search,
  X,
} from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import type {
  IncidentSeverity,
  LandmarkPreset,
  RoadIncident,
  RoadSegment,
} from '../types/roadpulse';
import {
  CONDITION_COLORS,
  CONDITION_LABELS,
  filterIncidents,
} from '../utils/geoMath';
import { PulseBeaconDot, ScanlineBeam } from './motion/MotionPrimitives';
import {
  RP_EASE,
  RP_SPRING_MICRO,
  RP_SPRING_NAV,
  RP_SPRING_PANEL,
  computeStaggerDelay,
} from '../utils/motionPresets';

interface IncidentFeedPanelProps {
  openMode: 'closed' | 'incidents' | 'corridors';
  incidents: RoadIncident[];
  roads: RoadSegment[];
  landmarks: LandmarkPreset[];
  selectedIncidentId: string | null;
  onSelectIncident: (incident: RoadIncident) => void;
  onSelectLandmark: (landmark: LandmarkPreset) => void;
  onSelectRoad: (road: RoadSegment) => void;
  onClose: () => void;
}

const SEVERITY_TABS: { id: 'all' | IncidentSeverity; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'critical', label: 'Critical' },
  { id: 'severe', label: 'Severe' },
  { id: 'moderate', label: 'Moderate' },
];

export function IncidentFeedPanel({
  openMode,
  incidents,
  roads,
  landmarks,
  selectedIncidentId,
  onSelectIncident,
  onSelectLandmark,
  onSelectRoad,
  onClose,
}: IncidentFeedPanelProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | IncidentSeverity>(
    'all'
  );
  const [query, setQuery] = useState('');

  const filteredIncidents = useMemo(
    () => filterIncidents(incidents, severityFilter, query),
    [incidents, severityFilter, query]
  );

  return (
    <AnimatePresence mode="wait">
      {openMode !== 'closed' && (
        <motion.aside
          key={openMode}
          layout
          aria-label={
            openMode === 'incidents'
              ? 'Road incident feed'
              : 'RNSIT and Channasandra corridors and landmarks'
          }
          initial={{ opacity: 0, x: -24, scale: 0.985 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: -20, scale: 0.985 }}
          transition={RP_SPRING_PANEL}
          className="pointer-events-auto fixed top-36 sm:top-36 left-4 md:left-6 bottom-28 z-20 w-[calc(100vw-2rem)] sm:w-[348px] max-h-[calc(100vh-14rem)] flex flex-col rounded-2xl rp-glass overflow-hidden"
        >
          <ScanlineBeam triggerKey={openMode} />

          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/10 shrink-0">
            <div>
              <h2 className="title-3 text-white">
                {openMode === 'incidents'
                  ? 'Surface defects'
                  : 'Monitored corridors'}
              </h2>
              <p className="caption-5 text-slate-400">
                {openMode === 'incidents'
                  ? 'Simulated sensor detections · RNSIT & Channasandra'
                  : 'Real OSM street alignments · simulated IRI'}
              </p>
            </div>
            <motion.button
              type="button"
              onClick={onClose}
              aria-label="Close panel"
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.94 }}
              transition={RP_SPRING_MICRO}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </motion.button>
          </div>

          {openMode === 'incidents' ? (
            <>
              {/* Filter & search controls */}
              <div className="p-3 space-y-2.5 border-b border-white/10 shrink-0">
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <label htmlFor="incident-search" className="sr-only">
                    Filter incidents by road or locality
                  </label>
                  <input
                    id="incident-search"
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search corridor or defect"
                    className="w-full rounded-lg bg-white/[0.04] border border-white/10 pl-8 pr-3 py-2 caption-4 text-white placeholder:text-slate-400 focus:outline-none focus:border-teal-300/45 transition-colors duration-200"
                  />
                </div>

                <LayoutGroup id="rp-severity-tabs">
                  <div
                    role="tablist"
                    aria-label="Filter by severity"
                    className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-white/[0.03] border border-white/10"
                  >
                    {SEVERITY_TABS.map((tab) => {
                      const active = severityFilter === tab.id;
                      return (
                        <motion.button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setSeverityFilter(tab.id)}
                          whileTap={{ scale: 0.96 }}
                          transition={RP_SPRING_MICRO}
                          className={`relative py-1.5 rounded-md button-xsm whitespace-nowrap transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 ${
                            active
                              ? 'text-teal-100'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="rp-severity-active-pill"
                              transition={RP_SPRING_NAV}
                              aria-hidden="true"
                              className="absolute inset-0 rounded-md bg-teal-400/20 border border-teal-300/30"
                            />
                          )}
                          <span className="relative z-10">{tab.label}</span>
                        </motion.button>
                      );
                    })}
                  </div>
                </LayoutGroup>
              </div>

              {/* Incident list with layout animations */}
              <LayoutGroup id="rp-incident-list">
                <div className="flex-1 overflow-y-auto rp-scroll divide-y divide-white/[0.07]">
                  <AnimatePresence mode="popLayout" initial={false}>
                    {filteredIncidents.length === 0 ? (
                      <motion.div
                        key="empty-incidents"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ duration: 0.25, ease: RP_EASE }}
                        className="p-6 text-center space-y-2"
                      >
                        <p className="body-5 text-slate-300">
                          No matching detections
                        </p>
                        <p className="caption-5 text-slate-400">
                          Try clearing your search or selecting another severity
                          tier.
                        </p>
                      </motion.div>
                    ) : (
                      filteredIncidents.map((inc, index) => {
                        const isSelected = selectedIncidentId === inc.id;
                        const sevColor =
                          inc.severity === 'critical'
                            ? 'text-red-400'
                            : inc.severity === 'severe'
                              ? 'text-orange-400'
                              : 'text-amber-300';

                        return (
                          <motion.button
                            key={inc.id}
                            layout="position"
                            type="button"
                            onClick={() => onSelectIncident(inc)}
                            initial={{ opacity: 0, x: -10 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -12 }}
                            transition={{
                              opacity: {
                                duration: 0.26,
                                delay: computeStaggerDelay(index, 0.03, 0.24),
                                ease: RP_EASE,
                              },
                              x: {
                                duration: 0.3,
                                delay: computeStaggerDelay(index, 0.03, 0.24),
                                ease: RP_EASE,
                              },
                              layout: RP_SPRING_PANEL,
                            }}
                            whileHover={{ x: 2 }}
                            whileTap={{ scale: 0.99 }}
                            className={`relative w-full text-left px-4 py-3.5 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300 ${
                              isSelected
                                ? 'bg-teal-400/12'
                                : 'hover:bg-white/[0.04]'
                            }`}
                          >
                            {isSelected && (
                              <motion.span
                                layoutId="rp-selected-incident-accent"
                                transition={RP_SPRING_NAV}
                                aria-hidden="true"
                                className="absolute left-0 top-2 bottom-2 w-[2.5px] rounded-r bg-teal-300 shadow-[0_0_10px_rgba(46,230,197,0.85)]"
                              />
                            )}
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 caption-4">
                                  <PulseBeaconDot
                                    severity={inc.severity}
                                    size="sm"
                                  />
                                  <span className={`capitalize ${sevColor}`}>
                                    {inc.severity}
                                  </span>
                                  <span
                                    aria-hidden="true"
                                    className="text-slate-600"
                                  >
                                    ·
                                  </span>
                                  <span className="rp-mono text-slate-400">
                                    IRI {inc.iriScore.toFixed(1)}
                                  </span>
                                </div>
                                <p className="title-4 text-white mt-1 truncate">
                                  {inc.title}
                                </p>
                                <p className="caption-5 text-slate-400 mt-0.5 truncate">
                                  {inc.corridorName} · {inc.locality}
                                </p>
                              </div>
                              <ChevronRight
                                className={`w-4 h-4 shrink-0 mt-1 transition-transform duration-200 ${
                                  isSelected
                                    ? 'text-teal-300 translate-x-0.5'
                                    : 'text-slate-500'
                                }`}
                                aria-hidden="true"
                              />
                            </div>
                          </motion.button>
                        );
                      })
                    )}
                  </AnimatePresence>
                </div>
              </LayoutGroup>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto rp-scroll p-3 space-y-4">
              {/* Quick aerial viewpoints */}
              <div className="space-y-2">
                <h3 className="caption-3 text-slate-400 px-1">
                  Aerial viewpoints
                </h3>
                <div className="space-y-1.5">
                  {landmarks.map((lm, index) => (
                    <motion.button
                      key={lm.id}
                      type="button"
                      onClick={() => onSelectLandmark(lm)}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.3,
                        delay: computeStaggerDelay(index, 0.04, 0.2),
                        ease: RP_EASE,
                      }}
                      whileHover={{ x: 2 }}
                      whileTap={{ scale: 0.985 }}
                      className="w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 bg-white/[0.03] border border-white/10 hover:border-teal-300/35 hover:bg-white/[0.06] text-left transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300"
                    >
                      <div className="min-w-0">
                        <p className="title-4 text-white truncate">{lm.name}</p>
                        <p className="caption-5 text-slate-400 truncate">
                          {lm.subtitle}
                        </p>
                      </div>
                      <Compass
                        className="w-4 h-4 text-teal-300 shrink-0"
                        aria-hidden="true"
                      />
                    </motion.button>
                  ))}
                </div>
              </div>

              {/* Road condition segments */}
              <div className="space-y-2">
                <h3 className="caption-3 text-slate-400 px-1">
                  Road segments ({roads.length})
                </h3>
                <div className="divide-y divide-white/[0.07] rounded-xl border border-white/10 overflow-hidden bg-white/[0.02]">
                  {roads.map((road, index) => (
                    <motion.button
                      key={road.id}
                      type="button"
                      onClick={() => onSelectRoad(road)}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.28,
                        delay: computeStaggerDelay(index, 0.025, 0.28),
                        ease: RP_EASE,
                      }}
                      whileHover={{ backgroundColor: 'rgba(255,255,255,0.05)' }}
                      whileTap={{ scale: 0.99 }}
                      className="w-full text-left px-3 py-2.5 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-teal-300"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="title-4 text-white truncate">
                          {road.name}
                        </span>
                        <span className="caption-4 rp-mono text-slate-300 shrink-0">
                          {road.lengthKm.toFixed(2)} km
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-1 caption-5 text-slate-400">
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{
                            backgroundColor: CONDITION_COLORS[road.condition],
                          }}
                        />
                        <span>{CONDITION_LABELS[road.condition]}</span>
                        <span aria-hidden="true" className="text-slate-600">
                          ·
                        </span>
                        <span className="rp-mono">
                          {road.condition === 'unmonitored'
                            ? 'Awaiting scan'
                            : `IRI ${road.iriScore.toFixed(2)}`}
                        </span>
                      </div>
                    </motion.button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Footer note */}
          <div className="px-4 py-2.5 border-t border-white/10 bg-black/25 flex items-center gap-2 caption-5 text-slate-400 shrink-0">
            <AlertTriangle
              className="w-3.5 h-3.5 text-teal-300/80 shrink-0"
              aria-hidden="true"
            />
            <span>Simulated road condition telemetry for demonstration</span>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

