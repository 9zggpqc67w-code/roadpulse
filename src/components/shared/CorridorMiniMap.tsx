import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Globe } from 'lucide-react';
import type { RoadIncident, RoadSegment, SensorReading } from '../../types/roadpulse';
import { CONDITION_COLORS } from '../../utils/geoMath';

interface CorridorMiniMapProps {
  roads: RoadSegment[];
  incidents: RoadIncident[];
  highlightRoadId?: string;
  selectedIncidentId?: string | null;
  gpsTrack?: SensorReading[];
  heightClass?: string;
  onSelectIncident?: (incident: RoadIncident) => void;
  onSelectRoad?: (road: RoadSegment) => void;
  onPickCoordinates?: (coords: [number, number]) => void;
  pickedCoordinates?: [number, number] | null;
  showFullTwinButton?: boolean;
  fullTwinHref?: string;
  caption?: string;
}

/**
 * Geographically faithful lightweight SVG digital twin preview of RR Nagar corridors,
 * anchored incident markers, and optional GPS telemetry trails.
 * Used across management pages without creating competing WebGL contexts.
 */
export function CorridorMiniMap({
  roads,
  incidents,
  highlightRoadId,
  selectedIncidentId,
  gpsTrack,
  heightClass = 'h-[280px]',
  onSelectIncident,
  onSelectRoad,
  onPickCoordinates,
  pickedCoordinates = null,
  showFullTwinButton = true,
  fullTwinHref = '/twin?autostart=1',
  caption = 'RNSIT & Channasandra · WGS84 spatial projection',
}: CorridorMiniMapProps) {
  const { project, unproject, boundsLabel } = useMemo(() => {
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;

    for (const r of roads) {
      for (const [lng, lat] of r.coordinates) {
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }

    if (!Number.isFinite(minLng)) {
      minLng = 77.508;
      maxLng = 77.530;
      minLat = 12.893;
      maxLat = 12.912;
    }

    // Include nearby incidents within the corridor extent without letting distant global uploads crush zoom
    const centerLng = (minLng + maxLng) / 2;
    const centerLat = (minLat + maxLat) / 2;
    for (const inc of incidents) {
      const [lng, lat] = inc.coordinates;
      if (Math.abs(lng - centerLng) < 0.08 && Math.abs(lat - centerLat) < 0.08) {
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }

    const padLng = Math.max(0.001, (maxLng - minLng) * 0.08);
    const padLat = Math.max(0.001, (maxLat - minLat) * 0.08);
    minLng -= padLng;
    maxLng += padLng;
    minLat -= padLat;
    maxLat += padLat;

    const proj = (lng: number, lat: number): [number, number] => {
      const x = ((lng - minLng) / Math.max(0.0001, maxLng - minLng)) * 600;
      const y = (1 - (lat - minLat) / Math.max(0.0001, maxLat - minLat)) * 360;
      return [Number(x.toFixed(1)), Number(y.toFixed(1))];
    };

    const unproj = (x: number, y: number): [number, number] => {
      const lng = minLng + (x / 600) * Math.max(0.0001, maxLng - minLng);
      const lat = minLat + (1 - y / 360) * Math.max(0.0001, maxLat - minLat);
      return [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
    };

    return {
      project: proj,
      unproject: unproj,
      boundsLabel: `${((minLat + maxLat) / 2).toFixed(4)} N, ${((minLng + maxLng) / 2).toFixed(4)} E`,
    };
  }, [roads, incidents]);

  const gpsPolyline = useMemo(() => {
    if (!gpsTrack || gpsTrack.length < 2) return '';
    return gpsTrack
      .map((pt) => {
        const [x, y] = project(pt.longitude, pt.latitude);
        return `${x},${y}`;
      })
      .join(' ');
  }, [gpsTrack, project]);

  return (
    <div
      className={`relative w-full ${heightClass} rounded-xl border border-white/10 bg-[#050c17] overflow-hidden`}
    >
      {/* Subtle atmospheric radar grid */}
      <svg
        viewBox="0 0 600 360"
        preserveAspectRatio="xMidYMid meet"
        className={`w-full h-full block ${onPickCoordinates ? 'cursor-crosshair' : ''}`}
        role="img"
        aria-label="RNSIT and Channasandra monitored road network preview"
        onClick={(e) => {
          if (!onPickCoordinates) return;
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const svgX = ((e.clientX - rect.left) / rect.width) * 600;
          const svgY = ((e.clientY - rect.top) / rect.height) * 360;
          onPickCoordinates(unproject(svgX, svgY));
        }}
      >
        <defs>
          <radialGradient id="rpMiniGlow" cx="50%" cy="50%" r="60%">
            <stop offset="0%" stopColor="#0f293a" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#040911" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="600" height="360" fill="url(#rpMiniGlow)" />

        {/* Subtle coordinate grid */}
        {[1, 2, 3, 4, 5].map((i) => (
          <line
            key={`v-${i}`}
            x1={i * 100}
            y1={0}
            x2={i * 100}
            y2={360}
            stroke="rgba(148, 226, 213, 0.06)"
            strokeWidth="1"
          />
        ))}
        {[1, 2, 3].map((i) => (
          <line
            key={`h-${i}`}
            x1={0}
            y1={i * 90}
            x2={600}
            y2={i * 90}
            stroke="rgba(148, 226, 213, 0.06)"
            strokeWidth="1"
          />
        ))}

        {/* Road Corridors */}
        {roads.map((road) => {
          const pts = road.coordinates
            .map(([lng, lat]) => project(lng, lat).join(','))
            .join(' ');
          const isHighlighted = highlightRoadId === road.id;
          const dimmed = Boolean(highlightRoadId && !isHighlighted);
          const color = CONDITION_COLORS[road.condition];

          return (
            <g
              key={road.id}
              onClick={() => onSelectRoad?.(road)}
              className={onSelectRoad ? 'cursor-pointer' : undefined}
            >
              <polyline
                points={pts}
                fill="none"
                stroke={color}
                strokeWidth={isHighlighted ? 9 : 6}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={dimmed ? 0.12 : 0.22}
              />
              <polyline
                points={pts}
                fill="none"
                stroke={color}
                strokeWidth={isHighlighted ? 3.2 : 2.1}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={dimmed ? 0.28 : 0.95}
              >
                <title>{`${road.name} (${road.condition})`}</title>
              </polyline>
            </g>
          );
        })}

        {/* Optional GPS Telemetry Trail */}
        {gpsPolyline && (
          <polyline
            points={gpsPolyline}
            fill="none"
            stroke="#38f2c8"
            strokeWidth="2.4"
            strokeDasharray="5 4"
            opacity="0.9"
          />
        )}

        {/* Incident Markers */}
        {incidents
          .filter((i) => i.reviewStatus !== 'rejected' && i.reviewStatus !== 'merged')
          .map((inc) => {
            const [cx, cy] = project(inc.coordinates[0], inc.coordinates[1]);
            const isSelected = selectedIncidentId === inc.id;
            const fill =
              inc.severity === 'critical'
                ? '#ef4444'
                : inc.severity === 'severe'
                  ? '#f97316'
                  : '#f59e0b';
            return (
              <g
                key={inc.id}
                onClick={() => onSelectIncident?.(inc)}
                className={onSelectIncident ? 'cursor-pointer' : undefined}
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSelected ? 12 : 8}
                  fill={fill}
                  opacity={isSelected ? 0.34 : 0.22}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSelected ? 5 : 3.6}
                  fill={fill}
                  stroke="#ffffff"
                  strokeWidth={isSelected ? 1.5 : 0.8}
                >
                  <title>{`${inc.title} · ${inc.severity} (IRI ${inc.iriScore})`}</title>
                </circle>
              </g>
            );
          })}
        {/* Optional Picked Coordinate Crosshair */}
        {pickedCoordinates && (() => {
          const [px, py] = project(pickedCoordinates[0], pickedCoordinates[1]);
          return (
            <g className="pointer-events-none">
              <circle cx={px} cy={py} r={14} fill="#2dd4bf" opacity={0.22} />
              <circle
                cx={px}
                cy={py}
                r={5.5}
                fill="#2dd4bf"
                stroke="#04101c"
                strokeWidth={1.8}
              />
              <line x1={px - 10} y1={py} x2={px + 10} y2={py} stroke="#99f6e4" strokeWidth={1.1} />
              <line x1={px} y1={py - 10} x2={px} y2={py + 10} stroke="#99f6e4" strokeWidth={1.1} />
            </g>
          );
        })()}
      </svg>

      {/* Bottom caption + full-screen twin CTA */}
      <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 pointer-events-none">
        <div className="px-2.5 py-1 rounded-lg bg-[#040911]/85 border border-white/10 caption-5 text-slate-300 truncate">
          <span>{caption}</span>
          <span className="hidden sm:inline text-slate-500"> · </span>
          <span className="hidden sm:inline rp-mono text-teal-200/80">
            {boundsLabel}
          </span>
        </div>

        {showFullTwinButton && (
          <Link
            to={fullTwinHref}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 bg-teal-400/18 border border-teal-300/35 text-teal-100 hover:bg-teal-400/28 button-xsm whitespace-nowrap transition-colors"
          >
            <Globe className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Full-Screen Twin</span>
          </Link>
        )}
      </div>
    </div>
  );
}
