import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowLeft, Globe, Save } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useRoadPulse } from '../context/RoadPulseContext';
import { useAuth } from '../context/AuthContext';
import type { RoadSegment } from '../types/roadpulse';
import { CorridorMiniMap } from '../components/shared/CorridorMiniMap';
import { CONDITION_COLORS } from '../utils/geoMath';
import { RP_EASE } from '../utils/motionPresets';

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'rgba(6, 15, 27, 0.96)',
  border: '1px solid rgba(148, 226, 213, 0.24)',
  borderRadius: '10px',
  fontSize: '12px',
  color: '#e2e8f0',
};

export function RoadDetailPage() {
  const { roadId } = useParams<{ roadId: string }>();
  const { state, predictions, updateRoadSegment } = useRoadPulse();
  const { user } = useAuth();

  const road = useMemo(
    () => state.roads.find((r) => r.id === roadId) ?? state.roads[0],
    [state.roads, roadId]
  );

  const [surface, setSurface] = useState<NonNullable<RoadSegment['surfaceMaterial']>>(
    road?.surfaceMaterial ?? 'Bituminous Concrete'
  );
  const [savedNotice, setSavedNotice] = useState(false);

  const roadIncidents = useMemo(
    () =>
      road
        ? state.incidents.filter(
            (i) =>
              i.corridorId === road.id &&
              i.reviewStatus !== 'rejected' &&
              i.reviewStatus !== 'merged'
          )
        : [],
    [state.incidents, road]
  );

  const prediction = useMemo(
    () => predictions.find((p) => p.roadSegmentId === road?.id),
    [predictions, road]
  );

  if (!road) {
    return (
      <div className="rp-glass rounded-2xl p-8 text-center">
        <p className="body-5 text-slate-300">Road segment not found.</p>
        <Link to="/roads" className="caption-4 text-teal-300 underline mt-2 inline-block">
          Return to Road Inventory
        </Link>
      </div>
    );
  }

  const handleSaveMaterial = () => {
    updateRoadSegment(
      road.id,
      { surfaceMaterial: surface },
      user?.name ?? 'Demo Operator',
      user?.role ?? 'administrator'
    );
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: RP_EASE }}
      className="space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <Link
            to="/roads"
            className="inline-flex items-center gap-1.5 caption-4 text-teal-300 hover:text-teal-200 mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Road Inventory</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="title-1 text-white">{road.name}</h1>
            <span
              className="caption-4 capitalize font-semibold"
              style={{ color: CONDITION_COLORS[road.condition] }}
            >
              · {road.condition}
            </span>
          </div>
          <p className="body-6 text-slate-400 mt-1">
            {road.zone} · {road.roadClass} corridor · {road.lengthKm.toFixed(2)} km · {road.lanes} lanes · ID{' '}
            <span className="rp-mono text-slate-300">{road.id}</span>
          </p>
        </div>

        <Link
          to={`/twin?autostart=1&road=${road.id}`}
          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/30 button-xsm shrink-0"
        >
          <Globe className="w-4 h-4" aria-hidden="true" />
          <span>Fly To Segment in 3D Twin</span>
        </Link>
      </div>

      {/* Segment Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Current Health Score</p>
          <p className="text-2xl font-semibold text-teal-300 rp-mono mt-1">
            {road.healthScore ?? '—'}/100
          </p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Measured Roughness</p>
          <p className="text-2xl font-semibold text-white rp-mono mt-1">
            {road.iriScore > 0 ? `${road.iriScore.toFixed(2)}` : '—'}
            <span className="caption-5 text-slate-400"> m/km</span>
          </p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Active Incidents</p>
          <p className="text-2xl font-semibold text-amber-300 rp-mono mt-1">
            {roadIncidents.length}
          </p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Last Survey</p>
          <p className="title-3 text-white rp-mono mt-1.5">
            {road.lastSurveyDate ?? 'Pending'}
          </p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Est. Remaining Life</p>
          <p className="text-2xl font-semibold text-cyan-200 rp-mono mt-1">
            {prediction ? `${prediction.remainingServiceMonths} mo` : '—'}
          </p>
        </div>
      </div>

      {/* Historical Chart + Map Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 rp-glass rounded-2xl p-5 space-y-3">
          <div>
            <h2 className="title-3 text-white">6-Month Health & IRI History</h2>
            <p className="caption-4 text-slate-400">
              Historical pavement condition progression across periodic inspection passes
            </p>
          </div>
          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={road.historicalScores ?? []}
                margin={{ top: 10, right: 12, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 226, 213, 0.08)" />
                <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="left" domain={[0, 100]} tick={{ fill: '#2ee6c5', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="right" orientation="right" domain={[0, 10]} tick={{ fill: '#f59e0b', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Line yAxisId="left" type="monotone" dataKey="healthScore" name="Health Score" stroke="#2ee6c5" strokeWidth={2.2} />
                <Line yAxisId="right" type="monotone" dataKey="iri" name="IRI (m/km)" stroke="#f59e0b" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5 rp-glass rounded-2xl p-5 space-y-3">
          <div>
            <h2 className="title-3 text-white">Corridor Spatial Alignment</h2>
            <p className="caption-4 text-slate-400">
              Highlighted polyline with {roadIncidents.length} anchored surface anomalies
            </p>
          </div>
          <CorridorMiniMap
            roads={state.roads}
            incidents={roadIncidents}
            highlightRoadId={road.id}
            heightClass="h-[270px]"
            fullTwinHref={`/twin?autostart=1&road=${road.id}`}
            caption={`${road.name} · ${road.lengthKm.toFixed(2)} km`}
          />
        </div>
      </div>

      {/* Surface Metadata Editor + Associated Incidents */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rp-glass rounded-2xl p-5 space-y-4">
          <h2 className="title-3 text-white">Pavement Specification</h2>
          <div className="space-y-3">
            <div>
              <label className="caption-5 text-slate-400 block mb-1">Surface Material</label>
              <select
                value={surface}
                onChange={(e) =>
                  setSurface(e.target.value as NonNullable<RoadSegment['surfaceMaterial']>)
                }
                className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
              >
                <option value="Bituminous Concrete">Bituminous Concrete</option>
                <option value="Dense Bituminous Macadam">Dense Bituminous Macadam</option>
                <option value="Cement Concrete">Cement Concrete</option>
                <option value="Mastic Asphalt">Mastic Asphalt</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3 caption-4 pt-2 border-t border-white/8">
              <div>
                <span className="text-slate-500 block caption-5">Avg Daily Traffic</span>
                <span className="rp-mono text-white">
                  {(road.avgDailyTraffic ?? 14500).toLocaleString()} veh/day
                </span>
              </div>
              <div>
                <span className="text-slate-500 block caption-5">Last Maintenance</span>
                <span className="rp-mono text-white">
                  {road.lastMaintenanceDate ?? 'Not recorded'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSaveMaterial}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/30 button-xsm"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{savedNotice ? 'Saved to Inventory' : 'Update Pavement Spec'}</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 rp-glass rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="title-3 text-white">
              Incidents Along {road.name} ({roadIncidents.length})
            </h2>
            <Link to="/incidents" className="caption-4 text-teal-300 hover:text-teal-200">
              Manage All
            </Link>
          </div>
          <div className="divide-y divide-white/8">
            {roadIncidents.map((inc) => (
              <div key={inc.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="body-6 text-white font-medium truncate">{inc.title}</p>
                  <p className="caption-5 text-slate-400">
                    {inc.severity.toUpperCase()} · IRI {inc.iriScore} · {inc.depthMm} mm depth · {inc.maintenanceStatus ?? 'open'}
                  </p>
                </div>
                <Link
                  to={`/twin?autostart=1&incident=${inc.id}`}
                  className="caption-4 text-teal-300 hover:text-teal-200 shrink-0"
                >
                  Inspect 3D
                </Link>
              </div>
            ))}
            {roadIncidents.length === 0 && (
              <p className="caption-4 text-slate-500 py-6 text-center">
                No open anomalies currently recorded along this segment.
              </p>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
