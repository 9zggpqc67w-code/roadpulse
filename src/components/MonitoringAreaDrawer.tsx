import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Crosshair,
  MapPin,
  Pentagon,
  Plus,
  Search,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  CameraPose,
  Device,
  GeocodingResult,
  LngLat,
  MonitoringZone,
  RoadIncident,
  Survey,
} from '../types/roadpulse';
import { geocodingService } from '../services/geocodingService';
import { isPointInsideMonitoringZone } from '../utils/geoMath';
import { RP_SPRING_MICRO, RP_SPRING_PANEL } from '../utils/motionPresets';

interface MonitoringAreaDrawerProps {
  open: boolean;
  zones: MonitoringZone[];
  activeZone: MonitoringZone;
  incidents: RoadIncident[];
  devices: Device[];
  surveys: Survey[];
  cameraPose: CameraPose;
  prefillLocation?: GeocodingResult | null;
  drawingBoundary: boolean;
  draftBoundaryPoints: LngLat[];
  onToggleDrawingBoundary: (next: boolean) => void;
  onClearDraftBoundary: () => void;
  onSelectZone: (zone: MonitoringZone) => void;
  onCreateZone: (zone: Omit<MonitoringZone, 'id' | 'createdAt'>) => void;
  onDeleteZone: (zoneId: string) => void;
  onClose: () => void;
}

const RADIUS_OPTIONS: (0.5 | 1 | 2 | 5)[] = [0.5, 1, 2, 5];

