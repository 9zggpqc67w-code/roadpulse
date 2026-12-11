import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Plus,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { useRoadPulse } from '../context/RoadPulseContext';
import { useAuth } from '../context/AuthContext';
import type { MaintenancePriority, MaintenanceRecord } from '../types/roadpulse';
import { PHOTO_POTHOLE, PHOTO_RESURFACED } from '../data/platformSeedData';
import { RP_EASE } from '../utils/motionPresets';

const STATUS_NEXT: Partial<
  Record<MaintenanceRecord['status'], { next: MaintenanceRecord['status']; label: string }>
> = {
  requested: { next: 'scheduled', label: 'Schedule Crew' },
  scheduled: { next: 'in-progress', label: 'Start Work' },
  'in-progress': { next: 'completed', label: 'Mark Completed' },
  completed: { next: 'verified', label: 'Verify Repair' },
};

export function MaintenancePage() {
  const { state, createMaintenanceRecord, updateMaintenanceRecord } =
    useRoadPulse();
  const { user } = useAuth();
  const actor = user?.name ?? 'Demo Engineer';
  const role = user?.role ?? 'maintenance-engineer';

  const [statusFilter, setStatusFilter] = useState<'all' | MaintenanceRecord['status']>('all');
  const [selectedId, setSelectedId] = useState<string>(
    state.maintenanceRecords[0]?.id ?? ''
  );
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create form state
  const [incidentId, setIncidentId] = useState(state.incidents[0]?.id ?? '');
  const [priority, setPriority] = useState<MaintenancePriority>('urgent');
  const [personnel, setPersonnel] = useState('BBMP RR Nagar Patching Squad A');
  const [scheduledDate, setScheduledDate] = useState(
    new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10)
  );
  const [estimatedCost, setEstimatedCost] = useState('85000');
  const [notes, setNotes] = useState('');

  const filtered = useMemo(
    () =>
      state.maintenanceRecords.filter(
        (m) => statusFilter === 'all' || m.status === statusFilter
      ),
    [state.maintenanceRecords, statusFilter]
  );

  const selected = useMemo(
    () =>
      state.maintenanceRecords.find((m) => m.id === selectedId) ?? filtered[0],
    [state.maintenanceRecords, selectedId, filtered]
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const inc = state.incidents.find((i) => i.id === incidentId) ?? state.incidents[0];
    if (!inc) return;
    const created = createMaintenanceRecord(
      {
        incidentId: inc.id,
        incidentTitle: inc.title,
        roadSegmentId: inc.corridorId,
        roadSegmentName: inc.corridorName,
        priority,
        status: 'requested',
        assignedPersonnel: personnel.trim() || 'Maintenance Crew',
        scheduledDate,
        estimatedCostInr: Number(estimatedCost) || 45000,
        beforeImageUrl: inc.imageUrl ?? PHOTO_POTHOLE,
        notes: notes.trim() || `Work order created for ${inc.title}.`,
      },
      actor,
      role
    );
    setSelectedId(created.id);
    setNotes('');
    setShowCreateModal(false);
  };

  const handlePhotoUpload = (
    recordId: string,
    field: 'beforeImageUrl' | 'afterImageUrl',
    file: File | null
  ) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      updateMaintenanceRecord(
        recordId,
        { [field]: String(reader.result ?? '') },
        actor,
        role
      );
    };
    reader.readAsDataURL(file);
  };

  const totalEstimated = state.maintenanceRecords.reduce(
    (s, r) => s + r.estimatedCostInr,
    0
  );
  const totalActual = state.maintenanceRecords.reduce(
    (s, r) => s + (r.actualCostInr ?? 0),
    0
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
            Field Repair Operations
          </p>
          <h1 className="title-1 text-white mt-1">Maintenance Management</h1>
          <p className="body-6 text-slate-400 mt-1">
            Dispatch work orders, track crew progress, compare before-and-after surface restoration photography, and verify completed repairs to auto-update incident status and network health.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/30 button-xsm shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Create Work Order</span>
        </button>
      </div>

      {/* Budget & Progress Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Total Work Orders</p>
          <p className="text-2xl font-semibold text-white rp-mono mt-1">
            {state.maintenanceRecords.length}
          </p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Active / Pending</p>
          <p className="text-2xl font-semibold text-amber-300 rp-mono mt-1">
            {
              state.maintenanceRecords.filter(
                (m) => m.status !== 'completed' && m.status !== 'verified'
              ).length
            }
          </p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Estimated Budget</p>
          <p className="text-2xl font-semibold text-teal-200 rp-mono mt-1">
            ₹{(totalEstimated / 100000).toFixed(2)}L
          </p>
        </div>
        <div className="rp-glass rounded-2xl p-4">
          <p className="caption-5 text-slate-400">Recorded Spend</p>
          <p className="text-2xl font-semibold text-emerald-300 rp-mono mt-1">
            ₹{(totalActual / 100000).toFixed(2)}L
          </p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          ['all', 'requested', 'scheduled', 'in-progress', 'completed', 'verified'] as const
        ).map((st) => (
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

      {/* Main Split: Work Order List + Work Order Detail & Before/After Photos */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-6 space-y-3">
          {filtered.map((rec) => {
            const active = rec.id === selected?.id;
            const transition = STATUS_NEXT[rec.status];
            return (
              <div
                key={rec.id}
                onClick={() => setSelectedId(rec.id)}
                className={`rp-glass rounded-2xl p-4 cursor-pointer border transition-colors ${
                  active
                    ? 'border-teal-300/45 bg-teal-400/[0.06]'
                    : 'border-white/10 hover:border-white/20'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Wrench className="w-4 h-4 text-teal-300 shrink-0" aria-hidden="true" />
                      <h3 className="title-4 text-white">{rec.incidentTitle}</h3>
                    </div>
                    <p className="caption-5 text-slate-400 mt-1">
                      {rec.id} · {rec.roadSegmentName} · {rec.assignedPersonnel}
                    </p>
                  </div>
                  <span
                    className={`uppercase caption-5 font-semibold shrink-0 ${
                      rec.priority === 'urgent'
                        ? 'text-red-400'
                        : rec.priority === 'high'
                          ? 'text-orange-400'
                          : 'text-amber-300'
                    }`}
                  >
                    {rec.priority}
                  </span>
                </div>

                <div className="mt-3 pt-3 border-t border-white/8 flex flex-wrap items-center justify-between gap-2">
                  <span className="caption-5 text-slate-300 rp-mono">
                    Status: <strong className="text-teal-200 uppercase">{rec.status}</strong> · Est. ₹
                    {rec.estimatedCostInr.toLocaleString()}
                  </span>
                  {transition && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateMaintenanceRecord(
                          rec.id,
                          {
                            status: transition.next,
                            completedDate:
                              transition.next === 'completed' ||
                              transition.next === 'verified'
                                ? rec.completedDate ??
                                  new Date().toISOString().slice(0, 10)
                                : rec.completedDate,
                            actualCostInr:
                              transition.next === 'completed' && !rec.actualCostInr
                                ? Math.round(rec.estimatedCostInr * 0.96)
                                : rec.actualCostInr,
                            afterImageUrl:
                              (transition.next === 'completed' ||
                                transition.next === 'verified') &&
                              !rec.afterImageUrl
                                ? PHOTO_RESURFACED
                                : rec.afterImageUrl,
                            verifiedBy:
                              transition.next === 'verified' ? actor : rec.verifiedBy,
                          },
                          actor,
                          role
                        );
                      }}
                      className="px-3 py-1 rounded-lg bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/30 caption-5"
                    >
                      {transition.label}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Selected Work Order Details + Before/After Photos */}
        {selected && (
          <div className="xl:col-span-6 rp-glass rounded-2xl p-5 space-y-4 h-fit">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="caption-5 uppercase tracking-wider text-teal-300 rp-mono">
                  {selected.id} · {selected.status}
                </p>
                <h2 className="title-3 text-white mt-0.5">{selected.incidentTitle}</h2>
                <p className="caption-4 text-slate-400 mt-0.5">
                  {selected.roadSegmentName} · Assigned to {selected.assignedPersonnel}
                </p>
              </div>
              {selected.status === 'verified' && (
                <span className="inline-flex items-center gap-1 caption-5 text-emerald-300 shrink-0">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  Verified
                </span>
              )}
            </div>

            <p className="body-6 text-slate-300">{selected.notes}</p>

            {/* Schedule & Cost */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-y border-white/10 caption-5">
              <div>
                <span className="text-slate-500 block">Scheduled</span>
                <span className="rp-mono text-white">{selected.scheduledDate}</span>
              </div>
              <div>
                <span className="text-slate-500 block">Completed</span>
                <span className="rp-mono text-emerald-300">
                  {selected.completedDate ?? 'Pending'}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Est. Cost</span>
                <span className="rp-mono text-slate-200">
                  ₹{selected.estimatedCostInr.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Actual Cost</span>
                <span className="rp-mono text-teal-200">
                  {selected.actualCostInr
                    ? `₹${selected.actualCostInr.toLocaleString()}`
                    : 'Pending'}
                </span>
              </div>
            </div>

            {/* Before & After Inspection Photos */}
            <div className="space-y-2.5">
              <h3 className="caption-4 font-semibold text-white">
                Before & After Restoration Verification
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl overflow-hidden border border-white/10 bg-[#050d18]">
                  <div className="px-3 py-1.5 bg-white/[0.04] flex items-center justify-between caption-5">
                    <span className="text-amber-300">Before Repair</span>
                    <label className="cursor-pointer inline-flex items-center gap-1 text-slate-300 hover:text-white">
                      <Upload className="w-3 h-3" aria-hidden="true" />
                      <span>Upload</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) =>
                          handlePhotoUpload(
                            selected.id,
                            'beforeImageUrl',
                            e.target.files?.[0] ?? null
                          )
                        }
                      />
                    </label>
                  </div>
                  {selected.beforeImageUrl ? (
                    <img
                      src={selected.beforeImageUrl}
                      alt="Road condition before maintenance"
                      className="w-full h-36 object-cover"
                    />
                  ) : (
                    <div className="h-36 flex items-center justify-center caption-5 text-slate-500">
                      No before photo attached
                    </div>
                  )}
                </div>

                <div className="rounded-xl overflow-hidden border border-white/10 bg-[#050d18]">
                  <div className="px-3 py-1.5 bg-white/[0.04] flex items-center justify-between caption-5">
                    <span className="text-emerald-300">After Repair</span>
                    <label className="cursor-pointer inline-flex items-center gap-1 text-slate-300 hover:text-white">
                      <Upload className="w-3 h-3" aria-hidden="true" />
                      <span>Upload</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={(e) =>
                          handlePhotoUpload(
                            selected.id,
                            'afterImageUrl',
                            e.target.files?.[0] ?? null
                          )
                        }
                      />
                    </label>
                  </div>
                  {selected.afterImageUrl ? (
                    <img
                      src={selected.afterImageUrl}
                      alt="Road condition after resurfacing"
                      className="w-full h-36 object-cover"
                    />
                  ) : (
                    <div className="h-36 flex items-center justify-center caption-5 text-slate-500">
                      Upload photo upon completion
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Create Work Order Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="rp-glass rounded-2xl p-6 max-w-lg w-full space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="title-3 text-white">Create Maintenance Work Order</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="caption-5 text-slate-400 block mb-1">Linked Road Incident</label>
                <select
                  value={incidentId}
                  onChange={(e) => setIncidentId(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                >
                  {state.incidents
                    .filter((i) => i.reviewStatus !== 'rejected' && i.reviewStatus !== 'merged')
                    .map((inc) => (
                      <option key={inc.id} value={inc.id}>
                        {inc.title} ({inc.corridorName} · {inc.severity})
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="caption-5 text-slate-400 block mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as MaintenancePriority)}
                    className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                  >
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
                <div>
                  <label className="caption-5 text-slate-400 block mb-1">Scheduled Date</label>
                  <input
                    type="date"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white rp-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="caption-5 text-slate-400 block mb-1">Assigned Crew</label>
                  <input
                    type="text"
                    value={personnel}
                    onChange={(e) => setPersonnel(e.target.value)}
                    className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                  />
                </div>
                <div>
                  <label className="caption-5 text-slate-400 block mb-1">Est. Cost (INR)</label>
                  <input
                    type="number"
                    value={estimatedCost}
                    onChange={(e) => setEstimatedCost(e.target.value)}
                    className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white rp-mono"
                  />
                </div>
              </div>
              <div>
                <label className="caption-5 text-slate-400 block mb-1">Work Scope Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Specify milling depth, cold/hot mix patching, and traffic diversion requirements..."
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
                Dispatch Work Order
              </button>
            </div>
          </form>
        </div>
      )}
    </motion.div>
  );
}
