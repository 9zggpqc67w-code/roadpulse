import * as maplibregl from 'maplibre-gl';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {
  BuildingFootprint,
  LayerControls,
  LngLat,
  RoadIncident,
  RoadSegment,
} from '../../types/roadpulse';
import {
  CONDITION_COLORS,
  RR_NAGAR_ORIGIN,
  samplePolylineAt,
} from '../../utils/geoMath';

interface PulsePacket {
  roadIndex: number;
  offset: number;
  speed: number;
  color: THREE.Color;
}

interface IncidentVisual {
  incident: RoadIncident;
  x: number;
  z: number;
  beam: THREE.Mesh;
  beacon: THREE.Mesh;
  baseRing: THREE.Mesh;
  pulseRings: THREE.Mesh[];
  phaseOffset: number;
}

export interface ThreeLayerRuntimeState {
  controls: LayerControls;
  selectedIncidentId: string | null;
  buildingReveal: number;
  roadFlowReveal: number;
  markersReveal: number;
}

const FOG_COLOR_HEX = 0x05101b;

/**
 * Custom MapLibre GL JS Three.js WebGL layer rendering:
 * 1. Batched extruded OpenStreetMap 3D buildings with dark translucent smoked faces
 * 2. Luminous cyan & emerald-teal wireframe architectural outlines via THREE.EdgesGeometry
 * 3. Controlled additive glow halo & distance atmospheric fog shaders
 * 4. Animated luminous data pulses travelling along monitored RR Nagar roads
 * 5. Subtle floating infrastructure data particles
 * 6. Geographically anchored 3D spatial road defect beacons & expanding critical pulse rings
 */
export class RoadPulseThreeLayer implements maplibregl.CustomLayerInterface {
  id = 'roadpulse-3d-twin';
  type: 'custom' = 'custom';
  renderingMode: '3d' = '3d';

  private map: maplibregl.Map | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();

  private originLngLat: LngLat = RR_NAGAR_ORIGIN;
  private originMerc!: maplibregl.MercatorCoordinate;
  private meterScale!: number;
  private modelTransformMatrix!: THREE.Matrix4;

  // Reusable scratch matrices (zero per-frame GC allocation)
  private readonly _projMat = new THREE.Matrix4();
  private readonly _mvpMat = new THREE.Matrix4();

  // Groups & materials
  private buildingsGroup = new THREE.Group();
  private buildingSolidMesh: THREE.Mesh | null = null;
  private buildingEdgesMesh: THREE.LineSegments | null = null;
  private buildingRoofHaloMesh: THREE.LineSegments | null = null;

  private buildingSolidMat: THREE.ShaderMaterial;
  private buildingEdgesMat: THREE.ShaderMaterial;
  private buildingHaloMat: THREE.ShaderMaterial;

  // Road flow pulses
  private roads: RoadSegment[];
  private pulsePackets: PulsePacket[] = [];
  private pulsePoints: THREE.Points | null = null;
  private pulsePositions!: Float32Array;
  private pulseMat: THREE.ShaderMaterial;

  // Ambient data particles
  private ambientParticles: THREE.Points | null = null;
  private ambientMat: THREE.ShaderMaterial;

  // Spatial defect beacons
  private incidentsGroup = new THREE.Group();
  private incidentVisuals: IncidentVisual[] = [];
  private incidents: RoadIncident[];

  private startTime = performance.now();
  private state: ThreeLayerRuntimeState;
  private pendingBuildings: BuildingFootprint[] = [];
  private isSoftwareGl = false;
  private repaintTimer: number | null = null;
  private disposed = false;

