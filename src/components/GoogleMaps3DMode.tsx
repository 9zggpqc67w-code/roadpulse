import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AltitudeMode,
  APIProvider,
  Pin,
} from '@vis.gl/react-google-maps';
import {
  Map3D,
  MapMode,
  Marker3D,
  Polyline3D,
  useMap3D,
  type Map3DCameraChangedEvent,
} from '@vis.gl/react-google-maps/3d';
import type {
  CameraPose,
  LayerControls,
  RoadIncident,
  RoadSegment,
} from '../types/roadpulse';
import { RNSIT_DEFAULT_CAMERA } from '../data/rrNagarData';
import { CONDITION_COLORS } from '../utils/geoMath';
import type { MapCameraCommand } from './MapLibreDigitalTwin';

interface GoogleMaps3DModeProps {
  roads: RoadSegment[];
  incidents: RoadIncident[];
  controls: LayerControls;
  selectedIncident: RoadIncident | null;
  onSelectIncident: (incident: RoadIncident | null) => void;
  flyoverActive: boolean;
  onStopFlyover: () => void;
  cameraCommand: MapCameraCommand | null;
  initialPose?: CameraPose;
  onCameraTelemetry?: (pose: CameraPose) => void;
}

const RNSIT_3D_INITIAL = {
  center: {
    lat: RNSIT_DEFAULT_CAMERA.lat,
    lng: RNSIT_DEFAULT_CAMERA.lng,
    altitude: 840,
  },
  range: 920,
  heading: ((RNSIT_DEFAULT_CAMERA.bearing % 360) + 360) % 360,
  tilt: RNSIT_DEFAULT_CAMERA.pitch,
  roll: 0,
};

function zoomToRange(zoom: number): number {
  return Math.max(240, Math.min(4800, 80 * Math.pow(2, 19.6 - zoom)));
}

function Map3DCameraController({
  selectedIncident,
  flyoverActive,
  cameraCommand,
}: {
  selectedIncident: RoadIncident | null;
  flyoverActive: boolean;
  cameraCommand: MapCameraCommand | null;
}) {
  const map3d = useMap3D();

  useEffect(() => {
    if (!map3d || !selectedIncident) return;
    try {
      map3d.flyCameraTo({
        endCamera: {
          center: {
            lat: selectedIncident.coordinates[1],
            lng: selectedIncident.coordinates[0],
            altitude: 845,
          },
          range: 460,
          tilt: 64,
          heading: 332,
        },
        durationMillis: 1400,
      });
    } catch {
      // Safe guard if WebGL3D instance is initializing
    }
  }, [map3d, selectedIncident]);

  useEffect(() => {
    if (!map3d) return;
    try {
      if (flyoverActive) {
        map3d.flyCameraAround({
          camera: {
            center: map3d.center ?? RNSIT_3D_INITIAL.center,
            range: 980,
            tilt: 60,
            heading: map3d.heading ?? RNSIT_3D_INITIAL.heading,
          },
          durationMillis: 28000,
          repeatCount: 2,
        });
      } else {
        map3d.stopCameraAnimation();
      }
    } catch {
      // Safe guard if animation controller is unavailable
    }
  }, [map3d, flyoverActive]);

  useEffect(() => {
    if (!map3d || !cameraCommand) return;
    try {
      const currentCenter = map3d.center ?? RNSIT_3D_INITIAL.center;
      const currentRange = map3d.range ?? RNSIT_3D_INITIAL.range;
      const currentTilt = map3d.tilt ?? RNSIT_3D_INITIAL.tilt;
      const currentHeading = map3d.heading ?? RNSIT_3D_INITIAL.heading;

      switch (cameraCommand.type) {
        case 'reset':
          map3d.flyCameraTo({
            endCamera: RNSIT_3D_INITIAL,
            durationMillis: 1100,
          });
          break;
        case 'zoom-in':
          map3d.flyCameraTo({
            endCamera: {
              center: currentCenter,
              range: Math.max(240, currentRange * 0.72),
              tilt: currentTilt,
              heading: currentHeading,
            },
            durationMillis: 450,
          });
          break;
        case 'zoom-out':
          map3d.flyCameraTo({
            endCamera: {
              center: currentCenter,
              range: Math.min(4800, currentRange * 1.35),
              tilt: currentTilt,
              heading: currentHeading,
            },
            durationMillis: 450,
          });
          break;
        case 'tilt-up':
          map3d.flyCameraTo({
            endCamera: {
              center: currentCenter,
              range: currentRange,
              tilt: Math.min(78, currentTilt + 10),
              heading: currentHeading,
            },
            durationMillis: 400,
          });
          break;
        case 'tilt-down':
          map3d.flyCameraTo({
            endCamera: {
              center: currentCenter,
              range: currentRange,
              tilt: Math.max(15, currentTilt - 10),
              heading: currentHeading,
            },
            durationMillis: 400,
          });
          break;
        case 'rotate-left':
          map3d.flyCameraTo({
            endCamera: {
              center: currentCenter,
              range: currentRange,
              tilt: currentTilt,
              heading: currentHeading - 30,
            },
            durationMillis: 450,
          });
          break;
        case 'rotate-right':
          map3d.flyCameraTo({
            endCamera: {
              center: currentCenter,
              range: currentRange,
              tilt: currentTilt,
              heading: currentHeading + 30,
            },
            durationMillis: 450,
          });
          break;
        case 'fly-to':
          if (cameraCommand.pose) {
            map3d.flyCameraTo({
              endCamera: {
                center: {
                  lat: cameraCommand.pose.lat ?? RNSIT_DEFAULT_CAMERA.lat,
                  lng: cameraCommand.pose.lng ?? RNSIT_DEFAULT_CAMERA.lng,
                  altitude: 840,
                },
                range:
                  cameraCommand.pose.zoom !== undefined
                    ? zoomToRange(cameraCommand.pose.zoom)
                    : 920,
                tilt: cameraCommand.pose.pitch ?? 60,
                heading: ((cameraCommand.pose.bearing ?? -30) + 360) % 360,
              },
              durationMillis: 1200,
            });
          }
          break;
        case 'fit-bounds':
          if (cameraCommand.bounds) {
            const [west, south, east, north] = cameraCommand.bounds;
            const centerLat = (south + north) / 2;
            const centerLng = (west + east) / 2;
            const spanDeg = Math.max(Math.abs(north - south), Math.abs(east - west));
            const approxRange = Math.max(520, Math.min(4800, spanDeg * 140000));
            map3d.flyCameraTo({
              endCamera: {
                center: {
                  lat: centerLat,
                  lng: centerLng,
                  altitude: 840,
                },
                range: approxRange,
                tilt: 56,
                heading: currentHeading,
              },
              durationMillis: 1250,
            });
          }
          break;
      }
    } catch {
      // Safe guard
    }
  }, [map3d, cameraCommand]);

  return null;
}

