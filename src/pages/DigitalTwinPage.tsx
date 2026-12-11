import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, X } from 'lucide-react';
import {
  DEFAULT_LAYER_CONTROLS,
  RNSIT_DEFAULT_CAMERA,
  RNSIT_LANDMARKS,
  RR_NAGAR_SEED_BUILDINGS,
} from '../data/rrNagarData';
import type {
  CameraPose,
  ExplorationMode,
  GeocodingResult,
  LandmarkPreset,
  LayerControls,
  LngLat,
  MonitoringZone,
  NavSection,
  RoadIncident,
  RoadSegment,
} from '../types/roadpulse';
import { computeBoundsForCoords, haversineKm } from '../utils/geoMath';
import { RP_EASE } from '../utils/motionPresets';
import { useRoadPulse } from '../context/RoadPulseContext';
import { useAuth } from '../context/AuthContext';
import {
  MapLibreDigitalTwin,
  type MapCameraCommand,
} from '../components/MapLibreDigitalTwin';
import { GoogleMaps3DMode } from '../components/GoogleMaps3DMode';
import { TopBar } from '../components/TopBar';
import { HealthStatsStrip } from '../components/HealthStatsStrip';
import { IncidentFeedPanel } from '../components/IncidentFeedPanel';
import { IncidentDetailCard } from '../components/IncidentDetailCard';
import { ControlDock } from '../components/ControlDock';
import { GlobalMapSearch } from '../components/GlobalMapSearch';
import { MonitoringAreaDrawer } from '../components/MonitoringAreaDrawer';
import { CinematicIntroOverlay } from '../components/CinematicIntroOverlay';
import { QuotaWarningBanner } from '../components/QuotaWarningBanner';
import { CameraFlightBanner } from '../components/motion/MotionPrimitives';

