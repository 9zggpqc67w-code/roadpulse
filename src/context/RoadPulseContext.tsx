import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type {
  ActivityLogEntry,
  DataUpload,
  Device,
  GeocodingResult,
  MaintenanceRecord,
  MonitoringZone,
  NetworkHealthSummary,
  PlatformDataState,
  Prediction,
  RoadCondition,
  RoadIncident,
  RoadSegment,
  SavedLocation,
  SensorReading,
  Survey,
  SurveyStatus,
  UserRole,
} from '../types/roadpulse';
import {
  DEFAULT_RNSIT_ZONE,
  PHOTO_CRACK,
  PHOTO_POTHOLE,
  createInitialPlatformState,
} from '../data/platformSeedData';
import {
  clearPlatformStateInDb,
  loadPlatformStateFromDb,
  savePlatformStateToDb,
} from '../services/indexedDb';
import {
  computeNetworkHealthSummary,
  computePolylineLengthKm,
} from '../utils/geoMath';
import { computePredictiveMaintenance } from '../services/predictiveEngine';
import { hardwareApiAdapter } from '../services/hardwareApiContract';

interface RoadPulseContextValue {
  state: PlatformDataState;
  hydrated: boolean;
  persistedToDb: boolean;
  activeZone: MonitoringZone;
  healthSummary: NetworkHealthSummary;
  predictions: Prediction[];
  // Monitoring Areas & Locations
  createMonitoringZone: (
    zone: Omit<MonitoringZone, 'id' | 'createdAt'>,
    actor: string,
    role: UserRole
  ) => MonitoringZone;
  setActiveZone: (zoneId: string, actor?: string, role?: UserRole) => void;
  deleteMonitoringZone: (zoneId: string, actor: string, role: UserRole) => void;
  saveLocation: (location: Omit<SavedLocation, 'id' | 'savedAt'>) => SavedLocation;
  removeSavedLocation: (id: string) => void;
  addRecentSearch: (result: GeocodingResult) => void;
  // Data Centre & Incidents
  importDataset: (payload: {
    filename: string;
    format: 'csv' | 'json';
    uploadedBy: string;
    actorRole: UserRole;
    totalRecords: number;
    validRecords: number;
    warningRecords: number;
    duplicateRecords: number;
    incidents: RoadIncident[];
    readings: SensorReading[];
    notes?: string;
  }) => void;
  addIncident: (incident: RoadIncident, actor: string, role: UserRole) => void;
  updateIncident: (
    id: string,
    patch: Partial<RoadIncident>,
    actor: string,
    role: UserRole
  ) => void;
  deleteIncident: (id: string, actor: string, role: UserRole) => void;
  mergeIncidents: (
    sourceId: string,
    targetId: string,
    actor: string,
    role: UserRole
  ) => void;
  // Devices & Telemetry Simulator + Smartphone Field Sensor Ingestion
  registerDevice: (
    device: Omit<
      Device,
      'id' | 'lastSyncAt' | 'activityHistory' | 'transmissionHistory' | 'cameraCaptures'
    >,
    actor: string,
    role: UserRole
  ) => Promise<Device & { provisionedApiKey?: string; provisionedKeyPrefix?: string }>;
  simulateDeviceTelemetry: (
    deviceId: string,
    options: { injectAnomaly: boolean; sampleCount?: number },
    actor: string,
    role: UserRole
  ) => Promise<{ readingsAdded: number; createdIncident: RoadIncident | null; peakG: number }>;
  ingestTelemetryBatch: (
    readings: SensorReading[],
    actor: string,
    role: UserRole
  ) => Promise<{ accepted: number; rejected: number; peakG: number; endpointUsed: string }>;
  // Surveys
  createSurvey: (
    survey: Omit<Survey, 'id' | 'readingsCount' | 'avgIri' | 'detectedDefectIds'>,
    actor: string,
    role: UserRole
  ) => Survey;
  updateSurveyStatus: (
    surveyId: string,
    status: SurveyStatus,
    actor: string,
    role: UserRole
  ) => void;
  // Road Inventory
  updateRoadSegment: (
    roadId: string,
    patch: Partial<RoadSegment>,
    actor: string,
    role: UserRole
  ) => void;
  // Maintenance
  createMaintenanceRecord: (
    record: Omit<MaintenanceRecord, 'id'>,
    actor: string,
    role: UserRole
  ) => MaintenanceRecord;
  updateMaintenanceRecord: (
    id: string,
    patch: Partial<MaintenanceRecord>,
    actor: string,
    role: UserRole
  ) => void;
  // Reset
  resetDemoData: () => Promise<void>;
}

const RoadPulseContext = createContext<RoadPulseContextValue | null>(null);

function deriveRoadConditionFromHealth(score: number): RoadCondition {
  if (score <= 0) return 'unmonitored';
  if (score >= 76) return 'healthy';
  if (score >= 56) return 'moderate';
  if (score >= 38) return 'severe';
  return 'critical';
}

