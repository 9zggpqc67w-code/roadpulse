import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  Edit3,
  FileJson,
  FileSpreadsheet,
  Globe,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useRoadPulse } from '../context/RoadPulseContext';
import { useAuth } from '../context/AuthContext';
import {
  SAMPLE_CSV_TEMPLATE,
  SAMPLE_JSON_TEMPLATE,
  SUPPORTED_FIELDS,
  inferColumnMapping,
  parseRawUploadText,
  validateMappedRows,
  type ColumnMapping,
  type MappedFieldKey,
  type ParsedFileResult,
  type ValidationSummary,
} from '../services/dataImportEngine';
import type {
  DefectCategory,
  IncidentSeverity,
  MaintenanceStatus,
  ReviewStatus,
  RoadIncident,
} from '../types/roadpulse';
import { PHOTO_CRACK, PHOTO_POTHOLE } from '../data/platformSeedData';
import { RP_EASE } from '../utils/motionPresets';

type DataCentreTab = 'import' | 'records' | 'manual';

const WIZARD_STAGES = [
  '1. Select File',
  '2. Parse',
  '3. Preview',
  '4. Map Columns',
  '5. Validate',
  '6. Review Issues',
  '7. Confirm',
  '8. Store Sync',
  '9. Digital Twin',
];

function triggerFileDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function DataCentrePage() {
  const { state, importDataset, addIncident, updateIncident, deleteIncident } =
    useRoadPulse();
  const { user } = useAuth();
  const actor = user?.name ?? 'Demo Operator';
  const role = user?.role ?? 'administrator';

  const [activeTab, setActiveTab] = useState<DataCentreTab>('import');

  // --- 9-step Import Wizard State ---
  const [dragActive, setDragActive] = useState(false);
  const [filename, setFilename] = useState('');
  const [parsed, setParsed] = useState<ParsedFileResult | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [includeWarnings, setIncludeWarnings] = useState(true);
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [importCompletedInfo, setImportCompletedInfo] = useState<{
    filename: string;
    incidentsCount: number;
    readingsCount: number;
  } | null>(null);

  const validation: ValidationSummary | null = useMemo(() => {
    if (!parsed || parsed.rows.length === 0) return null;
    return validateMappedRows(
      parsed.rows,
      mapping,
      state.incidents,
      state.roads,
      parsed.format,
      PHOTO_POTHOLE
    );
  }, [parsed, mapping, state.incidents, state.roads]);

  const currentStageIndex = useMemo(() => {
    if (importCompletedInfo) return 8;
    if (!parsed) return 0;
    if (!mapping.latitude || !mapping.longitude) return 3;
    if (validation && (validation.errors > 0 || validation.duplicates > 0 || validation.warnings > 0)) {
      return 5;
    }
    return 6;
  }, [parsed, mapping, validation, importCompletedInfo]);

  const loadTextIntoWizard = (name: string, text: string) => {
    setImportCompletedInfo(null);
    setFilename(name);
    const result = parseRawUploadText(name, text);
    setParsed(result);
    setMapping(inferColumnMapping(result.headers));
  };

  const handleFileInput = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      loadTextIntoWizard(file.name, String(reader.result ?? ''));
    };
    reader.readAsText(file);
  };

  const handleConfirmImport = () => {
    if (!parsed || !validation) return;
    const eligibleRows = validation.rows.filter((r) => {
      if (r.status === 'valid') return true;
      if (r.status === 'warning' && includeWarnings) return true;
      if (r.status === 'duplicate' && includeDuplicates) return true;
      return false;
    });

    const incidents = eligibleRows
      .map((r) => r.incident)
      .filter((x): x is RoadIncident => Boolean(x));
    const readings = eligibleRows
      .map((r) => r.reading)
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    importDataset({
      filename: filename || `roadpulse_upload.${parsed.format}`,
      format: parsed.format,
      uploadedBy: actor,
      actorRole: role,
      totalRecords: validation.total,
      validRecords: validation.valid,
      warningRecords: validation.warnings,
      duplicateRecords: validation.duplicates,
      incidents,
      readings,
    });

    setImportCompletedInfo({
      filename: filename || `roadpulse_upload.${parsed.format}`,
      incidentsCount: incidents.length,
      readingsCount: readings.length,
    });
  };

  // --- Records Explorer State ---
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'all' | IncidentSeverity>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DefectCategory>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'iri-desc' | 'severity'>('newest');
  const [editingIncident, setEditingIncident] = useState<RoadIncident | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = state.incidents.filter((inc) => {
      if (severityFilter !== 'all' && inc.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && (inc.category ?? 'other') !== categoryFilter) {
        return false;
      }
      if (
        q &&
        !`${inc.title} ${inc.corridorName} ${inc.locality} ${inc.id} ${inc.summary}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });

    const sevRank = { critical: 0, severe: 1, moderate: 2 };
    return [...list].sort((a, b) => {
      if (sortBy === 'iri-desc') return b.iriScore - a.iriScore;
      if (sortBy === 'severity') return sevRank[a.severity] - sevRank[b.severity];
      return (b.timestampIso ?? '').localeCompare(a.timestampIso ?? '');
    });
  }, [state.incidents, searchQuery, severityFilter, categoryFilter, sortBy]);

  const exportRecordsCsv = () => {
    const headers = [
      'id',
      'title',
      'corridor_name',
      'category',
      'severity',
      'latitude',
      'longitude',
      'iri_score',
      'depth_mm',
      'affected_area_sqm',
      'review_status',
      'maintenance_status',
      'source',
    ];
    const rows = filteredRecords.map((r) =>
      [
        r.id,
        `"${r.title.replace(/"/g, '""')}"`,
        `"${r.corridorName.replace(/"/g, '""')}"`,
        r.category ?? 'other',
        r.severity,
        r.coordinates[1],
        r.coordinates[0],
        r.iriScore,
        r.depthMm,
        r.affectedAreaSqm,
        r.reviewStatus ?? 'unreviewed',
        r.maintenanceStatus ?? 'open',
        r.source ?? 'seed',
      ].join(',')
    );
    triggerFileDownload(
      `roadpulse-incidents-${new Date().toISOString().slice(0, 10)}.csv`,
      [headers.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8'
    );
  };

  const exportRecordsJson = () => {
    triggerFileDownload(
      `roadpulse-incidents-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(filteredRecords, null, 2),
      'application/json'
    );
  };

  // --- Manual Incident Entry State ---
  const [manualTitle, setManualTitle] = useState('');
  const [manualRoadId, setManualRoadId] = useState(state.roads[0]?.id ?? 'drv-west-rnsit');
  const [manualLat, setManualLat] = useState('12.90179');
  const [manualLng, setManualLng] = useState('77.51838');
  const [manualCategory, setManualCategory] = useState<DefectCategory>('pothole');
  const [manualSeverity, setManualSeverity] = useState<IncidentSeverity>('severe');
  const [manualIri, setManualIri] = useState('5.6');
  const [manualDepth, setManualDepth] = useState('58');
  const [manualArea, setManualArea] = useState('11.5');
  const [manualNotes, setManualNotes] = useState('');
  const [manualPhotoData, setManualPhotoData] = useState<string>('');
  const [manualSavedNotice, setManualSavedNotice] = useState<string | null>(null);

  const handleManualPhotoUpload = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setManualPhotoData(String(reader.result ?? ''));
    reader.readAsDataURL(file);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number(manualLat);
    const lng = Number(manualLng);
    if (!manualTitle.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const road = state.roads.find((r) => r.id === manualRoadId) ?? state.roads[0];
    const defectTypeMap: Record<DefectCategory, RoadIncident['defectType']> = {
      pothole: 'Structural Pothole Cluster',
      'surface-crack': 'Alligator Fatigue Cracking',
      'road-depression': 'Utility Chamber Subsidence',
      'uneven-surface': 'Wheel Path Rutting',
      'surface-deterioration': 'Surface Delamination',
      other: 'Edge Shoulder Fracture',
    };

    const created: RoadIncident = {
      id: `inc-man-${Date.now().toString(36)}`,
      title: manualTitle.trim(),
      defectType: defectTypeMap[manualCategory],
      category: manualCategory,
      corridorId: road.id,
      corridorName: road.name,
      locality: road.zone,
      severity: manualSeverity,
      coordinates: [lng, lat],
      iriScore: Number(manualIri) || 4.8,
      depthMm: Number(manualDepth) || 45,
      affectedAreaSqm: Number(manualArea) || 9.0,
      confidencePct: 98.0,
      detectedAt: 'Manual entry · Just now',
      timestampIso: new Date().toISOString(),
      recommendedAction:
        manualSeverity === 'critical'
          ? 'Dispatch rapid patching crew within 24 hours'
          : 'Schedule corridor repair in upcoming maintenance sprint',
      summary:
        manualNotes.trim() ||
        `Field operator manual entry logged on ${road.name}.`,
      deviceId: 'manual-field-inspection',
      imageUrl: manualPhotoData || (manualCategory === 'surface-crack' ? PHOTO_CRACK : PHOTO_POTHOLE),
      accelerometerPeakG: manualSeverity === 'critical' ? 1.4 : 0.92,
      estimatedDimensions: `${manualArea} m² · ${manualDepth} mm depth`,
      reviewStatus: 'verified',
      maintenanceStatus: 'open',
      source: 'manual',
    };

    addIncident(created, actor, role);
    setManualTitle('');
    setManualNotes('');
    setManualPhotoData('');
    setManualSavedNotice(`Logged "${created.title}" and synced to the 3D Digital Twin.`);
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
            Data Management Centre
          </p>
          <h1 className="title-1 text-white mt-1">
            Dataset Ingestion, Validation & Records
          </h1>
          <p className="body-6 text-slate-400 mt-1">
            Parse real CSV/JSON survey exports, map columns, validate coordinates & sensor bounds, and push verified records directly to the Digital Twin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              triggerFileDownload(
                'roadpulse_sample_template.csv',
                SAMPLE_CSV_TEMPLATE,
                'text/csv;charset=utf-8'
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 bg-white/[0.04] border border-white/12 text-slate-200 hover:bg-white/[0.08] button-xsm"
          >
            <Download className="w-3.5 h-3.5 text-teal-300" aria-hidden="true" />
            <span>CSV Template</span>
          </button>
          <button
            type="button"
            onClick={() =>
              triggerFileDownload(
                'roadpulse_sample_template.json',
                SAMPLE_JSON_TEMPLATE,
                'application/json'
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 bg-white/[0.04] border border-white/12 text-slate-200 hover:bg-white/[0.08] button-xsm"
          >
            <Download className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
            <span>JSON Template</span>
          </button>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl rp-glass w-fit">
        {(
          [
            { id: 'import', label: 'CSV / JSON Import Wizard', icon: Upload },
            {
              id: 'records',
              label: `Records Explorer (${state.incidents.length})`,
              icon: Database,
            },
            {
              id: 'manual',
              label: `Manual Entry & Uploads (${state.uploads.length})`,
              icon: Plus,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg button-xsm transition-colors ${
                active
                  ? 'bg-teal-400/20 border border-teal-300/35 text-teal-100'
                  : 'text-slate-300 hover:text-white border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: 9-Step Import Wizard */}
      {activeTab === 'import' && (
        <div className="space-y-5">
          {/* 9-Stage Progress Strip */}
          <div className="rp-glass rounded-2xl p-4 overflow-x-auto">
            <div className="flex items-center gap-2 min-w-[760px]">
              {WIZARD_STAGES.map((stage, i) => {
                const done = i < currentStageIndex;
                const current = i === currentStageIndex;
                return (
                  <div
                    key={stage}
                    className={`flex-1 rounded-lg px-2.5 py-1.5 text-center caption-5 border transition-colors ${
                      current
                        ? 'bg-teal-400/20 border-teal-300/45 text-teal-100 font-medium'
                        : done
                          ? 'bg-emerald-500/12 border-emerald-400/25 text-emerald-200'
                          : 'bg-white/[0.02] border-white/8 text-slate-500'
                    }`}
                  >
                    {stage}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Step 1: Dropzone + Sample Loaders */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const file = e.dataTransfer.files?.[0] ?? null;
              handleFileInput(file);
            }}
            className={`rp-glass rounded-2xl p-6 border-2 border-dashed transition-colors ${
              dragActive
                ? 'border-teal-300/70 bg-teal-400/10'
                : 'border-white/15 hover:border-teal-300/35'
            }`}
          >
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-xl bg-teal-400/15 border border-teal-300/30 flex items-center justify-center shrink-0">
                  <Upload className="w-5 h-5 text-teal-300" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="title-3 text-white">
                    Upload Road Survey CSV or JSON Dataset
                  </h2>
                  <p className="body-6 text-slate-400 mt-0.5">
                    Drag & drop any global WGS84 survey CSV/JSON file or load one of the built-in RNSIT & Channasandra sample datasets to test parsing, mapping, and validation.
                  </p>
                  {filename && (
                    <p className="caption-4 text-teal-200 mt-1.5 rp-mono">
                      Loaded: {filename} ({parsed?.rows.length ?? 0} rows · {parsed?.headers.length ?? 0} columns)
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/30 button-xsm">
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Choose File</span>
                  <input
                    type="file"
                    accept=".csv,.json,text/csv,application/json"
                    className="sr-only"
                    onChange={(e) => handleFileInput(e.target.files?.[0] ?? null)}
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    loadTextIntoWizard('rnsit_channasandra_sample.csv', SAMPLE_CSV_TEMPLATE)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 bg-white/[0.05] border border-white/12 text-slate-200 hover:bg-white/[0.1] button-xsm"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-teal-300" aria-hidden="true" />
                  <span>Load Sample CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    loadTextIntoWizard('rnsit_edge_batch.json', SAMPLE_JSON_TEMPLATE)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 bg-white/[0.05] border border-white/12 text-slate-200 hover:bg-white/[0.1] button-xsm"
                >
                  <FileJson className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                  <span>Load Sample JSON</span>
                </button>
              </div>
            </div>
          </div>

          {/* Completion Banner (Steps 8 & 9) */}
          {importCompletedInfo && (
            <div className="rounded-2xl p-4 bg-emerald-500/12 border border-emerald-400/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="title-4 text-emerald-100">
                    Dataset synchronized to IndexedDB & Digital Twin
                  </p>
                  <p className="caption-4 text-emerald-200/80 mt-0.5">
                    Imported {importCompletedInfo.incidentsCount} road incidents and {importCompletedInfo.readingsCount} sensor readings from {importCompletedInfo.filename}.
                  </p>
                </div>
              </div>
              <Link
                to="/twin?autostart=1"
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-emerald-400/20 border border-emerald-300/45 text-emerald-50 hover:bg-emerald-400/30 button-xsm shrink-0"
              >
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Inspect on 3D Digital Twin</span>
              </Link>
            </div>
          )}

          {/* Steps 2-7: Preview, Column Mapping, Validation & Confirm */}
          {parsed && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Column Mapping */}
              <div className="xl:col-span-5 rp-glass rounded-2xl p-5 space-y-3.5">
                <div>
                  <h3 className="title-3 text-white">Column Mapping</h3>
                  <p className="caption-4 text-slate-400">
                    Auto-detected from {parsed.headers.length} source headers. Latitude and Longitude are required.
                  </p>
                </div>
                <div className="space-y-2 max-h-[380px] overflow-y-auto rp-scroll pr-1">
                  {SUPPORTED_FIELDS.map((field) => (
                    <div
                      key={field.key}
                      className="flex items-center justify-between gap-3 py-1.5 border-b border-white/6"
                    >
                      <label
                        htmlFor={`map-${field.key}`}
                        className="caption-4 text-slate-200 truncate"
                      >
                        {field.label}
                        {field.required && (
                          <span className="text-red-400 ml-1">*</span>
                        )}
                      </label>
                      <select
                        id={`map-${field.key}`}
                        value={mapping[field.key] ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMapping((prev) => {
                            const next = { ...prev };
                            if (val) next[field.key as MappedFieldKey] = val;
                            else delete next[field.key as MappedFieldKey];
                            return next;
                          });
                        }}
                        className="w-44 rounded-lg bg-[#071120] border border-white/15 px-2.5 py-1.5 caption-5 text-slate-100 focus:outline-none focus:border-teal-300/60"
                      >
                        <option value="">— Unmapped —</option>
                        {parsed.headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              {/* Validation Report & Preview */}
              <div className="xl:col-span-7 space-y-4">
                {parsed.parseErrors.length > 0 && (
                  <div className="rounded-xl p-3.5 bg-red-500/12 border border-red-400/35 text-red-200 caption-4">
                    {parsed.parseErrors.join(' · ')}
                  </div>
                )}

                {validation && (
                  <div className="rp-glass rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="title-3 text-white">
                          Validation & Duplicate Detection
                        </h3>
                        <p className="caption-4 text-slate-400">
                          WGS84 coordinate range, IMU limits [-60, 60] m/s², and 18m spatial duplicate check.
                        </p>
                      </div>
                      <div className="flex items-center gap-3 rp-mono caption-4">
                        <span className="text-emerald-300">{validation.valid} valid</span>
                        <span className="text-amber-300">{validation.warnings} warnings</span>
                        <span className="text-cyan-300">{validation.duplicates} duplicates</span>
                        <span className="text-red-400">{validation.errors} errors</span>
                      </div>
                    </div>

                    {/* Row validation preview table */}
                    <div className="overflow-x-auto rounded-xl border border-white/10">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-white/[0.03] border-b border-white/10 caption-5 text-slate-400">
                            <th className="py-2 px-3">Row</th>
                            <th className="py-2 px-3">Status</th>
                            <th className="py-2 px-3">Title / Coordinates</th>
                            <th className="py-2 px-3">Corridor Match</th>
                            <th className="py-2 px-3">Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/6 caption-5">
                          {validation.rows.slice(0, 12).map((row) => (
                            <tr key={row.rowIndex} className="hover:bg-white/[0.02]">
                              <td className="py-2 px-3 rp-mono text-slate-400">
                                #{row.rowIndex}
                              </td>
                              <td className="py-2 px-3">
                                <span
                                  className={`uppercase font-medium ${
                                    row.status === 'valid'
                                      ? 'text-emerald-300'
                                      : row.status === 'warning'
                                        ? 'text-amber-300'
                                        : row.status === 'duplicate'
                                          ? 'text-cyan-300'
                                          : 'text-red-400'
                                  }`}
                                >
                                  {row.status}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-slate-200">
                                <div className="font-medium truncate max-w-[180px]">
                                  {row.incident?.title ?? 'Invalid row'}
                                </div>
                                {row.incident && (
                                  <div className="text-slate-500 rp-mono">
                                    {row.incident.coordinates[1].toFixed(4)} N,{' '}
                                    {row.incident.coordinates[0].toFixed(4)} E
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-slate-300">
                                {row.incident?.corridorName ?? '—'}
                              </td>
                              <td className="py-2 px-3 text-slate-400">
                                {row.messages.join(' ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Issue resolution options & Confirm button */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/10">
                      <div className="flex flex-wrap items-center gap-4 caption-4 text-slate-300">
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeWarnings}
                            onChange={(e) => setIncludeWarnings(e.target.checked)}
                            className="accent-teal-400"
                          />
                          <span>Import rows with warnings</span>
                        </label>
                        <label className="inline-flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeDuplicates}
                            onChange={(e) => setIncludeDuplicates(e.target.checked)}
                            className="accent-teal-400"
                          />
                          <span>Allow spatial duplicates</span>
                        </label>
                      </div>

                      <button
                        type="button"
                        onClick={handleConfirmImport}
                        disabled={
                          validation.valid +
                            (includeWarnings ? validation.warnings : 0) +
                            (includeDuplicates ? validation.duplicates : 0) ===
                          0
                        }
                        className="inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 bg-teal-400/22 border border-teal-300/45 text-teal-50 hover:bg-teal-400/32 disabled:opacity-40 button-xsm transition-colors"
                      >
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                        <span>
                          Confirm & Sync{' '}
                          {validation.valid +
                            (includeWarnings ? validation.warnings : 0) +
                            (includeDuplicates ? validation.duplicates : 0)}{' '}
                          Records
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Searchable, Filterable, Editable Records Explorer */}
      {activeTab === 'records' && (
        <div className="space-y-4">
          <div className="rp-glass rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative min-w-[220px] flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search title, road, ID..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#071120] border border-white/12 caption-4 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-300/60"
                />
              </div>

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
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | DefectCategory)}
                className="rounded-xl bg-[#071120] border border-white/12 px-3 py-2 caption-4 text-slate-200"
              >
                <option value="all">All Categories</option>
                <option value="pothole">Pothole</option>
                <option value="surface-crack">Surface Crack</option>
                <option value="road-depression">Road Depression</option>
                <option value="uneven-surface">Uneven Surface</option>
                <option value="surface-deterioration">Surface Deterioration</option>
                <option value="other">Other</option>
              </select>

              <select
                aria-label="Sort records"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="rounded-xl bg-[#071120] border border-white/12 px-3 py-2 caption-4 text-slate-200"
              >
                <option value="newest">Sort: Newest</option>
                <option value="iri-desc">Sort: Highest IRI</option>
                <option value="severity">Sort: Severity</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={exportRecordsCsv}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 bg-white/[0.05] border border-white/12 text-slate-200 hover:bg-white/[0.1] caption-4"
              >
                <Download className="w-3.5 h-3.5 text-teal-300" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={exportRecordsJson}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 bg-white/[0.05] border border-white/12 text-slate-200 hover:bg-white/[0.1] caption-4"
              >
                <Download className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
                <span>Export JSON</span>
              </button>
            </div>
          </div>

          <div className="rp-glass rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-white/[0.03] border-b border-white/10 caption-5 text-slate-400">
                    <th className="py-3 px-4">Incident</th>
                    <th className="py-3 px-3">Road Segment</th>
                    <th className="py-3 px-3">Severity</th>
                    <th className="py-3 px-3">IRI / Depth</th>
                    <th className="py-3 px-3">Review / Repair</th>
                    <th className="py-3 px-3">Source</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/8 caption-4">
                  {filteredRecords.map((rec) => (
                    <tr key={rec.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-4">
                        <p className="text-white font-medium">{rec.title}</p>
                        <p className="caption-5 text-slate-500 rp-mono">
                          {rec.id} · {rec.coordinates[1].toFixed(4)} N, {rec.coordinates[0].toFixed(4)} E
                        </p>
                      </td>
                      <td className="py-3 px-3 text-slate-300">{rec.corridorName}</td>
                      <td className="py-3 px-3">
                        <span
                          className={`uppercase caption-5 font-semibold ${
                            rec.severity === 'critical'
                              ? 'text-red-400'
                              : rec.severity === 'severe'
                                ? 'text-orange-400'
                                : 'text-amber-300'
                          }`}
                        >
                          {rec.severity}
                        </span>
                      </td>
                      <td className="py-3 px-3 rp-mono text-slate-200">
                        {rec.iriScore.toFixed(1)} m/km · {rec.depthMm} mm
                      </td>
                      <td className="py-3 px-3 caption-5 text-slate-300">
                        {rec.reviewStatus ?? 'unreviewed'} · {rec.maintenanceStatus ?? 'open'}
                      </td>
                      <td className="py-3 px-3 caption-5 text-teal-200/80">
                        {rec.source ?? 'seed'}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Link
                            to={`/twin?autostart=1&incident=${rec.id}`}
                            className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-teal-400/20 text-slate-300 hover:text-teal-200"
                            title="Inspect on 3D Digital Twin"
                          >
                            <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => setEditingIncident(rec)}
                            className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 hover:text-white"
                            title="Edit record"
                          >
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          {pendingDeleteId === rec.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                deleteIncident(rec.id, actor, role);
                                setPendingDeleteId(null);
                              }}
                              className="px-2 py-1 rounded-lg bg-red-500/25 border border-red-400/45 text-red-200 caption-5"
                            >
                              Confirm Delete
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPendingDeleteId(rec.id)}
                              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-red-500/20 text-slate-400 hover:text-red-300"
                              title="Delete record"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Inline Edit Modal */}
          {editingIncident && (
            <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="rp-glass rounded-2xl p-6 max-w-lg w-full space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="title-3 text-white">Edit Incident Record</h3>
                  <button
                    type="button"
                    onClick={() => setEditingIncident(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="caption-5 text-slate-400 block mb-1">Title</label>
                    <input
                      type="text"
                      value={editingIncident.title}
                      onChange={(e) =>
                        setEditingIncident({ ...editingIncident, title: e.target.value })
                      }
                      className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="caption-5 text-slate-400 block mb-1">Severity</label>
                      <select
                        value={editingIncident.severity}
                        onChange={(e) =>
                          setEditingIncident({
                            ...editingIncident,
                            severity: e.target.value as IncidentSeverity,
                          })
                        }
                        className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                      >
                        <option value="critical">Critical</option>
                        <option value="severe">Severe</option>
                        <option value="moderate">Moderate</option>
                      </select>
                    </div>
                    <div>
                      <label className="caption-5 text-slate-400 block mb-1">IRI Score</label>
                      <input
                        type="number"
                        step="0.1"
                        value={editingIncident.iriScore}
                        onChange={(e) =>
                          setEditingIncident({
                            ...editingIncident,
                            iriScore: Number(e.target.value) || 0,
                          })
                        }
                        className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white rp-mono"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="caption-5 text-slate-400 block mb-1">Review Status</label>
                      <select
                        value={editingIncident.reviewStatus ?? 'unreviewed'}
                        onChange={(e) =>
                          setEditingIncident({
                            ...editingIncident,
                            reviewStatus: e.target.value as ReviewStatus,
                          })
                        }
                        className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                      >
                        <option value="unreviewed">Unreviewed</option>
                        <option value="verified">Verified</option>
                        <option value="rejected">Rejected</option>
                      </select>
                    </div>
                    <div>
                      <label className="caption-5 text-slate-400 block mb-1">Maintenance</label>
                      <select
                        value={editingIncident.maintenanceStatus ?? 'open'}
                        onChange={(e) =>
                          setEditingIncident({
                            ...editingIncident,
                            maintenanceStatus: e.target.value as MaintenanceStatus,
                          })
                        }
                        className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                      >
                        <option value="open">Open</option>
                        <option value="scheduled">Scheduled</option>
                        <option value="in-progress">In Progress</option>
                        <option value="completed">Completed</option>
                        <option value="verified">Verified</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="caption-5 text-slate-400 block mb-1">Summary</label>
                    <textarea
                      rows={3}
                      value={editingIncident.summary}
                      onChange={(e) =>
                        setEditingIncident({ ...editingIncident, summary: e.target.value })
                      }
                      className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingIncident(null)}
                    className="rounded-xl px-4 py-2 bg-white/[0.05] text-slate-300 button-xsm"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateIncident(editingIncident.id, editingIncident, actor, role);
                      setEditingIncident(null);
                    }}
                    className="rounded-xl px-4 py-2 bg-teal-400/25 border border-teal-300/45 text-teal-50 button-xsm"
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Manual Incident Entry & Upload History */}
      {activeTab === 'manual' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <form
            onSubmit={handleManualSubmit}
            className="xl:col-span-6 rp-glass rounded-2xl p-5 space-y-4"
          >
            <div>
              <h2 className="title-3 text-white">Manual Road Incident Entry</h2>
              <p className="caption-4 text-slate-400">
                Log field observations directly with coordinates, dimensions, and optional road inspection photography.
              </p>
            </div>

            {manualSavedNotice && (
              <div className="rounded-xl p-3 bg-emerald-500/12 border border-emerald-400/35 text-emerald-200 caption-4 flex items-center justify-between gap-2">
                <span>{manualSavedNotice}</span>
                <Link to="/twin?autostart=1" className="underline text-emerald-100">
                  View on Twin
                </Link>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="caption-5 text-slate-400 block mb-1">Incident Title *</label>
                <input
                  required
                  type="text"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="e.g., BEML 4th Stage Bus Stop Pothole"
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="caption-5 text-slate-400 block mb-1">Road Segment</label>
                <select
                  value={manualRoadId}
                  onChange={(e) => {
                    setManualRoadId(e.target.value);
                    const rd = state.roads.find((r) => r.id === e.target.value);
                    if (rd && rd.coordinates.length > 0) {
                      const mid = rd.coordinates[Math.floor(rd.coordinates.length / 2)];
                      setManualLng(mid[0].toFixed(5));
                      setManualLat(mid[1].toFixed(5));
                    }
                  }}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                >
                  {state.roads.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.zone})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="caption-5 text-slate-400 block mb-1">Latitude (N) *</label>
                <input
                  required
                  type="number"
                  step="0.00001"
                  value={manualLat}
                  onChange={(e) => setManualLat(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white rp-mono"
                />
              </div>

              <div>
                <label className="caption-5 text-slate-400 block mb-1">Longitude (E) *</label>
                <input
                  required
                  type="number"
                  step="0.00001"
                  value={manualLng}
                  onChange={(e) => setManualLng(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white rp-mono"
                />
              </div>

              <div>
                <label className="caption-5 text-slate-400 block mb-1">Category</label>
                <select
                  value={manualCategory}
                  onChange={(e) => setManualCategory(e.target.value as DefectCategory)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                >
                  <option value="pothole">Pothole</option>
                  <option value="surface-crack">Surface Crack</option>
                  <option value="road-depression">Road Depression</option>
                  <option value="uneven-surface">Uneven Surface</option>
                  <option value="surface-deterioration">Surface Deterioration</option>
                  <option value="other">Other</option>
                </select>
              </div>

              <div>
                <label className="caption-5 text-slate-400 block mb-1">Severity</label>
                <select
                  value={manualSeverity}
                  onChange={(e) => setManualSeverity(e.target.value as IncidentSeverity)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                >
                  <option value="critical">Critical</option>
                  <option value="severe">Severe</option>
                  <option value="moderate">Moderate</option>
                </select>
              </div>

              <div>
                <label className="caption-5 text-slate-400 block mb-1">Est. IRI (m/km)</label>
                <input
                  type="number"
                  step="0.1"
                  value={manualIri}
                  onChange={(e) => setManualIri(e.target.value)}
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white rp-mono"
                />
              </div>

              <div>
                <label className="caption-5 text-slate-400 block mb-1">Depth (mm) / Area (m²)</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    value={manualDepth}
                    onChange={(e) => setManualDepth(e.target.value)}
                    placeholder="mm"
                    className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white rp-mono"
                  />
                  <input
                    type="number"
                    step="0.5"
                    value={manualArea}
                    onChange={(e) => setManualArea(e.target.value)}
                    placeholder="m²"
                    className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white rp-mono"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="caption-5 text-slate-400 block mb-1">
                  Field Inspection Photo (optional)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleManualPhotoUpload(e.target.files?.[0] ?? null)}
                  className="w-full text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-teal-400/20 file:text-teal-100"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="caption-5 text-slate-400 block mb-1">Inspection Notes</label>
                <textarea
                  rows={2}
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder="Describe lane position, drainage conditions, or safety risk..."
                  className="w-full rounded-xl bg-[#071120] border border-white/15 px-3 py-2 caption-4 text-white"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full rounded-xl py-2.5 bg-teal-400/22 border border-teal-300/45 text-teal-50 hover:bg-teal-400/32 button-xsm transition-colors"
            >
              Add Incident & Sync to Digital Twin
            </button>
          </form>

          {/* Upload History Table */}
          <div className="xl:col-span-6 rp-glass rounded-2xl p-5 flex flex-col gap-3">
            <div>
              <h2 className="title-3 text-white">Upload & Ingestion History</h2>
              <p className="caption-4 text-slate-400">
                Complete audit log of CSV, JSON, manual, and simulator ingestions.
              </p>
            </div>
            <div className="divide-y divide-white/8 overflow-y-auto max-h-[520px] rp-scroll">
              {state.uploads.map((upl) => (
                <div key={upl.id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="body-6 text-white font-medium truncate">
                      {upl.filename}
                    </span>
                    <span className="caption-5 uppercase text-emerald-300 shrink-0">
                      {upl.status}
                    </span>
                  </div>
                  <p className="caption-5 text-slate-400">
                    {upl.format.toUpperCase()} · {upl.uploadedBy} ·{' '}
                    {new Date(upl.uploadedAt).toLocaleString()}
                  </p>
                  <p className="caption-5 text-teal-200/80 rp-mono">
                    {upl.validRecords}/{upl.totalRecords} valid · {upl.warningRecords} warnings · {upl.duplicateRecords} duplicates · +{upl.importedIncidentsCount} incidents
                  </p>
                  {upl.notes && (
                    <p className="caption-5 text-slate-500">{upl.notes}</p>
                  )}
                </div>
              ))}
              {state.uploads.length === 0 && (
                <div className="py-8 text-center caption-4 text-slate-500 flex items-center justify-center gap-2">
                  <AlertCircle className="w-4 h-4" aria-hidden="true" />
                  <span>No uploads recorded yet.</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
