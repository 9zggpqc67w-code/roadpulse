import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAMPLE_CSV_TEMPLATE,
  SAMPLE_JSON_TEMPLATE,
  inferColumnMapping,
  parseRawUploadText,
  validateMappedRows,
} from './dataImportEngine';
import { computePredictiveMaintenance } from './predictiveEngine';
import { hardwareApiAdapter } from './hardwareApiContract';
import { createInitialPlatformState } from '../data/platformSeedData';

test('parseRawUploadText and inferColumnMapping handle CSV sample template cleanly', () => {
  const parsed = parseRawUploadText('sample.csv', SAMPLE_CSV_TEMPLATE);
  assert.equal(parsed.format, 'csv');
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.parseErrors.length, 0);

  const mapping = inferColumnMapping(parsed.headers);
  assert.equal(mapping.latitude, 'latitude');
  assert.equal(mapping.longitude, 'longitude');
  assert.equal(mapping.severity, 'severity');
  assert.equal(mapping.accelerationZ, 'acceleration_z');
});

test('parseRawUploadText handles JSON template and detects duplicates against existing incidents', () => {
  const parsed = parseRawUploadText('sample.json', SAMPLE_JSON_TEMPLATE);
  assert.equal(parsed.format, 'json');
  assert.equal(parsed.rows.length, 2);

  const seed = createInitialPlatformState();
  const mapping = inferColumnMapping(parsed.headers);
  const firstPass = validateMappedRows(
    parsed.rows,
    mapping,
    seed.incidents,
    seed.roads,
    'json'
  );
  assert.equal(firstPass.errors, 0);
  assert.equal(firstPass.valid, 2);

  // Re-validating the same imported incidents should flag them as duplicates
  const imported = firstPass.rows.map((r) => r.incident!).filter(Boolean);
  const secondPass = validateMappedRows(
    parsed.rows,
    mapping,
    [...imported, ...seed.incidents],
    seed.roads,
    'json'
  );
  assert.equal(secondPass.duplicates, 2);
});

test('validateMappedRows allows global WGS84 coordinates without falsely snapping to RNSIT', () => {
  const seed = createInitialPlatformState();
  const globalRows = [
    {
      latitude: 35.6762,
      longitude: 139.6503,
      severity: 'severe',
      title: 'Shinjuku Asphalt Subsidence',
      iri: 5.4,
    },
  ];
  const mapping = inferColumnMapping(['latitude', 'longitude', 'severity', 'title', 'iri']);
  const summary = validateMappedRows(globalRows, mapping, seed.incidents, seed.roads, 'csv');
  assert.equal(summary.errors, 0);
  assert.equal(summary.valid, 1);
  const inc = summary.rows[0].incident;
  assert.ok(inc);
  assert.equal(inc.corridorId, 'external-gps-corridor');
  assert.deepEqual(inc.coordinates, [139.6503, 35.6762]);
  assert.deepEqual(inc.rawCoordinates, [139.6503, 35.6762]);
  assert.equal(inc.isSimulated, false);
});

test('validateMappedRows flags invalid coordinates and out-of-range accelerometer spikes', () => {
  const seed = createInitialPlatformState();
  const badRows = [
    { latitude: 'not-a-number', longitude: 77.51838, title: 'Broken coord' },
    { latitude: 12.90179, longitude: 77.51838, acceleration_z: 120, title: 'Bad IMU' },
  ];
  const mapping = inferColumnMapping(['latitude', 'longitude', 'acceleration_z', 'title']);
  const summary = validateMappedRows(badRows, mapping, seed.incidents, seed.roads, 'csv');
  assert.equal(summary.errors, 2);
  assert.equal(summary.valid, 0);
});

test('computePredictiveMaintenance ranks critical corridors first with 30/90/180d monotonic decay', () => {
  const seed = createInitialPlatformState();
  const preds = computePredictiveMaintenance(
    seed.roads,
    seed.incidents,
    seed.sensorReadings
  );
  assert.ok(preds.length >= 10);
  assert.equal(preds[0].priorityRank, 1);
  assert.equal(preds[0].riskLevel, 'critical');
  for (const p of preds) {
    assert.ok(p.projected30dHealth <= p.currentHealthScore);
    assert.ok(p.projected90dHealth <= p.projected30dHealth);
    assert.ok(p.projected180dHealth <= p.projected90dHealth);
    assert.equal(p.contributingFactors.length, 4);
  }
});

test('MockHardwareApiAdapter validates telemetry batches and flags vertical shock anomalies', async () => {
  const res = await hardwareApiAdapter.postTelemetryBatch([
    {
      id: 'rd-test-1',
      deviceId: 'dev-rp-edge-01',
      surveyId: 'srv-1',
      timestamp: new Date().toISOString(),
      latitude: 12.9022,
      longitude: 77.5184,
      speed: 32,
      accelerationX: 0.4,
      accelerationY: -0.2,
      accelerationZ: 19.6,
      gyroscopeX: 5.2,
      gyroscopeY: -3.1,
      gyroscopeZ: 1.0,
    },
  ]);
  assert.equal(res.accepted, 1);
  assert.equal(res.rejected, 0);
  assert.equal(res.detectedAnomaly, true);
  assert.ok(res.peakVerticalG >= 0.9);
});
