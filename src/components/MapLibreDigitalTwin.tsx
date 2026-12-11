import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { FeatureCollection, LineString, Point, Polygon } from 'geojson';
import type {
  CameraPose,
  ExplorationMode,
  GeocodingResult,
  LayerControls,
  LngLat,
  MonitoringZone,
  RoadIncident,
  RoadSegment,
} from '../types/roadpulse';
import {
  BENGALURU_OVERVIEW_CAMERA,
  RNSIT_DEFAULT_CAMERA,
  RR_NAGAR_SEED_BUILDINGS,
} from '../data/rrNagarData';
import {
  CONDITION_COLORS,
  RNSIT_ORIGIN,
  computeIntroState,
  createCirclePolygon,
  haversineKm,
} from '../utils/geoMath';
import { extractOsmBuildingsFromMap } from '../utils/osmBuildings';
import { extractOsmRoadsFromMap } from '../services/osmGeoService';
import { RoadPulseThreeLayer } from './three/RoadPulseThreeLayer';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

export interface MapCameraCommand {
  id: number;
  type:
    | 'reset'
    | 'zoom-in'
    | 'zoom-out'
    | 'tilt-up'
    | 'tilt-down'
    | 'rotate-left'
    | 'rotate-right'
    | 'fly-to'
    | 'fit-bounds';
  pose?: Partial<CameraPose>;
  bounds?: [number, number, number, number];
}