export function DigitalTwinPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const {
    state,
    activeZone,
    healthSummary,
    createMonitoringZone,
    setActiveZone,
    deleteMonitoringZone,
    saveLocation,
    removeSavedLocation,
    addRecentSearch,
  } = useRoadPulse();

  const actor = user?.name ?? 'Demo Operator';
  const role = user?.role ?? 'administrator';

  const initialAutostart =
    searchParams.get('autostart') === '1' ||
    Boolean(searchParams.get('incident')) ||
    Boolean(searchParams.get('road'));

  const [skipIntro, setSkipIntro] = useState<boolean>(initialAutostart);
  const [introState, setIntroState] = useState(() => ({
    complete: initialAutostart,
    uiOpacity: initialAutostart ? 1 : 0,
    taglineVisible: !initialAutostart,
    phase: initialAutostart ? 'complete' : 'bengaluru',
  }));

  const [mode, setMode] = useState<ExplorationMode>('digital-twin');
  const [modeSweepId, setModeSweepId] = useState(0);
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [panelMode, setPanelMode] = useState<'closed' | 'incidents' | 'corridors'>(
    'closed'
  );
  const [layersOpen, setLayersOpen] = useState(false);
  const [zoneDrawerOpen, setZoneDrawerOpen] = useState(false);
  const [zonePrefillLocation, setZonePrefillLocation] =
    useState<GeocodingResult | null>(null);
  const [drawingBoundary, setDrawingBoundary] = useState(false);
  const [draftBoundaryPoints, setDraftBoundaryPoints] = useState<LngLat[]>([]);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [flyoverActive, setFlyoverActive] = useState(false);
  const [controls, setControls] = useState<LayerControls>(DEFAULT_LAYER_CONTROLS);
  const [selectedIncident, setSelectedIncident] = useState<RoadIncident | null>(
    null
  );
  const [exploredLocation, setExploredLocation] =
    useState<GeocodingResult | null>(null);
  const [exploredRoadsCount, setExploredRoadsCount] = useState(0);
  const [cameraPose, setCameraPose] = useState<CameraPose>(RNSIT_DEFAULT_CAMERA);
  const [buildingStats, setBuildingStats] = useState({
    count: RR_NAGAR_SEED_BUILDINGS.length,
    liveOsm: false,
  });
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [locatingUser, setLocatingUser] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const [cameraFlight, setCameraFlight] = useState({
    active: false,
    label: '',
    id: 0,
  });
  const flightTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraCommand, setCameraCommand] = useState<MapCameraCommand | null>(
    null
  );

  // Live store-connected incidents & completed survey routes
  const activeIncidents = useMemo(
    () =>
      state.incidents.filter(
        (i) => i.reviewStatus !== 'rejected' && i.reviewStatus !== 'merged'
      ),
    [state.incidents]
  );

  const completedSurveyRoutes = useMemo(
    () =>
      state.surveys
        .filter((s) => s.status === 'completed' || s.status === 'reviewed')
        .map((s) => ({
          id: s.id,
          title: s.title,
          coordinates: s.routeCoordinates,
        })),
    [state.surveys]
  );

  // Determine honestly whether real/simulated RoadPulse monitoring data exists near the explored location
  const hasMonitoringDataAtExplored = useMemo(() => {
    if (!exploredLocation) return true;
    const [lng, lat] = exploredLocation.coordinates;
    const nearIncident = activeIncidents.some(
      (inc) => haversineKm([lng, lat], inc.coordinates) <= 2.2
    );
    if (nearIncident) return true;
    return state.roads.some((road) =>
      road.coordinates.some((pt) => haversineKm([lng, lat], pt) <= 2.2)
    );
  }, [exploredLocation, activeIncidents, state.roads]);

  const triggerCameraFlight = useCallback((label: string, durationMs = 1500) => {
    if (flightTimerRef.current !== null) {
      window.clearTimeout(flightTimerRef.current);
    }
    setCameraFlight({
      active: true,
      label,
      id: Date.now() + Math.random(),
    });
    flightTimerRef.current = window.setTimeout(() => {
      setCameraFlight((prev) => ({ ...prev, active: false }));
      flightTimerRef.current = null;
    }, durationMs);
  }, []);

  useEffect(() => {
    return () => {
      if (flightTimerRef.current !== null) {
        window.clearTimeout(flightTimerRef.current);
      }
    };
  }, []);

  // Deep-link focus for ?incident=<id> or ?road=<id>
  useEffect(() => {
    const incidentId = searchParams.get('incident');
    const roadId = searchParams.get('road');
    if (incidentId) {
      const found = activeIncidents.find((i) => i.id === incidentId);
      if (found) {
        setSelectedIncident(found);
        triggerCameraFlight(`Focusing · ${found.corridorName}`, 1600);
      }
    } else if (roadId) {
      const road = state.roads.find((r) => r.id === roadId);
      if (road && road.coordinates.length > 0) {
        const mid = road.coordinates[Math.floor(road.coordinates.length / 2)];
        setCameraCommand({
          id: Date.now() + Math.random(),
          type: 'fly-to',
          pose: {
            lng: mid[0],
            lat: mid[1],
            zoom: 16.6,
            pitch: 60,
            bearing: -30,
          },
        });
        triggerCameraFlight(`Aligning · ${road.name}`, 1500);
      }
    }
  }, [searchParams, activeIncidents, state.roads, triggerCameraFlight]);

  // Listen for Google Maps Platform Demo Key quota exhaustion events
  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Keyboard shortcuts for ergonomic 3D navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === 'Escape') {
        setSelectedIncident(null);
        setPanelMode('closed');
        setLayersOpen(false);
        setZoneDrawerOpen(false);
        setDrawingBoundary(false);
        setActiveSection('overview');
      } else if (e.key.toLowerCase() === 'h') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const issueCameraCommand = useCallback(
    (
      type: MapCameraCommand['type'],
      pose?: Partial<CameraPose>,
      flightLabel?: string,
      bounds?: [number, number, number, number]
    ) => {
      setFlyoverActive(false);
      setCameraCommand({
        id: Date.now() + Math.random(),
        type,
        pose,
        bounds,
      });
      if (flightLabel) {
        triggerCameraFlight(flightLabel);
      } else if (type === 'reset') {
        triggerCameraFlight('Resetting RNSIT aerial view', 1200);
      }
    },
    [triggerCameraFlight]
  );

  const handleSelectSection = useCallback((section: NavSection) => {
    setActiveSection(section);
    if (section === 'overview') {
      setPanelMode('closed');
      setLayersOpen(false);
    } else if (section === 'incidents') {
      setLayersOpen(false);
      setPanelMode((prev) => (prev === 'incidents' ? 'closed' : 'incidents'));
    } else if (section === 'corridors') {
      setLayersOpen(false);
      setPanelMode((prev) => (prev === 'corridors' ? 'closed' : 'corridors'));
    } else if (section === 'atmosphere') {
      setPanelMode('closed');
      setDockCollapsed(false);
      setLayersOpen((prev) => !prev);
    }
  }, []);

  const handleSelectIncident = useCallback(
    (incident: RoadIncident | null) => {
      setFlyoverActive(false);
      setSelectedIncident(incident);
      if (incident) {
        setZoneDrawerOpen(false);
        triggerCameraFlight(`Focusing · ${incident.corridorName}`, 1600);
      }
    },
    [triggerCameraFlight]
  );

  const handleSelectLandmark = useCallback(
    (landmark: LandmarkPreset) => {
      setSelectedIncident(null);
      setExploredLocation(null);
      issueCameraCommand(
        'fly-to',
        {
          lng: landmark.center[0],
          lat: landmark.center[1],
          zoom: landmark.zoom,
          pitch: landmark.pitch,
          bearing: landmark.bearing,
        },
        `Flying to · ${landmark.name}`
      );
    },
    [issueCameraCommand]
  );

  const handleSelectRoad = useCallback(
    (road: RoadSegment) => {
      const midIndex = Math.floor(road.coordinates.length / 2);
      const midCoord = road.coordinates[midIndex] ?? road.coordinates[0];
      issueCameraCommand(
        'fly-to',
        {
          lng: midCoord[0],
          lat: midCoord[1],
          zoom: 16.6,
          pitch: 60,
          bearing: -30,
        },
        `Aligning · ${road.name}`
      );
    },
    [issueCameraCommand]
  );

  const handleSelectSearchLocation = useCallback(
    (result: GeocodingResult) => {
      setSelectedIncident(null);
      setGeoNotice(null);
      setExploredLocation(result);
      addRecentSearch(result);

      const bbox = result.bbox;
      const isBroadArea =
        bbox &&
        (Math.abs(bbox[2] - bbox[0]) > 0.04 ||
          Math.abs(bbox[3] - bbox[1]) > 0.04);

      if (isBroadArea && bbox) {
        issueCameraCommand('fit-bounds', undefined, `Exploring · ${result.name}`, bbox);
      } else {
        issueCameraCommand(
          'fly-to',
          {
            lng: result.coordinates[0],
            lat: result.coordinates[1],
            zoom:
              result.category === 'Coordinates' ||
              result.category === 'RNSIT Landmark'
                ? 16.6
                : 15.8,
            pitch: 60,
            bearing: -30,
          },
          `Exploring · ${result.name}`
        );
      }
    },
    [addRecentSearch, issueCameraCommand]
  );

  const handleReturnToRnsit = useCallback(() => {
    setSelectedIncident(null);
    setExploredLocation(null);
    setGeoNotice(null);
    issueCameraCommand(
      'fly-to',
      { ...RNSIT_DEFAULT_CAMERA },
      'Returning to RNSIT · Channasandra'
    );
  }, [issueCameraCommand]);

  const handleLocateUser = useCallback(() => {
    setGeoNotice(null);
    if (!('geolocation' in navigator)) {
      setGeoNotice('Browser geolocation is unavailable on this device.');
      return;
    }
    setLocatingUser(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocatingUser(false);
        const lng = Number(position.coords.longitude.toFixed(6));
        const lat = Number(position.coords.latitude.toFixed(6));
        const locResult: GeocodingResult = {
          id: `gps-${Date.now()}`,
          name: 'Your Current Location',
          displayName: `Device GPS (${lat.toFixed(5)} N, ${lng.toFixed(5)} E)`,
          coordinates: [lng, lat],
          category: 'GPS Position',
          provider: 'coordinates',
        };
        setSelectedIncident(null);
        setExploredLocation(locResult);
        issueCameraCommand(
          'fly-to',
          { lng, lat, zoom: 16.4, pitch: 60, bearing: -30 },
          'Centered on current GPS location'
        );
      },
      (err) => {
        setLocatingUser(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoNotice(
            'Location permission was denied. Allow browser location access or use the global search bar.'
          );
        } else {
          setGeoNotice(
            'Unable to determine your current GPS position right now. Try searching by place or coordinates.'
          );
        }
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, [issueCameraCommand]);

  const handleFitToSurvey = useCallback(() => {
    setGeoNotice(null);
    if (completedSurveyRoutes.length === 0) {
      setGeoNotice('No completed survey routes available to frame.');
      return;
    }
    // Prefer any freshly imported non-seed survey route if present, otherwise frame all completed survey routes
    const uploadedRoute = completedSurveyRoutes.find((r) =>
      r.id.startsWith('srv-upload-')
    );
    const pts = uploadedRoute
      ? uploadedRoute.coordinates
      : completedSurveyRoutes.flatMap((r) => r.coordinates);
    const bounds = computeBoundsForCoords(pts);
    if (!bounds) {
      setGeoNotice('Survey route contains no valid GPS coordinates.');
      return;
    }
    issueCameraCommand(
      'fit-bounds',
      undefined,
      uploadedRoute
        ? `Fitting · ${uploadedRoute.title}`
        : 'Fitting all completed survey routes',
      bounds
    );
  }, [completedSurveyRoutes, issueCameraCommand]);

  const handleFitToIncidents = useCallback(() => {
    setGeoNotice(null);
    const uploadedIncidents = activeIncidents.filter(
      (i) => i.isSimulated === false
    );
    const targetList =
      uploadedIncidents.length > 0 ? uploadedIncidents : activeIncidents;
    const bounds = computeBoundsForCoords(targetList.map((i) => i.coordinates));
    if (!bounds) {
      setGeoNotice('No active incident markers available to frame.');
      return;
    }
    issueCameraCommand(
      'fit-bounds',
      undefined,
      uploadedIncidents.length > 0
        ? `Fitting ${uploadedIncidents.length} uploaded incident(s)`
        : `Fitting ${targetList.length} active incidents`,
      bounds
    );
  }, [activeIncidents, issueCameraCommand]);

  const handleSelectMonitoringZone = useCallback(
    (zone: MonitoringZone) => {
      setActiveZone(zone.id, actor, role);
      setDrawingBoundary(false);
      setDraftBoundaryPoints([]);
      if (zone.customBoundary && zone.customBoundary.length >= 3) {
        const bounds = computeBoundsForCoords(zone.customBoundary);
        if (bounds) {
          issueCameraCommand(
            'fit-bounds',
            undefined,
            `Monitoring area · ${zone.name}`,
            bounds
          );
          return;
        }
      }
      const zoomByRadius =
        zone.radiusKm <= 0.5
          ? 16.9
          : zone.radiusKm <= 1
            ? 16.4
            : zone.radiusKm <= 2
              ? 16.0
              : 14.5;
      issueCameraCommand(
        'fly-to',
        {
          lng: zone.center[0],
          lat: zone.center[1],
          zoom: zoomByRadius,
          pitch: 60,
          bearing: -30,
        },
        `Monitoring area · ${zone.name}`
      );
    },
    [setActiveZone, actor, role, issueCameraCommand]
  );

  const handleCreateMonitoringZone = useCallback(
    (zoneData: Omit<MonitoringZone, 'id' | 'createdAt'>) => {
      const created = createMonitoringZone(zoneData, actor, role);
      setDrawingBoundary(false);
      setDraftBoundaryPoints([]);
      setZonePrefillLocation(null);
      if (created.customBoundary && created.customBoundary.length >= 3) {
        const bounds = computeBoundsForCoords(created.customBoundary);
        if (bounds) {
          issueCameraCommand(
            'fit-bounds',
            undefined,
            `Activated zone · ${created.name}`,
            bounds
          );
          return;
        }
      }
      const zoomByRadius =
        created.radiusKm <= 0.5
          ? 16.9
          : created.radiusKm <= 1
            ? 16.4
            : created.radiusKm <= 2
              ? 16.0
              : 14.5;
      issueCameraCommand(
        'fly-to',
        {
          lng: created.center[0],
          lat: created.center[1],
          zoom: zoomByRadius,
          pitch: 60,
          bearing: -30,
        },
        `Activated zone · ${created.name}`
      );
    },
    [createMonitoringZone, actor, role, issueCameraCommand]
  );

  const handleUpdateControls = useCallback((patch: Partial<LayerControls>) => {
    setControls((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleChangeMode = useCallback(
    (nextMode: ExplorationMode) => {
      if (nextMode === mode) return;
      setFlyoverActive(false);
      setMode(nextMode);
      setModeSweepId((prev) => prev + 1);
      if (nextMode === 'satellite-twin') {
        setControls((prev) => ({ ...prev, satelliteVisible: true }));
        triggerCameraFlight('Satellite imagery layer active', 1100);
      } else if (nextMode === 'digital-twin') {
        triggerCameraFlight('Holographic digital twin active', 1100);
      } else if (nextMode === 'google-3d') {
        setSkipIntro(true);
        setIntroState({
          complete: true,
          uiOpacity: 1,
          taglineVisible: false,
          phase: 'complete',
        });
        triggerCameraFlight('Google Maps 3D exploration active', 1400);
      }
    },
    [mode, triggerCameraFlight]
  );

  const handleSkipIntro = useCallback(() => {
    setSkipIntro(true);
    setIntroState({
      complete: true,
      uiOpacity: 1,
      taglineVisible: false,
      phase: 'complete',
    });
  }, []);

  return (
    <main
      className="relative w-screen h-screen overflow-hidden bg-[#040911]"
      data-mode={mode}
      data-intro-complete={introState.complete ? 'true' : 'false'}
      data-incidents-count={activeIncidents.length}
      data-active-zone={activeZone.name}
    >
      {/* Mandatory Case A Google Maps Platform Quota Banner */}
      <QuotaWarningBanner
        visible={quotaExceeded}
        onDismiss={() => setQuotaExceeded(false)}
      />

      {/* Full-Viewport Interactive 3D Geographical Environment */}
      <div className="absolute inset-0 z-0">
        <AnimatePresence mode="wait">
          {mode === 'google-3d' ? (
            <motion.div
              key="google-3d-viewport"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.45, ease: RP_EASE }}
              className="w-full h-full"
            >
              <GoogleMaps3DMode
                roads={state.roads}
                incidents={activeIncidents}
                controls={controls}
                selectedIncident={selectedIncident}
                onSelectIncident={handleSelectIncident}
                flyoverActive={flyoverActive}
                onStopFlyover={() => setFlyoverActive(false)}
                cameraCommand={cameraCommand}
                initialPose={cameraPose}
                onCameraTelemetry={setCameraPose}
              />
            </motion.div>
          ) : (
            <motion.div
              key="maplibre-twin-viewport"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.45, ease: RP_EASE }}
              className="w-full h-full"
            >
              <MapLibreDigitalTwin
                mode={mode}
                roads={state.roads}
                incidents={activeIncidents}
                completedSurveyRoutes={completedSurveyRoutes}
                controls={controls}
                selectedIncident={selectedIncident}
                onSelectIncident={handleSelectIncident}
                flyoverActive={flyoverActive}
                onStopFlyover={() => setFlyoverActive(false)}
                cameraCommand={cameraCommand}
                initialPose={cameraPose}
                activeZone={activeZone}
                exploredLocation={exploredLocation}
                drawingBoundary={drawingBoundary}
                draftBoundaryPoints={draftBoundaryPoints}
                onAddBoundaryPoint={(pt) =>
                  setDraftBoundaryPoints((prev) => [...prev, pt])
                }
                skipIntro={skipIntro}
                onIntroUpdate={setIntroState}
                onCameraTelemetry={setCameraPose}
                onBuildingCountChange={(count, liveOsm) =>
                  setBuildingStats({ count, liveOsm })
                }
                onExploredRoadsChange={setExploredRoadsCount}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Subtle holographic mode-switch scanning veil */}
        <AnimatePresence>
          {modeSweepId > 0 && (
            <motion.div
              key={modeSweepId}
              aria-hidden="true"
              initial={{ x: '-100%', opacity: 0.5 }}
              animate={{ x: '110%', opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.72, ease: RP_EASE }}
              className="pointer-events-none absolute inset-y-0 left-0 w-1/3 z-10"
              style={{
                background:
                  'linear-gradient(90deg, rgba(46,230,197,0) 0%, rgba(46,230,197,0.16) 50%, rgba(46,230,197,0) 100%)',
              }}
            />
          )}
        </AnimatePresence>
      </div>

      {/* Cinematic Bengaluru -> RNSIT Introduction Tagline */}
      <CinematicIntroOverlay
        visible={introState.taglineVisible && mode !== 'google-3d'}
        phase={introState.phase}
        onSkip={handleSkipIntro}
      />

      {/* Coordinated Camera Flight HUD Banner */}
      <CameraFlightBanner
        active={cameraFlight.active && introState.uiOpacity > 0.5}
        label={cameraFlight.label}
        flightId={cameraFlight.id}
      />

      {/* Inline Geolocation / Map Notice */}
      <AnimatePresence>
        {geoNotice && (
          <motion.div
            role="status"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25, ease: RP_EASE }}
            className="pointer-events-auto fixed top-36 left-1/2 -translate-x-1/2 z-35 flex items-center gap-2.5 rounded-xl px-4 py-2.5 rp-glass-elevated border border-amber-300/35 text-amber-100 caption-4 max-w-[90vw]"
          >
            <AlertCircle className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
            <span>{geoNotice}</span>
            <button
              type="button"
              onClick={() => setGeoNotice(null)}
              aria-label="Dismiss notice"
              className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-white/10"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Smoked Glass UI Overlay */}
      <TopBar
        activeSection={activeSection}
        onSelectSection={handleSelectSection}
        mode={mode}
        onChangeMode={handleChangeMode}
        uiOpacity={introState.uiOpacity}
        criticalCount={healthSummary.criticalCount}
        activeZoneName={activeZone.name}
        onBackToPlatform={() => navigate('/dashboard')}
      />

      <HealthStatsStrip
        summary={healthSummary}
        cameraPose={cameraPose}
        buildingCount={buildingStats.count}
        osmLive={buildingStats.liveOsm}
        uiOpacity={introState.uiOpacity}
        onOpenIncidents={() => {
          setActiveSection('incidents');
          setLayersOpen(false);
          setPanelMode('incidents');
        }}
      />

      {/* Global Map Search (top-right dark glass floating bar) */}
      {!zoneDrawerOpen && (
        <GlobalMapSearch
          biasCenter={[cameraPose.lng, cameraPose.lat]}
          recentSearches={state.recentSearches}
          savedLocations={state.savedLocations}
          exploredLocation={selectedIncident ? null : exploredLocation}
          hasMonitoringDataAtExplored={hasMonitoringDataAtExplored}
          exploredRoadsCount={exploredRoadsCount}
          uiOpacity={introState.uiOpacity}
          onSelectLocation={handleSelectSearchLocation}
          onClearExplored={() => setExploredLocation(null)}
          onSaveLocation={(loc) => saveLocation(loc)}
          onRemoveSavedLocation={(id) => removeSavedLocation(id)}
          onOpenSetMonitoringArea={(loc) => {
            setSelectedIncident(null);
            setZonePrefillLocation(loc);
            setZoneDrawerOpen(true);
          }}
          inputRef={searchInputRef}
        />
      )}

      <IncidentFeedPanel
        openMode={panelMode}
        incidents={activeIncidents}
        roads={state.roads}
        landmarks={RNSIT_LANDMARKS}
        selectedIncidentId={selectedIncident?.id ?? null}
        onSelectIncident={(inc) => handleSelectIncident(inc)}
        onSelectLandmark={handleSelectLandmark}
        onSelectRoad={handleSelectRoad}
        onClose={() => {
          setPanelMode('closed');
          setActiveSection('overview');
        }}
      />

      <IncidentDetailCard
        incident={selectedIncident}
        cameraFlying={cameraFlight.active}
        onClose={() => setSelectedIncident(null)}
        onRecenter={(inc) =>
          issueCameraCommand(
            'fly-to',
            {
              lng: inc.coordinates[0],
              lat: inc.coordinates[1],
              zoom: 17.25,
              pitch: 64,
              bearing: -20,
            },
            `Refocusing · ${inc.corridorName}`
          )
        }
      />

      {/* Monitoring Area Manager Drawer */}
      <MonitoringAreaDrawer
        open={zoneDrawerOpen}
        zones={state.monitoringZones}
        activeZone={activeZone}
        incidents={activeIncidents}
        devices={state.devices}
        surveys={state.surveys}
        cameraPose={cameraPose}
        prefillLocation={zonePrefillLocation}
        drawingBoundary={drawingBoundary}
        draftBoundaryPoints={draftBoundaryPoints}
        onToggleDrawingBoundary={(next) => {
          setDrawingBoundary(next);
          if (!next) setDraftBoundaryPoints([]);
        }}
        onClearDraftBoundary={() => setDraftBoundaryPoints([])}
        onSelectZone={handleSelectMonitoringZone}
        onCreateZone={handleCreateMonitoringZone}
        onDeleteZone={(id) => deleteMonitoringZone(id, actor, role)}
        onClose={() => {
          setZoneDrawerOpen(false);
          setZonePrefillLocation(null);
          setDrawingBoundary(false);
        }}
      />

      <ControlDock
        mode={mode}
        controls={controls}
        onUpdateControls={handleUpdateControls}
        layersOpen={layersOpen}
        onToggleLayers={() => {
          setPanelMode('closed');
          setLayersOpen((prev) => {
            const next = !prev;
            setActiveSection(next ? 'atmosphere' : 'overview');
            return next;
          });
        }}
        zoneDrawerOpen={zoneDrawerOpen}
        onToggleZoneDrawer={() => {
          setSelectedIncident(null);
          setZonePrefillLocation(null);
          setZoneDrawerOpen((prev) => !prev);
        }}
        dockCollapsed={dockCollapsed}
        onToggleDockCollapsed={() => setDockCollapsed((prev) => !prev)}
        flyoverActive={flyoverActive}
        onToggleFlyover={() => setFlyoverActive((prev) => !prev)}
        onCameraAction={(action) => issueCameraCommand(action)}
        onReturnToRnsit={handleReturnToRnsit}
        onLocateUser={handleLocateUser}
        locatingUser={locatingUser}
        onFitToSurvey={handleFitToSurvey}
        onFitToIncidents={handleFitToIncidents}
        onOpenIncidents={() => {
          setLayersOpen(false);
          setActiveSection('incidents');
          setPanelMode((prev) =>
            prev === 'incidents' ? 'closed' : 'incidents'
          );
        }}
        criticalCount={healthSummary.criticalCount}
        uiOpacity={introState.uiOpacity}
      />
    </main>
  );
}
