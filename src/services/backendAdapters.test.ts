import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSmartphoneTelemetryReading,
  clearAccessToken,
  getAccessToken,
  setAccessToken,
} from './apiClient';
import { BackendAuthService } from './authService';
import {
  MockHardwareApiAdapter,
  RemoteHardwareApiAdapter,
  SensorReadingSchema,
} from './hardwareApiContract';

test('in-memory Bearer token lifecycle never touches storage', () => {
  clearAccessToken();
  assert.equal(getAccessToken(), null);
  setAccessToken('  eyJhbGciOiJIUzI1NiJ9.test.sig  ');
  assert.equal(getAccessToken(), 'eyJhbGciOiJIUzI1NiJ9.test.sig');
  clearAccessToken();
  assert.equal(getAccessToken(), null);
});

test('BackendAuthService strictly disables client-side role switching', () => {
  const backendAuth = new BackendAuthService('https://api.example.test');
  assert.equal(backendAuth.isDemoMode, false);
  assert.equal(backendAuth.canSwitchRole, false);
  assert.throws(
    () => backendAuth.switchRole('administrator'),
    /disabled in production mode/i
  );
});

test('buildSmartphoneTelemetryReading produces Zod-valid SensorReading clamped to spec', () => {
  const reading = buildSmartphoneTelemetryReading({
    deviceId: 'DEV-PHONE-01',
    surveyId: 'SRV-RNSIT-01',
    latitude: 12.90179,
    longitude: 77.51838,
    speedMs: 8.5, // ~30.6 km/h
    accelX: 0.4,
    accelY: -0.2,
    accelZ: 14.2,
    gyroAlpha: 12,
    gyroBeta: -4,
    gyroGamma: 3,
    timestampMs: 1735689600000,
  });

  const parsed = SensorReadingSchema.safeParse(reading);
  assert.equal(parsed.success, true);
  assert.equal(reading.speed, 30.6);
  assert.equal(reading.latitude, 12.90179);
  assert.equal(reading.longitude, 77.51838);
});

test('MockHardwareApiAdapter detects vertical pothole shock impulse accurately', async () => {
  const adapter = new MockHardwareApiAdapter();
  const reading = buildSmartphoneTelemetryReading({
    deviceId: 'DEV-01',
    surveyId: 'SRV-01',
    latitude: 12.90179,
    longitude: 77.51838,
    speedMs: 10,
    accelZ: 21.5, // >1.1G deviation from 9.81
  });
  const res = await adapter.postTelemetryBatch([reading]);
  assert.equal(res.accepted, 1);
  assert.equal(res.rejected, 0);
  assert.equal(res.detectedAnomaly, true);
  assert.ok(res.peakVerticalG > 1.0);
});

test('RemoteHardwareApiAdapter validates readings locally before issuing HTTP request', async () => {
  const remote = new RemoteHardwareApiAdapter('https://api.example.test');
  const invalidReading = {
    id: 'bad-1',
    deviceId: 'DEV-01',
    surveyId: 'SRV-01',
    timestamp: new Date().toISOString(),
    latitude: 200, // out of WGS84 bounds
    longitude: 77.51838,
    speed: 30,
    accelerationX: 0,
    accelerationY: 0,
    accelerationZ: 9.81,
    gyroscopeX: 0,
    gyroscopeY: 0,
    gyroscopeZ: 0,
  };
  const res = await remote.postTelemetryBatch([invalidReading]);
  assert.equal(res.accepted, 0);
  assert.equal(res.rejected, 1);
  assert.ok(res.errors.length === 1);
});