interface MapLibreDigitalTwinProps {
  mode: ExplorationMode;
  roads: RoadSegment[];
  incidents: RoadIncident[];
  controls: LayerControls;
  selectedIncident: RoadIncident | null;
  onSelectIncident: (incident: RoadIncident | null) => void;
  flyoverActive: boolean;
  onStopFlyover: () => void;
  cameraCommand: MapCameraCommand | null;
  skipIntro: boolean;
  onIntroUpdate: (state: {
    complete: boolean;
    uiOpacity: number;
    taglineVisible: boolean;
    phase: string;
  }) => void;
  onCameraTelemetry?: (pose: CameraPose) => void;
  onBuildingCountChange?: (count: number, liveOsm: boolean) => void;
  onExploredRoadsChange?: (count: number) => void;
  completedSurveyRoutes?: { id: string; title: string; coordinates: LngLat[] }[];
  initialPose?: CameraPose;
  activeZone?: MonitoringZone;
  exploredLocation?: GeocodingResult | null;
  drawingBoundary?: boolean;
  draftBoundaryPoints?: LngLat[];
  onAddBoundaryPoint?: (point: LngLat) => void;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function MapLibreDigitalTwin({
  mode,
  roads,
  incidents,
  controls,
  selectedIncident,
  onSelectIncident,
  flyoverActive,
  onStopFlyover,
  cameraCommand,
  skipIntro,
  onIntroUpdate,
  onCameraTelemetry,
  onBuildingCountChange,
  onExploredRoadsChange,
  completedSurveyRoutes = [],
  initialPose,
  activeZone,
  exploredLocation = null,
  drawingBoundary = false,
  draftBoundaryPoints = [],
  onAddBoundaryPoint,
}: MapLibreDigitalTwinProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const threeLayerRef = useRef<RoadPulseThreeLayer | null>(null);

  const callbacksRef = useRef({
    onSelectIncident,
    onStopFlyover,
    onIntroUpdate,
    onCameraTelemetry,
    onBuildingCountChange,
    onExploredRoadsChange,
    onAddBoundaryPoint,
  });
  callbacksRef.current = {
    onSelectIncident,
    onStopFlyover,
    onIntroUpdate,
    onCameraTelemetry,
    onBuildingCountChange,
    onExploredRoadsChange,
    onAddBoundaryPoint,
  };

  const controlsRef = useRef(controls);
  controlsRef.current = controls;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const selectedIdRef = useRef<string | null>(selectedIncident?.id ?? null);
  selectedIdRef.current = selectedIncident?.id ?? null;
  const skipIntroRef = useRef(skipIntro);
  skipIntroRef.current = skipIntro;
  const flyoverActiveRef = useRef(flyoverActive);
  flyoverActiveRef.current = flyoverActive;
  const incidentsRef = useRef(incidents);
  incidentsRef.current = incidents;
  const roadsRef = useRef(roads);
  roadsRef.current = roads;
  const drawingBoundaryRef = useRef(drawingBoundary);
  drawingBoundaryRef.current = drawingBoundary;
  const activeZoneRef = useRef(activeZone);
  activeZoneRef.current = activeZone;

  const [webglLost, setWebglLost] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [buildingStats, setBuildingStats] = useState({
    count: RR_NAGAR_SEED_BUILDINGS.length,
    liveOsm: false,
  });

  const roadsGeoJson = useMemo<FeatureCollection<LineString>>(
    () => ({
      type: 'FeatureCollection',
      features: roads.map((road) => ({
        type: 'Feature',
        id: road.id,
        properties: {
          id: road.id,
          name: road.name,
          condition: road.condition,
          roadClass: road.roadClass,
          color: CONDITION_COLORS[road.condition],
          widthBase:
            road.roadClass === 'arterial'
              ? 4.4
              : road.roadClass === 'collector'
                ? 3.1
                : 2.0,
        },
        geometry: {
          type: 'LineString',
          coordinates: road.coordinates,
        },
      })),
    }),
    [roads]
  );

  const incidentsGeoJson = useMemo<FeatureCollection<Point>>(
    () => ({
      type: 'FeatureCollection',
      features: incidents.map((inc) => ({
        type: 'Feature',
        id: inc.id,
        properties: {
          id: inc.id,
          title: inc.title,
          severity: inc.severity,
          color:
            inc.severity === 'critical'
              ? '#ef4444'
              : inc.severity === 'severe'
                ? '#f97316'
                : '#f59e0b',
        },
        geometry: {
          type: 'Point',
          coordinates: inc.coordinates,
        },
      })),
    }),
    [incidents]
  );

  const surveyRoutesGeoJson = useMemo<FeatureCollection<LineString>>(
    () => ({
      type: 'FeatureCollection',
      features: completedSurveyRoutes
        .filter((s) => s.coordinates.length >= 2)
        .map((s) => ({
          type: 'Feature',
          id: s.id,
          properties: {
            id: s.id,
            title: s.title,
          },
          geometry: {
            type: 'LineString',
            coordinates: s.coordinates,
          },
        })),
    }),
    [completedSurveyRoutes]
  );

  const zoneGeoJson = useMemo<FeatureCollection<Polygon>>(() => {
    if (!activeZone) {
      return { type: 'FeatureCollection', features: [] };
    }
    const ring =
      activeZone.customBoundary && activeZone.customBoundary.length >= 3
        ? [...activeZone.customBoundary, activeZone.customBoundary[0]]
        : createCirclePolygon(activeZone.center, activeZone.radiusKm, 72);

    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { id: activeZone.id, name: activeZone.name },
          geometry: {
            type: 'Polygon',
            coordinates: [ring],
          },
        },
      ],
    };
  }, [activeZone]);

  const draftBoundaryGeoJson = useMemo<FeatureCollection<LineString | Point>>(() => {
    const features: FeatureCollection<LineString | Point>['features'] = [];
    if (draftBoundaryPoints.length >= 2) {
      const closed =
        draftBoundaryPoints.length >= 3
          ? [...draftBoundaryPoints, draftBoundaryPoints[0]]
          : draftBoundaryPoints;
      features.push({
        type: 'Feature',
        properties: { kind: 'line' },
        geometry: {
          type: 'LineString',
          coordinates: closed,
        },
      });
    }
    draftBoundaryPoints.forEach((pt, idx) => {
      features.push({
        type: 'Feature',
        properties: { kind: 'vertex', idx },
        geometry: {
          type: 'Point',
          coordinates: pt,
        },
      });
    });
    return { type: 'FeatureCollection', features };
  }, [draftBoundaryPoints]);

  const exploredPinGeoJson = useMemo<FeatureCollection<Point>>(() => {
    if (!exploredLocation) {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {
            id: exploredLocation.id,
            name: exploredLocation.name,
          },
          geometry: {
            type: 'Point',
            coordinates: exploredLocation.coordinates,
          },
        },
      ],
    };
  }, [exploredLocation]);

  const syncMapVisuals = (
    map: maplibregl.Map,
    nextControls: LayerControls,
    nextMode: ExplorationMode
  ) => {
    if (!map.isStyleLoaded()) return;

    const isSatBoost = nextMode === 'satellite-twin';

    if (map.getLayer('esri-satellite')) {
      map.setLayoutProperty(
        'esri-satellite',
        'visibility',
        nextControls.satelliteVisible ? 'visible' : 'none'
      );
      map.setPaintProperty(
        'esri-satellite',
        'raster-opacity',
        isSatBoost
          ? Math.min(1, nextControls.satelliteOpacity + 0.22)
          : nextControls.satelliteOpacity * 0.85
      );
      map.setPaintProperty(
        'esri-satellite',
        'raster-brightness-max',
        isSatBoost ? 0.78 : 0.44
      );
      map.setPaintProperty(
        'esri-satellite',
        'raster-saturation',
        isSatBoost ? -0.14 : -0.48
      );
      map.setPaintProperty(
        'esri-satellite',
        'raster-contrast',
        isSatBoost ? 0.18 : 0.28
      );
    }

    const roadVis = nextControls.roadsVisible ? 'visible' : 'none';
    const roadIntensity = nextControls.roadIlluminationIntensity;

    if (map.getLayer('rp-roads-bloom')) {
      map.setLayoutProperty('rp-roads-bloom', 'visibility', roadVis);
      map.setPaintProperty(
        'rp-roads-bloom',
        'line-opacity',
        Math.min(0.62, 0.34 * roadIntensity)
      );
    }
    if (map.getLayer('rp-roads-glow')) {
      map.setLayoutProperty('rp-roads-glow', 'visibility', roadVis);
      map.setPaintProperty(
        'rp-roads-glow',
        'line-opacity',
        Math.min(0.92, 0.58 * roadIntensity)
      );
    }
    if (map.getLayer('rp-roads-core')) {
      map.setLayoutProperty('rp-roads-core', 'visibility', roadVis);
      map.setPaintProperty(
        'rp-roads-core',
        'line-opacity',
        Math.min(1.0, 0.92 * roadIntensity)
      );
    }
    if (map.getLayer('osm-unmonitored-roads')) {
      map.setPaintProperty(
        'osm-unmonitored-roads',
        'line-opacity',
        nextControls.roadsVisible ? Math.min(0.65, 0.42 * roadIntensity) : 0.16
      );
    }

    const incVis = nextControls.incidentsVisible ? 'visible' : 'none';
    for (const lid of ['rp-incidents-halo', 'rp-incidents-core']) {
      if (map.getLayer(lid)) {
        map.setLayoutProperty(lid, 'visibility', incVis);
      }
    }

    try {
      const fogAmount = nextControls.fogIntensity;
      map.setSky({
        'sky-color': '#030a14',
        'sky-horizon-blend': Math.min(0.9, 0.35 + fogAmount * 0.45),
        'horizon-color': '#0a2130',
        'horizon-fog-blend': Math.min(0.95, 0.45 + fogAmount * 0.45),
        'fog-color': '#061522',
        'fog-ground-blend': Math.min(0.88, 0.25 + fogAmount * 0.52),
      });
    } catch {
      // Shader fog handles depth haze on fallback WebGL contexts
    }
  };

  // Mount MapLibre GL JS + Three.js Custom Layer ONCE
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const immediateStart = skipIntroRef.current || reducedMotion;

    const startCam = immediateStart
      ? (initialPose ?? RNSIT_DEFAULT_CAMERA)
      : BENGALURU_OVERVIEW_CAMERA;

    const styleSpec: maplibregl.StyleSpecification = {
      version: 8,
      name: 'RoadPulse Nocturnal Digital Twin',
      sources: {
        'esri-satellite': {
          type: 'raster',
          tiles: [
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          ],
          tileSize: 256,
          maxzoom: 19,
          attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
        },
        openmaptiles: {
          type: 'vector',
          url: 'https://tiles.openfreemap.org/planet',
          attribution: '© OpenStreetMap contributors · OpenFreeMap',
        },
      },
      layers: [
        {
          id: 'bg-nocturnal',
          type: 'background',
          paint: {
            'background-color': '#030811',
          },
        },
        {
          id: 'esri-satellite',
          type: 'raster',
          source: 'esri-satellite',
          paint: {
            'raster-opacity': 0.62,
            'raster-brightness-min': 0.0,
            'raster-brightness-max': 0.44,
            'raster-saturation': -0.48,
            'raster-contrast': 0.28,
            'raster-hue-rotate': 8,
          },
        },
        {
          id: 'osm-water',
          type: 'fill',
          source: 'openmaptiles',
          'source-layer': 'water',
          paint: {
            'fill-color': '#061a29',
            'fill-opacity': 0.72,
          },
        },
        {
          id: 'osm-parks',
          type: 'fill',
          source: 'openmaptiles',
          'source-layer': 'park',
          paint: {
            'fill-color': '#071b1e',
            'fill-opacity': 0.45,
          },
        },
        // Live global OpenStreetMap road network (unmonitored neutral cyan-slate glow)
        {
          id: 'osm-unmonitored-roads',
          type: 'line',
          source: 'openmaptiles',
          'source-layer': 'transportation',
          filter: [
            'in',
            'class',
            'motorway',
            'trunk',
            'primary',
            'secondary',
            'tertiary',
            'minor',
            'service',
          ],
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': '#38768c',
            'line-width': [
              'interpolate',
              ['linear'],
              ['zoom'],
              12,
              0.8,
              15,
              1.9,
              17,
              3.5,
            ],
            'line-opacity': 0.42,
          },
        },
        {
          id: 'osm-building-footprints-base',
          type: 'fill',
          source: 'openmaptiles',
          'source-layer': 'building',
          minzoom: 13.5,
          paint: {
            'fill-color': '#061320',
            'fill-opacity': 0.48,
            'fill-outline-color': 'rgba(46, 230, 197, 0.22)',
          },
        },
      ],
    };

    const map = new maplibregl.Map({
      container,
      style: styleSpec,
      center: [startCam.lng, startCam.lat],
      zoom: startCam.zoom,
      pitch: startCam.pitch,
      bearing: startCam.bearing,
      maxPitch: 75,
      minZoom: 3,
      maxZoom: 18.8,
      canvasContextAttributes: { antialias: !isSoftwareGl },
      attributionControl: { compact: true },
    });

    mapRef.current = map;

    const canvas = map.getCanvas();
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const handleContextRestored = () => {
      setWebglLost(false);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    let introRaf = 0;
    let flyoverRaf = 0;
    let osmExtractTimer: number | null = null;
    let lastTelemetryTs = 0;

    const emitTelemetry = () => {
      const now = performance.now();
      if (now - lastTelemetryTs < 120) return;
      lastTelemetryTs = now;
      const c = map.getCenter();
      callbacksRef.current.onCameraTelemetry?.({
        lng: Number(c.lng.toFixed(5)),
        lat: Number(c.lat.toFixed(5)),
        zoom: Number(map.getZoom().toFixed(2)),
        pitch: Math.round(map.getPitch()),
        bearing: Math.round(((map.getBearing() % 360) + 360) % 360),
      });
    };

    const cancelFlyoverOnInteract = () => {
      if (flyoverActiveRef.current) {
        callbacksRef.current.onStopFlyover();
      }
    };
    map.on('dragstart', cancelFlyoverOnInteract);
    map.on('wheel', cancelFlyoverOnInteract);
    map.on('touchstart', cancelFlyoverOnInteract);
    map.on('move', emitTelemetry);

    let layersInitialized = false;
    map.on('style.load', () => {
      if (layersInitialized) return;
      layersInitialized = true;
      // 1. Monitoring zone boundary (subtle dashed luminous cyan perimeter)
      map.addSource('rp-monitoring-zone', {
        type: 'geojson',
        data: zoneGeoJson,
      });

      map.addLayer({
        id: 'rp-monitoring-zone-fill',
        type: 'fill',
        source: 'rp-monitoring-zone',
        paint: {
          'fill-color': '#2ee6c5',
          'fill-opacity': 0.035,
        },
      });

      map.addLayer({
        id: 'rp-monitoring-zone-border',
        type: 'line',
        source: 'rp-monitoring-zone',
        paint: {
          'line-color': '#2ee6c5',
          'line-width': 1.8,
          'line-dasharray': [4, 3],
          'line-opacity': 0.52,
        },
      });

      // 2. Monitored road corridors (real OSM LineStrings + multi-pass bloom)
      map.addSource('rp-roads', {
        type: 'geojson',
        data: roadsGeoJson,
      });

      map.addLayer({
        id: 'rp-roads-bloom',
        type: 'line',
        source: 'rp-roads',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            12,
            ['*', ['get', 'widthBase'], 2.4],
            16,
            ['*', ['get', 'widthBase'], 5.2],
          ],
          'line-blur': 10,
          'line-opacity': 0.34,
        },
      });

      map.addLayer({
        id: 'rp-roads-glow',
        type: 'line',
        source: 'rp-roads',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            12,
            ['*', ['get', 'widthBase'], 1.2],
            16,
            ['*', ['get', 'widthBase'], 2.4],
          ],
          'line-blur': 3,
          'line-opacity': 0.58,
        },
      });

      map.addLayer({
        id: 'rp-roads-core',
        type: 'line',
        source: 'rp-roads',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            12,
            ['*', ['get', 'widthBase'], 0.5],
            16,
            ['*', ['get', 'widthBase'], 0.95],
          ],
          'line-opacity': 0.94,
        },
      });

      // 3. Completed survey route telemetry overlay
      map.addSource('rp-survey-routes', {
        type: 'geojson',
        data: surveyRoutesGeoJson,
      });

      map.addLayer({
        id: 'rp-survey-routes-line',
        type: 'line',
        source: 'rp-survey-routes',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#38f2c8',
          'line-width': 2.5,
          'line-dasharray': [2.5, 2.2],
          'line-opacity': 0.72,
        },
      });

      // 4. Spatial incident ground anchors
      map.addSource('rp-incidents', {
        type: 'geojson',
        data: incidentsGeoJson,
      });

      map.addLayer({
        id: 'rp-incidents-halo',
        type: 'circle',
        source: 'rp-incidents',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 10, 16, 18],
          'circle-color': ['get', 'color'],
          'circle-opacity': 0.24,
          'circle-blur': 0.85,
        },
      });

      map.addLayer({
        id: 'rp-incidents-core',
        type: 'circle',
        source: 'rp-incidents',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 4.5, 16, 6.5],
          'circle-color': ['get', 'color'],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#ffffff',
          'circle-opacity': 0.95,
        },
      });

      // 5. Explored location pin (for global search destinations)
      map.addSource('rp-explored-pin', {
        type: 'geojson',
        data: exploredPinGeoJson,
      });

      map.addLayer({
        id: 'rp-explored-pin-halo',
        type: 'circle',
        source: 'rp-explored-pin',
        paint: {
          'circle-radius': 20,
          'circle-color': '#2ee6c5',
          'circle-opacity': 0.24,
          'circle-blur': 0.7,
        },
      });

      map.addLayer({
        id: 'rp-explored-pin-core',
        type: 'circle',
        source: 'rp-explored-pin',
        paint: {
          'circle-radius': 6.5,
          'circle-color': '#2ee6c5',
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        },
      });

      // 6. Custom Monitoring Zone Boundary Drawing Layer
      map.addSource('rp-draft-boundary', {
        type: 'geojson',
        data: draftBoundaryGeoJson,
      });

      map.addLayer({
        id: 'rp-draft-boundary-line',
        type: 'line',
        source: 'rp-draft-boundary',
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: {
          'line-color': '#38bdf8',
          'line-width': 2.6,
          'line-dasharray': [2, 1.5],
        },
      });

      map.addLayer({
        id: 'rp-draft-boundary-points',
        type: 'circle',
        source: 'rp-draft-boundary',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': 5.5,
          'circle-color': '#38bdf8',
          'circle-stroke-width': 1.8,
          'circle-stroke-color': '#ffffff',
        },
      });

      // Map click handler: either draw custom boundary vertex OR select incident
      map.on('click', (e) => {
        if (drawingBoundaryRef.current) {
          callbacksRef.current.onAddBoundaryPoint?.([
            Number(e.lngLat.lng.toFixed(6)),
            Number(e.lngLat.lat.toFixed(6)),
          ]);
        }
      });

      const handleIncidentClick = (e: maplibregl.MapLayerMouseEvent) => {
        if (drawingBoundaryRef.current) return;
        const feat = e.features?.[0];
        const incId = feat?.properties?.id as string | undefined;
        if (!incId) return;
        const found = incidentsRef.current.find((item) => item.id === incId) ?? null;
        if (found) {
          callbacksRef.current.onSelectIncident(found);
        }
      };

      map.on('click', 'rp-incidents-core', handleIncidentClick);
      map.on('click', 'rp-incidents-halo', handleIncidentClick);
      map.on('mouseenter', 'rp-incidents-core', () => {
        if (!drawingBoundaryRef.current) {
          map.getCanvas().style.cursor = 'pointer';
        }
      });
      map.on('mouseleave', 'rp-incidents-core', () => {
        map.getCanvas().style.cursor = drawingBoundaryRef.current ? 'crosshair' : '';
      });

      // 7. Mount Three.js custom holographic 3D building & pulse layer
      const initialIntro = computeIntroState(0, immediateStart);
      const initialOrigin: LngLat = initialPose
        ? [initialPose.lng, initialPose.lat]
        : RNSIT_ORIGIN;
      const nearInitialRnsit = haversineKm(initialOrigin, RNSIT_ORIGIN) <= 3.0;
      const threeLayer = new RoadPulseThreeLayer(
        roads,
        incidents,
        nearInitialRnsit ? RR_NAGAR_SEED_BUILDINGS : [],
        {
          controls: controlsRef.current,
          selectedIncidentId: selectedIdRef.current,
          buildingReveal: initialIntro.buildingReveal,
          roadFlowReveal: initialIntro.roadFlowReveal,
          markersReveal: initialIntro.markersReveal,
        },
        isSoftwareGl,
        initialOrigin
      );
      threeLayerRef.current = threeLayer;
      map.addLayer(threeLayer);

      syncMapVisuals(map, controlsRef.current, modeRef.current);
      setMapReady(true);
      emitTelemetry();

      // 8. Dynamically stream real OSM building footprints & road networks for ANY explored location
      let lastHydrateSignature = '';
      const hydrateOsmViewport = () => {
        if (osmExtractTimer !== null) {
          window.clearTimeout(osmExtractTimer);
        }
        osmExtractTimer = window.setTimeout(() => {
          if (!mapRef.current || !threeLayerRef.current) return;
          const c = mapRef.current.getCenter();
          const centerCoord: LngLat = [c.lng, c.lat];

          // Re-anchor Three.js local-meter origin if user navigated > 1.0 km away!
          const distFromOrigin = haversineKm(
            centerCoord,
            threeLayerRef.current.getOrigin()
          );
          const originShifted = distFromOrigin > 1.0;
          if (originShifted) {
            threeLayerRef.current.setOrigin(centerCoord);
          }

          const merged = extractOsmBuildingsFromMap(
            mapRef.current,
            RR_NAGAR_SEED_BUILDINGS,
            isSoftwareGl ? 760 : 1250,
            2.2
          );
          const liveCount = merged.filter((b) => b.source === 'osm-live').length;
          const sig = `${Math.round(c.lng * 350)}:${Math.round(c.lat * 350)}:${merged.length}:${liveCount}`;

          if (originShifted || sig !== lastHydrateSignature) {
            lastHydrateSignature = sig;
            threeLayerRef.current.setBuildings(merged);
            const liveFlag = liveCount >= 12;
            setBuildingStats({ count: merged.length, liveOsm: liveFlag });
            callbacksRef.current.onBuildingCountChange?.(merged.length, liveFlag);
          }

          // Extract live OSM road count around current center for dynamic exploration telemetry
          const localRoads = extractOsmRoadsFromMap(mapRef.current, centerCoord, 2.0, 140);
          callbacksRef.current.onExploredRoadsChange?.(localRoads.length);
        }, 380);
      };

      map.on('idle', hydrateOsmViewport);
      map.on('moveend', hydrateOsmViewport);
      map.on('sourcedata', (ev: maplibregl.MapSourceDataEvent) => {
        if (ev.sourceId === 'openmaptiles' && ev.isSourceLoaded) {
          hydrateOsmViewport();
        }
      });

      // 9. Cinematic Bengaluru -> RNSIT descent intro if not skipped
      if (immediateStart) {
        callbacksRef.current.onIntroUpdate({
          complete: true,
          uiOpacity: 1,
          taglineVisible: false,
          phase: 'complete',
        });
      } else {
        const introStartTs = performance.now();
        window.setTimeout(() => {
          if (!mapRef.current || skipIntroRef.current) return;
          mapRef.current.flyTo({
            center: [RNSIT_DEFAULT_CAMERA.lng, RNSIT_DEFAULT_CAMERA.lat],
            zoom: RNSIT_DEFAULT_CAMERA.zoom,
            pitch: RNSIT_DEFAULT_CAMERA.pitch,
            bearing: RNSIT_DEFAULT_CAMERA.bearing,
            duration: 3600,
            essential: true,
            curve: 1.35,
          });
        }, 700);

        const stepIntro = () => {
          const elapsedSec = (performance.now() - introStartTs) / 1000;
          const st = computeIntroState(elapsedSec, skipIntroRef.current);
          threeLayer.updateState({
            buildingReveal: st.buildingReveal,
            roadFlowReveal: st.roadFlowReveal,
            markersReveal: st.markersReveal,
          });
          callbacksRef.current.onIntroUpdate({
            complete: st.phase === 'complete',
            uiOpacity: st.uiOpacity,
            taglineVisible: st.taglineVisible,
            phase: st.phase,
          });
          if (st.phase !== 'complete') {
            introRaf = requestAnimationFrame(stepIntro);
          }
        };
        introRaf = requestAnimationFrame(stepIntro);
      }

      // 10. Smooth cinematic flyover orbit centered around active monitoring zone (default RNSIT)
      let lastFlyTs = performance.now();
      const stepFlyover = (now: number) => {
        const dt = Math.min(0.05, (now - lastFlyTs) / 1000);
        lastFlyTs = now;
        if (flyoverActiveRef.current && mapRef.current) {
          const anchor = activeZoneRef.current?.center ?? [
            RNSIT_DEFAULT_CAMERA.lng,
            RNSIT_DEFAULT_CAMERA.lat,
          ];
          const currentBearing = mapRef.current.getBearing();
          const t = now * 0.00018;
          const orbitLng = anchor[0] + Math.sin(t) * 0.0022;
          const orbitLat = anchor[1] + Math.cos(t * 0.85) * 0.0018;
          mapRef.current.jumpTo({
            center: [orbitLng, orbitLat],
            bearing: currentBearing + dt * 7.5,
            pitch: 60 + Math.sin(t * 1.4) * 4,
          });
        }
        flyoverRaf = requestAnimationFrame(stepFlyover);
      };
      if (!isSoftwareGl) {
        flyoverRaf = requestAnimationFrame(stepFlyover);
      }
    });

    return () => {
      cancelAnimationFrame(introRaf);
      cancelAnimationFrame(flyoverRaf);
      if (osmExtractTimer !== null) window.clearTimeout(osmExtractTimer);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      map.remove();
      mapRef.current = null;
      threeLayerRef.current = null;
    };
    // Mount WebGL map ONCE
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update cursor when toggling custom boundary drawing mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.getCanvas().style.cursor = drawingBoundary ? 'crosshair' : '';
  }, [drawingBoundary, mapReady]);

  // React to live layer control & mode updates
  useEffect(() => {
    const map = mapRef.current;
    if (map && mapReady) {
      syncMapVisuals(map, controls, mode);
    }
    threeLayerRef.current?.updateState({ controls });
  }, [controls, mode, mapReady]);

  // Sync live store data, monitoring zone, draft boundary, and explored pin
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    (map.getSource('rp-roads') as maplibregl.GeoJSONSource | undefined)?.setData(
      roadsGeoJson
    );
    (map.getSource('rp-incidents') as maplibregl.GeoJSONSource | undefined)?.setData(
      incidentsGeoJson
    );
    (map.getSource('rp-survey-routes') as maplibregl.GeoJSONSource | undefined)?.setData(
      surveyRoutesGeoJson
    );
    (map.getSource('rp-monitoring-zone') as maplibregl.GeoJSONSource | undefined)?.setData(
      zoneGeoJson
    );
    (map.getSource('rp-draft-boundary') as maplibregl.GeoJSONSource | undefined)?.setData(
      draftBoundaryGeoJson
    );
    (map.getSource('rp-explored-pin') as maplibregl.GeoJSONSource | undefined)?.setData(
      exploredPinGeoJson
    );
    threeLayerRef.current?.setRoads(roads);
    threeLayerRef.current?.setIncidents(incidents);
  }, [
    roads,
    incidents,
    roadsGeoJson,
    incidentsGeoJson,
    surveyRoutesGeoJson,
    zoneGeoJson,
    draftBoundaryGeoJson,
    exploredPinGeoJson,
    mapReady,
  ]);

  // React to skip intro button click mid-animation
  useEffect(() => {
    if (!skipIntro) return;
    const map = mapRef.current;
    if (map && mapReady && !initialPose) {
      map.stop();
      map.jumpTo({
        center: [RNSIT_DEFAULT_CAMERA.lng, RNSIT_DEFAULT_CAMERA.lat],
        zoom: RNSIT_DEFAULT_CAMERA.zoom,
        pitch: RNSIT_DEFAULT_CAMERA.pitch,
        bearing: RNSIT_DEFAULT_CAMERA.bearing,
      });
    }
    threeLayerRef.current?.updateState({
      buildingReveal: 1,
      roadFlowReveal: 1,
      markersReveal: 1,
    });
  }, [skipIntro, mapReady, initialPose]);

  // Animate camera smoothly toward selected road incident
  useEffect(() => {
    threeLayerRef.current?.updateState({
      selectedIncidentId: selectedIncident?.id ?? null,
    });
    const map = mapRef.current;
    if (!map || !mapReady || !selectedIncident) return;

    map.flyTo({
      center: selectedIncident.coordinates,
      zoom: 17.15,
      pitch: 64,
      bearing: -24,
      duration: 1350,
      essential: true,
    });
  }, [selectedIncident, mapReady]);

  // Handle explicit camera commands (including fit-bounds & fly-to global destinations)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !cameraCommand) return;

    switch (cameraCommand.type) {
      case 'reset':
        map.flyTo({
          center: [RNSIT_DEFAULT_CAMERA.lng, RNSIT_DEFAULT_CAMERA.lat],
          zoom: RNSIT_DEFAULT_CAMERA.zoom,
          pitch: RNSIT_DEFAULT_CAMERA.pitch,
          bearing: RNSIT_DEFAULT_CAMERA.bearing,
          duration: 1200,
          essential: true,
        });
        break;
      case 'zoom-in':
        map.easeTo({ zoom: Math.min(18.5, map.getZoom() + 0.8), duration: 360 });
        break;
      case 'zoom-out':
        map.easeTo({ zoom: Math.max(4, map.getZoom() - 0.8), duration: 360 });
        break;
      case 'tilt-up':
        map.easeTo({ pitch: Math.min(74, map.getPitch() + 10), duration: 360 });
        break;
      case 'tilt-down':
        map.easeTo({ pitch: Math.max(0, map.getPitch() - 10), duration: 360 });
        break;
      case 'rotate-left':
        map.easeTo({ bearing: map.getBearing() - 30, duration: 420 });
        break;
      case 'rotate-right':
        map.easeTo({ bearing: map.getBearing() + 30, duration: 420 });
        break;
      case 'fly-to':
        if (cameraCommand.pose) {
          map.flyTo({
            center:
              cameraCommand.pose.lng !== undefined &&
              cameraCommand.pose.lat !== undefined
                ? [cameraCommand.pose.lng, cameraCommand.pose.lat]
                : map.getCenter(),
            zoom: cameraCommand.pose.zoom ?? map.getZoom(),
            pitch: cameraCommand.pose.pitch ?? map.getPitch(),
            bearing: cameraCommand.pose.bearing ?? map.getBearing(),
            duration: 1450,
            essential: true,
          });
        }
        break;
      case 'fit-bounds':
        if (cameraCommand.bounds) {
          const [minLng, minLat, maxLng, maxLat] = cameraCommand.bounds;
          if (Math.abs(maxLng - minLng) < 0.0005 && Math.abs(maxLat - minLat) < 0.0005) {
            map.flyTo({
              center: [(minLng + maxLng) / 2, (minLat + maxLat) / 2],
              zoom: 16.5,
              pitch: 60,
              bearing: -30,
              duration: 1300,
              essential: true,
            });
          } else {
            map.fitBounds(
              [
                [minLng, minLat],
                [maxLng, maxLat],
              ],
              {
                padding: { top: 120, bottom: 130, left: 100, right: 100 },
                pitch: 56,
                bearing: -24,
                maxZoom: 16.8,
                duration: 1350,
              }
            );
          }
        }
        break;
    }
  }, [cameraCommand, mapReady]);

  // Software WebGL flyover step timer
  useEffect(() => {
    if (!flyoverActive || !mapReady) return;
    if (!detectSoftwareWebGL()) return;
    const interval = window.setInterval(() => {
      const map = mapRef.current;
      if (!map) return;
      map.easeTo({
        bearing: map.getBearing() + 12,
        duration: 600,
      });
    }, 650);
    return () => window.clearInterval(interval);
  }, [flyoverActive, mapReady]);

  return (
    <div
      className="relative w-full h-full bg-[#040911]"
      data-testid="digital-twin-canvas"
      data-state={mapReady ? 'ready' : 'initializing'}
      data-buildings-count={buildingStats.count}
      data-osm-live={buildingStats.liveOsm ? 'true' : 'false'}
    >
      <div ref={containerRef} className="w-full h-full" />

      {/* Subtle nocturnal atmospheric horizon mist & edge vignette */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `linear-gradient(to bottom, rgba(7, 25, 38, ${Math.min(0.75, 0.28 + controls.fogIntensity * 0.36).toFixed(2)}) 0%, rgba(5, 16, 26, ${(0.08 + controls.fogIntensity * 0.14).toFixed(2)}) 26%, rgba(4, 9, 17, 0) 56%), radial-gradient(ellipse at 50% 48%, rgba(4, 9, 17, 0) 48%, rgba(3, 7, 14, 0.58) 100%)`,
        }}
      />

      {webglLost && (
        <div
          role="alert"
          className="absolute inset-0 z-30 flex items-center justify-center bg-[#040911]/92 p-6"
        >
          <div className="rp-glass rounded-2xl p-6 max-w-md text-center space-y-3">
            <h2 className="title-2 text-white">Graphics context interrupted</h2>
            <p className="body-6 text-slate-300">
              WebGL rendering paused on this display. Reload the viewport to restore the interactive 3D digital twin.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