export function MonitoringAreaDrawer({
  open,
  zones,
  activeZone,
  incidents,
  devices,
  surveys,
  cameraPose,
  prefillLocation,
  drawingBoundary,
  draftBoundaryPoints,
  onToggleDrawingBoundary,
  onClearDraftBoundary,
  onSelectZone,
  onCreateZone,
  onDeleteZone,
  onClose,
}: MonitoringAreaDrawerProps) {
  const [zoneName, setZoneName] = useState('');
  const [center, setCenter] = useState<LngLat>([cameraPose.lng, cameraPose.lat]);
  const [radiusKm, setRadiusKm] = useState<0.5 | 1 | 2 | 5>(2);
  const [searchInput, setSearchInput] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodingResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [confirmMessage, setConfirmMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setConfirmMessage(null);
    if (prefillLocation) {
      setZoneName(prefillLocation.name);
      setCenter(prefillLocation.coordinates);
      setSearchInput(prefillLocation.name);
    } else {
      setCenter([cameraPose.lng, cameraPose.lat]);
    }
  }, [open, prefillLocation, cameraPose.lng, cameraPose.lat]);

  const handleZoneSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchInput.trim()) return;
    setSearching(true);
    try {
      const items = await geocodingService.search(searchInput.trim(), center);
      setSearchResults(items.slice(0, 4));
    } finally {
      setSearching(false);
    }
  };

  const handleUseMapCenter = () => {
    setCenter([Number(cameraPose.lng.toFixed(5)), Number(cameraPose.lat.toFixed(5))]);
    if (!zoneName.trim()) {
      setZoneName(`Zone ${cameraPose.lat.toFixed(3)}N, ${cameraPose.lng.toFixed(3)}E`);
    }
  };

  const handleConfirmCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = zoneName.trim();
    if (!cleanedName) return;

    const customBoundary =
      draftBoundaryPoints.length >= 3 ? draftBoundaryPoints : undefined;
    const effectiveCenter: LngLat = customBoundary
      ? [
          Number(
            (
              customBoundary.reduce((s, p) => s + p[0], 0) / customBoundary.length
            ).toFixed(6)
          ),
          Number(
            (
              customBoundary.reduce((s, p) => s + p[1], 0) / customBoundary.length
            ).toFixed(6)
          ),
        ]
      : center;

    onCreateZone({
      name: cleanedName,
      description: customBoundary
        ? `Custom ${customBoundary.length}-vertex monitoring boundary`
        : `${radiusKm >= 1 ? `${radiusKm} km` : `${radiusKm * 1000} m`} circular monitoring zone`,
      center: effectiveCenter,
      radiusKm,
      customBoundary,
    });

    onToggleDrawingBoundary(false);
    onClearDraftBoundary();
    setZoneName('');
    setSearchResults([]);
    setConfirmMessage(`Monitoring zone "${cleanedName}" saved and activated.`);
  };

  const getZoneCounts = (zone: MonitoringZone) => {
    const incCount = incidents.filter((i) =>
      isPointInsideMonitoringZone(i.coordinates, zone)
    ).length;
    const devCount = devices.filter((d) =>
      isPointInsideMonitoringZone([d.longitude, d.latitude], zone)
    ).length;
    const srvCount = surveys.filter((s) =>
      s.routeCoordinates.some((pt) => isPointInsideMonitoringZone(pt, zone))
    ).length;
    return { incCount, devCount, srvCount };
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          key="monitoring-area-drawer"
          aria-label="Monitoring area management"
          initial={{ opacity: 0, x: 28, scale: 0.985 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, x: 24, scale: 0.985 }}
          transition={RP_SPRING_PANEL}
          className="pointer-events-auto fixed top-20 right-4 md:right-6 bottom-28 z-30 w-[calc(100vw-2rem)] sm:w-[392px] max-h-[calc(100vh-12rem)] flex flex-col rounded-2xl rp-glass-elevated border border-teal-300/25 overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/10 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <Target className="w-4 h-4 text-teal-300 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="title-3 text-white truncate">Monitoring Areas</h2>
                <p className="caption-5 text-slate-400 truncate">
                  Active: {activeZone.name}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onToggleDrawingBoundary(false);
                onClose();
              }}
              aria-label="Close monitoring area manager"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto rp-scroll p-4 space-y-5">
            {confirmMessage && (
              <div
                role="status"
                className="rounded-xl bg-emerald-500/12 border border-emerald-400/35 px-3 py-2.5 flex items-center gap-2 caption-4 text-emerald-200"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{confirmMessage}</span>
              </div>
            )}

            {/* Saved Monitoring Zones List */}
            <div className="space-y-2">
              <h3 className="caption-5 uppercase tracking-wider text-slate-400">
                Saved Monitoring Zones ({zones.length})
              </h3>
              <div className="space-y-2">
                {zones.map((zone) => {
                  const isActive = zone.id === activeZone.id;
                  const counts = getZoneCounts(zone);
                  return (
                    <div
                      key={zone.id}
                      className={`rounded-xl p-3 border transition-colors ${
                        isActive
                          ? 'bg-teal-400/14 border-teal-300/40'
                          : 'bg-white/[0.03] border-white/10 hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectZone(zone)}
                          className="text-left flex-1 min-w-0"
                        >
                          <div className="flex items-center gap-2">
                            <span className="title-4 text-white truncate">
                              {zone.name}
                            </span>
                            {isActive && (
                              <span className="caption-5 text-teal-200 shrink-0">
                                Active
                              </span>
                            )}
                          </div>
                          <p className="caption-5 rp-mono text-slate-400 mt-0.5">
                            {zone.center[1].toFixed(5)} N, {zone.center[0].toFixed(5)} E ·{' '}
                            {zone.customBoundary && zone.customBoundary.length >= 3
                              ? `${zone.customBoundary.length}-pt polygon`
                              : zone.radiusKm >= 1
                                ? `${zone.radiusKm} km radius`
                                : `${zone.radiusKm * 1000} m radius`}
                          </p>
                          <p className="caption-5 text-slate-300 mt-1.5">
                            {counts.srvCount} surveys · {counts.devCount} devices ·{' '}
                            {counts.incCount} incidents
                          </p>
                        </button>
                        {!zone.isDefault && (
                          <button
                            type="button"
                            onClick={() => onDeleteZone(zone.id)}
                            aria-label={`Delete zone ${zone.name}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-300 hover:bg-red-500/15"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Create New Monitoring Zone Form */}
            <div className="border-t border-white/10 pt-4 space-y-3.5">
              <div>
                <h3 className="title-4 text-white">Configure New Monitoring Area</h3>
                <p className="caption-5 text-slate-400 mt-0.5">
                  Searching locations never overwrites your active zone until you explicitly confirm below.
                </p>
              </div>

              {/* Search for zone center */}
              <form onSubmit={handleZoneSearch} className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Find location for zone center..."
                    className="w-full rounded-lg bg-white/[0.04] border border-white/12 pl-8 pr-2.5 py-1.5 caption-5 text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-300/50"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching}
                  className="rounded-lg px-2.5 py-1.5 bg-white/[0.06] border border-white/12 text-slate-200 hover:bg-white/[0.12] caption-5"
                >
                  {searching ? '...' : 'Find'}
                </button>
              </form>

              {searchResults.length > 0 && (
                <div className="rounded-lg border border-white/10 divide-y divide-white/[0.06] bg-black/30">
                  {searchResults.map((res) => (
                    <button
                      key={res.id}
                      type="button"
                      onClick={() => {
                        setCenter(res.coordinates);
                        setZoneName(res.name);
                        setSearchResults([]);
                      }}
                      className="w-full text-left px-2.5 py-2 hover:bg-teal-400/12 flex items-start gap-2"
                    >
                      <MapPin className="w-3.5 h-3.5 text-teal-300 mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <p className="caption-5 text-white truncate">{res.name}</p>
                        <p className="caption-5 text-slate-400 truncate">
                          {res.displayName}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleConfirmCreate} className="space-y-3">
                <div>
                  <label
                    htmlFor="monitoring-zone-name"
                    className="block caption-5 text-slate-300 mb-1"
                  >
                    Monitoring zone name
                  </label>
                  <input
                    id="monitoring-zone-name"
                    type="text"
                    required
                    value={zoneName}
                    onChange={(e) => setZoneName(e.target.value)}
                    placeholder="e.g. Uttarahalli East Corridor"
                    className="w-full rounded-lg bg-white/[0.04] border border-white/12 px-3 py-2 caption-4 text-white placeholder:text-slate-500 focus:outline-none focus:border-teal-300/50"
                  />
                </div>

                {/* Anchor coordinates + Use current map center */}
                <div className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.03] border border-white/10 px-3 py-2">
                  <div className="caption-5">
                    <span className="text-slate-400 block">Zone anchor</span>
                    <span className="rp-mono text-teal-200">
                      {center[1].toFixed(5)} N, {center[0].toFixed(5)} E
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleUseMapCenter}
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 bg-white/[0.06] hover:bg-white/[0.12] caption-5 text-slate-200 transition-colors"
                  >
                    <Crosshair className="w-3 h-3 text-teal-300" aria-hidden="true" />
                    <span>Use Map Center</span>
                  </button>
                </div>

                {/* Radius selector */}
                <div className="space-y-1.5">
                  <span className="block caption-5 text-slate-300">
                    Monitoring radius
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {RADIUS_OPTIONS.map((r) => {
                      const active = radiusKm === r && draftBoundaryPoints.length < 3;
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            setRadiusKm(r);
                            onClearDraftBoundary();
                            onToggleDrawingBoundary(false);
                          }}
                          className={`py-1.5 rounded-lg caption-5 rp-mono border transition-colors ${
                            active
                              ? 'bg-teal-400/20 border-teal-300/45 text-teal-100'
                              : 'bg-white/[0.03] border-white/10 text-slate-300 hover:bg-white/[0.08]'
                          }`}
                        >
                          {r >= 1 ? `${r} km` : `${r * 1000} m`}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom polygon boundary toggle */}
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Pentagon className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                      <span className="caption-4 text-slate-200">
                        Custom polygon boundary
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleDrawingBoundary(!drawingBoundary)}
                      className={`rounded-lg px-2.5 py-1 caption-5 border transition-colors ${
                        drawingBoundary
                          ? 'bg-sky-400/22 border-sky-300/45 text-sky-100'
                          : 'bg-white/[0.05] border-white/12 text-slate-300 hover:text-white'
                      }`}
                    >
                      {drawingBoundary ? 'Stop Drawing' : 'Draw on Map'}
                    </button>
                  </div>
                  <p className="caption-5 text-slate-400">
                    {drawingBoundary
                      ? `Click on the 3D map to place vertices (${draftBoundaryPoints.length} placed, min 3).`
                      : draftBoundaryPoints.length >= 3
                        ? `Custom boundary ready with ${draftBoundaryPoints.length} vertices.`
                        : 'Optional: define a custom polygon instead of a circular radius.'}
                  </p>
                  {draftBoundaryPoints.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearDraftBoundary}
                      className="caption-5 text-red-300 hover:text-red-200"
                    >
                      Clear boundary points
                    </button>
                  )}
                </div>

                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.98 }}
                  transition={RP_SPRING_MICRO}
                  disabled={!zoneName.trim()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 bg-teal-400/22 border border-teal-300/45 text-teal-50 hover:bg-teal-400/32 disabled:opacity-45 button-xsm transition-colors"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Confirm & Save Monitoring Area</span>
                </motion.button>
              </form>
            </div>
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
