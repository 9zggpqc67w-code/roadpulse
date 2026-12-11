import type {
  Prediction,
  PredictionFactor,
  RoadIncident,
  RoadSegment,
  SensorReading,
} from '../types/roadpulse';

/**
 * Transparent demonstration predictive maintenance calculator.
 * Computes 30-day, 90-day, and 180-day health projections, remaining service life,
 * risk level, and explicit factor attribution directly from current road conditions,
 * open incidents, traffic class, and collected IMU vibration samples.
 */
export function computePredictiveMaintenance(
  roads: RoadSegment[],
  incidents: RoadIncident[],
  readings: SensorReading[]
): Prediction[] {
  const activeIncidents = incidents.filter(
    (inc) => inc.reviewStatus !== 'rejected' && inc.maintenanceStatus !== 'verified'
  );

  const rawPredictions = roads
    .filter((r) => r.condition !== 'unmonitored')
    .map((road) => {
      const roadIncidents = activeIncidents.filter(
        (inc) => inc.corridorId === road.id
      );
      const criticalCount = roadIncidents.filter(
        (i) => i.severity === 'critical'
      ).length;
      const severeCount = roadIncidents.filter(
        (i) => i.severity === 'severe'
      ).length;

      // Derive current health score cleanly from road metadata or IRI fallback
      const currentHealthScore =
        typeof road.healthScore === 'number'
          ? road.healthScore
          : Math.max(12, Math.min(98, Math.round(104 - road.iriScore * 11.5)));

      // Estimate local vibration pressure from IMU readings near road midpoint
      const mid = road.coordinates[Math.floor(road.coordinates.length / 2)] ?? [
        77.51838, 12.90179,
      ];
      const nearbyReadings = readings.filter(
        (r) =>
          Math.abs(r.latitude - mid[1]) < 0.0045 &&
          Math.abs(r.longitude - mid[0]) < 0.0045
      );
      const avgVerticalJitter =
        nearbyReadings.length > 0
          ? nearbyReadings.reduce(
              (acc, r) => acc + Math.abs(r.accelerationZ - 9.81),
              0
            ) / nearbyReadings.length
          : road.iriScore * 0.42;

      const trafficMultiplier =
        road.roadClass === 'arterial'
          ? 1.38
          : road.roadClass === 'collector'
            ? 1.12
            : 0.85;

      const defectLoad =
        criticalCount * 2.4 + severeCount * 1.25 + roadIncidents.length * 0.45;
      const roughnessPressure = Math.max(0.4, (road.iriScore - 1.4) * 0.72);
      const vibrationPressure = Math.min(3.5, avgVerticalJitter * 0.48);

      // Monthly health score loss (points/month)
      const deteriorationRatePerMonth = Number(
        Math.max(
          0.6,
          Math.min(
            11.5,
            (roughnessPressure + defectLoad * 0.65 + vibrationPressure * 0.55) *
              trafficMultiplier
          )
        ).toFixed(2)
      );

      const projected30dHealth = Math.max(
        5,
        Math.round(currentHealthScore - deteriorationRatePerMonth)
      );
      const projected90dHealth = Math.max(
        5,
        Math.round(currentHealthScore - deteriorationRatePerMonth * 3.15)
      );
      const projected180dHealth = Math.max(
        5,
        Math.round(currentHealthScore - deteriorationRatePerMonth * 6.5)
      );

      // Threshold for major rehabilitation is health score <= 30
      const pointsToCritical = Math.max(0, currentHealthScore - 30);
      const remainingServiceMonths =
        currentHealthScore <= 30
          ? Math.max(1, Math.round(currentHealthScore / 10))
          : Math.min(
              60,
              Math.max(2, Math.round(pointsToCritical / deteriorationRatePerMonth))
            );

      const riskLevel: Prediction['riskLevel'] =
        projected90dHealth < 35 || criticalCount >= 1
          ? 'critical'
          : projected90dHealth < 52 || severeCount >= 1
            ? 'high'
            : projected180dHealth < 65
              ? 'moderate'
              : 'low';

      const totalSignal =
        roughnessPressure +
        Math.max(0.4, defectLoad) +
        trafficMultiplier * 1.2 +
        Math.max(0.3, vibrationPressure);

      const factors: PredictionFactor[] = [
        {
          factor: 'Surface roughness (IRI)',
          weightPct: Math.round((roughnessPressure / totalSignal) * 100),
          detail: `Measured IRI ${road.iriScore.toFixed(2)} m/km accelerates dynamic axle fatigue.`,
        },
        {
          factor: 'Active defect density',
          weightPct: Math.round((Math.max(0.4, defectLoad) / totalSignal) * 100),
          detail: `${roadIncidents.length} open anomalies (${criticalCount} critical, ${severeCount} severe) along ${road.lengthKm.toFixed(2)} km.`,
        },
        {
          factor: 'Corridor traffic class',
          weightPct: Math.round(((trafficMultiplier * 1.2) / totalSignal) * 100),
          detail: `${road.roadClass.charAt(0).toUpperCase() + road.roadClass.slice(1)} carriageway (${road.lanes} lanes) carries sustained wheel load.`,
        },
        {
          factor: 'IMU vibration signature',
          weightPct: Math.max(
            5,
            100 -
              Math.round((roughnessPressure / totalSignal) * 100) -
              Math.round((Math.max(0.4, defectLoad) / totalSignal) * 100) -
              Math.round(((trafficMultiplier * 1.2) / totalSignal) * 100)
          ),
          detail: `Mean vertical Z-axis deviation ${avgVerticalJitter.toFixed(2)} m/s² from survey telemetry.`,
        },
      ];

      const recommendedAction =
        riskLevel === 'critical'
          ? 'Schedule immediate full-depth structural patching and binder overlay within 14 days'
          : riskLevel === 'high'
            ? 'Plan micro-milling and polymer-modified bituminous overlay within 45 days'
            : riskLevel === 'moderate'
              ? 'Apply preventive crack sealing and slurry seal ahead of monsoon cycle'
              : 'Maintain routine quarterly sensor inspection pass';

      return {
        roadSegmentId: road.id,
        roadSegmentName: road.name,
        zone: road.zone,
        currentHealthScore,
        currentIri: road.iriScore,
        projected30dHealth,
        projected90dHealth,
        projected180dHealth,
        deteriorationRatePerMonth,
        riskLevel,
        priorityRank: 0,
        remainingServiceMonths,
        recommendedAction,
        contributingFactors: factors,
      };
    });

  // Sort highest urgency first (lowest projected 90d health & shortest service life)
  rawPredictions.sort((a, b) => {
    const riskOrder = { critical: 0, high: 1, moderate: 2, low: 3 };
    const diff = riskOrder[a.riskLevel] - riskOrder[b.riskLevel];
    if (diff !== 0) return diff;
    return a.projected90dHealth - b.projected90dHealth;
  });

  return rawPredictions.map((item, idx) => ({
    ...item,
    priorityRank: idx + 1,
  }));
}
