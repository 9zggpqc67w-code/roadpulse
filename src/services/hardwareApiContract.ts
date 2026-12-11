import { z } from 'zod';
import type {
  Device,
  RoadIncident,
  RoadSegment,
  SensorReading,
  Survey,
} from '../types/roadpulse';
import { apiFetch, isBackendConfigured } from './apiClient';

/**
 * RoadPulse Hardware-Independent Ingestion Contract
 * -------------------------------------------------
 * Supports vehicle-mounted Raspberry Pi / Jetson / ESP32 nodes AND smartphone browser testing
 * with synchronized GPS tracks, optical frames, and 6-axis IMU motion data.
 */

export const SensorReadingSchema = z.object({
  id: z.string().min(1),
  deviceId: z.string().min(1),
  surveyId: z.string().min(1),
  timestamp: z.string().min(8),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  speed: z.number().min(0).max(180),
  accelerationX: z.number().min(-60).max(60),
  accelerationY: z.number().min(-60).max(60),
  accelerationZ: z.number().min(-60).max(60),
  gyroscopeX: z.number().min(-500).max(500),
  gyroscopeY: z.number().min(-500).max(500),
  gyroscopeZ: z.number().min(-500).max(500),
  imageUrl: z.string().optional(),
});

export const DeviceRegistrationSchema = z.object({
  name: z.string().min(2).max(80),
  uniqueIdentifier: z.string().min(3).max(48),
  model: z.string().min(2).max(64),
  firmwareVersion: z.string().min(2).max(24),
  assignedRouteId: z.string().min(1),
  samplingHz: z.number().min(1).max(200),
});

export const PROPOSED_API_CONTRACTS = [
  {
    method: 'POST',
    endpoint: '/api/devices/register',
    purpose: 'Register a physical RoadPulse edge unit or smartphone test device and issue a one-time hashed X-Device-API-Key.',
    payloadShape: '{ name, uniqueIdentifier, model, firmwareVersion, sensors }',
  },
  {
    method: 'POST',
    endpoint: '/api/devices/heartbeat',
    purpose: 'Update device online status, battery, firmware, and last WGS84 GPS fix via X-Device-API-Key.',
    payloadShape: '{ deviceId, batteryPct, latitude, longitude, firmwareVersion }',
  },
  {
    method: 'POST',
    endpoint: '/api/telemetry',
    purpose: 'Ingest a single synchronized GPS + 6-axis IMU + camera frame sample with reading_id deduplication.',
    payloadShape: 'SensorReading',
  },
  {
    method: 'POST',
    endpoint: '/api/telemetry/batch',
    purpose: 'Ingest a buffered high-frequency telemetry batch after cellular reconnect or smartphone field test.',
    payloadShape: '{ deviceId, surveyId, readings: SensorReading[] }',
  },
  {
    method: 'POST',
    endpoint: '/api/surveys',
    purpose: 'Create or close a road inspection survey session tied to a corridor.',
    payloadShape: '{ title, roadSegmentId, deviceId, operatorName, status }',
  },
  {
    method: 'POST',
    endpoint: '/api/incidents',
    purpose: 'Submit a detected or field-verified road surface anomaly into PostGIS.',
    payloadShape: 'RoadIncident',
  },
  {
    method: 'GET',
    endpoint: '/api/road-segments',
    purpose: 'Fetch monitored corridor geometries, surface metadata, and health scores.',
    payloadShape: 'RoadSegment[]',
  },
  {
    method: 'GET',
    endpoint: '/api/analytics',
    purpose: 'Retrieve aggregated network health, vibration, AI detection, and maintenance KPIs.',
    payloadShape: '{ roads, incidents, devices, aiVision }',
  },
] as const;

export interface DeviceRegisterResponse {
  ok: boolean;
  deviceId: string;
  endpoint: string;
  apiKey?: string;
  keyPrefix?: string;
}

export interface TelemetryIngestionResult {
  accepted: number;
  rejected: number;
  duplicates?: number;
  errors: string[];
  detectedAnomaly: boolean;
  peakVerticalG: number;
  endpointUsed: string;
  acknowledgedAt: string;
}

export interface RoadPulseApiAdapter {
  readonly mode: 'mock-local' | 'remote-http';
  registerDevice(input: z.infer<typeof DeviceRegistrationSchema>): Promise<DeviceRegisterResponse>;
  rotateDeviceKey?(deviceId: string): Promise<{ deviceId: string; apiKey: string; keyPrefix: string }>;
  postTelemetry(reading: SensorReading, deviceApiKey?: string): Promise<TelemetryIngestionResult>;
  postTelemetryBatch(readings: SensorReading[], deviceApiKey?: string): Promise<TelemetryIngestionResult>;
  postSurvey(survey: Survey): Promise<{ ok: boolean; surveyId: string; endpoint: string }>;
  postIncident(incident: RoadIncident): Promise<{ ok: boolean; incidentId: string; endpoint: string }>;
  getRoadSegments(currentRoads: RoadSegment[]): Promise<RoadSegment[]>;
  getAnalyticsSnapshot(roads: RoadSegment[], incidents: RoadIncident[], devices: Device[]): Promise<{
    monitoredSegments: number;
    openIncidents: number;
    onlineDevices: number;
  }>;
}

