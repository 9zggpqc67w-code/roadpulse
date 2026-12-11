import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Download, FileText, Printer } from 'lucide-react';
import { useRoadPulse } from '../context/RoadPulseContext';
import { RP_EASE } from '../utils/motionPresets';

type ReportType =
  | 'road-condition'
  | 'individual-survey'
  | 'incident-report'
  | 'device-performance'
  | 'maintenance-report'
  | 'area-infrastructure';

const REPORT_TYPES: { id: ReportType; title: string; subtitle: string }[] = [
  {
    id: 'road-condition',
    title: 'Road Condition Assessment',
    subtitle: 'Full segment-by-segment health scores, IRI roughness, and surface materials',
  },
  {
    id: 'individual-survey',
    title: 'Individual Survey Report',
    subtitle: 'Inspection run telemetry counts, mean IRI, operator, and linked defects',
  },
  {
    id: 'incident-report',
    title: 'Incident Intelligence Report',
    subtitle: 'Verified and pending road anomalies with WGS84 coordinates and peak G-load',
  },
  {
    id: 'device-performance',
    title: 'Device Performance Report',
    subtitle: 'Edge hardware uptime, battery, firmware, sampling Hz, and logged samples',
  },
  {
    id: 'maintenance-report',
    title: 'Maintenance Operations Report',
    subtitle: 'Work order lifecycle, crew assignments, estimated vs actual INR expenditure',
  },
  {
    id: 'area-infrastructure',
    title: 'Area-Wise Infrastructure Report',
    subtitle: 'RR Nagar zone rollup of monitored length, mean health score, and open defects',
  },
];

