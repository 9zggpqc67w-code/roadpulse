import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HardDrive,
  RefreshCw,
  Server,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useVision } from '../context/VisionContext';
import {
  API_ENDPOINT_CONTRACTS,
  type ServerHealthResponse,
} from '../services/inferenceService';
import { RP_SPRING_MICRO } from '../utils/motionPresets';

export function ModelManagementPage() {
  const {
    state,
    updateSettings,
    testRemoteServerConnection,
    registerBrowserOnnxModel,
    resetVisionWorkspace,
  } = useVision();
  const { settings, models } = state;

  const onnxFileInputRef = useRef<HTMLInputElement | null>(null);
  const [serverUrlInput, setServerUrlInput] = useState(settings.remoteApiUrl);
  const [testingServer, setTestingServer] = useState(false);
  const [healthResult, setHealthResult] = useState<ServerHealthResponse | null>(null);
  const [onnxStatus, setOnnxStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [resetting, setResetting] = useState(false);

  const handleTestConnection = async () => {
    setTestingServer(true);
    try {
      const res = await testRemoteServerConnection(serverUrlInput);
      setHealthResult(res);
    } finally {
      setTestingServer(false);
    }
  };

  const handleOnnxFilePick = async (file: File | null) => {
    if (!file) return;
    const res = await registerBrowserOnnxModel(file);
    setOnnxStatus({ ok: res.ok, message: res.message });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="caption-5 uppercase tracking-[0.16em] text-teal-300">
            Administrator Model Registry & Inference Endpoints
          </p>
          <h2 className="title-1 text-white">YOLOv8 Model Management</h2>
          <p className="body-5 text-slate-400 max-w-2xl">
            Configure your Python FastAPI YOLOv8 inference server, register exported ONNX browser weights, and review model specifications. Validation metrics are only displayed when measured against a labelled ground-truth dataset.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <Link
            to="/ai-lab"
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 bg-teal-400/18 border border-teal-300/35 text-teal-100 hover:bg-teal-400/26 button-xsm"
          >
            <span>Open AI Detection Lab</span>
          </Link>
        </div>
      </div>

      {/* Server Connection & Browser ONNX Loader */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* FastAPI Inference Server Card */}
        <div className="rounded-2xl rp-glass p-5 space-y-4 border border-white/10">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-teal-400/14 border border-teal-300/30 flex items-center justify-center text-teal-300">
                <Server className="w-4 h-4" />
              </div>
              <div>
                <h3 className="title-3 text-white">Remote FastAPI YOLOv8 Server</h3>
                <p className="caption-5 text-slate-400">
                  PyTorch (.pt) or ONNX server inference · Configured via VITE_INFERENCE_API_URL
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label htmlFor="inference-server-url" className="caption-5 text-slate-300">
              Inference Server Base URL
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="inference-server-url"
                type="url"
                value={serverUrlInput}
                onChange={(e) => setServerUrlInput(e.target.value)}
                placeholder="https://your-fastapi-yolov8-server.example.com"
                className="flex-1 rounded-xl bg-white/[0.04] border border-white/12 px-3.5 py-2.5 caption-4 rp-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-300/45"
              />
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={RP_SPRING_MICRO}
                disabled={testingServer}
                onClick={() => void handleTestConnection()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 bg-teal-400/20 border border-teal-300/40 text-teal-100 hover:bg-teal-400/28 disabled:opacity-50 button-xsm whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testingServer ? 'animate-spin' : ''}`} />
                <span>{testingServer ? 'Testing…' : 'Test Connection'}</span>
              </motion.button>
            </div>
            <p className="caption-5 text-slate-400">
              Tests <span className="rp-mono text-slate-300">GET /api/ai/health</span> and{' '}
              <span className="rp-mono text-slate-300">GET /api/ai/models</span>.
            </p>
          </div>

          {healthResult && (
            <div
              className={`rounded-xl px-4 py-3 border caption-4 space-y-1 ${
                healthResult.connected
                  ? 'bg-teal-400/12 border-teal-300/35 text-teal-100'
                  : 'bg-amber-400/10 border-amber-300/30 text-amber-100'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                {healthResult.connected ? (
                  <CheckCircle2 className="w-4 h-4 text-teal-300 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
                )}
                <span>{healthResult.serverStatus}</span>
              </div>
              <p className="caption-5 rp-mono text-slate-300">
                Endpoint: {healthResult.endpoint}
                {healthResult.latencyMs !== null ? ` · Round-trip ${healthResult.latencyMs} ms` : ''}
              </p>
            </div>
          )}
        </div>

        {/* Browser ONNX Model Loader Card */}
        <div className="rounded-2xl rp-glass p-5 space-y-4 border border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-400/14 border border-sky-300/30 flex items-center justify-center text-sky-300">
              <Cpu className="w-4 h-4" />
            </div>
            <div>
              <h3 className="title-3 text-white">Browser ONNX Weight Loader</h3>
              <p className="caption-5 text-slate-400">
                Client-side letterbox NCHW preprocessing + YOLOv8 tensor decoding + NMS
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-white/[0.03] border border-white/8 p-3.5 caption-5 text-slate-300 space-y-1.5">
            <p className="text-slate-200 font-medium">Important format compatibility rule</p>
            <p>
              PyTorch <span className="rp-mono text-amber-200">.pt</span> weights cannot run in a web browser and must be hosted on the Python FastAPI server. Export to ONNX first:
            </p>
            <code className="block rounded-lg bg-[#040911] border border-white/10 px-3 py-2 rp-mono text-teal-200 text-xs overflow-x-auto">
              yolo export model=best.pt format=onnx imgsz=640 opset=12
            </code>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={onnxFileInputRef}
              type="file"
              accept=".onnx,.pt,.pth"
              className="hidden"
              onChange={(e) => void handleOnnxFilePick(e.target.files?.[0] ?? null)}
            />
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              transition={RP_SPRING_MICRO}
              onClick={() => onnxFileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2 bg-white/[0.06] border border-white/12 text-slate-100 hover:bg-white/[0.1] button-xsm"
            >
              <Upload className="w-3.5 h-3.5 text-teal-300" />
              <span>Load Exported .onnx Model</span>
            </motion.button>
            <span className="caption-5 text-slate-400">
              Uploading a .pt file will be safely rejected with export instructions.
            </span>
          </div>

          {onnxStatus && (
            <div
              className={`rounded-xl px-4 py-3 border caption-4 ${
                onnxStatus.ok
                  ? 'bg-teal-400/12 border-teal-300/35 text-teal-100'
                  : 'bg-red-500/10 border-red-400/35 text-red-200'
              }`}
            >
              {onnxStatus.message}
            </div>
          )}
        </div>
      </div>

      {/* Registered Models Catalog */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="title-3 text-white">Configured YOLOv8 Models</h3>
          <span className="caption-5 text-slate-400">
            Active inference adapter:{' '}
            <span className="rp-mono text-teal-200">{settings.activeAdapter}</span>
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {models.map((m) => {
            const isSelected = settings.selectedModelId === m.id;
            return (
              <div
                key={m.id}
                className={`rounded-2xl rp-glass p-5 space-y-4 border transition-colors ${
                  isSelected ? 'border-teal-300/40' : 'border-white/10'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="caption-5 rp-mono text-slate-400">{m.version}</p>
                    <h4 className="title-3 text-white mt-0.5">{m.name}</h4>
                  </div>
                  <span
                    className={`caption-5 rp-mono shrink-0 ${
                      m.connectionStatus === 'connected' || m.connectionStatus === 'browser-loaded'
                        ? 'text-teal-300'
                        : m.connectionStatus === 'demo-only'
                          ? 'text-amber-200'
                          : 'text-slate-400'
                    }`}
                  >
                    {m.connectionStatus === 'connected'
                      ? 'Connected'
                      : m.connectionStatus === 'browser-loaded'
                        ? 'Browser Loaded'
                        : m.connectionStatus === 'demo-only'
                          ? 'Demo Only'
                          : 'Disconnected'}
                  </span>
                </div>

                <dl className="space-y-1.5 caption-5">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Architecture</dt>
                    <dd className="text-slate-200 text-right">{m.architecture}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">File format</dt>
                    <dd className="text-slate-200 text-right">{m.fileFormat}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Input resolution</dt>
                    <dd className="rp-mono text-slate-200">
                      {m.inputResolution}×{m.inputResolution}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Supported classes</dt>
                    <dd className="rp-mono text-teal-200 text-right">
                      {m.supportedClasses.join(', ')}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Training date</dt>
                    <dd className="rp-mono text-slate-300">
                      {m.trainingDate ?? 'Not reported'}
                    </dd>
                  </div>
                </dl>

                {/* Honest Validation Metrics Block */}
                <div className="rounded-xl bg-[#040911]/80 border border-white/8 p-3 space-y-2">
                  <div className="flex items-center justify-between caption-5">
                    <span className="text-slate-300 font-medium">Validation Metrics</span>
                    <span className="text-slate-400">
                      {m.evaluation.evaluated ? m.evaluation.datasetName : 'Unverified'}
                    </span>
                  </div>
                  {m.evaluation.evaluated ? (
                    <div className="grid grid-cols-2 gap-2 caption-5 rp-mono">
                      <div>
                        <span className="text-slate-400">Precision: </span>
                        <span className="text-teal-200">
                          {m.evaluation.precision !== null
                            ? `${(m.evaluation.precision * 100).toFixed(1)}%`
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">Recall: </span>
                        <span className="text-teal-200">
                          {m.evaluation.recall !== null
                            ? `${(m.evaluation.recall * 100).toFixed(1)}%`
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">mAP50: </span>
                        <span className="text-teal-200">
                          {m.evaluation.map50 !== null
                            ? `${(m.evaluation.map50 * 100).toFixed(1)}%`
                            : '—'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">mAP50-95: </span>
                        <span className="text-teal-200">
                          {m.evaluation.map5095 !== null
                            ? `${(m.evaluation.map5095 * 100).toFixed(1)}%`
                            : '—'}
                        </span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-slate-400">Inference perf: </span>
                        <span className="text-slate-200">
                          {m.evaluation.avgLatencyMs !== null
                            ? `${m.evaluation.avgLatencyMs} ms (${m.evaluation.fpsEstimate ?? '—'} fps)`
                            : 'Not measured'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2 caption-5 text-slate-400">
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-300/80 shrink-0 mt-0.5" />
                      <span>
                        Precision, Recall, mAP50, mAP50-95, and latency are not evaluated yet. Connect a labelled validation dataset via the FastAPI server to report authentic metrics.
                      </span>
                    </div>
                  )}
                </div>

                <p className="caption-5 text-slate-400 leading-relaxed">{m.notes}</p>

                <button
                  type="button"
                  onClick={() =>
                    updateSettings({
                      selectedModelId: m.id,
                      activeAdapter:
                        m.connectionStatus === 'connected'
                          ? 'remote-fastapi'
                          : m.connectionStatus === 'browser-loaded'
                            ? 'browser-onnx'
                            : 'mock-demo',
                    })
                  }
                  className={`w-full rounded-xl py-2 caption-4 border transition-colors ${
                    isSelected
                      ? 'bg-teal-400/18 border-teal-300/40 text-teal-100'
                      : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white hover:bg-white/[0.08]'
                  }`}
                >
                  {isSelected ? 'Active Model Profile' : 'Select Model Profile'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Documented FastAPI Backend API Contracts */}
      <div className="rounded-2xl rp-glass p-5 space-y-4 border border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="title-3 text-white">Python FastAPI Inference API Contract</h3>
            <p className="caption-4 text-slate-400 mt-0.5">
              Frontend RemoteInferenceAdapter is pre-wired to these 7 endpoints for seamless drop-in integration once your custom YOLOv8 server is deployed.
            </p>
          </div>
          <span className="caption-5 rp-mono text-teal-200">7 endpoints documented</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10 caption-5 text-slate-400">
                <th className="py-2.5 pr-3 font-medium">Method & Endpoint</th>
                <th className="py-2.5 pr-3 font-medium">Purpose</th>
                <th className="py-2.5 pr-3 font-medium">Request Payload</th>
                <th className="py-2.5 font-medium">Expected JSON Response</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6 caption-5">
              {API_ENDPOINT_CONTRACTS.map((ep) => (
                <tr key={`${ep.method}-${ep.path}`} className="align-top">
                  <td className="py-3 pr-3 rp-mono whitespace-nowrap">
                    <span
                      className={
                        ep.method === 'POST' ? 'text-amber-300 mr-1.5' : 'text-teal-300 mr-1.5'
                      }
                    >
                      {ep.method}
                    </span>
                    <span className="text-white">{ep.path}</span>
                  </td>
                  <td className="py-3 pr-3 text-slate-300 min-w-[220px]">{ep.purpose}</td>
                  <td className="py-3 pr-3 rp-mono text-slate-400 min-w-[220px]">
                    {ep.requestSchema}
                  </td>
                  <td className="py-3 rp-mono text-slate-400 min-w-[260px]">
                    {ep.responseSchema}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Local IndexedDB Storage Maintenance */}
      <div className="rounded-2xl rp-glass p-4 flex flex-wrap items-center justify-between gap-3 border border-white/10">
        <div className="flex items-center gap-2.5">
          <HardDrive className="w-4 h-4 text-slate-400" />
          <p className="caption-4 text-slate-300">
            Detection records, video/batch jobs, and annotated image frames are persisted locally in IndexedDB.
          </p>
        </div>
        <button
          type="button"
          disabled={resetting}
          onClick={async () => {
            setResetting(true);
            await resetVisionWorkspace();
            setResetting(false);
          }}
          className="rounded-xl px-3.5 py-1.5 bg-white/[0.04] border border-white/12 text-slate-300 hover:text-white hover:bg-white/[0.08] caption-5"
        >
          {resetting ? 'Resetting…' : 'Reset Vision Demo Workspace'}
        </button>
      </div>
    </div>
  );
}
