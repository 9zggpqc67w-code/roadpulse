import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'motion/react';
import { RP_EASE } from './utils/motionPresets';
import { AuthProvider } from './context/AuthContext';
import { RoadPulseProvider } from './context/RoadPulseContext';
import { VisionProvider } from './context/VisionContext';
import { PlatformShell } from './components/layout/PlatformShell';
import { LandingPage } from './pages/LandingPage';
import {
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
} from './pages/AuthPages';
import { DigitalTwinPage } from './pages/DigitalTwinPage';
import { DashboardPage } from './pages/DashboardPage';
import { DataCentrePage } from './pages/DataCentrePage';
import { DevicesPage } from './pages/DevicesPage';
import { DeviceDetailPage } from './pages/DeviceDetailPage';
import { SurveysPage } from './pages/SurveysPage';
import { RoadInventoryPage } from './pages/RoadInventoryPage';
import { RoadDetailPage } from './pages/RoadDetailPage';
import { IncidentsPage } from './pages/IncidentsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { PredictionsPage } from './pages/PredictionsPage';
import { MaintenancePage } from './pages/MaintenancePage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { AiDetectionLabPage } from './pages/AiDetectionLabPage';
import { ModelManagementPage } from './pages/ModelManagementPage';
import { AiAnalyticsPage } from './pages/AiAnalyticsPage';

export default function App() {
  return (
    <MotionConfig reducedMotion="user" transition={{ ease: RP_EASE }}>
      <AuthProvider>
        <RoadPulseProvider>
          <VisionProvider>
            <BrowserRouter>
              <Routes>
                {/* Public Landing & Clearly Labelled Demo Auth Pages */}
                <Route path="/" element={<LandingPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />

                {/* Full-Screen Preserved 3D Digital Twin */}
                <Route path="/twin" element={<DigitalTwinPage />} />

                {/* Management Platform Pages inside Collapsible Sidebar Shell */}
                <Route element={<PlatformShell />}>
                  <Route path="/dashboard" element={<DashboardPage />} />
                  <Route path="/ai-lab" element={<AiDetectionLabPage />} />
                  <Route path="/ai-models" element={<ModelManagementPage />} />
                  <Route path="/ai-analytics" element={<AiAnalyticsPage />} />
                  <Route path="/data-centre" element={<DataCentrePage />} />
                  <Route path="/devices" element={<DevicesPage />} />
                  <Route path="/devices/:deviceId" element={<DeviceDetailPage />} />
                  <Route path="/surveys" element={<SurveysPage />} />
                  <Route path="/roads" element={<RoadInventoryPage />} />
                  <Route path="/roads/:roadId" element={<RoadDetailPage />} />
                  <Route path="/incidents" element={<IncidentsPage />} />
                  <Route path="/analytics" element={<AnalyticsPage />} />
                  <Route path="/predictions" element={<PredictionsPage />} />
                  <Route path="/maintenance" element={<MaintenancePage />} />
                  <Route path="/reports" element={<ReportsPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                </Route>

                {/* Fallback */}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </BrowserRouter>
          </VisionProvider>
        </RoadPulseProvider>
      </AuthProvider>
    </MotionConfig>
  );
}