  constructor(
    roads: RoadSegment[],
    incidents: RoadIncident[],
    initialBuildings: BuildingFootprint[],
    initialState: ThreeLayerRuntimeState,
    isSoftwareGl: boolean,
    initialOrigin: LngLat = RR_NAGAR_ORIGIN
  ) {
    this.roads = roads;
    this.incidents = incidents;
    this.pendingBuildings = initialBuildings;
    this.state = { ...initialState };
    this.isSoftwareGl = isSoftwareGl;
    this.computeOriginTransform(initialOrigin);

    // 1. Dark semi-transparent architectural volume shader
    this.buildingSolidMat = new THREE.ShaderMaterial({
      uniforms: {
        uReveal: { value: initialState.buildingReveal },
        uOutlineIntensity: { value: initialState.controls.buildingOutlineIntensity },
        uFogIntensity: { value: initialState.controls.fogIntensity },
        uFogColor: { value: new THREE.Color(FOG_COLOR_HEX) },
        uTime: { value: 0 },
      },
      vertexShader: `
        attribute float aHeightNorm;
        attribute float aRadialDist;
        uniform float uReveal;
        varying float vHeightNorm;
        varying float vWorldDist;
        varying vec3 vNormalDir;
        varying float vLocalReveal;

        void main() {
          // Progressive radial architectural wave reveal from RR Nagar center
          float wave = clamp((uReveal * 1.45) - (aRadialDist / 1600.0) * 0.45, 0.0, 1.0);
          float easedWave = wave * wave * (3.0 - 2.0 * wave);
          vLocalReveal = easedWave;
          vHeightNorm = aHeightNorm;
          vNormalDir = normalize(normal);

          vec3 pos = position;
          pos.y *= mix(0.02, 1.0, easedWave);
          vWorldDist = length(pos.xz);

          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uOutlineIntensity;
        uniform float uFogIntensity;
        uniform vec3 uFogColor;
        uniform float uTime;
        varying float vHeightNorm;
        varying float vWorldDist;
        varying vec3 vNormalDir;
        varying float vLocalReveal;

        void main() {
          if (vLocalReveal < 0.01) discard;

          // Deep obsidian-navy architectural glass body
          vec3 baseDark = vec3(0.022, 0.055, 0.088);
          vec3 upperTint = vec3(0.045, 0.135, 0.195);
          vec3 bodyCol = mix(baseDark, upperTint, pow(vHeightNorm, 0.85));

          // Subtle horizontal floor band illumination
          float floorBand = smoothstep(0.92, 0.99, fract(vHeightNorm * 5.0));
          bodyCol += vec3(0.06, 0.28, 0.30) * floorBand * 0.35 * uOutlineIntensity;

          // Subtle top rooftop sheen
          float roofMask = step(0.85, abs(vNormalDir.y));
          bodyCol += vec3(0.03, 0.14, 0.16) * roofMask * uOutlineIntensity;

          // Distance atmospheric fog attenuation
          float fogFactor = 1.0 - exp(-pow(vWorldDist * 0.00072 * (0.45 + uFogIntensity), 1.85));
          fogFactor = clamp(fogFactor, 0.0, 0.94);
          vec3 finalCol = mix(bodyCol, uFogColor, fogFactor);

          float alpha = mix(0.62, 0.46, vHeightNorm) * vLocalReveal * (1.0 - fogFactor * 0.78);
          gl_FragColor = vec4(finalCol, alpha);
        }
      `,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    // 2. Crisp luminous cyan & emerald-teal wireframe architectural edge shader
    this.buildingEdgesMat = new THREE.ShaderMaterial({
      uniforms: {
        uReveal: { value: initialState.buildingReveal },
        uIntensity: { value: initialState.controls.buildingOutlineIntensity },
        uFogIntensity: { value: initialState.controls.fogIntensity },
        uTime: { value: 0 },
      },
      vertexShader: `
        attribute float aHeightNorm;
        attribute float aRadialDist;
        uniform float uReveal;
        varying float vHeightNorm;
        varying float vWorldDist;
        varying float vLocalReveal;

        void main() {
          float wave = clamp((uReveal * 1.45) - (aRadialDist / 1600.0) * 0.45, 0.0, 1.0);
          float easedWave = wave * wave * (3.0 - 2.0 * wave);
          vLocalReveal = easedWave;
          vHeightNorm = aHeightNorm;

          vec3 pos = position;
          pos.y *= mix(0.02, 1.0, easedWave);
          vWorldDist = length(pos.xz);

          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uIntensity;
        uniform float uFogIntensity;
        uniform float uTime;
        varying float vHeightNorm;
        varying float vWorldDist;
        varying float vLocalReveal;

        void main() {
          if (vLocalReveal < 0.01 || uIntensity < 0.02) discard;

          // Cyan -> luminous emerald-teal -> electric aqua rooftop crown
          vec3 lowEdge = vec3(0.08, 0.72, 0.78);
          vec3 midEdge = vec3(0.22, 0.96, 0.82);
          vec3 topEdge = vec3(0.58, 1.0, 0.98);

          vec3 col = mix(lowEdge, midEdge, smoothstep(0.0, 0.55, vHeightNorm));
          col = mix(col, topEdge, smoothstep(0.55, 1.0, vHeightNorm));

          // Subtle breathing scan pulse across the city wireframe
          float scan = 0.92 + 0.08 * sin(uTime * 1.2 - vWorldDist * 0.008);

          // Distance fade into atmospheric haze
          float distFade = exp(-pow(vWorldDist * 0.00058 * (0.4 + uFogIntensity), 1.55));
          float alpha = clamp((0.52 + 0.48 * vHeightNorm) * uIntensity * scan * vLocalReveal * distFade, 0.0, 1.0);

          gl_FragColor = vec4(col * (0.95 + 0.45 * uIntensity), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    // 3. Soft rooftop crown bloom aura pass
    this.buildingHaloMat = new THREE.ShaderMaterial({
      uniforms: {
        uReveal: { value: initialState.buildingReveal },
        uIntensity: { value: initialState.controls.buildingOutlineIntensity },
        uFogIntensity: { value: initialState.controls.fogIntensity },
      },
      vertexShader: `
        attribute float aRadialDist;
        uniform float uReveal;
        varying float vWorldDist;
        varying float vLocalReveal;

        void main() {
          float wave = clamp((uReveal * 1.45) - (aRadialDist / 1600.0) * 0.45, 0.0, 1.0);
          vLocalReveal = wave * wave * (3.0 - 2.0 * wave);
          vec3 pos = position;
          pos.y *= mix(0.02, 1.0, vLocalReveal);
          pos.y += 0.35;
          vWorldDist = length(pos.xz);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uIntensity;
        uniform float uFogIntensity;
        varying float vWorldDist;
        varying float vLocalReveal;

        void main() {
          if (vLocalReveal < 0.01 || uIntensity < 0.05) discard;
          float distFade = exp(-pow(vWorldDist * 0.0008 * (0.4 + uFogIntensity), 1.6));
          vec3 glow = vec3(0.22, 0.95, 0.85);
          float alpha = clamp(0.32 * uIntensity * vLocalReveal * distFade, 0.0, 0.7);
          gl_FragColor = vec4(glow, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    // 4. Road light pulse shader (soft glowing data packets along corridors)
    this.pulseMat = new THREE.ShaderMaterial({
      uniforms: {
        uIntensity: { value: initialState.controls.roadIlluminationIntensity },
        uReveal: { value: initialState.roadFlowReveal },
        uPixelRatio: { value: isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2) },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        uniform float uPixelRatio;
        varying vec3 vColor;

        void main() {
          vColor = aColor;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio;
        }
      `,
      fragmentShader: `
        uniform float uIntensity;
        uniform float uReveal;
        varying vec3 vColor;

        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float r = length(c) * 2.0;
          if (r > 1.0) discard;
          float core = exp(-r * r * 5.2);
          float halo = exp(-r * r * 1.7) * 0.55;
          float alpha = clamp((core + halo) * uIntensity * uReveal, 0.0, 1.0);
          vec3 col = mix(vColor, vec3(1.0, 0.98, 0.95), core * 0.65);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    // 5. Ambient floating infrastructure telemetry particles
    this.ambientMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uReveal: { value: initialState.roadFlowReveal },
        uFogIntensity: { value: initialState.controls.fogIntensity },
        uPixelRatio: { value: isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2) },
      },
      vertexShader: `
        attribute float aPhase;
        attribute float aSpeed;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vAlpha;

        void main() {
          vec3 pos = position;
          float cycle = fract((pos.y / 65.0) + uTime * aSpeed + aPhase);
          pos.y = 4.0 + cycle * 62.0;
          pos.x += sin(uTime * 0.4 + aPhase * 6.28) * 3.5;
          pos.z += cos(uTime * 0.35 + aPhase * 6.28) * 3.5;

          // Smooth fade in at bottom, fade out at top
          vAlpha = sin(cycle * 3.14159) * 0.68;

          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
          gl_PointSize = (3.8 + 2.4 * sin(aPhase * 12.0)) * uPixelRatio;
        }
      `,
      fragmentShader: `
        uniform float uReveal;
        uniform float uFogIntensity;
        varying float vAlpha;

        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float r = length(c) * 2.0;
          if (r > 1.0) discard;
          float glow = exp(-r * r * 3.5);
          vec3 col = vec3(0.24, 0.92, 0.88);
          float alpha = glow * vAlpha * uReveal * (1.0 - uFogIntensity * 0.22);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.scene.add(this.buildingsGroup);
    this.scene.add(this.incidentsGroup);
  }

  private lngLatToLocalXZ(coord: LngLat): [number, number] {
    const mc = maplibregl.MercatorCoordinate.fromLngLat(coord, 0);
    const xEast = (mc.x - this.originMerc.x) / this.meterScale;
    const zSouth = (mc.y - this.originMerc.y) / this.meterScale;
    return [xEast, zSouth];
  }

  onAdd(map: maplibregl.Map, gl: WebGLRenderingContext): void {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({
      canvas: map.getCanvas(),
      context: gl,
      antialias: false,
    });
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.rebuildBuildingMeshes(this.pendingBuildings);
    this.buildRoadPulses();
    this.buildAmbientParticles();
    this.buildIncidentBeacons();
    this.scheduleRepaint();
  }

  onRemove(): void {
    this.disposed = true;
    if (this.repaintTimer !== null) {
      window.clearTimeout(this.repaintTimer);
      this.repaintTimer = null;
    }

    this.disposeBuildings();

    if (this.pulsePoints) {
      this.pulsePoints.geometry.dispose();
      this.scene.remove(this.pulsePoints);
    }
    if (this.ambientParticles) {
      this.ambientParticles.geometry.dispose();
      this.scene.remove(this.ambientParticles);
    }
    for (const vis of this.incidentVisuals) {
      vis.beam.geometry.dispose();
      (vis.beam.material as THREE.Material).dispose();
      vis.beacon.geometry.dispose();
      (vis.beacon.material as THREE.Material).dispose();
      vis.baseRing.geometry.dispose();
      (vis.baseRing.material as THREE.Material).dispose();
      for (const pr of vis.pulseRings) {
        pr.geometry.dispose();
        (pr.material as THREE.Material).dispose();
      }
    }
    this.incidentVisuals = [];

    this.buildingSolidMat.dispose();
    this.buildingEdgesMat.dispose();
    this.buildingHaloMat.dispose();
    this.pulseMat.dispose();
    this.ambientMat.dispose();
    this.renderer = null;
    this.map = null;
  }

  private computeOriginTransform(origin: LngLat): void {
    this.originLngLat = origin;
    this.originMerc = maplibregl.MercatorCoordinate.fromLngLat(origin, 0);
    this.meterScale = this.originMerc.meterInMercatorCoordinateUnits();

    // Exact local-meters (X=East, Y=Up, Z=South) -> MapLibre Mercator matrix
    const rotationX = new THREE.Matrix4().makeRotationAxis(
      new THREE.Vector3(1, 0, 0),
      Math.PI / 2
    );
    const scaleMat = new THREE.Matrix4().makeScale(
      this.meterScale,
      -this.meterScale,
      this.meterScale
    );
    const translateMat = new THREE.Matrix4().makeTranslation(
      this.originMerc.x,
      this.originMerc.y,
      this.originMerc.z
    );
    this.modelTransformMatrix = translateMat
      .multiply(scaleMat)
      .multiply(rotationX);
  }

  public getOrigin(): LngLat {
    return this.originLngLat;
  }

  public setOrigin(origin: LngLat): void {
    this.computeOriginTransform(origin);
    if (!this.renderer) return;
    this.rebuildBuildingMeshes(this.pendingBuildings);
    this.disposeIncidents();
    this.buildIncidentBeacons();
    if (this.pulsePoints) {
      this.pulsePoints.geometry.dispose();
      this.scene.remove(this.pulsePoints);
      this.pulsePoints = null;
    }
    this.buildRoadPulses();
    this.map?.triggerRepaint();
  }

  public updateState(next: Partial<ThreeLayerRuntimeState>): void {
    this.state = {
      ...this.state,
      ...next,
    };
    this.map?.triggerRepaint();
  }

  public setBuildings(buildings: BuildingFootprint[]): void {
    this.pendingBuildings = buildings;
    if (this.renderer) {
      this.rebuildBuildingMeshes(buildings);
      this.map?.triggerRepaint();
    }
  }

  public setIncidents(incidents: RoadIncident[]): void {
    this.incidents = incidents;
    if (!this.renderer) return;
    this.disposeIncidents();
    this.buildIncidentBeacons();
    this.map?.triggerRepaint();
  }

  public setRoads(roads: RoadSegment[]): void {
    this.roads = roads;
    if (!this.renderer) return;
    if (this.pulsePoints) {
      this.pulsePoints.geometry.dispose();
      this.scene.remove(this.pulsePoints);
      this.pulsePoints = null;
    }
    this.buildRoadPulses();
    this.map?.triggerRepaint();
  }

  private disposeIncidents(): void {
    for (const vis of this.incidentVisuals) {
      this.incidentsGroup.remove(vis.beam);
      this.incidentsGroup.remove(vis.beacon);
      this.incidentsGroup.remove(vis.baseRing);
      vis.beam.geometry.dispose();
      (vis.beam.material as THREE.Material).dispose();
      vis.beacon.geometry.dispose();
      (vis.beacon.material as THREE.Material).dispose();
      vis.baseRing.geometry.dispose();
      (vis.baseRing.material as THREE.Material).dispose();
      for (const pr of vis.pulseRings) {
        this.incidentsGroup.remove(pr);
        pr.geometry.dispose();
        (pr.material as THREE.Material).dispose();
      }
    }
    this.incidentVisuals = [];
  }

  private disposeBuildings(): void {
    if (this.buildingSolidMesh) {
      this.buildingSolidMesh.geometry.dispose();
      this.buildingsGroup.remove(this.buildingSolidMesh);
      this.buildingSolidMesh = null;
    }
    if (this.buildingEdgesMesh) {
      this.buildingEdgesMesh.geometry.dispose();
      this.buildingsGroup.remove(this.buildingEdgesMesh);
      this.buildingEdgesMesh = null;
    }
    if (this.buildingRoofHaloMesh) {
      this.buildingRoofHaloMesh.geometry.dispose();
      this.buildingsGroup.remove(this.buildingRoofHaloMesh);
      this.buildingRoofHaloMesh = null;
    }
  }

  /**
   * Batches all real OpenStreetMap building footprints into:
   * - One merged solid BufferGeometry (1 draw call)
   * - One merged THREE.EdgesGeometry wireframe BufferGeometry (1 draw call)
   * - One merged rooftop aura halo BufferGeometry (1 draw call)
   */
  private rebuildBuildingMeshes(buildings: BuildingFootprint[]): void {
    this.disposeBuildings();
    if (buildings.length === 0) return;

    const solidGeos: THREE.BufferGeometry[] = [];
    const edgePositions: number[] = [];
    const edgeHeightNorms: number[] = [];
    const edgeRadialDists: number[] = [];

    const roofPositions: number[] = [];
    const roofRadialDists: number[] = [];

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.ring.length < 3) continue;

      const localPts: [number, number][] = [];
      let cx = 0;
      let cz = 0;

      for (let j = 0; j < b.ring.length; j++) {
        const [x, z] = this.lngLatToLocalXZ(b.ring[j]);
        // Skip duplicate consecutive vertices
        if (
          j > 0 &&
          Math.abs(x - localPts[localPts.length - 1][0]) < 0.15 &&
          Math.abs(z - localPts[localPts.length - 1][1]) < 0.15
        ) {
          continue;
        }
        localPts.push([x, z]);
        cx += x;
        cz += z;
      }

      if (localPts.length < 3) continue;
      cx /= localPts.length;
      cz /= localPts.length;
      const radialDist = Math.hypot(cx, cz);

      // Build 2D Shape in (x, -z) plane, then rotateX(-PI/2) so extruded depth rises along +Y
      const shape = new THREE.Shape();
      shape.moveTo(localPts[0][0], -localPts[0][1]);
      for (let j = 1; j < localPts.length; j++) {
        shape.lineTo(localPts[j][0], -localPts[j][1]);
      }
      shape.closePath();

      const h = Math.max(4.5, b.height);
      const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
        depth: h,
        bevelEnabled: false,
        steps: 1,
      });
      // Map (x, -z, depth) -> (x, depth, z)
      extrudeGeo.rotateX(-Math.PI / 2);

      // Attach per-vertex normalized height and radial distance for shaders
      const posAttr = extrudeGeo.attributes.position;
      const vertCount = posAttr.count;
      const heightNormArr = new Float32Array(vertCount);
      const radialArr = new Float32Array(vertCount);

      for (let v = 0; v < vertCount; v++) {
        heightNormArr[v] = Math.max(0, Math.min(1, posAttr.getY(v) / h));
        radialArr[v] = radialDist;
      }
      extrudeGeo.setAttribute(
        'aHeightNorm',
        new THREE.BufferAttribute(heightNormArr, 1)
      );
      extrudeGeo.setAttribute(
        'aRadialDist',
        new THREE.BufferAttribute(radialArr, 1)
      );

      // Extract clean architectural wireframe edges using Three.js EdgesGeometry
      const edgesGeo = new THREE.EdgesGeometry(extrudeGeo, 18);
      const edgePos = edgesGeo.attributes.position;
      for (let e = 0; e < edgePos.count; e++) {
        const ex = edgePos.getX(e);
        const ey = edgePos.getY(e);
        const ez = edgePos.getZ(e);
        edgePositions.push(ex, ey, ez);
        edgeHeightNorms.push(Math.max(0, Math.min(1, ey / h)));
        edgeRadialDists.push(radialDist);
      }
      edgesGeo.dispose();

      // Add crisp rooftop ring segments to halo pass
      for (let j = 0; j < localPts.length; j++) {
        const p1 = localPts[j];
        const p2 = localPts[(j + 1) % localPts.length];
        roofPositions.push(p1[0], h, p1[1], p2[0], h, p2[1]);
        roofRadialDists.push(radialDist, radialDist);
      }

      // Remove UV attribute before merging so attributes match uniformly
      if (extrudeGeo.attributes.uv) {
        extrudeGeo.deleteAttribute('uv');
      }
      solidGeos.push(extrudeGeo);
    }

    if (solidGeos.length > 0) {
      const mergedSolid = mergeGeometries(solidGeos, false);
      for (const g of solidGeos) g.dispose();

      if (mergedSolid) {
        this.buildingSolidMesh = new THREE.Mesh(
          mergedSolid,
          this.buildingSolidMat
        );
        this.buildingSolidMesh.frustumCulled = false;
        this.buildingsGroup.add(this.buildingSolidMesh);
      }
    }

    if (edgePositions.length > 0) {
      const mergedEdges = new THREE.BufferGeometry();
      mergedEdges.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(edgePositions, 3)
      );
      mergedEdges.setAttribute(
        'aHeightNorm',
        new THREE.Float32BufferAttribute(edgeHeightNorms, 1)
      );
      mergedEdges.setAttribute(
        'aRadialDist',
        new THREE.Float32BufferAttribute(edgeRadialDists, 1)
      );

      this.buildingEdgesMesh = new THREE.LineSegments(
        mergedEdges,
        this.buildingEdgesMat
      );
      this.buildingEdgesMesh.frustumCulled = false;
      this.buildingsGroup.add(this.buildingEdgesMesh);
    }

    if (roofPositions.length > 0) {
      const roofHaloGeo = new THREE.BufferGeometry();
      roofHaloGeo.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(roofPositions, 3)
      );
      roofHaloGeo.setAttribute(
        'aRadialDist',
        new THREE.Float32BufferAttribute(roofRadialDists, 1)
      );
      this.buildingRoofHaloMesh = new THREE.LineSegments(
        roofHaloGeo,
        this.buildingHaloMat
      );
      this.buildingRoofHaloMesh.frustumCulled = false;
      this.buildingsGroup.add(this.buildingRoofHaloMesh);
    }
  }

  private buildRoadPulses(): void {
    const packets: PulsePacket[] = [];
    for (let r = 0; r < this.roads.length; r++) {
      const road = this.roads[r];
      if (road.condition === 'unmonitored') continue;
      const baseCount = road.roadClass === 'arterial' ? 18 : 11;
      const color = new THREE.Color(CONDITION_COLORS[road.condition]);

      for (let i = 0; i < baseCount; i++) {
        packets.push({
          roadIndex: r,
          offset: i / baseCount,
          speed:
            (road.roadClass === 'arterial' ? 0.14 : 0.095) +
            ((i * 17) % 10) * 0.004,
          color,
        });
      }
    }

    this.pulsePackets = packets;
    const count = packets.length;
    this.pulsePositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const p = packets[i];
      colors[i * 3] = p.color.r;
      colors[i * 3 + 1] = p.color.g;
      colors[i * 3 + 2] = p.color.b;
      sizes[i] = 10.5 + (i % 4) * 2.2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.pulsePositions, 3)
    );
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    this.pulsePoints = new THREE.Points(geo, this.pulseMat);
    this.pulsePoints.frustumCulled = false;
    this.scene.add(this.pulsePoints);
  }

  private buildAmbientParticles(): void {
    const count = 240;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      // Deterministic distribution centered over RR Nagar
      const angle = i * 2.39996;
      const radius = 60 + Math.sqrt((i + 1) / count) * 980;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = (i * 19.3) % 62;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
      phases[i] = (i * 0.618033) % 1;
      speeds[i] = 0.018 + (i % 7) * 0.004;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

    this.ambientParticles = new THREE.Points(geo, this.ambientMat);
    this.ambientParticles.frustumCulled = false;
    this.scene.add(this.ambientParticles);
  }

  private buildIncidentBeacons(): void {
    const severityColors: Record<RoadIncident['severity'], number> = {
      critical: 0xef4444,
      severe: 0xf97316,
      moderate: 0xf59e0b,
    };

    const severityHeights: Record<RoadIncident['severity'], number> = {
      critical: 30,
      severe: 22,
      moderate: 16,
    };

    for (let i = 0; i < this.incidents.length; i++) {
      const incident = this.incidents[i];
      const [x, z] = this.lngLatToLocalXZ(incident.coordinates);
      const colHex = severityColors[incident.severity];
      const col = new THREE.Color(colHex);
      const height = severityHeights[incident.severity];

      // 1. Vertical holographic beam
      const beamGeo = new THREE.CylinderGeometry(0.45, 1.8, height, 12, 1, true);
      beamGeo.translate(0, height * 0.5, 0);
      const beamMat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: col },
          uOpacity: { value: 0.55 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            float fade = pow(1.0 - vUv.y, 1.45);
            gl_FragColor = vec4(uColor, fade * uOpacity);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(x, 0.5, z);
      beam.frustumCulled = false;

      // 2. Elevated diamond beacon crystal
      const beaconGeo = new THREE.OctahedronGeometry(
        incident.severity === 'critical' ? 3.2 : 2.3,
        0
      );
      const beaconMat = new THREE.MeshBasicMaterial({
        color: colHex,
        transparent: true,
        opacity: 0.92,
      });
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.position.set(x, height + 3, z);
      beacon.frustumCulled = false;

      // 3. Anchored ground halo ring
      const baseRingGeo = new THREE.RingGeometry(4.2, 6.2, 32);
      baseRingGeo.rotateX(-Math.PI / 2);
      const baseRingMat = new THREE.MeshBasicMaterial({
        color: colHex,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const baseRing = new THREE.Mesh(baseRingGeo, baseRingMat);
      baseRing.position.set(x, 0.9, z);
      baseRing.frustumCulled = false;

      // 4. Expanding concentric radar pulse rings for critical incidents
      const pulseRings: THREE.Mesh[] = [];
      const ringCount = incident.severity === 'critical' ? 2 : 1;
      for (let r = 0; r < ringCount; r++) {
        const prGeo = new THREE.RingGeometry(0.82, 1.0, 36);
        prGeo.rotateX(-Math.PI / 2);
        const prMat = new THREE.MeshBasicMaterial({
          color: colHex,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const pr = new THREE.Mesh(prGeo, prMat);
        pr.position.set(x, 0.8, z);
        pr.frustumCulled = false;
        this.incidentsGroup.add(pr);
        pulseRings.push(pr);
      }

      this.incidentsGroup.add(beam);
      this.incidentsGroup.add(beacon);
      this.incidentsGroup.add(baseRing);

      this.incidentVisuals.push({
        incident,
        x,
        z,
        beam,
        beacon,
        baseRing,
        pulseRings,
        phaseOffset: i * 0.37,
      });
    }
  }

  private scheduleRepaint(): void {
    if (this.disposed || !this.map) return;
    if (this.isSoftwareGl) {
      // Pace continuous repaints gracefully under CPU software WebGL (~10Hz) so browser never stalls
      this.repaintTimer = window.setTimeout(() => {
        if (this.disposed || !this.map) return;
        this.map.triggerRepaint();
        this.scheduleRepaint();
      }, 110);
    }
  }

  render(
    _gl: WebGLRenderingContext,
    args: maplibregl.CustomRenderMethodInput
  ): void {
    if (!this.renderer || !this.map) return;

    const rawMatrix =
      args?.defaultProjectionData?.mainMatrix ??
      args?.modelViewProjectionMatrix ??
      (Array.isArray(args) ? args : null);
    if (!rawMatrix) return;

    const elapsedSec = (performance.now() - this.startTime) * 0.001;
    const { controls, buildingReveal, roadFlowReveal, markersReveal, selectedIncidentId } =
      this.state;

    // Update building shaders
    this.buildingSolidMat.uniforms.uReveal.value = buildingReveal;
    this.buildingSolidMat.uniforms.uOutlineIntensity.value =
      controls.buildingOutlineIntensity;
    this.buildingSolidMat.uniforms.uFogIntensity.value = controls.fogIntensity;
    this.buildingSolidMat.uniforms.uTime.value = elapsedSec;

    this.buildingEdgesMat.uniforms.uReveal.value = buildingReveal;
    this.buildingEdgesMat.uniforms.uIntensity.value =
      controls.buildingOutlineIntensity;
    this.buildingEdgesMat.uniforms.uFogIntensity.value = controls.fogIntensity;
    this.buildingEdgesMat.uniforms.uTime.value = elapsedSec;

    this.buildingHaloMat.uniforms.uReveal.value = buildingReveal;
    this.buildingHaloMat.uniforms.uIntensity.value =
      controls.buildingOutlineIntensity;
    this.buildingHaloMat.uniforms.uFogIntensity.value = controls.fogIntensity;

    // Update animated road data pulses
    if (this.pulsePoints) {
      this.pulsePoints.visible =
        controls.roadsVisible && controls.roadIlluminationIntensity > 0.02;
      if (this.pulsePoints.visible) {
        this.pulseMat.uniforms.uIntensity.value =
          controls.roadIlluminationIntensity;
        this.pulseMat.uniforms.uReveal.value = roadFlowReveal;

        for (let i = 0; i < this.pulsePackets.length; i++) {
          const p = this.pulsePackets[i];
          const t = (p.offset + elapsedSec * p.speed) % 1;
          const coord = samplePolylineAt(this.roads[p.roadIndex].coordinates, t);
          const [lx, lz] = this.lngLatToLocalXZ(coord);
          this.pulsePositions[i * 3] = lx;
          this.pulsePositions[i * 3 + 1] = 2.0;
          this.pulsePositions[i * 3 + 2] = lz;
        }
        (
          this.pulsePoints.geometry.attributes.position as THREE.BufferAttribute
        ).needsUpdate = true;
      }
    }

    // Update ambient floating infrastructure particles
    if (this.ambientParticles) {
      this.ambientMat.uniforms.uTime.value = elapsedSec;
      this.ambientMat.uniforms.uReveal.value = roadFlowReveal;
      this.ambientMat.uniforms.uFogIntensity.value = controls.fogIntensity;
    }

    // Update 3D spatial defect beacons & expanding critical pulse rings
    this.incidentsGroup.visible =
      controls.incidentsVisible && markersReveal > 0.02;

    if (this.incidentsGroup.visible) {
      for (let i = 0; i < this.incidentVisuals.length; i++) {
        const vis = this.incidentVisuals[i];
        const isSelected = vis.incident.id === selectedIncidentId;
        const baseHeight =
          vis.incident.severity === 'critical'
            ? 30
            : vis.incident.severity === 'severe'
              ? 22
              : 16;

        // Gentle vertical bob & spin on beacon diamond
        vis.beacon.position.y =
          baseHeight + 3 + Math.sin(elapsedSec * 2.2 + vis.phaseOffset) * 1.6;
        vis.beacon.rotation.y = elapsedSec * (isSelected ? 1.8 : 0.85);
        const beaconScale = (isSelected ? 1.55 : 1.0) * markersReveal;
        vis.beacon.scale.setScalar(beaconScale);

        // Beam highlight on selection
        const beamMat = vis.beam.material as THREE.ShaderMaterial;
        beamMat.uniforms.uOpacity.value =
          (isSelected ? 0.92 : 0.56) * markersReveal;
        vis.beam.scale.set(
          isSelected ? 1.45 : 1.0,
          markersReveal,
          isSelected ? 1.45 : 1.0
        );

        vis.baseRing.scale.setScalar((isSelected ? 1.5 : 1.0) * markersReveal);

        // Expanding radar pulse rings
        const maxRadius =
          vis.incident.severity === 'critical'
            ? isSelected
              ? 52
              : 40
            : isSelected
              ? 34
              : 22;

        for (let r = 0; r < vis.pulseRings.length; r++) {
          const ring = vis.pulseRings[r];
          const cycle =
            (elapsedSec * (vis.incident.severity === 'critical' ? 0.52 : 0.34) +
              vis.phaseOffset +
              r * 0.5) %
            1;
          const radius = 5 + cycle * maxRadius;
          ring.scale.setScalar(radius);
          const ringMat = ring.material as THREE.MeshBasicMaterial;
          ringMat.opacity =
            Math.pow(1 - cycle, 1.5) *
            (vis.incident.severity === 'critical' ? 0.9 : 0.58) *
            markersReveal;
        }
      }
    }

    // Bind MapLibre's live view-projection matrix * our model transform matrix
    this._projMat.fromArray(rawMatrix as ArrayLike<number>);
    this._mvpMat.copy(this._projMat).multiply(this.modelTransformMatrix);
    this.camera.projectionMatrix.copy(this._mvpMat);

    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);

    // On real GPU, continuously request next smooth 60fps animation frame
    if (!this.isSoftwareGl) {
      this.map.triggerRepaint();
    }
  }
}