function recalcRoadStats(
  roads: RoadSegment[],
  incidents: RoadIncident[]
): RoadSegment[] {
  return roads.map((road) => {
    const openOnRoad = incidents.filter(
      (i) =>
        i.corridorId === road.id &&
        i.reviewStatus !== 'rejected' &&
        i.reviewStatus !== 'merged' &&
        i.maintenanceStatus !== 'verified'
    );
    if (road.condition === 'unmonitored' && openOnRoad.length === 0) {
      return road;
    }
    const baseIri = road.iriScore > 0 ? road.iriScore : 2.8;
    const crit = openOnRoad.filter((i) => i.severity === 'critical').length;
    const sev = openOnRoad.filter((i) => i.severity === 'severe').length;
    const mod = openOnRoad.filter((i) => i.severity === 'moderate').length;
    const computedScore = Math.max(
      18,
      Math.min(
        96,
        Math.round(92 - baseIri * 5.2 - crit * 9.5 - sev * 5.2 - mod * 2.4)
      )
    );
    const nextCondition = deriveRoadConditionFromHealth(computedScore);
    return {
      ...road,
      healthScore: computedScore,
      condition: nextCondition,
    };
  });
}

function makeLog(
  actor: string,
  role: UserRole,
  category: ActivityLogEntry['category'],
  title: string,
  detail: string
): ActivityLogEntry {
  return {
    id: `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actor,
    role,
    category,
    title,
    detail,
  };
}

export function RoadPulseProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PlatformDataState>(() =>
    createInitialPlatformState()
  );
  const [hydrated, setHydrated] = useState(false);
  const [persistedToDb, setPersistedToDb] = useState(false);
  const saveTimeoutRef = useRef<number | null>(null);

  // Hydrate persisted state from IndexedDB on initial load (v2 = RNSIT + Monitoring Zones)
  useEffect(() => {
    let active = true;
    loadPlatformStateFromDb().then((saved) => {
      if (!active) return;
      if (
        saved &&
        saved.version === 2 &&
        Array.isArray(saved.roads) &&
        Array.isArray(saved.monitoringZones)
      ) {
        setState(saved);
        setPersistedToDb(true);
      }
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist mutations to IndexedDB cleanly (debounced 180ms)
  useEffect(() => {
    if (!hydrated) return;
    if (saveTimeoutRef.current !== null) {
      window.clearTimeout(saveTimeoutRef.current);
    }
    saveTimeoutRef.current = window.setTimeout(() => {
      savePlatformStateToDb(state).then((ok) => setPersistedToDb(ok));
    }, 180);
    return () => {
      if (saveTimeoutRef.current !== null) {
        window.clearTimeout(saveTimeoutRef.current);
      }
    };
  }, [state, hydrated]);

  const activeZone = useMemo<MonitoringZone>(() => {
    return (
      state.monitoringZones.find((z) => z.id === state.activeZoneId) ??
      state.monitoringZones[0] ??
      DEFAULT_RNSIT_ZONE
    );
  }, [state.monitoringZones, state.activeZoneId]);

  const activeIncidentsForMap = useMemo(
    () =>
      state.incidents.filter(
        (i) => i.reviewStatus !== 'rejected' && i.reviewStatus !== 'merged'
      ),
    [state.incidents]
  );

  const healthSummary = useMemo(
    () => computeNetworkHealthSummary(state.roads, activeIncidentsForMap),
    [state.roads, activeIncidentsForMap]
  );

  const predictions = useMemo(
    () =>
      computePredictiveMaintenance(
        state.roads,
        state.incidents,
        state.sensorReadings
      ),
    [state.roads, state.incidents, state.sensorReadings]
  );

  const createMonitoringZone: RoadPulseContextValue['createMonitoringZone'] =
    useCallback((zoneInput, actor, role) => {
      const created: MonitoringZone = {
        ...zoneInput,
        id: `zone-${Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        monitoringZones: [created, ...prev.monitoringZones],
        activeZoneId: created.id,
        activityLog: [
          makeLog(
            actor,
            role,
            'system',
            `Created monitoring zone: ${created.name}`,
            `Centered at ${created.center[1].toFixed(4)} N, ${created.center[0].toFixed(4)} E (${
              created.customBoundary && created.customBoundary.length >= 3
                ? `custom ${created.customBoundary.length}-point boundary`
                : `${created.radiusKm} km radius`
            }).`
          ),
          ...prev.activityLog,
        ].slice(0, 60),
      }));
      return created;
    }, []);

  const setActiveZone: RoadPulseContextValue['setActiveZone'] = useCallback(
    (zoneId, actor = 'Operator', role = 'administrator') => {
      setState((prev) => {
        const target = prev.monitoringZones.find((z) => z.id === zoneId);
        if (!target || prev.activeZoneId === zoneId) return prev;
        return {
          ...prev,
          activeZoneId: zoneId,
          activityLog: [
            makeLog(
              actor,
              role,
              'system',
              `Switched monitoring zone`,
              `Active monitoring zone set to ${target.name}.`
            ),
            ...prev.activityLog,
          ].slice(0, 60),
        };
      });
    },
    []
  );

  const deleteMonitoringZone: RoadPulseContextValue['deleteMonitoringZone'] =
    useCallback((zoneId, actor, role) => {
      setState((prev) => {
        const target = prev.monitoringZones.find((z) => z.id === zoneId);
        if (!target || target.isDefault) return prev;
        const remaining = prev.monitoringZones.filter((z) => z.id !== zoneId);
        const nextActiveId =
          prev.activeZoneId === zoneId
            ? remaining[0]?.id ?? DEFAULT_RNSIT_ZONE.id
            : prev.activeZoneId;
        return {
          ...prev,
          monitoringZones: remaining,
          activeZoneId: nextActiveId,
          activityLog: [
            makeLog(
              actor,
              role,
              'system',
              `Removed monitoring zone`,
              `Deleted custom zone "${target.name}".`
            ),
            ...prev.activityLog,
          ].slice(0, 60),
        };
      });
    }, []);

  const saveLocation: RoadPulseContextValue['saveLocation'] = useCallback(
    (locInput) => {
      const created: SavedLocation = {
        ...locInput,
        id: `saved-${Date.now().toString(36)}`,
        savedAt: new Date().toISOString(),
      };
      setState((prev) => {
        const already = prev.savedLocations.find(
          (l) =>
            Math.abs(l.coordinates[0] - created.coordinates[0]) < 0.0005 &&
            Math.abs(l.coordinates[1] - created.coordinates[1]) < 0.0005
        );
        if (already) return prev;
        return {
          ...prev,
          savedLocations: [created, ...prev.savedLocations].slice(0, 24),
        };
      });
      return created;
    },
    []
  );

  const removeSavedLocation = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      savedLocations: prev.savedLocations.filter((l) => l.id !== id),
    }));
  }, []);

  const addRecentSearch = useCallback((result: GeocodingResult) => {
    setState((prev) => {
      const filtered = prev.recentSearches.filter(
        (item) =>
          item.name.toLowerCase() !== result.name.toLowerCase() &&
          !(
            Math.abs(item.coordinates[0] - result.coordinates[0]) < 0.0005 &&
            Math.abs(item.coordinates[1] - result.coordinates[1]) < 0.0005
          )
      );
      return {
        ...prev,
        recentSearches: [result, ...filtered].slice(0, 8),
      };
    });
  }, []);

  const importDataset: RoadPulseContextValue['importDataset'] = useCallback(
    (payload) => {
      const uploadEntry: DataUpload = {
        id: `upl-${Date.now().toString(36)}`,
        filename: payload.filename,
        format: payload.format,
        uploadedAt: new Date().toISOString(),
        uploadedBy: payload.uploadedBy,
        totalRecords: payload.totalRecords,
        validRecords: payload.validRecords,
        warningRecords: payload.warningRecords,
        duplicateRecords: payload.duplicateRecords,
        importedIncidentsCount: payload.incidents.length,
        importedReadingsCount: payload.readings.length,
        status:
          payload.incidents.length > 0 || payload.readings.length > 0
            ? 'completed'
            : 'partial',
        notes:
          payload.notes ??
          `Imported ${payload.incidents.length} incidents and ${payload.readings.length} telemetry samples.`,
      };

      // Build an actual GPS survey route polyline from uploaded coordinates (works globally!)
      const routeCoords: [number, number][] =
        payload.readings.length >= 2
          ? payload.readings.map((r) => [r.longitude, r.latitude])
          : payload.incidents.map((i) => i.rawCoordinates ?? i.coordinates);

      const importedSurvey: Survey | null =
        routeCoords.length >= 2
          ? {
              id: `srv-imp-${Date.now().toString(36)}`,
              title: `Imported Route · ${payload.filename}`,
              area:
                payload.incidents[0]?.locality ??
                `GPS ${routeCoords[0][1].toFixed(3)} N, ${routeCoords[0][0].toFixed(3)} E`,
              roadSegmentId:
                payload.incidents[0]?.corridorId ?? 'external-gps-corridor',
              roadSegmentName:
                payload.incidents[0]?.corridorName ?? 'Imported GPS Survey Track',
              deviceId: payload.incidents[0]?.deviceId ?? 'dev-rp-edge-01',
              deviceName: 'Imported Field Telemetry',
              operatorName: payload.uploadedBy,
              surveyDate: new Date().toISOString().slice(0, 10),
              status: 'completed',
              startLocation: `${routeCoords[0][1].toFixed(4)} N, ${routeCoords[0][0].toFixed(4)} E`,
              endLocation: `${routeCoords[routeCoords.length - 1][1].toFixed(4)} N, ${routeCoords[routeCoords.length - 1][0].toFixed(4)} E`,
              distanceKm: Number(
                Math.max(0.1, computePolylineLengthKm(routeCoords)).toFixed(2)
              ),
              readingsCount: Math.max(payload.readings.length, payload.incidents.length),
              avgIri:
                payload.incidents.length > 0
                  ? Number(
                      (
                        payload.incidents.reduce((a, b) => a + b.iriScore, 0) /
                        payload.incidents.length
                      ).toFixed(2)
                    )
                  : 3.4,
              detectedDefectIds: payload.incidents.map((i) => i.id),
              routeCoordinates: routeCoords,
              notes: `Auto-generated GPS survey track from ${payload.filename} (raw GPS coordinates preserved).`,
            }
          : null;

      setState((prev) => {
        const nextIncidents = [...payload.incidents, ...prev.incidents];
        const nextReadings = [...payload.readings, ...prev.sensorReadings].slice(
          0,
          1200
        );
        const nextRoads = recalcRoadStats(prev.roads, nextIncidents);
        const nextSurveys = importedSurvey
          ? [importedSurvey, ...prev.surveys]
          : prev.surveys;
        return {
          ...prev,
          roads: nextRoads,
          incidents: nextIncidents,
          sensorReadings: nextReadings,
          surveys: nextSurveys,
          uploads: [uploadEntry, ...prev.uploads],
          activityLog: [
            makeLog(
              payload.uploadedBy,
              payload.actorRole,
              'import',
              `Imported ${payload.filename}`,
              `${payload.incidents.length} road incidents${importedSurvey ? ' and 1 GPS survey route' : ''} synchronized to Digital Twin.`
            ),
            ...prev.activityLog,
          ].slice(0, 60),
        };
      });
    },
    []
  );

  const addIncident = useCallback(
    (incident: RoadIncident, actor: string, role: UserRole) => {
      void hardwareApiAdapter.postIncident(incident);
      setState((prev) => {
        const nextIncidents = [incident, ...prev.incidents];
        const nextRoads = recalcRoadStats(prev.roads, nextIncidents);
        const uploadLog: DataUpload = {
          id: `upl-man-${Date.now().toString(36)}`,
          filename: `manual_${incident.id}.json`,
          format: 'manual',
          uploadedAt: new Date().toISOString(),
          uploadedBy: actor,
          totalRecords: 1,
          validRecords: 1,
          warningRecords: 0,
          duplicateRecords: 0,
          importedIncidentsCount: 1,
          importedReadingsCount: 0,
          status: 'completed',
          notes: `Manual field entry: ${incident.title}`,
        };
        return {
          ...prev,
          roads: nextRoads,
          incidents: nextIncidents,
          uploads: [uploadLog, ...prev.uploads],
          activityLog: [
            makeLog(
              actor,
              role,
              'incident',
              `Logged incident: ${incident.title}`,
              `${incident.severity.toUpperCase()} anomaly anchored on ${incident.corridorName}.`
            ),
            ...prev.activityLog,
          ].slice(0, 60),
        };
      });
    },
    []
  );

  const updateIncident = useCallback(
    (
      id: string,
      patch: Partial<RoadIncident>,
      actor: string,
      role: UserRole
    ) => {
      setState((prev) => {
        const target = prev.incidents.find((i) => i.id === id);
        const nextIncidents = prev.incidents.map((inc) =>
          inc.id === id ? { ...inc, ...patch } : inc
        );
        const nextRoads = recalcRoadStats(prev.roads, nextIncidents);
        return {
          ...prev,
          roads: nextRoads,
          incidents: nextIncidents,
          activityLog: [
            makeLog(
              actor,
              role,
              'incident',
              `Updated incident ${target?.title ?? id}`,
              patch.reviewStatus
                ? `Review status set to ${patch.reviewStatus}.`
                : patch.maintenanceStatus
                  ? `Maintenance status updated to ${patch.maintenanceStatus}.`
                  : 'Updated incident metadata and dimensions.'
            ),
            ...prev.activityLog,
          ].slice(0, 60),
        };
      });
    },
    []
  );

  const deleteIncident = useCallback(
    (id: string, actor: string, role: UserRole) => {
      setState((prev) => {
        const target = prev.incidents.find((i) => i.id === id);
        const nextIncidents = prev.incidents.filter((inc) => inc.id !== id);
        const nextRoads = recalcRoadStats(prev.roads, nextIncidents);
        return {
          ...prev,
          roads: nextRoads,
          incidents: nextIncidents,
          activityLog: [
            makeLog(
              actor,
              role,
              'incident',
              `Deleted incident record`,
              `Removed ${target?.title ?? id} from active database.`
            ),
            ...prev.activityLog,
          ].slice(0, 60),
        };
      });
    },
    []
  );

  const mergeIncidents = useCallback(
    (sourceId: string, targetId: string, actor: string, role: UserRole) => {
      if (sourceId === targetId) return;
      setState((prev) => {
        const source = prev.incidents.find((i) => i.id === sourceId);
        const target = prev.incidents.find((i) => i.id === targetId);
        if (!source || !target) return prev;
        const nextIncidents = prev.incidents.map((inc) => {
          if (inc.id === sourceId) {
            return {
              ...inc,
              reviewStatus: 'merged' as const,
              mergedIntoId: targetId,
            };
          }
          if (inc.id === targetId) {
            return {
              ...inc,
              affectedAreaSqm: Number(
                (inc.affectedAreaSqm + source.affectedAreaSqm * 0.5).toFixed(1)
              ),
              summary: `${inc.summary} Merged with nearby detection (${source.id}).`,
            };
          }
          return inc;
        });
        const nextRoads = recalcRoadStats(prev.roads, nextIncidents);
        return {
          ...prev,
          roads: nextRoads,
          incidents: nextIncidents,
          activityLog: [
            makeLog(
              actor,
              role,
              'incident',
              `Merged duplicate detections`,
              `Merged ${source.title} into ${target.title}.`
            ),
            ...prev.activityLog,
          ].slice(0, 60),
        };
      });
    },
    []
  );

  const registerDevice: RoadPulseContextValue['registerDevice'] = useCallback(
    async (deviceInput, actor, role) => {
      const apiResp = await hardwareApiAdapter.registerDevice({
        name: deviceInput.name,
        uniqueIdentifier: deviceInput.uniqueIdentifier,
        model: deviceInput.model,
        firmwareVersion: deviceInput.firmwareVersion,
        assignedRouteId: deviceInput.assignedRouteId,
        samplingHz: deviceInput.samplingHz,
      });

      const nowIso = new Date().toISOString();
      const newDevice: Device = {
        ...deviceInput,
        id: `${apiResp.deviceId}-${Date.now().toString(36).slice(-3)}`,
        lastSyncAt: nowIso,
        activityHistory: [
          {
            id: `act-${Date.now().toString(36)}`,
            timestamp: nowIso,
            event: 'Device registered',
            detail: `Provisioned via ${apiResp.endpoint}.`,
          },
        ],
        transmissionHistory: [],
        cameraCaptures: [],
      };

      setState((prev) => ({
        ...prev,
        devices: [newDevice, ...prev.devices],
        activityLog: [
          makeLog(
            actor,
            role,
            'device',
            `Registered device ${newDevice.name}`,
            `${newDevice.uniqueIdentifier} assigned to ${newDevice.assignedRouteName}.`
          ),
          ...prev.activityLog,
        ].slice(0, 60),
      }));

      return {
        ...newDevice,
        provisionedApiKey: apiResp.apiKey,
        provisionedKeyPrefix: apiResp.keyPrefix,
      };
    },
    []
  );

  const ingestTelemetryBatch: RoadPulseContextValue['ingestTelemetryBatch'] = useCallback(
    async (readings, actor, role) => {
      if (readings.length === 0) {
        return { accepted: 0, rejected: 0, peakG: 0, endpointUsed: 'none' };
      }
      const res = await hardwareApiAdapter.postTelemetryBatch(readings);
      const last = readings[readings.length - 1];
      const nowIso = new Date().toISOString();

      setState((prev) => ({
        ...prev,
        sensorReadings: [...readings, ...prev.sensorReadings].slice(0, 600),
        devices: prev.devices.map((d) =>
          d.id === last.deviceId
            ? {
                ...d,
                status: 'online',
                latitude: last.latitude,
                longitude: last.longitude,
                vehicleSpeedKmh: last.speed,
                lastSyncAt: nowIso,
                activityHistory: [
                  {
                    id: `act-phone-${Date.now().toString(36)}`,
                    timestamp: nowIso,
                    event: 'Smartphone sensor batch ingested',
                    detail: `${res.accepted} readings via ${res.endpointUsed} (peak ${res.peakVerticalG} G).`,
                  },
                  ...d.activityHistory,
                ].slice(0, 20),
              }
            : d
        ),
        activityLog: [
          makeLog(
            actor,
            role,
            'device',
            'Ingested live sensor telemetry batch',
            `${res.accepted} GPS + 6-axis IMU samples accepted (${res.peakVerticalG} G peak) via ${res.endpointUsed}.`
          ),
          ...prev.activityLog,
        ].slice(0, 60),
      }));

      return {
        accepted: res.accepted,
        rejected: res.rejected,
        peakG: res.peakVerticalG,
        endpointUsed: res.endpointUsed,
      };
    },
    []
  );

  const simulateDeviceTelemetry: RoadPulseContextValue['simulateDeviceTelemetry'] =
    useCallback(
      async (deviceId, options, actor, role) => {
        const device = state.devices.find((d) => d.id === deviceId);
        if (!device) {
          return { readingsAdded: 0, createdIncident: null, peakG: 0 };
        }
        const road =
          state.roads.find((r) => r.id === device.assignedRouteId) ??
          state.roads[0];
        const surveyId =
          state.surveys.find((s) => s.deviceId === device.id)?.id ??
          `srv-sim-${Date.now().toString(36)}`;

        const count = options.sampleCount ?? 10;
        const now = Date.now();
        const batch: SensorReading[] = [];

        for (let i = 0; i < count; i++) {
          const frac = (i + Math.random() * 0.4) / count;
          const idx = Math.min(
            road.coordinates.length - 1,
            Math.floor(frac * (road.coordinates.length - 1))
          );
          const a = road.coordinates[idx];
          const b = road.coordinates[Math.min(road.coordinates.length - 1, idx + 1)];
          const t = Math.random();
          const lng = a[0] + (b[0] - a[0]) * t;
          const lat = a[1] + (b[1] - a[1]) * t;
          const isPeak = options.injectAnomaly && i === Math.floor(count / 2);

          batch.push({
            id: `rd-sim-${now.toString(36)}-${i}`,
            deviceId: device.id,
            surveyId,
            timestamp: new Date(now - (count - i) * 1000).toISOString(),
            latitude: Number(lat.toFixed(6)),
            longitude: Number(lng.toFixed(6)),
            speed: Number((24 + Math.random() * 14).toFixed(1)),
            accelerationX: Number(((Math.random() - 0.5) * (isPeak ? 3.2 : 0.9)).toFixed(2)),
            accelerationY: Number(((Math.random() - 0.5) * (isPeak ? 2.6 : 0.8)).toFixed(2)),
            accelerationZ: Number(
              (9.81 + (isPeak ? 9.4 + Math.random() * 2.5 : (Math.random() - 0.5) * 1.8)).toFixed(2)
            ),
            gyroscopeX: Number(((Math.random() - 0.5) * (isPeak ? 18 : 3.5)).toFixed(2)),
            gyroscopeY: Number(((Math.random() - 0.5) * (isPeak ? 14 : 3.0)).toFixed(2)),
            gyroscopeZ: Number(((Math.random() - 0.5) * 2.5).toFixed(2)),
            imageUrl: isPeak ? PHOTO_POTHOLE : undefined,
          });
        }

        const ingestion = await hardwareApiAdapter.postTelemetryBatch(batch);
        const lastReading = batch[batch.length - 1];
        const peakReading =
          batch.reduce(
            (best, r) =>
              Math.abs(r.accelerationZ - 9.81) > Math.abs(best.accelerationZ - 9.81)
                ? r
                : best,
            batch[0]
          ) ?? lastReading;

        let createdIncident: RoadIncident | null = null;
        if (options.injectAnomaly && ingestion.detectedAnomaly) {
          createdIncident = {
            id: `inc-sim-${now.toString(36)}`,
            title: `Simulated IMU Shock Anomaly (${road.name.split(' ')[0]})`,
            defectType:
              ingestion.peakVerticalG > 1.0
                ? 'Structural Pothole Cluster'
                : 'Wheel Path Rutting',
            category:
              ingestion.peakVerticalG > 1.0 ? 'pothole' : 'uneven-surface',
            corridorId: road.id,
            corridorName: road.name,
            locality: road.zone,
            severity: ingestion.peakVerticalG > 1.05 ? 'critical' : 'severe',
            coordinates: [peakReading.longitude, peakReading.latitude],
            iriScore: Number((4.8 + ingestion.peakVerticalG * 1.6).toFixed(1)),
            depthMm: Math.round(52 + ingestion.peakVerticalG * 28),
            affectedAreaSqm: Number((8.5 + ingestion.peakVerticalG * 4.2).toFixed(1)),
            confidencePct: 93.8,
            detectedAt: 'Simulator · Just now',
            timestampIso: peakReading.timestamp,
            recommendedAction:
              'Field verify simulated edge unit impulse and schedule patching',
            summary: `Device simulator (${device.uniqueIdentifier}) detected a ${ingestion.peakVerticalG} G vertical shock via ${ingestion.endpointUsed}.`,
            surveyId,
            deviceId: device.id,
            imageUrl:
              ingestion.peakVerticalG > 1.0 ? PHOTO_POTHOLE : PHOTO_CRACK,
            accelerometerPeakG: ingestion.peakVerticalG,
            accelerometerX: peakReading.accelerationX,
            accelerometerY: peakReading.accelerationY,
            accelerometerZ: peakReading.accelerationZ,
            estimatedDimensions: '2.4m × 1.8m × 74mm',
            reviewStatus: 'unreviewed',
            maintenanceStatus: 'open',
            source: 'simulator',
          };
        }

        const nowIso = new Date().toISOString();
        setState((prev) => {
          const nextIncidents = createdIncident
            ? [createdIncident, ...prev.incidents]
            : prev.incidents;
          const nextRoads = recalcRoadStats(prev.roads, nextIncidents);
          const nextDevices = prev.devices.map((d) => {
            if (d.id !== device.id) return d;
            return {
              ...d,
              status: 'online' as const,
              lastSyncAt: nowIso,
              latitude: lastReading.latitude,
              longitude: lastReading.longitude,
              vehicleSpeedKmh: Math.round(lastReading.speed),
              batteryPct: Math.max(12, d.batteryPct - 1),
              activityHistory: [
                {
                  id: `act-sim-${now.toString(36)}`,
                  timestamp: nowIso,
                  event: createdIncident
                    ? 'Simulated anomaly detected'
                    : 'Simulated telemetry batch',
                  detail: `${batch.length} readings processed via mock adapter (peak ${ingestion.peakVerticalG} G).`,
                },
                ...d.activityHistory,
              ].slice(0, 20),
              transmissionHistory: [
                {
                  id: `tx-sim-${now.toString(36)}`,
                  timestamp: nowIso,
                  packets: batch.length,
                  sizeKb: Math.round(batch.length * 4.4),
                  latencyMs: Math.round(115 + Math.random() * 65),
                  status: 'acknowledged' as const,
                },
                ...d.transmissionHistory,
              ].slice(0, 20),
              cameraCaptures: createdIncident
                ? [
                    {
                      id: `cap-sim-${now.toString(36)}`,
                      timestamp: nowIso,
                      imageUrl: createdIncident.imageUrl ?? PHOTO_POTHOLE,
                      latitude: peakReading.latitude,
                      longitude: peakReading.longitude,
                      caption: `Simulated edge capture along ${road.name}`,
                      flaggedCategory: createdIncident.category,
                    },
                    ...d.cameraCaptures,
                  ].slice(0, 12)
                : d.cameraCaptures,
            };
          });

          const simUpload: DataUpload = {
            id: `upl-sim-${now.toString(36)}`,
            filename: `${device.uniqueIdentifier.toLowerCase()}_sim_batch.json`,
            format: 'simulator',
            uploadedAt: nowIso,
            uploadedBy: actor,
            totalRecords: batch.length,
            validRecords: ingestion.accepted,
            warningRecords: 0,
            duplicateRecords: 0,
            importedIncidentsCount: createdIncident ? 1 : 0,
            importedReadingsCount: batch.length,
            status: 'completed',
            notes: `Device simulator run on ${road.name} (peak ${ingestion.peakVerticalG} G).`,
          };

          return {
            ...prev,
            roads: nextRoads,
            incidents: nextIncidents,
            devices: nextDevices,
            sensorReadings: [...batch, ...prev.sensorReadings].slice(0, 1200),
            uploads: [simUpload, ...prev.uploads],
            activityLog: [
              makeLog(
                actor,
                role,
                'device',
                `Simulated telemetry from ${device.name}`,
                createdIncident
                  ? `${batch.length} readings ingested; new anomaly plotted on Digital Twin.`
                  : `${batch.length} nominal GPS + IMU readings logged.`
              ),
              ...prev.activityLog,
            ].slice(0, 60),
          };
        });

        return {
          readingsAdded: batch.length,
          createdIncident,
          peakG: ingestion.peakVerticalG,
        };
      },
      [state.devices, state.roads, state.surveys]
    );

  const createSurvey: RoadPulseContextValue['createSurvey'] = useCallback(
    (surveyInput, actor, role) => {
      const created: Survey = {
        ...surveyInput,
        id: `srv-rrn-${Date.now().toString(36).slice(-5)}`,
        readingsCount: surveyInput.status === 'completed' ? 180 : 0,
        avgIri:
          surveyInput.status === 'completed'
            ? Number((2.6 + Math.random() * 2.8).toFixed(2))
            : 0,
        detectedDefectIds: [],
      };
      void hardwareApiAdapter.postSurvey(created);

      setState((prev) => ({
        ...prev,
        surveys: [created, ...prev.surveys],
        activityLog: [
          makeLog(
            actor,
            role,
            'survey',
            `Created survey: ${created.title}`,
            `Assigned ${created.deviceName} (${created.operatorName}) on ${created.roadSegmentName}.`
          ),
          ...prev.activityLog,
        ].slice(0, 60),
      }));

      return created;
    },
    []
  );

  const updateSurveyStatus = useCallback(
    (
      surveyId: string,
      status: SurveyStatus,
      actor: string,
      role: UserRole
    ) => {
      setState((prev) => {
        const target = prev.surveys.find((s) => s.id === surveyId);
        const nextSurveys = prev.surveys.map((s) => {
          if (s.id !== surveyId) return s;
          return {
            ...s,
            status,
            readingsCount:
              status === 'completed' && s.readingsCount === 0
                ? 240
                : s.readingsCount,
            avgIri:
              status === 'completed' && s.avgIri === 0
                ? Number((3.1 + Math.random() * 1.9).toFixed(2))
                : s.avgIri,
          };
        });
        return {
          ...prev,
          surveys: nextSurveys,
          activityLog: [
            makeLog(
              actor,
              role,
              'survey',
              `Survey marked ${status}`,
              `${target?.title ?? surveyId} transitioned to ${status}.`
            ),
            ...prev.activityLog,
          ].slice(0, 60),
        };
      });
    },
    []
  );

  const updateRoadSegment = useCallback(
    (
      roadId: string,
      patch: Partial<RoadSegment>,
      actor: string,
      role: UserRole
    ) => {
      setState((prev) => ({
        ...prev,
        roads: prev.roads.map((r) => (r.id === roadId ? { ...r, ...patch } : r)),
        activityLog: [
          makeLog(
            actor,
            role,
            'system',
            `Updated road segment ${roadId}`,
            'Modified surface metadata in Road Inventory.'
          ),
          ...prev.activityLog,
        ].slice(0, 60),
      }));
    },
    []
  );

  const createMaintenanceRecord: RoadPulseContextValue['createMaintenanceRecord'] =
    useCallback((recordInput, actor, role) => {
      const created: MaintenanceRecord = {
        ...recordInput,
        id: `mnt-2026-${Date.now().toString(36).slice(-4).toUpperCase()}`,
      };
      setState((prev) => {
        const nextIncidents = prev.incidents.map((inc) =>
          inc.id === created.incidentId
            ? {
                ...inc,
                maintenanceStatus:
                  created.status === 'requested'
                    ? ('scheduled' as const)
                    : created.status,
              }
            : inc
        );
        const nextRoads = recalcRoadStats(prev.roads, nextIncidents);
        return {
          ...prev,
          roads: nextRoads,
          incidents: nextIncidents,
          maintenanceRecords: [created, ...prev.maintenanceRecords],
          activityLog: [
            makeLog(
              actor,
              role,
              'maintenance',
              `Created work order ${created.id}`,
              `${created.priority.toUpperCase()} repair assigned to ${created.assignedPersonnel} for ${created.incidentTitle}.`
            ),
            ...prev.activityLog,
          ].slice(0, 60),
        };
      });
      return created;
    }, []);

  const updateMaintenanceRecord = useCallback(
    (
      id: string,
      patch: Partial<MaintenanceRecord>,
      actor: string,
      role: UserRole
    ) => {
      setState((prev) => {
        const target = prev.maintenanceRecords.find((m) => m.id === id);
        if (!target) return prev;
        const updatedRecord: MaintenanceRecord = { ...target, ...patch };
        const nextMaintenance = prev.maintenanceRecords.map((m) =>
          m.id === id ? updatedRecord : m
        );

        // Sync linked incident maintenance status & road health when work progresses or verifies
        const mappedStatus: RoadIncident['maintenanceStatus'] =
          updatedRecord.status === 'requested'
            ? 'open'
            : updatedRecord.status;

        const nextIncidents = prev.incidents.map((inc) =>
          inc.id === updatedRecord.incidentId
            ? { ...inc, maintenanceStatus: mappedStatus }
            : inc
        );

        const nextRoads = recalcRoadStats(prev.roads, nextIncidents).map((r) =>
          r.id === updatedRecord.roadSegmentId &&
          (updatedRecord.status === 'completed' ||
            updatedRecord.status === 'verified')
            ? {
                ...r,
                lastMaintenanceDate:
                  updatedRecord.completedDate ??
                  new Date().toISOString().slice(0, 10),
              }
            : r
        );

        return {
          ...prev,
          roads: nextRoads,
          incidents: nextIncidents,
          maintenanceRecords: nextMaintenance,
          activityLog: [
            makeLog(
              actor,
              role,
              'maintenance',
              `Work order ${id} updated to ${updatedRecord.status}`,
              `Synchronized status on ${updatedRecord.incidentTitle} (${updatedRecord.roadSegmentName}).`
            ),
            ...prev.activityLog,
          ].slice(0, 60),
        };
      });
    },
    []
  );

  const resetDemoData = useCallback(async () => {
    await clearPlatformStateInDb();
    const fresh = createInitialPlatformState();
    setState(fresh);
    await savePlatformStateToDb(fresh);
    setPersistedToDb(true);
  }, []);

  const value = useMemo<RoadPulseContextValue>(
    () => ({
      state,
      hydrated,
      persistedToDb,
      activeZone,
      healthSummary,
      predictions,
      createMonitoringZone,
      setActiveZone,
      deleteMonitoringZone,
      saveLocation,
      removeSavedLocation,
      addRecentSearch,
      importDataset,
      addIncident,
      updateIncident,
      deleteIncident,
      mergeIncidents,
      registerDevice,
      simulateDeviceTelemetry,
      ingestTelemetryBatch,
      createSurvey,
      updateSurveyStatus,
      updateRoadSegment,
      createMaintenanceRecord,
      updateMaintenanceRecord,
      resetDemoData,
    }),
    [
      state,
      hydrated,
      persistedToDb,
      activeZone,
      healthSummary,
      predictions,
      createMonitoringZone,
      setActiveZone,
      deleteMonitoringZone,
      saveLocation,
      removeSavedLocation,
      addRecentSearch,
      importDataset,
      addIncident,
      updateIncident,
      deleteIncident,
      mergeIncidents,
      registerDevice,
      simulateDeviceTelemetry,
      ingestTelemetryBatch,
      createSurvey,
      updateSurveyStatus,
      updateRoadSegment,
      createMaintenanceRecord,
      updateMaintenanceRecord,
      resetDemoData,
    ]
  );

  return (
    <RoadPulseContext.Provider value={value}>
      {children}
    </RoadPulseContext.Provider>
  );
}

export function useRoadPulse(): RoadPulseContextValue {
  const ctx = useContext(RoadPulseContext);
  if (!ctx) {
    throw new Error('useRoadPulse must be used within RoadPulseProvider');
  }
  return ctx;
}
