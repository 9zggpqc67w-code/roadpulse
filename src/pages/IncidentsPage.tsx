import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  GitMerge,
  Globe,
  Map as MapIcon,
  Table2,
  XCircle,
} from 'lucide-react';
import { useRoadPulse } from '../context/RoadPulseContext';
import { useAuth } from '../context/AuthContext';
import type {
  DefectCategory,
  IncidentSeverity,
  MaintenanceStatus,
  ReviewStatus,
  RoadIncident,
} from '../types/roadpulse';
import { CorridorMiniMap } from '../components/shared/CorridorMiniMap';
import { RP_EASE } from '../utils/motionPresets';

const CATEGORY_LABELS: Record<DefectCategory, string> = {
  pothole: 'Pothole',
  'surface-crack': 'Surface Crack',
  'road-depression': 'Road Depression',
  'uneven-surface': 'Uneven Surface',
  'surface-deterioration': 'Surface Deterioration',
  other: 'Other',
};

export function IncidentsPage() {
  const { state, updateIncident, mergeIncidents } = useRoadPulse();
  const { user } = useAuth();
  const actor = user?.name ?? 'Demo Operator';
  const role = user?.role ?? 'administrator';

  const [viewMode, setViewMode] = useState<'table' | 'map'>('table');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DefectCategory>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | IncidentSeverity>('all');
  const [reviewFilter, setReviewFilter] = useState<'all' | ReviewStatus>('all');
  const [maintFilter, setMaintFilter] = useState<'all' | MaintenanceStatus>('all');
  const [selectedId, setSelectedId] = useState<string>(state.incidents[0]?.id ?? '');
  const [mergeTargetId, setMergeTargetId] = useState<string>('');

  const filtered = useMemo(
    () =>
      state.incidents.filter((inc) => {
        if (categoryFilter !== 'all' && (inc.category ?? 'other') !== categoryFilter) {
          return false;
        }
        if (severityFilter !== 'all' && inc.severity !== severityFilter) return false;
        if (reviewFilter !== 'all' && (inc.reviewStatus ?? 'unreviewed') !== reviewFilter) {
          return false;
        }
        if (maintFilter !== 'all' && (inc.maintenanceStatus ?? 'open') !== maintFilter) {
          return false;
        }
        return true;
      }),
    [state.incidents, categoryFilter, severityFilter, reviewFilter, maintFilter]
  );

  const selected: RoadIncident | undefined = useMemo(
    () => state.incidents.find((i) => i.id === selectedId) ?? filtered[0],
    [state.incidents, selectedId, filtered]
  );

  const mergeCandidates = useMemo(
    () =>
      selected
        ? state.incidents.filter(
            (i) =>
              i.id !== selected.id &&
              i.reviewStatus !== 'merged' &&
              i.reviewStatus !== 'rejected'
          )
        : [],
    [state.incidents, selected]
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: RP_EASE }}
      className="space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="caption-5 uppercase tracking-[0.14em] text-teal-300/85">
            Surface Anomaly Triage
          </p>
          <h1 className="title-1 text-white mt-1">Incident Management</h1>
          <p className="body-6 text-slate-400 mt-1">
            Inspect detected potholes, fatigue cracks, depressions, and uneven pavement with optical captures, IMU peak impulse, and full verify/reject/merge/resolve workflows.
          </p>
        </div>

        {/* Table / Map Toggle */}
        <div className="flex items-center gap-1 p-1 rounded-xl rp-glass w-fit shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg caption-4 transition-colors ${
              viewMode === 'table'
                ? 'bg-teal-400/20 border border-teal-300/35 text-teal-100'
                : 'text-slate-300 hover:text-white border border-transparent'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Table View</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('map')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg caption-4 transition-colors ${
              viewMode === 'map'
                ? 'bg-teal-400/20 border border-teal-300/35 text-teal-100'
                : 'text-slate-300 hover:text-white border border-transparent'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Map View</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rp-glass rounded-2xl p-4 flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Filter by defect category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'all' | DefectCategory)}
          className="rounded-xl bg-[#071120] border border-white/12 px-3 py-2 caption-4 text-slate-200"
        >
          <option value="all">All Categories</option>
          {(Object.keys(CATEGORY_LABELS) as DefectCategory[]).map((k) => (
            <option key={k} value={k}>
              {CATEGORY_LABELS[k]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by severity"
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value as 'all' | IncidentSeverity)}
          className="rounded-xl bg-[#071120] border border-white/12 px-3 py-2 caption-4 text-slate-200"
        >
          <option value="all">All Severities</option>
          <option value="critical">Critical</option>
          <option value="severe">Severe</option>
          <option value="moderate">Moderate</option>
        </select>

        <select
          aria-label="Filter by review status"
          value={reviewFilter}
          onChange={(e) => setReviewFilter(e.target.value as 'all' | ReviewStatus)}
          className="rounded-xl bg-[#071120] border border-white/12 px-3 py-2 caption-4 text-slate-200"
        >
          <option value="all">All Review States</option>
          <option value="unreviewed">Unreviewed</option>
          <option value="verified">Verified</option>
          <option value="rejected">Rejected</option>
          <option value="merged">Merged</option>
        </select>

        <select
          aria-label="Filter by maintenance status"
          value={maintFilter}
          onChange={(e) => setMaintFilter(e.target.value as 'all' | MaintenanceStatus)}
          className="rounded-xl bg-[#071120] border border-white/12 px-3 py-2 caption-4 text-slate-200"
        >
          <option value="all">All Maintenance States</option>
          <option value="open">Open</option>
          <option value="scheduled">Scheduled</option>
          <option value="in-progress">In Progress</option>
          <option value="completed">Completed</option>
          <option value="verified">Verified</option>
        </select>

        <span className="ml-auto caption-5 text-slate-400 rp-mono">
          Showing {filtered.length} of {state.incidents.length} incidents
        </span>
      </div>

      {/* Main Split: Table or Map + Detailed Incident Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7">
          {viewMode === 'map' ? (
            <div className="rp-glass rounded-2xl p-4 space-y-3">
              <p className="caption-4 text-slate-300">
                Click any spatial marker to inspect optical capture, IMU readings, and triage actions.
              </p>
              <CorridorMiniMap
                roads={state.roads}
                incidents={filtered}
                selectedIncidentId={selected?.id ?? null}
                onSelectIncident={(inc) => setSelectedId(inc.id)}
                heightClass="h-[460px]"
              />
            </div>
          ) : (
            <div className="rp-glass rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-white/[0.03] border-b border-white/10 caption-5 text-slate-400">
                      <th className="py-3 px-4">Incident</th>
                      <th className="py-3 px-3">Category</th>
                      <th className="py-3 px-3">Severity</th>
                      <th className="py-3 px-3">Confidence</th>
                      <th className="py-3 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8 caption-4">
                    {filtered.map((inc) => {
                      const active = inc.id === selected?.id;
                      return (
                        <tr
                          key={inc.id}
                          onClick={() => setSelectedId(inc.id)}
                          className={`cursor-pointer transition-colors ${
                            active ? 'bg-teal-400/10' : 'hover:bg-white/[0.02]'
                          }`}
                        >
                          <td className="py-3 px-4">
                            <p className="text-white font-medium">{inc.title}</p>
                            <p className="caption-5 text-slate-500">
                              {inc.corridorName} · {inc.id}
                            </p>
                          </td>
                          <td className="py-3 px-3 text-slate-300 caption-5">
                            {CATEGORY_LABELS[inc.category ?? 'other']}
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`uppercase caption-5 font-semibold ${
                                inc.severity === 'critical'
                                  ? 'text-red-400'
                                  : inc.severity === 'severe'
                                    ? 'text-orange-400'
                                    : 'text-amber-300'
                              }`}
                            >
                              {inc.severity}
                            </span>
                          </td>
                          <td className="py-3 px-3 rp-mono text-teal-200 caption-5">
                            {inc.confidencePct.toFixed(1)}%
                          </td>
                          <td className="py-3 px-3 caption-5 text-slate-300">
                            {inc.reviewStatus ?? 'unreviewed'} · {inc.maintenanceStatus ?? 'open'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Detailed Inspector Card */}
        {selected && (
          <div className="xl:col-span-5 rp-glass rounded-2xl p-5 space-y-4 h-fit">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="caption-5 uppercase tracking-wider text-teal-300 rp-mono">
                  {selected.id} · {CATEGORY_LABELS[selected.category ?? 'other']}
                </p>
                <h2 className="title-3 text-white mt-0.5">{selected.title}</h2>
                <p className="caption-4 text-slate-400 mt-0.5">
                  {selected.corridorName} ({selected.locality})
                </p>
              </div>
              <Link
                to={`/twin?autostart=1&incident=${selected.id}`}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 bg-teal-400/18 border border-teal-300/35 text-teal-100 caption-5 shrink-0"
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>3D Twin</span>
              </Link>
            </div>

            {selected.imageUrl && (
              <div className="rounded-xl overflow-hidden border border-white/10">
                <img
                  src={selected.imageUrl}
                  alt={selected.title}
                  className="w-full h-44 object-cover"
                />
              </div>
            )}

            <p className="body-6 text-slate-300">{selected.summary}</p>

            {/* Technical Metadata Grid */}
            <div className="grid grid-cols-2 gap-3 py-3 border-y border-white/10 caption-5">
              <div>
                <span className="text-slate-500 block">Coordinates</span>
                <span className="rp-mono text-slate-100">
                  {selected.coordinates[1].toFixed(5)} N, {selected.coordinates[0].toFixed(5)} E
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Survey / Device</span>
                <span className="rp-mono text-slate-200">
                  {selected.surveyId ?? '—'} · {selected.deviceId ?? '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Estimated Dimensions</span>
                <span className="rp-mono text-white">
                  {selected.estimatedDimensions ?? `${selected.affectedAreaSqm} m² · ${selected.depthMm} mm`}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Accelerometer Peak</span>
                <span className="rp-mono text-amber-300">
                  {selected.accelerometerPeakG ?? 0.95} G (Z: {selected.accelerometerZ ?? 15.2} m/s²)
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Confidence / IRI</span>
                <span className="rp-mono text-teal-200">
                  {selected.confidencePct}% · {selected.iriScore} m/km
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Review / Repair</span>
                <span className="text-slate-100 capitalize">
                  {selected.reviewStatus ?? 'unreviewed'} · {selected.maintenanceStatus ?? 'open'}
                </span>
              </div>
            </div>

            {/* Workflow Actions: Verify / Reject / Resolve */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  updateIncident(selected.id, { reviewStatus: 'verified' }, actor, role)
                }
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 bg-emerald-500/18 border border-emerald-400/40 text-emerald-100 hover:bg-emerald-500/28 caption-4"
              >
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Verify</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  updateIncident(selected.id, { reviewStatus: 'rejected' }, actor, role)
                }
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 bg-red-500/15 border border-red-400/35 text-red-200 hover:bg-red-500/25 caption-4"
              >
                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reject</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  updateIncident(
                    selected.id,
                    { reviewStatus: 'verified', maintenanceStatus: 'verified' },
                    actor,
                    role
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 bg-teal-400/18 border border-teal-300/35 text-teal-100 hover:bg-teal-400/28 caption-4"
              >
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Mark Resolved</span>
              </button>
            </div>

            {/* Merge Duplicate Controls */}
            {mergeCandidates.length > 0 && selected.reviewStatus !== 'merged' && (
              <div className="pt-3 border-t border-white/10 space-y-2">
                <p className="caption-5 text-slate-400">Merge duplicate detection into:</p>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Select target incident to merge into"
                    value={mergeTargetId}
                    onChange={(e) => setMergeTargetId(e.target.value)}
                    className="flex-1 rounded-xl bg-[#071120] border border-white/15 px-3 py-1.5 caption-5 text-slate-100"
                  >
                    <option value="">Select primary incident...</option>
                    {mergeCandidates.map((cand) => (
                      <option key={cand.id} value={cand.id}>
                        {cand.title} ({cand.corridorName})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!mergeTargetId}
                    onClick={() => {
                      if (!mergeTargetId) return;
                      mergeIncidents(selected.id, mergeTargetId, actor, role);
                      setMergeTargetId('');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 bg-white/[0.06] border border-white/15 text-slate-200 hover:bg-white/[0.12] disabled:opacity-40 caption-5"
                  >
                    <GitMerge className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Merge</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}