/**
 * Hardware-agnostic local mock adapter for Demo Mode & offline previews.
 */
export class MockHardwareApiAdapter implements RoadPulseApiAdapter {
  readonly mode = 'mock-local' as const;

  async registerDevice(input: z.infer<typeof DeviceRegistrationSchema>): Promise<DeviceRegisterResponse> {
    const parsed = DeviceRegistrationSchema.parse(input);
    return {
      ok: true,
      deviceId: `dev-${parsed.uniqueIdentifier.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      endpoint: 'POST /api/devices/register (mock adapter)',
    };
  }

  async postTelemetry(reading: SensorReading): Promise<TelemetryIngestionResult> {
    return this.postTelemetryBatch([reading]);
  }

  async postTelemetryBatch(readings: SensorReading[]): Promise<TelemetryIngestionResult> {
    let accepted = 0;
    let rejected = 0;
    const errors: string[] = [];
    let peakVerticalG = 0;

    for (const r of readings) {
      const result = SensorReadingSchema.safeParse(r);
      if (result.success) {
        accepted++;
        const verticalDeviationG = Math.abs(r.accelerationZ - 9.81) / 9.81;
        if (verticalDeviationG > peakVerticalG) {
          peakVerticalG = verticalDeviationG;
        }
      } else {
        rejected++;
        errors.push(`Reading ${r.id}: ${result.error.issues[0]?.message ?? 'Invalid telemetry payload'}`);
      }
    }

    return {
      accepted,
      rejected,
      duplicates: 0,
      errors,
      detectedAnomaly: peakVerticalG >= 0.72,
      peakVerticalG: Number(peakVerticalG.toFixed(2)),
      endpointUsed:
        readings.length > 1
          ? 'POST /api/telemetry/batch (mock adapter)'
          : 'POST /api/telemetry (mock adapter)',
      acknowledgedAt: new Date().toISOString(),
    };
  }

  async postSurvey(survey: Survey) {
    return {
      ok: true,
      surveyId: survey.id,
      endpoint: 'POST /api/surveys (mock adapter)',
    };
  }

  async postIncident(incident: RoadIncident) {
    return {
      ok: true,
      incidentId: incident.id,
      endpoint: 'POST /api/incidents (mock adapter)',
    };
  }

  async getRoadSegments(currentRoads: RoadSegment[]) {
    return currentRoads;
  }

  async getAnalyticsSnapshot(
    roads: RoadSegment[],
    incidents: RoadIncident[],
    devices: Device[]
  ) {
    return {
      monitoredSegments: roads.filter((r) => r.condition !== 'unmonitored').length,
      openIncidents: incidents.filter((i) => i.maintenanceStatus !== 'verified' && i.reviewStatus !== 'rejected').length,
      onlineDevices: devices.filter((d) => d.status === 'online' || d.status === 'syncing').length,
    };
  }
}

/**
 * Production HTTP adapter communicating directly with the Python FastAPI + PostGIS backend.
 */
export class RemoteHardwareApiAdapter implements RoadPulseApiAdapter {
  readonly mode = 'remote-http' as const;
  private customBaseUrl?: string;

  constructor(baseUrl?: string) {
    this.customBaseUrl = baseUrl;
  }

  async registerDevice(input: z.infer<typeof DeviceRegistrationSchema>): Promise<DeviceRegisterResponse> {
    const parsed = DeviceRegistrationSchema.parse(input);
    const res = await apiFetch<{
      deviceId: string;
      apiKey?: string;
      keyPrefix?: string;
    }>('/api/devices/register', {
      baseUrl: this.customBaseUrl,
      method: 'POST',
      body: JSON.stringify(parsed),
    });
    return {
      ok: true,
      deviceId: res.deviceId,
      apiKey: res.apiKey,
      keyPrefix: res.keyPrefix,
      endpoint: 'POST /api/devices/register (FastAPI)',
    };
  }

  async rotateDeviceKey(deviceId: string) {
    return apiFetch<{ deviceId: string; apiKey: string; keyPrefix: string }>(
      `/api/devices/${encodeURIComponent(deviceId)}/rotate-key`,
      { baseUrl: this.customBaseUrl, method: 'POST' }
    );
  }

  async postTelemetry(reading: SensorReading, deviceApiKey?: string): Promise<TelemetryIngestionResult> {
    return this.postTelemetryBatch([reading], deviceApiKey);
  }

  async postTelemetryBatch(readings: SensorReading[], deviceApiKey?: string): Promise<TelemetryIngestionResult> {
    const valid: SensorReading[] = [];
    const errors: string[] = [];
    let peakVerticalG = 0;

    for (const r of readings) {
      const parsed = SensorReadingSchema.safeParse(r);
      if (parsed.success) {
        valid.push(parsed.data);
        const g = Math.abs(parsed.data.accelerationZ - 9.81) / 9.81;
        if (g > peakVerticalG) peakVerticalG = g;
      } else {
        errors.push(`Reading ${r.id}: ${parsed.error.issues[0]?.message ?? 'Invalid telemetry payload'}`);
      }
    }

    if (valid.length === 0) {
      return {
        accepted: 0,
        rejected: readings.length,
        duplicates: 0,
        errors,
        detectedAnomaly: false,
        peakVerticalG: 0,
        endpointUsed: 'POST /api/telemetry/batch (FastAPI — rejected locally)',
        acknowledgedAt: new Date().toISOString(),
      };
    }

    const res = await apiFetch<{ accepted: number; duplicates: number; total: number }>(
      '/api/telemetry/batch',
      {
        baseUrl: this.customBaseUrl,
        method: 'POST',
        deviceApiKey,
        body: JSON.stringify({
          deviceId: valid[0].deviceId,
          surveyId: valid[0].surveyId,
          readings: valid,
        }),
      }
    );

    return {
      accepted: res.accepted,
      rejected: readings.length - valid.length,
      duplicates: res.duplicates,
      errors,
      detectedAnomaly: peakVerticalG >= 0.72,
      peakVerticalG: Number(peakVerticalG.toFixed(2)),
      endpointUsed: 'POST /api/telemetry/batch (FastAPI)',
      acknowledgedAt: new Date().toISOString(),
    };
  }

  async postSurvey(survey: Survey) {
    const res = await apiFetch<{ id: string }>('/api/surveys', {
      baseUrl: this.customBaseUrl,
      method: 'POST',
      body: JSON.stringify({
        title: survey.title,
        area: survey.area,
        roadSegmentId: survey.roadSegmentId || null,
        deviceId: survey.deviceId || null,
        operatorName: survey.operatorName,
        startLocation: survey.startLocation,
        endLocation: survey.endLocation,
        status: survey.status,
        notes: survey.notes,
      }),
    });
    return { ok: true, surveyId: res.id, endpoint: 'POST /api/surveys (FastAPI)' };
  }

  async postIncident(incident: RoadIncident) {
    const res = await apiFetch<{ id: string }>('/api/incidents', {
      baseUrl: this.customBaseUrl,
      method: 'POST',
      body: JSON.stringify({
        id: incident.id,
        title: incident.title,
        defectType: incident.defectType,
        category: incident.category,
        corridorId: incident.corridorId || null,
        corridorName: incident.corridorName,
        locality: incident.locality,
        severity: incident.severity,
        coordinates: incident.coordinates,
        iriScore: incident.iriScore,
        depthMm: incident.depthMm,
        affectedAreaSqm: incident.affectedAreaSqm,
        imageUrl: incident.imageUrl,
        annotatedImageUrl: incident.annotatedImageUrl,
        source: incident.source,
        recommendedAction: incident.recommendedAction,
        summary: incident.summary,
      }),
    });
    return { ok: true, incidentId: res.id, endpoint: 'POST /api/incidents (FastAPI)' };
  }

  async getRoadSegments(_currentRoads: RoadSegment[]): Promise<RoadSegment[]> {
    const res = await apiFetch<{ roadSegments: RoadSegment[] }>('/api/road-segments', {
      baseUrl: this.customBaseUrl,
      method: 'GET',
    });
    return res.roadSegments ?? [];
  }

  async getAnalyticsSnapshot() {
    const res = await apiFetch<{
      roads: { monitoredSegments: number };
      incidents: { total: number; repairedVerified: number };
      devices: { online: number };
    }>('/api/analytics', {
      baseUrl: this.customBaseUrl,
      method: 'GET',
    });
    return {
      monitoredSegments: res.roads.monitoredSegments,
      openIncidents: Math.max(0, res.incidents.total - res.incidents.repairedVerified),
      onlineDevices: res.devices.online,
    };
  }
}

export function getActiveHardwareApiAdapter(): RoadPulseApiAdapter {
  return isBackendConfigured() ? new RemoteHardwareApiAdapter() : new MockHardwareApiAdapter();
}

export const hardwareApiAdapter: RoadPulseApiAdapter = getActiveHardwareApiAdapter();
