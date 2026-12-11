/**
 * Shared HTTP & WebSocket client for RoadPulse FastAPI backend.
 * Keeps production Bearer JWT tokens strictly in memory (never localStorage/sessionStorage).
 */

import type { SensorReading } from '../types/roadpulse';

let inMemoryAccessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token && token.trim() ? token.trim() : null;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function clearAccessToken(): void {
  inMemoryAccessToken = null;
}

function readEnv(key: string): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    if (metaEnv && typeof metaEnv[key] === 'string') {
      return metaEnv[key]!.trim();
    }
  } catch {
    // Node.js unit-test environment without Vite import.meta.env
  }
  if (typeof process !== 'undefined' && process.env && typeof process.env[key] === 'string') {
    return process.env[key]!.trim();
  }
  return '';
}

export function getApiBaseUrl(): string {
  return readEnv('VITE_API_BASE_URL').replace(/\/+$/, '');
}

export function getInferenceBaseUrl(): string {
  return (readEnv('VITE_INFERENCE_API_URL') || getApiBaseUrl()).replace(/\/+$/, '');
}

export function isBackendConfigured(): boolean {
  const mode = readEnv('VITE_APP_MODE').toLowerCase();
  if (mode === 'demo') return false;
  return Boolean(getApiBaseUrl());
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: unknown;

  constructor(message: string, status: number, code = 'API_ERROR', detail?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export interface ApiFetchOptions extends RequestInit {
  baseUrl?: string;
  retries?: number;
  deviceApiKey?: string;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function apiFetch<T = unknown>(
  path: string,
  options: ApiFetchOptions = {}
): Promise<T> {
  const baseUrl = (options.baseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  if (!baseUrl) {
    throw new ApiError(
      'Backend API URL is not configured (VITE_API_BASE_URL).',
      0,
      'BACKEND_NOT_CONFIGURED'
    );
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${baseUrl}${normalizedPath}`;
  const maxRetries = options.retries ?? 1;

  const headers = new Headers(options.headers ?? {});
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (!(options.body instanceof FormData) && options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.deviceApiKey) {
    headers.set('X-Device-API-Key', options.deviceApiKey);
  } else {
    const token = getAccessToken();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url, { ...options, headers });
      const contentType = response.headers.get('content-type') ?? '';
      const isJson = contentType.includes('application/json');
      const body = isJson ? await response.json() : await response.text();

      if (!response.ok) {
        const detail = typeof body === 'object' && body !== null && 'detail' in body ? (body as { detail: unknown }).detail : body;
        const code =
          typeof detail === 'object' && detail !== null && 'code' in detail
            ? String((detail as { code: unknown }).code)
            : `HTTP_${response.status}`;
        const message =
          typeof detail === 'object' && detail !== null && 'message' in detail
            ? String((detail as { message: unknown }).message)
            : typeof detail === 'string' && detail.trim()
              ? detail
              : `Backend request failed with HTTP ${response.status}`;

        // Retry transient gateway errors once
        if ((response.status === 502 || response.status === 503 || response.status === 504) && code !== 'MODEL_NOT_CONFIGURED' && attempt < maxRetries) {
          await sleep(300 * (attempt + 1));
          continue;
        }
        throw new ApiError(message, response.status, code, detail);
      }

      return body as T;
    } catch (err) {
      lastError = err;
      if (err instanceof ApiError) {
        throw err;
      }
      if (attempt < maxRetries) {
        await sleep(300 * (attempt + 1));
        continue;
      }
    }
  }

  throw lastError instanceof Error
    ? new ApiError(lastError.message, 0, 'NETWORK_ERROR')
    : new ApiError('Network request failed.', 0, 'NETWORK_ERROR');
}

export interface BackendHealthSnapshot {
  configured: boolean;
  reachable: boolean;
  baseUrl: string;
  databaseConnected: boolean;
  postgisVersion: string | null;
  yoloReady: boolean;
  yoloStatus: string;
  checkedAt: string;
}

export async function checkBackendHealth(customBaseUrl?: string): Promise<BackendHealthSnapshot> {
  const baseUrl = (customBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const now = new Date().toISOString();
  if (!baseUrl) {
    return {
      configured: false,
      reachable: false,
      baseUrl: '',
      databaseConnected: false,
      postgisVersion: null,
      yoloReady: false,
      yoloStatus: 'DEMO_MODE',
      checkedAt: now,
    };
  }
  try {
    const data = await apiFetch<{
      database?: { connected?: boolean; postgis?: string };
      ai?: { ready?: boolean; status?: string };
    }>('/health', { baseUrl, method: 'GET', retries: 0 });
    return {
      configured: true,
      reachable: true,
      baseUrl,
      databaseConnected: Boolean(data.database?.connected),
      postgisVersion: data.database?.postgis ?? null,
      yoloReady: Boolean(data.ai?.ready),
      yoloStatus: data.ai?.status ?? 'MODEL_NOT_CONFIGURED',
      checkedAt: now,
    };
  } catch {
    return {
      configured: true,
      reachable: false,
      baseUrl,
      databaseConnected: false,
      postgisVersion: null,
      yoloReady: false,
      yoloStatus: 'UNREACHABLE',
      checkedAt: now,
    };
  }
}

export interface LiveEventMessage {
  type: string;
  timestamp?: string;
  payload?: Record<string, unknown>;
}

export function connectLiveEvents(
  onEvent: (event: LiveEventMessage) => void
): () => void {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl || typeof WebSocket === 'undefined') {
    return () => undefined;
  }
  const wsUrl = baseUrl.replace(/^http/i, 'ws') + '/ws/live';
  let socket: WebSocket | null = null;
  let closed = false;

  try {
    socket = new WebSocket(wsUrl);
    socket.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(String(evt.data)) as LiveEventMessage;
        onEvent(parsed);
      } catch {
        // Ignore malformed messages
      }
    };
  } catch {
    // Graceful degradation when WebSocket is blocked
  }

  return () => {
    closed = true;
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      socket.close();
    }
    void closed;
  };
}

/**
 * Pure helper converting browser Geolocation + DeviceMotion samples into a validated SensorReading
 * for smartphone field testing through POST /api/telemetry/batch.
 */
export function buildSmartphoneTelemetryReading(input: {
  deviceId: string;
  surveyId: string;
  latitude: number;
  longitude: number;
  speedMs?: number | null;
  accelX?: number | null;
  accelY?: number | null;
  accelZ?: number | null;
  gyroAlpha?: number | null;
  gyroBeta?: number | null;
  gyroGamma?: number | null;
  timestampMs?: number;
}): SensorReading {
  const ts = input.timestampMs ?? Date.now();
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
  const speedKmh = input.speedMs != null && input.speedMs >= 0 ? input.speedMs * 3.6 : 0;

  return {
    id: `phone-${ts.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    deviceId: input.deviceId,
    surveyId: input.surveyId,
    timestamp: new Date(ts).toISOString(),
    latitude: Number(clamp(input.latitude, -90, 90).toFixed(6)),
    longitude: Number(clamp(input.longitude, -180, 180).toFixed(6)),
    speed: Number(clamp(speedKmh, 0, 180).toFixed(1)),
    accelerationX: Number(clamp(input.accelX ?? 0, -60, 60).toFixed(2)),
    accelerationY: Number(clamp(input.accelY ?? 0, -60, 60).toFixed(2)),
    accelerationZ: Number(clamp(input.accelZ ?? 9.81, -60, 60).toFixed(2)),
    gyroscopeX: Number(clamp(input.gyroBeta ?? 0, -500, 500).toFixed(2)),
    gyroscopeY: Number(clamp(input.gyroGamma ?? 0, -500, 500).toFixed(2)),
    gyroscopeZ: Number(clamp(input.gyroAlpha ?? 0, -500, 500).toFixed(2)),
  };
}
