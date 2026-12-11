import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowLeftRight,
  CheckCircle2,
  ClipboardList,
  Globe,
  Plus,
  X,
} from 'lucide-react';
import { useRoadPulse } from '../context/RoadPulseContext';
import { useAuth } from '../context/AuthContext';
import type { Survey, SurveyStatus } from '../types/roadpulse';
import { RP_EASE } from '../utils/motionPresets';

const STATUS_STYLE: Record<SurveyStatus, string> = {
  planned: 'text-slate-300',
  active: 'text-cyan-300',
  completed: 'text-teal-300',
  reviewed: 'text-emerald-300',
};

export function SurveysPage() {
  const { state, createSurvey, updateSurveyStatus } = useRoadPulse();
  const { user } = useAuth();
  const actor = user?.name ?? 'Demo Operator';
  const role = user?.role ?? 'administrator';

  const [statusFilter, setStatusFilter] = useState<'all' | SurveyStatus>('all');
  const [selectedSurveyId, setSelectedSurveyId] = useState<string>(
    state.surveys[0]?.id ?? ''
  );
  const [compareA, setCompareA] = useState<string>(state.surveys[0]?.id ?? '');
  const [compareB, setCompareB] = useState<string>(
    state.surveys.find((s, i) => i > 0 && s.roadSegmentId === state.surveys[0]?.roadSegmentId)?.id ??
      state.surveys[1]?.id ??
      ''
  );
  const [showCompare, setShowCompare] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create form state
  const [title, setTitle] = useState('');
  const [roadId, setRoadId] = useState(state.roads[0]?.id ?? 'drv-west-rnsit');
  const [deviceId, setDeviceId] = useState(state.devices[0]?.id ?? '');
  const [operatorName, setOperatorName] = useState(actor);
  const [surveyDate, setSurveyDate] = useState(new Date().toISOString().slice(0, 10));
  const [startLocation, setStartLocation] = useState('RNSIT Main Gate');
  const [endLocation, setEndLocation] = useState('Channasandra Cross');
  const [notes, setNotes] = useState('');

  const filteredSurveys = useMemo(
    () =>
      state.surveys.filter(
        (s) => statusFilter === 'all' || s.status === statusFilter
      ),
    [state.surveys, statusFilter]
  );

  const selectedSurvey: Survey | undefined = useMemo(
    () =>
      state.surveys.find((s) => s.id === selectedSurveyId) ?? state.surveys[0],
    [state.surveys, selectedSurveyId]
  );

  const selectedReadings = useMemo(() => {
    if (!selectedSurvey) return [];
    return state.sensorReadings
      .filter((r) => r.surveyId === selectedSurvey.id)
      .slice(0, 8);
  }, [state.sensorReadings, selectedSurvey]);

  const selectedDefects = useMemo(() => {
    if (!selectedSurvey) return [];
    return state.incidents.filter(
      (i) =>
        i.surveyId === selectedSurvey.id ||
        selectedSurvey.detectedDefectIds.includes(i.id)
    );
  }, [state.incidents, selectedSurvey]);

  const surveyA = state.surveys.find((s) => s.id === compareA);
  const surveyB = state.surveys.find((s) => s.id === compareB);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const road = state.roads.find((r) => r.id === roadId) ?? state.roads[0];
    const dev = state.devices.find((d) => d.id === deviceId) ?? state.devices[0];
    const created = createSurvey(
      {
        title: title.trim(),
        area: road.zone,
        roadSegmentId: road.id,
        roadSegmentName: road.name,
        deviceId: dev?.id ?? 'dev-rp-edge-01',
        deviceName: dev?.name ?? 'RRN Rover Unit 01',
        operatorName: operatorName.trim() || actor,
        surveyDate,
        status: 'planned',
        startLocation: startLocation.trim(),
        endLocation: endLocation.trim(),
        distanceKm: road.lengthKm,
        routeCoordinates: road.coordinates,
        notes: notes.trim() || 'Scheduled multi-sensor inspection pass.',
      },
      actor,
      role
    );
    setSelectedSurveyId(created.id);
    setTitle('');
    setNotes('');
    setShowCreateModal(false);
  };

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
            Field Inspection Passes
          </p>
          <h1 className="title-1 text-white mt-1">Survey Management</h1>
          <p className="body-6 text-slate-400 mt-1">
            Schedule corridor runs, advance inspection status, compare historical passes side-by-side, and project completed survey routes onto the 3D Digital Twin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCompare((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 border button-xsm transition-colors ${
              showCompare
                ? 'bg-cyan-400/20 border-cyan-300/45 text-cyan-100'
                : 'bg-white/[0.04] border-white/12 text-slate-200 hover:bg-white/[0.08]'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Compare Surveys</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/30 button-xsm"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>New Survey</span>
          </button>
        </div>
      </div>

      {/* Side-by-side Survey Comparison Panel */}
      {showCompare && (
        <section className="rp-glass rounded-2xl p-5 border border-cyan-300/25 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="title-3 text-white">Side-by-Side Survey Comparison</h2>
              <p className="caption-4 text-slate-400">
                Compare roughness progression and defect counts between two survey passes.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Baseline survey"
                value={compareA}
                onChange={(e) => setCompareA(e.target.value)}
                className="rounded-xl bg-[#071120] border border-white/15 px-3 py-1.5 caption-4 text-slate-100"
              >
                {state.surveys.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.surveyDate})
                  </option>
                ))}
              </select>
              <span className="caption-4 text-slate-500">vs</span>
              <select
                aria-label="Comparison survey"
                value={compareB}
                onChange={(e) => setCompareB(e.target.value)}
                className="rounded-xl bg-[#071120] border border-white/15 px-3 py-1.5 caption-4 text-slate-100"
              >
                {state.surveys.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.surveyDate})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {surveyA && surveyB && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <CompareColumn label="Survey A" survey={surveyA} />
              <CompareColumn label="Survey B" survey={surveyB} />
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-2.5">
                <p className="caption-5 uppercase tracking-wider text-cyan-300">
                  Measured Delta (A − B)
                </p>
                <div className="space-y-2 caption-4">
                  <div className="flex justify-between">
                    <span className="text-slate-400">IRI Delta</span>
                    <span className="rp-mono text-white">
                      {(surveyA.avgIri - surveyB.avgIri >= 0 ? '+' : '')}
                      {(surveyA.avgIri - surveyB.avgIri).toFixed(2)} m/km
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Defects Delta</span>
                    <span className="rp-mono text-white">
                      {surveyA.detectedDefectIds.length - surveyB.detectedDefectIds.length >= 0 ? '+' : ''}
                      {surveyA.detectedDefectIds.length - surveyB.detectedDefectIds.length}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Sensor Samples</span>
                    <span className="rp-mono text-teal-200">
                      {surveyA.readingsCount} vs {surveyB.readingsCount}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Same Corridor?</span>
                    <span className="text-slate-200">
                      {surveyA.roadSegmentId === surveyB.roadSegmentId ? 'Yes (Direct trend)' : 'Cross-corridor'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'planned', 'active', 'completed', 'reviewed'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 rounded-xl caption-4 capitalize border transition-colors ${
              statusFilter === st
                ? 'bg-teal-400/20 border-teal-300/40 text-teal-100'
                : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {/* Main Split: Surveys List + Survey Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 space-y-3">
          {filteredSurveys.map((srv) => {
            const isSelected = srv.id === selectedSurvey?.id;
            return (
              <div
                key={srv.id}
                onClick={() => setSelectedSurveyId(srv.id)}
                className={`rp-glass rounded-2xl p-4 cursor-pointer transition-colors border ${
                  isSelected
                    ? 'border-teal-300/45 bg-teal-400/[0.06]'
                    : 'border-white/10 hover:border-white/20'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <ClipboardList className="w-4 h-4 text-teal-300 shrink-0" aria-hidden="true" />
                      <h3 className="title-4 text-white">{srv.title}</h3>
                      <span className={`caption-5 uppercase font-semibold ${STATUS_STYLE[srv.status]}`}>
                        · {srv.status}
                      </span>
                    </div>
                    <p className="caption-5 text-slate-400 mt-1">
                      {srv.roadSegmentName} · {srv.deviceName} · Operator {srv.operatorName} · {srv.surveyDate}
                    </p>
                  </div>
                  <div className="text-right rp-mono caption-5 text-slate-300">
                    <div>{srv.distanceKm.toFixed(2)} km</div>
                    <div className="text-teal-200">
                      {srv.avgIri > 0 ? `IRI ${srv.avgIri.toFixed(2)}` : 'Pending pass'}
                    </div>
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-white/8 flex flex-wrap items-center justify-between gap-2">
                  <span className="caption-5 text-slate-400">
                    {srv.startLocation} → {srv.endLocation}
                  </span>
                  <div
                    className="flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {srv.status === 'planned' && (
                      <button
                        type="button"
                        onClick={() => updateSurveyStatus(srv.id, 'active', actor, role)}
                        className="px-2.5 py-1 rounded-lg bg-cyan-400/18 border border-cyan-300/35 text-cyan-100 caption-5"
                      >
                        Start Pass
                      </button>
                    )}
                    {srv.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => updateSurveyStatus(srv.id, 'completed', actor, role)}
                        className="px-2.5 py-1 rounded-lg bg-teal-400/20 border border-teal-300/40 text-teal-100 caption-5"
                      >
                        Mark Completed
                      </button>
                    )}
                    {srv.status === 'completed' && (
                      <button
                        type="button"
                        onClick={() => updateSurveyStatus(srv.id, 'reviewed', actor, role)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-400/20 border border-emerald-300/40 text-emerald-100 caption-5"
                      >
                        Verify Review
                      </button>
                    )}
                    {(srv.status === 'completed' || srv.status === 'reviewed') && (
                      <Link
                        to={`/twin?autostart=1&road=${srv.roadSegmentId}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/12 text-slate-200 hover:text-teal-200 caption-5"
                      >
                        <Globe className="w-3 h-3" aria-hidden="true" />
                        <span>View on Twin</span>
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Selected Survey Details */}
        {selectedSurvey && (
          <div className="xl:col-span-5 rp-glass rounded-2xl p-5 space-y-4 h-fit">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="caption-5 uppercase tracking-wider text-teal-300">
                  Survey Inspector · {selectedSurvey.id}
                </p>
                <h2 className="title-3 text-white mt-0.5">{selectedSurvey.title}</h2>
                <p className="caption-4 text-slate-400 mt-1">{selectedSurvey.notes}</p>
              </div>
              <CheckCircle2 className="w-5 h-5 text-teal-300 shrink-0" aria-hidden="true" />
            </div>

            <div className="grid grid-cols-3 gap-2.5 py-3 border-y border-white/8 caption-5">
              <div>
                <span className="text-slate-500 block">Readings</span>
                <span className="rp-mono text-white text-sm font-medium">
                  {selectedSurvey.readingsCount}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Mean IRI</span>
                <span className="rp-mono text-teal-200 text-sm font-medium">
                  {selectedSurvey.avgIri > 0 ? `${selectedSurvey.avgIri} m/km` : '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Detected Defects</span>
                <span className="rp-mono text-amber-300 text-sm font-medium">
                  {selectedDefects.length}
                </span>
              </div>
            </div>

            <div>
              <h3 className="caption-4 font-semibold text-white mb-2">
                Linked Road Defects ({selectedDefects.length})
              </h3>
              <div className="space-y-2">
                {selectedDefects.map((inc) => (
                  <div
                    key={inc.id}
                    className="rounded-xl bg-white/[0.03] border border-white/8 p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="caption-4 text-slate-100 truncate">{inc.title}</p>
                      <p className="caption-5 text-slate-500 rp-mono">
                        {inc.severity.toUpperCase()} · IRI {inc.iriScore} · {inc.depthMm} mm
                      </p>
                    </div>
                    <Link
                      to={`/twin?autostart=1&incident=${inc.id}`}
                      className="caption-5 text-teal-300 hover:text-teal-200 shrink-0"
                    >
                      Locate
                    </Link>
                  </div>
                ))}
                {selectedDefects.length === 0 && (
                  <p className="caption-5 text-slate-500">
                    No defects linked to this survey pass yet.
                  </p>
                )}
              </div>
            </div>

            <div>
              <h3 className="caption-4 font-semibold text-white mb-2">
                Collected Sensor Readings Sample ({selectedReadings.length})
              </h3>
              <div className="overflow-x-auto rounded-xl border border-white/8">
                <table className="w-full text-left caption-5 rp-mono">
                  <thead>
                    <tr className="bg-white/[0.03] text-slate-400 border-b border-white/8">
                      <th className="py-1.5 px-2.5">Coords</th>
                      <th className="py-1.5 px-2">Speed</th>
                      <th className="py-1.5 px-2">Accel Z</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/6 text-slate-300">
                    {selectedReadings.map((r) => (
                      <tr key={r.id}>
                        <td className="py-1.5 px-2.5">
                          {r.latitude.toFixed(4)}, {r.longitude.toFixed(4)}
                        </td>
                        <td className="py-1.5 px-2">{r.speed} km/h</td>
                        <td className="py-1.5 px-2 text-teal-200">
                          {r.accelerationZ} m/s²
                        </td>
                      </tr>
                    ))}
                    {selectedReadings.length === 0 && (
                      <tr>
                        <td colSpan={3} className="py-3 px-2.5 text-slate-500 font-sans">
                          Telemetry packets will populate once survey run completes.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Create Survey Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="rp-glass rounded-2xl p-6 max-w-lg w-full space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="title-3 text-white">Schedule New Road Survey</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="caption-5 text-slate-400 block mb-1">Survey Title *</label>
                <input
                  required
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., BEML 3rd Stage Post-Rain Assessment"
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                />
              </div>
              <div>
                <label className="caption-5 text-slate-400 block mb-1">Road Segment</label>
                <select
                  value={roadId}
                  onChange={(e) => setRoadId(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                >
                  {state.roads.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="caption-5 text-slate-400 block mb-1">Assigned Device</label>
                <select
                  value={deviceId}
                  onChange={(e) => setDeviceId(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                >
                  {state.devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="caption-5 text-slate-400 block mb-1">Operator</label>
                <input
                  type="text"
                  value={operatorName}
                  onChange={(e) => setOperatorName(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                />
              </div>
              <div>
                <label className="caption-5 text-slate-400 block mb-1">Survey Date</label>
                <input
                  type="date"
                  value={surveyDate}
                  onChange={(e) => setSurveyDate(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white rp-mono"
                />
              </div>
              <div>
                <label className="caption-5 text-slate-400 block mb-1">Start Location</label>
                <input
                  type="text"
                  value={startLocation}
                  onChange={(e) => setStartLocation(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                />
              </div>
              <div>
                <label className="caption-5 text-slate-400 block mb-1">End Location</label>
                <input
                  type="text"
                  value={endLocation}
                  onChange={(e) => setEndLocation(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="caption-5 text-slate-400 block mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-xl px-4 py-2 bg-white/[0.05] text-slate-300 button-xsm"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl px-4 py-2 bg-teal-400/25 border border-teal-300/45 text-teal-50 button-xsm"
              >
                Create Survey
              </button>
            </div>
          </form>
        </div>
      )}
    </motion.div>
  );
}

function CompareColumn({ label, survey }: { label: string; survey: Survey }) {
  return (
    <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-2">
      <p className="caption-5 uppercase tracking-wider text-teal-300">
        {label} · {survey.surveyDate}
      </p>
      <p className="body-6 text-white font-medium">{survey.title}</p>
      <p className="caption-5 text-slate-400">{survey.roadSegmentName}</p>
      <div className="pt-2 border-t border-white/8 space-y-1 caption-4 rp-mono">
        <div className="flex justify-between">
          <span className="text-slate-400 font-sans">Avg IRI</span>
          <span className="text-white">{survey.avgIri.toFixed(2)} m/km</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-400 font-sans">Defects</span>
          <span className="text-amber-300">{survey.detectedDefectIds.length}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-400 font-sans">Readings</span>
          <span className="text-teal-200">{survey.readingsCount}</span>
        </div>
      </div>
    </div>
  );
}
