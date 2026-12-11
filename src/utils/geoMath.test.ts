import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RNSIT_ORIGIN,
  computeBuildingSpatialKey,
  computeIntroState,
  computeNetworkHealthSummary,
  computePolylineLengthKm,
  computeRingAreaSqm,
  deduplicateBuildings,
  filterIncidents,
  isPointInsideMonitoringZone,
  lngLatToLocalMeters,
  parseCoordinateQuery,
  resolveBuildingHeight,
  samplePolylineAt,
  snapPointToRoadSegments,
} from './geoMath';
import { RR_NAGAR_INCIDENTS, RR_NAGAR_ROADS } from '../data/rrNagarData';
import type { BuildingFootprint, MonitoringZone } from '../types/roadpulse';

test('lngLatToLocalMeters projects RNSIT origin to [0,0] and offsets accurately', () => {
  const [x0, y0] = lngLatToLocalMeters(RNSIT_ORIGIN);
  assert.equal(x0, 0);
  assert.equal(y0, 0);

  // Moving ~0.001 deg north is ~111m
  const [xN, yN] = lngLatToLocalMeters([RNSIT_ORIGIN[0], RNSIT_ORIGIN[1] + 0.001]);
  assert.ok(Math.abs(xN) < 0.01);
  assert.ok(yN > 105 && yN < 116);
});

test('polyline length and sampling produce accurate points along corridor', () => {
  const coords: [number, number][] = [
    [77.51838, 12.900],
    [77.51838, 12.905],
  ];
  const lenKm = computePolylineLengthKm(coords);
  assert.ok(lenKm > 0.5 && lenKm < 0.6, `Expected ~0.556km, got ${lenKm}`);

  const mid = samplePolylineAt(coords, 0.5);
  assert.ok(Math.abs(mid[0] - 77.51838) < 1e-6);
  assert.ok(Math.abs(mid[1] - 12.9025) < 1e-6);
});

test('resolveBuildingHeight respects OSM height and caps fallback to realistic low-rise', () => {
  assert.equal(resolveBuildingHeight(18, undefined, 300, 12), 18);
  assert.equal(resolveBuildingHeight(undefined, 4, 300, 12), 4 * 3.3 + 1.2);
  const est = resolveBuildingHeight(undefined, undefined, 250, 42);
  assert.ok(est >= 6.8 && est <= 12, `Expected realistic residential height, got ${est}`);
});

test('deduplicateBuildings prefers live OSM footprints over seed data at same centroid', () => {
  const ring: [number, number][] = [
    [77.518, 12.9015],
    [77.5182, 12.9015],
    [77.5182, 12.9017],
    [77.518, 12.9017],
  ];
  assert.ok(computeRingAreaSqm(ring) > 350);
  assert.notEqual(computeBuildingSpatialKey(ring), 'empty');

  const items: BuildingFootprint[] = [
    { id: 'seed-1', ring, height: 10, source: 'osm-seed' },
    { id: 'osm-1', ring, height: 14, source: 'osm-live' },
  ];
  const deduped = deduplicateBuildings(items);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].source, 'osm-live');
  assert.equal(deduped[0].height, 14);
});

test('computeNetworkHealthSummary aggregates RNSIT dataset accurately', () => {
  const summary = computeNetworkHealthSummary(RR_NAGAR_ROADS, RR_NAGAR_INCIDENTS);
  assert.ok(summary.monitoredKm > 5);
  assert.ok(summary.healthIndex > 30 && summary.healthIndex < 90);
  assert.equal(summary.criticalCount, 3);
  assert.equal(summary.severeCount, 3);
  assert.equal(summary.moderateCount, 3);
  assert.equal(summary.activeCorridors, 12);
});

test('filterIncidents sorts critical first and filters by query and severity', () => {
  const critical = filterIncidents(RR_NAGAR_INCIDENTS, 'critical');
  assert.equal(critical.length, 3);
  assert.ok(critical[0].iriScore >= critical[1].iriScore);

  const searched = filterIncidents(RR_NAGAR_INCIDENTS, 'all', 'Channasandra');
  assert.ok(searched.length >= 2);
});

test('parseCoordinateQuery parses decimal lat/lng strings and rejects non-coordinates', () => {
  const parsed = parseCoordinateQuery('12.90179, 77.51838');
  assert.deepEqual(parsed, [77.51838, 12.90179]);

  const spaceSeparated = parseCoordinateQuery('35.6762 139.6503');
  assert.deepEqual(spaceSeparated, [139.6503, 35.6762]);

  assert.equal(parseCoordinateQuery('RNSIT Bengaluru'), null);
  assert.equal(parseCoordinateQuery('99.5, 77.5'), null);
});

test('isPointInsideMonitoringZone validates circular and custom polygon zones accurately', () => {
  const circularZone: MonitoringZone = {
    id: 'zone-test-circle',
    name: 'RNSIT Campus',
    center: RNSIT_ORIGIN,
    radiusKm: 2,
    createdAt: new Date().toISOString(),
  };
  assert.equal(isPointInsideMonitoringZone(RNSIT_ORIGIN, circularZone), true);
  assert.equal(isPointInsideMonitoringZone([77.52, 12.905], circularZone), true);
  assert.equal(isPointInsideMonitoringZone([77.5946, 12.9716], circularZone), false);

  const polygonZone: MonitoringZone = {
    id: 'zone-test-poly',
    name: 'Custom Campus Block',
    center: RNSIT_ORIGIN,
    radiusKm: 1,
    customBoundary: [
      [77.515, 12.900],
      [77.522, 12.900],
      [77.522, 12.905],
      [77.515, 12.905],
    ],
    createdAt: new Date().toISOString(),
  };
  assert.equal(isPointInsideMonitoringZone([77.51838, 12.90179], polygonZone), true);
  assert.equal(isPointInsideMonitoringZone([77.525, 12.90179], polygonZone), false);
});

test('snapPointToRoadSegments snaps nearby points and leaves distant global points untouched', () => {
  const nearRnsit = snapPointToRoadSegments([77.5184, 12.9022], RR_NAGAR_ROADS, 0.35);
  assert.ok(nearRnsit.road, 'Expected nearby point to match an RNSIT OSM road');
  assert.ok(nearRnsit.distanceKm <= 0.35);

  // Tokyo coordinates must NEVER falsely snap onto RNSIT roads
  const tokyo = snapPointToRoadSegments([139.6503, 35.6762], RR_NAGAR_ROADS, 0.35);
  assert.equal(tokyo.road, null);
  assert.deepEqual(tokyo.matchedCoord, [139.6503, 35.6762]);
});

test('computeIntroState progresses smoothly and respects skip/reduced motion', () => {
  const start = computeIntroState(0.5, false);
  assert.equal(start.phase, 'bengaluru');
  assert.equal(start.buildingReveal, 0);
  assert.equal(start.taglineVisible, true);

  const mid = computeIntroState(3.2, false);
  assert.ok(mid.buildingReveal > 0.5);
  assert.ok(mid.roadFlowReveal > 0.2);

  const skipped = computeIntroState(0.1, true);
  assert.equal(skipped.phase, 'complete');
  assert.equal(skipped.uiOpacity, 1);
  assert.equal(skipped.taglineVisible, false);
});
