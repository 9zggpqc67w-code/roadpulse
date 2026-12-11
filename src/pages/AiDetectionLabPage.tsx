import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  Camera,
  CheckSquare,
  Cpu,
  Film,
  Image as ImageIcon,
  Images,
  Radio,
  SlidersHorizontal,
} from 'lucide-react';
import { LayoutGroup, motion } from 'motion/react';
import { useVision } from '../context/VisionContext';
import type {
  HardwareInferenceArchitecture,
  InferenceAdapterMode,
} from '../types/vision';
import { SingleImageTab } from '../components/vision/SingleImageTab';
import { VideoDetectionTab } from '../components/vision/VideoDetectionTab';
import { BatchDetectionTab } from '../components/vision/BatchDetectionTab';
import { LiveCameraTab } from '../components/vision/LiveCameraTab';
import { DetectionReviewQueueTab } from '../components/vision/DetectionReviewQueueTab';
import { RP_SPRING_MICRO, RP_SPRING_NAV } from '../utils/motionPresets';

type LabTabId = 'single' | 'video' | 'batch' | 'live' | 'review';

export function AiDetectionLabPage() {
  const { state, analytics, updateSettings, simulateHardwareVisionPacket } = useVision();
  const { settings } = state;

  const [activeTab, setActiveTab] = useState<LabTabId>('single');
  const [simulatingPacket, setSimulatingPacket] = useState(false);
  const [packetNotice, setPacketNotice] = useState<string | null>(null);

  const tabs: { id: LabTabId; label: string; icon: typeof ImageIcon; count?: number }[] = [
    { id: 'single', label: 'Single Image', icon: ImageIcon },
    { id: 'video', label: 'Video Detection', icon: Film },
    { id: 'batch', label: 'Batch Images', icon: Images },
    { id: 'live', label: 'Live Camera', icon: Camera },
    {
      id: 'review',
      label: 'Review & Publish Queue',
      icon: CheckSquare,
      count: analytics.pendingReview,
    },
  ];

  const handleSimulatePacket = async () => {
    setSimulatingPacket(true);
    setPacketNotice(null);
    try {
      const rec = await simulateHardwareVisionPacket();
      setPacketNotice(
        `Simulated ${
          settings.hardwareArchitecture === 'edge-on-device'
            ? 'Edge On-Device'
            : 'Remote Server'
        } packet ${rec.id} synced with GPS + 6-axis IMU and queued for review.`
      );
    } finally {
      setSimulatingPacket(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Hero & Adapter Status Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="caption-5 uppercase tracking-[0.16em] text-teal-300">
            YOLOv8 Computer Vision Workspace
          </p>
          <h2 className="title-1 text-white">AI Detection Lab</h2>
          <p className="body-5 text-slate-400 max-w-2xl">
            Run pothole and surface defect detection on images, dashcam videos, image batches, or live camera feeds, then verify GPS coordinates before publishing to the 3D Digital Twin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            to="/ai-models"
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 bg-white/[0.04] border border-white/10 text-slate-200 hover:bg-white/[0.08] button-xsm"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-teal-300" />
            <span>Model Management</span>
          </Link>
          <Link
            to="/ai-analytics"
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 bg-white/[0.04] border border-white/10 text-slate-200 hover:bg-white/[0.08] button-xsm"
          >
            <BarChart3 className="w-3.5 h-3.5 text-teal-300" />
            <span>AI Analytics</span>
          </Link>
        </div>
      </div>

      {/* Adapter Selector & Hardware Telemetry Pipeline Bar */}
      <div className="rounded-2xl rp-glass p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4 border border-white/10">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label htmlFor="lab-adapter-select" className="caption-5 text-slate-400 whitespace-nowrap">
              Inference Adapter
            </label>
            <select
              id="lab-adapter-select"
              value={settings.activeAdapter}
              onChange={(e) =>
                updateSettings({ activeAdapter: e.target.value as InferenceAdapterMode })
              }
              className="rounded-xl bg-white/[0.05] border border-white/12 px-3 py-1.5 caption-4 text-slate-100 focus:outline-none focus:border-teal-300/45"
            >
              <option value="mock-demo" className="bg-[#07101c]">
                Demonstration Mode (Mock Adapter)
              </option>
              <option value="remote-fastapi" className="bg-[#07101c]">
                Remote FastAPI YOLOv8 Server
              </option>
              <option value="browser-onnx" className="bg-[#07101c]">
                Browser ONNX Runtime Web
              </option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <Cpu className="w-3.5 h-3.5 text-slate-400" />
            <label htmlFor="lab-hw-arch" className="caption-5 text-slate-400 whitespace-nowrap">
              Hardware Pipeline
            </label>
            <select
              id="lab-hw-arch"
              value={settings.hardwareArchitecture}
              onChange={(e) =>
                updateSettings({
                  hardwareArchitecture: e.target.value as HardwareInferenceArchitecture,
                })
              }
              className="rounded-xl bg-white/[0.05] border border-white/12 px-3 py-1.5 caption-4 text-slate-100 focus:outline-none focus:border-teal-300/45"
            >
              <option value="edge-on-device" className="bg-[#07101c]">
                Edge On-Device YOLOv8 (Jetson / RPi)
              </option>
              <option value="remote-server" className="bg-[#07101c]">
                Remote Server Inference (FastAPI)
              </option>
            </select>
          </div>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          transition={RP_SPRING_MICRO}
          disabled={simulatingPacket}
          onClick={() => void handleSimulatePacket()}
          className="inline-flex items-center gap-2 rounded-xl px-3.5 py-2 bg-white/[0.05] border border-white/12 text-slate-200 hover:bg-white/[0.1] disabled:opacity-50 button-xsm shrink-0"
        >
          <Radio className="w-3.5 h-3.5 text-teal-300" />
          <span>
            {simulatingPacket
              ? 'Ingesting Simulated Packet…'
              : 'Simulate Hardware Camera + GPS + IMU Packet'}
          </span>
        </motion.button>
      </div>

      {packetNotice && (
        <div className="rounded-xl border border-teal-300/35 bg-teal-400/12 px-4 py-2.5 caption-4 text-teal-100 flex flex-wrap items-center justify-between gap-2">
          <span>{packetNotice}</span>
          <button
            type="button"
            onClick={() => {
              setActiveTab('review');
              setPacketNotice(null);
            }}
            className="caption-5 text-teal-200 underline hover:text-white"
          >
            Open Review Queue
          </button>
        </div>
      )}

      {/* Mode Switcher Tabs */}
      <LayoutGroup id="rp-ai-lab-tabs">
        <div
          role="tablist"
          aria-label="AI Detection Lab modes"
          className="flex flex-wrap items-center gap-1.5 border-b border-white/10 pb-3"
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const isActive = activeTab === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => setActiveTab(t.id)}
                className={`relative px-3.5 py-2 rounded-xl caption-3 inline-flex items-center gap-2 transition-colors ${
                  isActive ? 'text-teal-100' : 'text-slate-400 hover:text-white'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="rp-ai-lab-active-tab"
                    transition={RP_SPRING_NAV}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl bg-teal-400/16 border border-teal-300/35"
                  />
                )}
                <Icon className="relative z-10 w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="relative z-10 whitespace-nowrap">{t.label}</span>
                {typeof t.count === 'number' && t.count > 0 && (
                  <span className="relative z-10 caption-5 rp-mono text-amber-200">
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </LayoutGroup>

      {/* Active Mode Workspace */}
      <div>
        {activeTab === 'single' && <SingleImageTab />}
        {activeTab === 'video' && <VideoDetectionTab />}
        {activeTab === 'batch' && <BatchDetectionTab />}
        {activeTab === 'live' && <LiveCameraTab />}
        {activeTab === 'review' && <DetectionReviewQueueTab />}
      </div>
    </div>
  );
}