function downloadBlob(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const { state, healthSummary } = useRoadPulse();
  const [selectedType, setSelectedType] = useState<ReportType>('road-condition');

  const reportPayload = useMemo(() => {
    switch (selectedType) {
      case 'road-condition':
        return {
          columns: ['Road ID', 'Corridor Name', 'Zone', 'Condition', 'Health', 'IRI', 'Length (km)', 'Surface'],
          rows: state.roads.map((r) => [
            r.id,
            r.name,
            r.zone,
            r.condition,
            r.healthScore ?? 'N/A',
            r.iriScore.toFixed(2),
            r.lengthKm.toFixed(2),
            r.surfaceMaterial ?? 'Bituminous Concrete',
          ]),
        };
      case 'individual-survey':
        return {
          columns: ['Survey ID', 'Title', 'Road Segment', 'Device', 'Operator', 'Date', 'Status', 'Mean IRI', 'Readings'],
          rows: state.surveys.map((s) => [
            s.id,
            s.title,
            s.roadSegmentName,
            s.deviceName,
            s.operatorName,
            s.surveyDate,
            s.status,
            s.avgIri.toFixed(2),
            s.readingsCount,
          ]),
        };
      case 'incident-report':
        return {
          columns: ['Incident ID', 'Title', 'Road', 'Category', 'Severity', 'IRI', 'Depth (mm)', 'Review', 'Maintenance'],
          rows: state.incidents.map((i) => [
            i.id,
            i.title,
            i.corridorName,
            i.category ?? 'other',
            i.severity,
            i.iriScore.toFixed(1),
            i.depthMm,
            i.reviewStatus ?? 'unreviewed',
            i.maintenanceStatus ?? 'open',
          ]),
        };
      case 'device-performance':
        return {
          columns: ['Device UID', 'Name', 'Model', 'Status', 'Battery %', 'Sampling Hz', 'Firmware', 'Assigned Route'],
          rows: state.devices.map((d) => [
            d.uniqueIdentifier,
            d.name,
            d.model,
            d.status,
            d.batteryPct,
            d.samplingHz,
            d.firmwareVersion,
            d.assignedRouteName,
          ]),
        };
      case 'maintenance-report':
        return {
          columns: ['Work Order', 'Incident', 'Road Segment', 'Priority', 'Status', 'Crew', 'Est. INR', 'Actual INR'],
          rows: state.maintenanceRecords.map((m) => [
            m.id,
            m.incidentTitle,
            m.roadSegmentName,
            m.priority,
            m.status,
            m.assignedPersonnel,
            m.estimatedCostInr,
            m.actualCostInr ?? 'Pending',
          ]),
        };
      case 'area-infrastructure': {
        const zones = Array.from(new Set(state.roads.map((r) => r.zone)));
        return {
          columns: ['Zone', 'Segments', 'Total km', 'Mean Health', 'Active Defects'],
          rows: zones.map((zone) => {
            const zRoads = state.roads.filter((r) => r.zone === zone);
            const zIds = new Set(zRoads.map((r) => r.id));
            const totalKm = zRoads.reduce((s, r) => s + r.lengthKm, 0);
            const meanHealth = Math.round(
              zRoads.reduce((s, r) => s + (r.healthScore ?? 60), 0) /
                Math.max(1, zRoads.length)
            );
            const openDefects = state.incidents.filter(
              (i) =>
                zIds.has(i.corridorId) &&
                i.reviewStatus !== 'rejected' &&
                i.reviewStatus !== 'merged'
            ).length;
            return [zone, zRoads.length, totalKm.toFixed(2), `${meanHealth}/100`, openDefects];
          }),
        };
      }
    }
  }, [selectedType, state]);

  const currentMeta = REPORT_TYPES.find((r) => r.id === selectedType)!;

  const handleExportCsv = () => {
    const csvLines = [
      reportPayload.columns.join(','),
      ...reportPayload.rows.map((row) =>
        row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
      ),
    ];
    downloadBlob(
      `roadpulse-${selectedType}-${new Date().toISOString().slice(0, 10)}.csv`,
      csvLines.join('\n'),
      'text/csv;charset=utf-8'
    );
  };

  const handleExportJson = () => {
    const objects = reportPayload.rows.map((row) => {
      const obj: Record<string, unknown> = {};
      reportPayload.columns.forEach((col, i) => {
        obj[col] = row[i];
      });
      return obj;
    });
    downloadBlob(
      `roadpulse-${selectedType}-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(
        {
          report: currentMeta.title,
          generatedAt: new Date().toISOString(),
          area: 'Rajarajeshwari Nagar, Bengaluru',
          records: objects,
        },
        null,
        2
      ),
      'application/json'
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: RP_EASE }}
      className="space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 no-print">
        <div>
          <p className="caption-5 uppercase tracking-[0.14em] text-teal-300/85">
            Municipal Reporting Suite
          </p>
          <h1 className="title-1 text-white mt-1">Reports & Exports</h1>
          <p className="body-6 text-slate-400 mt-1">
            Generate structured engineering reports from live platform records with instant CSV, JSON, and print-ready PDF layout support.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 bg-white/[0.05] border border-white/12 text-slate-200 hover:bg-white/[0.1] button-xsm"
          >
            <Download className="w-3.5 h-3.5 text-teal-300" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 bg-white/[0.05] border border-white/12 text-slate-200 hover:bg-white/[0.1] button-xsm"
          >
            <Download className="w-3.5 h-3.5 text-cyan-300" aria-hidden="true" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/30 button-xsm"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Print Report</span>
          </button>
        </div>
      </div>

      {/* 6 Report Type Selector Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 no-print">
        {REPORT_TYPES.map((rep) => {
          const active = rep.id === selectedType;
          return (
            <button
              key={rep.id}
              type="button"
              onClick={() => setSelectedType(rep.id)}
              className={`text-left rp-glass rounded-2xl p-4 border transition-colors ${
                active
                  ? 'border-teal-300/50 bg-teal-400/10'
                  : 'border-white/10 hover:border-white/25'
              }`}
            >
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-teal-300 shrink-0" aria-hidden="true" />
                <span className="title-4 text-white">{rep.title}</span>
              </div>
              <p className="caption-5 text-slate-400 mt-1">{rep.subtitle}</p>
            </button>
          );
        })}
      </div>

      {/* Printable Report Surface */}
      <section className="rp-glass print-surface rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-white/10">
          <div>
            <p className="caption-5 uppercase tracking-[0.14em] text-teal-300">
              RoadPulse Infrastructure Report · Rajarajeshwari Nagar, Bengaluru
            </p>
            <h2 className="title-2 text-white mt-1">{currentMeta.title}</h2>
            <p className="caption-4 text-slate-400 mt-0.5">{currentMeta.subtitle}</p>
          </div>
          <div className="text-left sm:text-right caption-5 text-slate-400 rp-mono">
            <div>Generated: {new Date().toLocaleString()}</div>
            <div>Network Health Index: {healthSummary.healthIndex}/100</div>
            <div>Records Included: {reportPayload.rows.length}</div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white/[0.03] border-b border-white/12 caption-5 text-slate-300">
                {reportPayload.columns.map((col) => (
                  <th key={col} className="py-2.5 px-3 font-medium">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8 caption-4">
              {reportPayload.rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-white/[0.02]">
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className={`py-2.5 px-3 ${
                        cIdx === 0 ? 'rp-mono text-teal-200/90' : 'text-slate-200'
                      }`}
                    >
                      {String(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </motion.div>
  );
}