export function GoogleMaps3DMode({
  roads,
  incidents,
  controls,
  selectedIncident,
  onSelectIncident,
  flyoverActive,
  onStopFlyover,
  cameraCommand,
  initialPose,
  onCameraTelemetry,
}: GoogleMaps3DModeProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const [mapMode, setMapMode] = useState<MapMode>(MapMode.HYBRID);
  const [loadError, setLoadError] = useState<string | null>(null);
  const telemetryRef = useRef(onCameraTelemetry);
  telemetryRef.current = onCameraTelemetry;

  const initialCamera = initialPose
    ? {
        center: {
          lat: initialPose.lat,
          lng: initialPose.lng,
          altitude: 840,
        },
        range: zoomToRange(initialPose.zoom),
        heading: ((initialPose.bearing % 360) + 360) % 360,
        tilt: Math.max(15, Math.min(78, initialPose.pitch)),
      }
    : RNSIT_3D_INITIAL;

  const handleCameraChange = useCallback((ev: Map3DCameraChangedEvent) => {
    const detail = ev.detail;
    if (!detail?.center) return;
    const range = detail.range ?? 920;
    const approxZoom = Math.max(
      11,
      Math.min(18.5, 19.6 - Math.log2(Math.max(120, range) / 80))
    );
    telemetryRef.current?.({
      lng: Number(detail.center.lng.toFixed(5)),
      lat: Number(detail.center.lat.toFixed(5)),
      zoom: Number(approxZoom.toFixed(2)),
      pitch: Math.round(detail.tilt ?? 60),
      bearing: Math.round((((detail.heading ?? 0) % 360) + 360) % 360),
    });
  }, []);

  if (!apiKey) {
    return (
      <div
        data-testid="google-3d-canvas"
        data-state="missing-key"
        className="w-full h-full flex items-center justify-center bg-[#040911] p-6"
      >
        <div className="rp-glass rounded-2xl p-6 max-w-md text-center space-y-3">
          <h2 className="title-2 text-white">Google Maps 3D mode unavailable</h2>
          <p className="body-6 text-slate-300">
            Configure the Google Maps API key to explore RNSIT, Channasandra and global locations with Photorealistic 3D Tiles.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="google-3d-canvas"
      data-state={loadError ? 'error' : 'ready'}
      className="relative w-full h-full bg-[#040911]"
      onPointerDown={() => {
        if (flyoverActive) onStopFlyover();
      }}
    >
      {/* Subtle Google 3D surface mode toggle positioned cleanly above bottom dock */}
      <div className="absolute bottom-24 right-4 md:right-6 z-20 flex items-center gap-1 p-1 rounded-xl rp-glass">
        <button
          type="button"
          onClick={() => setMapMode(MapMode.HYBRID)}
          className={`px-3 py-1.5 rounded-lg button-xsm whitespace-nowrap shrink-0 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300 ${
            mapMode === MapMode.HYBRID
              ? 'bg-teal-400/20 text-teal-200 border border-teal-300/35'
              : 'text-slate-300 hover:text-white border border-transparent'
          }`}
        >
          Hybrid labels
        </button>
        <button
          type="button"
          onClick={() => setMapMode(MapMode.SATELLITE)}
          className={`px-3 py-1.5 rounded-lg button-xsm whitespace-nowrap shrink-0 transition-colors duration-300 rp-transition focus-visible:outline-2 focus-visible:outline-teal-300 ${
            mapMode === MapMode.SATELLITE
              ? 'bg-teal-400/20 text-teal-200 border border-teal-300/35'
              : 'text-slate-300 hover:text-white border border-transparent'
          }`}
        >
          Pure satellite
        </button>
      </div>

      <APIProvider
        apiKey={apiKey}
        version="beta"
        libraries={['maps3d', 'marker']}
        language="en"
        region="IN"
        onError={() =>
          setLoadError(
            'Photorealistic 3D Tiles could not initialize on this device. Switch back to Digital Twin mode to continue.'
          )
        }
      >
        <Map3D
          id="roadpulse-google-3d"
          style={{ width: '100%', height: '100%' }}
          mode={mapMode}
          defaultCenter={initialCamera.center}
          defaultRange={initialCamera.range}
          defaultHeading={initialCamera.heading}
          defaultTilt={initialCamera.tilt}
          defaultRoll={0}
          defaultUIDisabled
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          onCameraChanged={handleCameraChange}
        >
          <Map3DCameraController
            selectedIncident={selectedIncident}
            flyoverActive={flyoverActive}
            cameraCommand={cameraCommand}
          />

          {controls.roadsVisible &&
            roads.map((road) => (
              <Polyline3D
                key={road.id}
                altitudeMode={AltitudeMode.CLAMP_TO_GROUND}
                strokeColor={CONDITION_COLORS[road.condition]}
                strokeWidth={road.roadClass === 'arterial' ? 7 : 4.5}
                path={road.coordinates.map(([lng, lat]) => ({ lat, lng }))}
              />
            ))}

          {controls.incidentsVisible &&
            incidents.map((incident) => {
              const color =
                incident.severity === 'critical'
                  ? '#ef4444'
                  : incident.severity === 'severe'
                    ? '#f97316'
                    : '#f59e0b';
              const isSelected = selectedIncident?.id === incident.id;
              return (
                <Marker3D
                  key={incident.id}
                  position={{
                    lat: incident.coordinates[1],
                    lng: incident.coordinates[0],
                    altitude: isSelected ? 42 : 28,
                  }}
                  altitudeMode={AltitudeMode.RELATIVE_TO_GROUND}
                  extruded
                  title={incident.title}
                  onClick={() => onSelectIncident(incident)}
                >
                  <Pin
                    background={color}
                    borderColor="#ffffff"
                    glyphColor="#040911"
                    scale={isSelected ? 1.35 : 1.0}
                  />
                </Marker3D>
              );
            })}
        </Map3D>
      </APIProvider>

      {loadError && (
        <div
          role="alert"
          className="absolute inset-0 z-30 flex items-center justify-center bg-[#040911]/88 p-6"
        >
          <div className="rp-glass rounded-2xl p-6 max-w-md text-center space-y-2">
            <h2 className="title-2 text-white">3D exploration unavailable</h2>
            <p className="body-6 text-slate-300">{loadError}</p>
          </div>
        </div>
      )}
    </div>
  );
}
