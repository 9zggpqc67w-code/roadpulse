"""Pydantic v2 request/response schemas aligned 1:1 with frontend TypeScript & Zod contracts."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field

UserRole = Literal["administrator", "field-operator", "maintenance-engineer", "viewer"]
RoadCondition = Literal["healthy", "moderate", "severe", "critical", "unmonitored"]
IncidentSeverity = Literal["moderate", "severe", "critical"]
DefectCategory = Literal[
    "pothole",
    "surface-crack",
    "road-depression",
    "uneven-surface",
    "surface-deterioration",
    "other",
]
ReviewStatus = Literal["unreviewed", "verified", "rejected", "merged"]
MaintenanceStatus = Literal["open", "scheduled", "in-progress", "completed", "verified"]
SurveyStatus = Literal["planned", "active", "completed", "reviewed"]
DetectionReviewStatus = Literal["pending", "accepted", "rejected", "merged", "published"]
GpsSource = Literal["unlocated", "exif", "device-sync", "gps-log", "manual-map"]


# ---------------- Auth & Users ----------------
class UserProfileOut(BaseModel):
    id: str
    email: str
    name: str
    role: UserRole
    organization: str = ""
    department: str = ""
    avatarInitials: str = "RP"
    emailVerified: bool = False
    lastLoginAt: Optional[str] = None


class ProfileUpdateIn(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    department: Optional[str] = Field(default=None, max_length=100)


class AdminRoleUpdateIn(BaseModel):
    role: UserRole


class AuthLoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=6, max_length=128)


class AuthRegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=8, max_length=128)
    organization: Optional[str] = Field(default=None, max_length=120)


class PasswordResetIn(BaseModel):
    email: str = Field(min_length=3, max_length=160)


# ---------------- Hardware-Independent Devices & Telemetry ----------------
class DeviceRegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    uniqueIdentifier: str = Field(min_length=3, max_length=48)
    model: str = Field(min_length=2, max_length=64)
    firmwareVersion: str = Field(min_length=1, max_length=24)
    assignedRouteId: Optional[str] = None
    samplingHz: int = Field(default=50, ge=1, le=500)
    sensors: Dict[str, bool] = Field(
        default_factory=lambda: {
            "camera": True,
            "gps": True,
            "accelerometer": True,
            "gyroscope": True,
        }
    )
    isSimulated: bool = False


class DeviceHeartbeatIn(BaseModel):
    deviceId: str
    batteryPct: Optional[int] = Field(default=None, ge=0, le=100)
    firmwareVersion: Optional[str] = None
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    storageUsedPct: Optional[int] = Field(default=None, ge=0, le=100)
    temperatureC: Optional[float] = Field(default=None, ge=-40, le=120)


class TelemetryReadingIn(BaseModel):
    id: str = Field(min_length=1, max_length=128)
    deviceId: str = Field(min_length=1, max_length=80)
    surveyId: Optional[str] = None
    timestamp: str = Field(min_length=8)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    gpsAccuracyM: Optional[float] = Field(default=None, ge=0, le=500)
    speed: float = Field(ge=0, le=250)
    accelerationX: float = Field(ge=-80, le=80)
    accelerationY: float = Field(ge=-80, le=80)
    accelerationZ: float = Field(ge=-80, le=80)
    gyroscopeX: float = Field(ge=-1000, le=1000)
    gyroscopeY: float = Field(ge=-1000, le=1000)
    gyroscopeZ: float = Field(ge=-1000, le=1000)
    batteryPct: Optional[int] = Field(default=None, ge=0, le=100)
    firmwareVersion: Optional[str] = None
    imageUrl: Optional[str] = None
    edgeDetections: Optional[List[Dict[str, Any]]] = None
    isSimulated: bool = False


class TelemetryBatchIn(BaseModel):
    deviceId: Optional[str] = None
    surveyId: Optional[str] = None
    readings: List[TelemetryReadingIn] = Field(min_length=1, max_length=2000)
    isSimulated: bool = False


# ---------------- Roads, Surveys, Incidents, Maintenance ----------------
class RoadSegmentCreateIn(BaseModel):
    id: str = Field(min_length=2, max_length=80)
    name: str = Field(min_length=2, max_length=140)
    zone: str = "RNSIT & Channasandra"
    roadClass: Literal["arterial", "collector", "local"] = "collector"
    condition: RoadCondition = "unmonitored"
    surfaceMaterial: Optional[str] = None
    lanes: int = Field(default=2, ge=1, le=12)
    lengthKm: float = Field(default=0.5, ge=0)
    coordinates: List[List[float]] = Field(min_length=2)


class SurveyCreateIn(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    area: str = "RNSIT & Channasandra"
    roadSegmentId: Optional[str] = None
    deviceId: Optional[str] = None
    operatorName: str = Field(min_length=2, max_length=100)
    startLocation: str = ""
    endLocation: str = ""
    status: SurveyStatus = "planned"
    notes: str = ""
    isSimulated: bool = False


class SurveyStatusPatchIn(BaseModel):
    status: SurveyStatus
    notes: Optional[str] = None


class IncidentCreateIn(BaseModel):
    id: Optional[str] = None
    title: str = Field(min_length=2, max_length=180)
    defectType: str = "Structural Pothole Cluster"
    category: DefectCategory = "pothole"
    corridorId: Optional[str] = None
    corridorName: str = ""
    locality: str = "RNSIT & Channasandra"
    severity: IncidentSeverity = "moderate"
    coordinates: List[float] = Field(min_length=2, max_length=2)  # [lng, lat]
    rawCoordinates: Optional[List[float]] = None
    gpsAccuracyM: Optional[float] = None
    iriScore: Optional[float] = None
    depthMm: Optional[float] = None
    affectedAreaSqm: Optional[float] = None
    yoloConfidencePct: Optional[float] = Field(default=None, ge=0, le=100)
    yoloModelVersion: Optional[str] = None
    vehicleSpeedKmh: Optional[float] = None
    accelerometerX: Optional[float] = None
    accelerometerY: Optional[float] = None
    accelerometerZ: Optional[float] = None
    imageUrl: Optional[str] = None
    annotatedImageUrl: Optional[str] = None
    surveyId: Optional[str] = None
    deviceId: Optional[str] = None
    recommendedAction: str = ""
    summary: str = ""
    source: Literal["seed", "csv-import", "json-import", "manual", "simulator", "ai-vision"] = "manual"
    isSimulated: bool = False


class IncidentPatchIn(BaseModel):
    severity: Optional[IncidentSeverity] = None
    category: Optional[DefectCategory] = None
    reviewStatus: Optional[ReviewStatus] = None
    maintenanceStatus: Optional[MaintenanceStatus] = None
    corridorId: Optional[str] = None
    summary: Optional[str] = None
    recommendedAction: Optional[str] = None
    mergedIntoId: Optional[str] = None


class MaintenanceCreateIn(BaseModel):
    incidentId: str
    roadSegmentId: Optional[str] = None
    priority: Literal["urgent", "high", "medium", "low"] = "medium"
    status: Literal["requested", "scheduled", "in-progress", "completed", "verified"] = "requested"
    assignedPersonnel: str = ""
    scheduledDate: Optional[str] = None
    estimatedCostInr: float = Field(default=0, ge=0)
    beforeImageUrl: Optional[str] = None
    notes: str = ""


class MaintenancePatchIn(BaseModel):
    priority: Optional[Literal["urgent", "high", "medium", "low"]] = None
    status: Optional[Literal["requested", "scheduled", "in-progress", "completed", "verified"]] = None
    assignedPersonnel: Optional[str] = None
    scheduledDate: Optional[str] = None
    completedDate: Optional[str] = None
    actualCostInr: Optional[float] = Field(default=None, ge=0)
    afterImageUrl: Optional[str] = None
    notes: Optional[str] = None


class DatasetImportIn(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    format: Literal["csv", "json", "manual", "simulator"]
    totalRecords: int = Field(ge=0)
    validRecords: int = Field(ge=0)
    warningRecords: int = Field(default=0, ge=0)
    duplicateRecords: int = Field(default=0, ge=0)
    incidents: List[IncidentCreateIn] = Field(default_factory=list)
    readings: List[TelemetryReadingIn] = Field(default_factory=list)
    notes: str = ""
    isSimulated: bool = False


# ---------------- YOLOv8 AI Vision Schemas ----------------
class DetectionReviewPatchIn(BaseModel):
    defectClass: Optional[DefectCategory] = None
    classLabel: Optional[str] = None
    estimatedSeverity: Optional[IncidentSeverity] = None
    reviewStatus: Optional[DetectionReviewStatus] = None
    reviewNotes: Optional[str] = None
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    gpsAccuracyM: Optional[float] = Field(default=None, ge=0, le=500)
    gpsSource: Optional[GpsSource] = None
    roadSegmentId: Optional[str] = None
    surveyId: Optional[str] = None
    mergedIntoId: Optional[str] = None
