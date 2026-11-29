/**
 * GlowingFlower: 360° Interactive Crystal Lotus Garden in WebXR.
 *
 * Requirements:
 * - Central Primary Lotus:
 *     * Arrives from the sky during transition (58.0s -> 65.0s) along curved bezier trajectory with luminous trail.
 *     * Stationed directly in front of the seated user (0, 1.12, -0.68) at chest level.
 * - 360° Interactive Lotus Garden:
 *     * 24 additional fully interactive crystal lotuses distributed 360° around the Cosmic Ocean.
 *     * Varied distances: near intimate ring (0.9m - 1.6m), mid floating ring (2.2m - 5.0m), vast horizon ring (5.8m - 13.5m).
 *     * Varied heights and ocean wave bobbing.
 *     * Varied scales to create deep perspective across the vast water.
 *     * Visible in all 360° directions when rotating in a chair.
 * - Identical Functionality on Every Single Flower:
 *     * Exactly the same 3D model, geometry, materials, and appearance.
 *     * Reusable curved parametric lotus petal geometries (6 inner + 8 outer cupped petals).
 *     * Golden-white central stamen core and halo.
 *     * Individual base pivots and tangential hinges for pure radial blooming.
 *     * Fully reversible opening/closing animation on touch (touch once to open, touch again to close).
 *     * 100% independent interactions: opening one flower NEVER affects any other flower.
 *     * Supports Quest 3S hand tracking (fingertip index poke), Touch controllers (grip proximity & ray pinch),
 *       and desktop mouse clicks & hover.
 *     * Crystal harmonic audio chimes and stardust sparkles on bloom.
 * - Zero per-frame allocations, optimized for 72-90 fps on Meta Quest 3S.
 */

import {
  Group,
  Mesh,
  Points,
  BufferGeometry,
  Float32BufferAttribute,
  ShaderMaterial,
  MeshNormalMaterial,
  SphereGeometry,
  Vector3,
  Color,
  NormalBlending,
  AdditiveBlending,
  DoubleSide,
  Camera,
  World,
} from '@iwsdk/core';
import { AudioMetrics } from '../audio/AudioAnalyzer.js';

export interface FlowerTimelineConfig {
  t_spawn: number;            // 55.0s (garden dissolves in with ocean)
  t_hero_spawn: number;       // 58.0s (hero lotus swoops from sky)
  t_arrival: number;          // 65.0s (all lotuses fully active in Phase 2)
  t_touch_window_end: number; // 165.0s (active throughout Phase 2)
  t_dissolve_end: number;     // 175.0s (cosmic ascent into Phase 3)
}

export const FLOWER_TIMELINE: FlowerTimelineConfig = {
  t_spawn: 55.0,
  t_hero_spawn: 58.0,
  t_arrival: 65.0,
  t_touch_window_end: 165.0,
  t_dissolve_end: 175.0,
};

export interface PetalData {
  baseGroup: Group;        // Fixed position & radial azimuth heading on tier circle
  hingeGroup: Group;       // Tangential base hinge (only rotates around local X)
  mesh: Mesh;
  mat: ShaderMaterial;
  tier: number;            // 0 = inner (6 petals), 1 = outer (8 petals)
  index: number;
  angle: number;
  radius: number;
  length: number;
  width: number;
  cupDepth: number;
  tiltClosed: number;      // Tight bud angle (rad)
  tiltOpen: number;        // Fully opened bloom angle (rad)
  currentTilt: number;     // Current animated tilt
  localTip: Vector3;       // Pre-computed local tip position
  worldTip: Vector3;       // Scratch world position of tip
  worldCenter: Vector3;    // Scratch world position of petal body
  hoverIntensity: number;  // 0 to 1
  touchGlow: number;       // 0 to 1
  flexOffset: number;      // Radial spring yield when touched
}

export interface LotusFlowerInstance {
  id: number;
  rootGroup: Group;
  basePosition: Vector3;
  currentPosition: Vector3;
  baseY: number;
  scale: number;
  rotationY: number;
  bobPhase: number;
  isHero: boolean;

  // Blooming state machine
  isBlooming: boolean;
  bloomProgress: number;          // 0.0 (closed bud) -> 1.0 (fully open bloom)
  bloomVelocity: number;
  targetBloom: number;            // 0.0 or 1.0
  touchCooldownRemaining: number;

  // Harmonic chime chord
  chimeFreqs: number[];

  // Petals
  petals: Mesh[];
  petalData: PetalData[];
  petalMaterials: ShaderMaterial[];

  // Golden-white center stamen core & halo
  centerCore: Mesh;
  centerCoreMat: ShaderMaterial;
  centerGlow: Mesh;
  centerGlowMat: ShaderMaterial;

  // Coarse collision sphere
  collisionSphere: Mesh;
}

export class GlowingFlower {
  readonly group: Group = new Group();

  private isQuest: boolean;
  private isDebugMode = false;
  private lastRelativeTime = 0.0;

  // Collection of all lotuses in Phase 2: index 0 is hero flower, 1..24 are garden flowers
  readonly instances: LotusFlowerInstance[] = [];

  // Shared Geometries (reused across all 25 flowers for memory & GPU efficiency)
  private innerPetalGeo!: BufferGeometry;
  private outerPetalGeo!: BufferGeometry;
  private coreGeo!: BufferGeometry;
  private haloGeo!: BufferGeometry;
  private colGeo!: BufferGeometry;

  // Delicate sparkling stardust particles pool
  private readonly maxSparkles: number;
  private sparklePositions!: Float32Array;
  private sparkleVelocities!: Float32Array;
  private sparkleColors!: Float32Array;
  private sparkleAlphas!: Float32Array;
  private sparkleSizes!: Float32Array;
  private sparkleTwinkles!: Float32Array;
  private sparkleLifetimes!: Float32Array;
  private sparkleMaxLifetimes!: Float32Array;
  private sparkleGeo!: BufferGeometry;
  private sparkleMat!: ShaderMaterial;
  private sparklePoints!: Points;
  private nextSparkleIndex = 0;

  // Arrival trail for Hero Flower
  private trailGroup: Group = new Group();
  private trailPoints!: Points;
  private trailGeo!: BufferGeometry;
  private trailPositions!: Float32Array;
  private trailHistory: Vector3[] = [];
  private readonly maxTrailCount: number;

  // Hero flower trajectory
  private targetFocalPos = new Vector3(0, 1.12, -0.68);
  private spawnOriginPos = new Vector3(2.5, 3.8, -9.5);
  private controlPos = new Vector3(0.9, 1.8, -4.5);
  private heroSpawned = false;
  private heroArrived = false;

  // Pre-allocated scratch vectors for zero-allocation updates
  private scratchHeadPos = new Vector3();
  private scratchForward = new Vector3();
  private scratchCurrentPos = new Vector3();
  private scratchProbePos = new Vector3();
  private scratchVec = new Vector3();
  private scratchRayOrigin = new Vector3();
  private scratchRayDir = new Vector3();
  private scratchClosestPoint = new Vector3();

  // XR Session and world references
  private xrWorld: any = null;
  private xrSession: any = null;
  private boundOnSelectStart: ((e: any) => void) | null = null;
  private audioCtx: AudioContext | null = null;

  constructor(isQuest = false) {
    this.isQuest = isQuest;
    this.maxTrailCount = isQuest ? 80 : 160;
    this.maxSparkles = isQuest ? 320 : 540;

    if (typeof window !== 'undefined' && window.location.search.includes('flowerdebug=1')) {
      this.isDebugMode = true;
    }

    this.group.name = 'GlowingFlowerGarden';
    this.group.visible = false;

    // 1. Create shared geometries
    this.createSharedGeometries();

    // 2. Build Hero Lotus (Instance 0)
    this.buildHeroFlower();

    // 3. Build 360° Interactive Lotus Garden (Instances 1..24)
    this.buildGardenFlowers();

    // 4. Delicate Sparkling Stardust Pool
    this.buildSparklePool();

    // 5. Swooping Arrival Trail for Hero Lotus
    this.buildHeroTrail();
  }

  /**
   * For backwards compatibility with existing references (e.g. glowingFlower.flowerRoot)
   */
  get flowerRoot(): Group {
    return this.instances[0].rootGroup;
  }

  get collisionSphere(): Mesh {
    return this.instances[0].collisionSphere;
  }

  get petals(): Mesh[] {
    return this.instances[0].petals;
  }

  setXRWorld(world: any): void {
    this.xrWorld = world;
  }

  clearXRWorld(): void {
    this.xrWorld = null;
    if (this.xrSession && this.boundOnSelectStart) {
      this.xrSession.removeEventListener('selectstart', this.boundOnSelectStart);
      this.boundOnSelectStart = null;
      this.xrSession = null;
    }
  }

  bindXRSession(session: any): void {
    if (!session || this.boundOnSelectStart) return;
    this.xrSession = session;
    this.boundOnSelectStart = (e: any) => this.handleXRSelect(e);
    session.addEventListener('selectstart', this.boundOnSelectStart);
  }

  /**
   * Generates a curved parametric lotus petal geometry.
   * Petal base is at (0, 0, 0), extends upward along +Y, with smooth inward cupping along -Z.
   */
  private createCurvedPetalGeometry(width: number, length: number, cupDepth: number): BufferGeometry {
    const uSegs = 6;
    const vSegs = 10;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let j = 0; j <= vSegs; j++) {
      const v = j / vSegs;
      const widthProfile = Math.sin(v * Math.PI) * Math.pow(1.0 - v * 0.35, 0.5);
      const halfW = (width * 0.5) * widthProfile;
      const y = v * length;
      const longCurve = Math.pow(v, 1.8) * cupDepth;

      for (let i = 0; i <= uSegs; i++) {
        const u = i / uSegs;
        const uNorm = (u - 0.5) * 2.0;
        const x = uNorm * halfW;
        const transCup = (1.0 - uNorm * uNorm) * (cupDepth * 0.5);
        const z = -longCurve - transCup;

        positions.push(x, y, z);
        uvs.push(u, v);

        const nx = uNorm * 0.4;
        const ny = -0.3;
        const nz = 1.0;
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        normals.push(nx / len, ny / len, nz / len);
      }
    }

    for (let j = 0; j < vSegs; j++) {
      for (let i = 0; i < uSegs; i++) {
        const a = j * (uSegs + 1) + i;
        const b = (j + 1) * (uSegs + 1) + i;
        const c = (j + 1) * (uSegs + 1) + (i + 1);
        const d = j * (uSegs + 1) + (i + 1);
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }

    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private createSharedGeometries(): void {
    // Inner petals: 6 petals
    this.innerPetalGeo = this.createCurvedPetalGeometry(0.034, 0.076, 0.016);
    // Outer petals: 8 petals
    this.outerPetalGeo = this.createCurvedPetalGeometry(0.046, 0.092, 0.022);

    this.coreGeo = new SphereGeometry(0.010, this.isQuest ? 10 : 14, this.isQuest ? 8 : 12);
    this.haloGeo = new SphereGeometry(0.022, 10, 8);
    this.colGeo = new SphereGeometry(0.14, 8, 6);
  }

  /**
   * Helper to construct one fully functional lotus instance with identical geometry,
   * materials, petal hinges, stamen core, and halo.
   */
  private createLotusInstance(
    id: number,
    basePos: Vector3,
    scale: number,
    rotationY: number,
    isHero: boolean,
    colors: { base: number; edge: number; hi: number },
    chimeFreqs: number[]
  ): LotusFlowerInstance {
    const rootGroup = new Group();
    rootGroup.name = `LotusFlower_${id}`;
    rootGroup.position.copy(basePos);
    rootGroup.rotation.y = rotationY;
    rootGroup.scale.set(scale, scale, scale);

    const petals: Mesh[] = [];
    const petalData: PetalData[] = [];
    const petalMaterials: ShaderMaterial[] = [];

    const tiers = [
      { count: 6, radius: 0.012, tiltClosed: -0.06, tiltOpen: 0.92, length: 0.076, width: 0.034, cup: 0.016, geo: this.innerPetalGeo },
      { count: 8, radius: 0.020, tiltClosed: -0.08, tiltOpen: 1.34, length: 0.092, width: 0.046, cup: 0.022, geo: this.outerPetalGeo },
    ];

    let globalIndex = 0;

    tiers.forEach((tier, tierIdx) => {
      for (let i = 0; i < tier.count; i++) {
        const angle = (i / tier.count) * Math.PI * 2 + (tierIdx * 0.45);

        const petalMat = new ShaderMaterial({
          uniforms: {
            uTime: { value: 0 },
            uBloomProgress: { value: 0.0 },
            uTouchGlow: { value: 0.0 },
            uHover: { value: 0.0 },
            uHigh: { value: 0.0 },
            uBaseColor: { value: new Color(colors.base) },
            uEdgeColor: { value: new Color(colors.edge) },
            uHighlightColor: { value: new Color(colors.hi) },
            uOpacity: { value: 0.90 },
          },
          vertexShader: `
            uniform float uTime;
            uniform float uTouchGlow;

            varying vec2 vUv;
            varying vec3 vNormal;
            varying vec3 vViewDir;

            void main() {
              vUv = uv;
              vNormal = normalize(normalMatrix * normal);

              // Surface shimmer flutter
              float flutter = sin(uTime * 3.0 + position.y * 24.0) * (0.0015 + uTouchGlow * 0.003);
              vec3 pos = position + normal * flutter;

              vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
              vViewDir = -mvPosition.xyz;
              gl_Position = projectionMatrix * mvPosition;
            }
          `,
          fragmentShader: `
            uniform float uTime;
            uniform float uBloomProgress;
            uniform float uTouchGlow;
            uniform float uHover;
            uniform float uHigh;
            uniform vec3 uBaseColor;
            uniform vec3 uEdgeColor;
            uniform vec3 uHighlightColor;
            uniform float uOpacity;

            varying vec2 vUv;
            varying vec3 vNormal;
            varying vec3 vViewDir;

            void main() {
              float tip = vUv.y;
              float edge = abs(vUv.x - 0.5) * 2.0;

              // Crystal veins illuminating during radial blooming
              float vein1 = sin(vUv.x * 26.0 + vUv.y * 14.0 + uTime * 1.5) * 0.5 + 0.5;
              float vein2 = cos(vUv.x * 16.0 - vUv.y * 24.0 + uTime * 1.0) * 0.5 + 0.5;
              float crystalVeins = pow(vein1 * vein2, 1.5) * 2.4;

              float veinBloom = mix(0.18, 1.0, uBloomProgress);
              float veinPower = (0.22 + uHigh * 0.50 + uTouchGlow * 0.70) * veinBloom;

              vec3 col = mix(uBaseColor, uEdgeColor, edge * 0.65);
              col = mix(col, uHighlightColor, pow(tip, 1.5) * 0.78);
              col += vec3(0.70, 0.95, 1.0) * crystalVeins * veinPower;

              // Soft glow on touched petal
              col += vec3(0.35, 0.88, 1.0) * (uTouchGlow * 0.80);
              col += uHighlightColor * (uTouchGlow * 0.45);

              // Hover highlight on approached petal
              col += uEdgeColor * (uHover * (pow(edge, 1.8) * 0.95 + 0.35));

              // Fresnel rim
              vec3 N = normalize(vNormal);
              vec3 V = normalize(vViewDir);
              float fresnel = 1.0 - max(0.0, dot(N, V));
              col += uEdgeColor * pow(fresnel, 2.2) * (0.35 + uTouchGlow * 0.45 + uHover * 0.35);

              gl_FragColor = vec4(col, uOpacity * (0.82 + 0.18 * tip));
            }
          `,
          transparent: true,
          blending: NormalBlending,
          side: DoubleSide,
          depthWrite: true,
        });

        // 1. Fixed Base Pivot Group on the tier circle
        const baseGroup = new Group();
        baseGroup.position.set(
          Math.cos(angle) * tier.radius,
          0.003 * tierIdx,
          Math.sin(angle) * tier.radius
        );
        baseGroup.rotation.y = Math.PI * 0.5 - angle;

        // 2. Individual Base Hinge Group (rotates around local X axis)
        const hingeGroup = new Group();
        hingeGroup.rotation.x = tier.tiltClosed;
        baseGroup.add(hingeGroup);

        // 3. Petal Mesh
        const petalMesh = new Mesh(tier.geo, petalMat);
        petalMesh.position.set(0, 0, 0);
        petalMesh.rotation.set(0, 0, 0);
        hingeGroup.add(petalMesh);

        petals.push(petalMesh);
        petalMaterials.push(petalMat);
        rootGroup.add(baseGroup);

        const localTip = new Vector3(0, tier.length, -tier.cup);

        petalData.push({
          baseGroup,
          hingeGroup,
          mesh: petalMesh,
          mat: petalMat,
          tier: tierIdx,
          index: globalIndex++,
          angle,
          radius: tier.radius,
          length: tier.length,
          width: tier.width,
          cupDepth: tier.cup,
          tiltClosed: tier.tiltClosed,
          tiltOpen: tier.tiltOpen,
          currentTilt: tier.tiltClosed,
          localTip,
          worldTip: new Vector3(),
          worldCenter: new Vector3(),
          hoverIntensity: 0.0,
          touchGlow: 0.0,
          flexOffset: 0.0,
        });
      }
    });

    // Center Stamen Core
    const centerCoreMat = new ShaderMaterial({
      uniforms: {
        uColor: { value: new Color(0xffdf80) },
        uBloom: { value: 0.0 },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vNormal;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uBloom;
        uniform float uTime;
        varying vec3 vNormal;
        void main() {
          float rim = max(0.0, dot(vNormal, vec3(0.0, 1.0, 0.4)));
          vec3 warmCore = mix(vec3(0.95, 0.72, 0.35), vec3(1.0, 0.98, 0.92), uBloom);
          float pulse = 0.92 + 0.08 * sin(uTime * 3.5);
          vec3 col = warmCore * (0.85 + 0.45 * rim) * pulse;
          gl_FragColor = vec4(col, 0.95);
        }
      `,
      transparent: true,
      blending: NormalBlending,
      depthWrite: true,
    });
    const centerCore = new Mesh(this.coreGeo, centerCoreMat);
    rootGroup.add(centerCore);

    // Center Stamen Halo
    const centerGlowMat = new ShaderMaterial({
      uniforms: {
        uColor: { value: new Color(0xffdf80) },
        uAlpha: { value: 0.15 },
        uBloom: { value: 0.0 },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vNormal;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uAlpha;
        uniform float uBloom;
        uniform float uTime;
        varying vec3 vNormal;
        void main() {
          float d = 1.0 - max(0.0, dot(vNormal, vec3(0.0, 0.0, 1.0)));
          float pulse = 0.88 + 0.12 * sin(uTime * 2.8);
          vec3 glowColor = mix(vec3(1.0, 0.82, 0.45), vec3(1.0, 0.98, 0.90), uBloom);
          gl_FragColor = vec4(glowColor, pow(d, 2.2) * uAlpha * pulse);
        }
      `,
      transparent: true,
      blending: AdditiveBlending,
      side: DoubleSide,
      depthWrite: false,
    });
    const centerGlow = new Mesh(this.haloGeo, centerGlowMat);
    rootGroup.add(centerGlow);

    // Collision Sphere
    const colMat = new ShaderMaterial({ visible: false });
    const collisionSphere = new Mesh(this.colGeo, colMat);
    collisionSphere.name = `lotus_collision_${id}`;
    rootGroup.add(collisionSphere);

    this.group.add(rootGroup);

    return {
      id,
      rootGroup,
      basePosition: basePos.clone(),
      currentPosition: basePos.clone(),
      baseY: basePos.y,
      scale,
      rotationY,
      bobPhase: Math.random() * Math.PI * 2,
      isHero,
      isBlooming: false,
      bloomProgress: 0.0,
      bloomVelocity: 0.0,
      targetBloom: 0.0,
      touchCooldownRemaining: 0.0,
      chimeFreqs,
      petals,
      petalData,
      petalMaterials,
      centerCore,
      centerCoreMat,
      centerGlow,
      centerGlowMat,
      collisionSphere,
    };
  }

  /**
   * Hero Flower (Instance 0)
   */
  private buildHeroFlower(): void {
    const hero = this.createLotusInstance(
      0,
      this.spawnOriginPos,
      1.0,
      0.0,
      true,
      { base: 0x1ca3c4, edge: 0x6ee7b7, hi: 0xf472b6 },
      [880, 1174, 1760]
    );
    hero.rootGroup.scale.set(0.001, 0.001, 0.001);
    this.instances.push(hero);
  }

  /**
   * Builds the 360° Interactive Lotus Garden (24 additional lotuses)
   */
  private buildGardenFlowers(): void {
    const palettes = [
      { base: 0x1ca3c4, edge: 0x6ee7b7, hi: 0xf472b6 }, // Translucent turquoise / mint / pink
      { base: 0x0ea5e9, edge: 0x38bdf8, hi: 0xe879f9 }, // Celestial azure / sky blue / lavender
      { base: 0x8b5cf6, edge: 0xc084fc, hi: 0x67e8f9 }, // Ethereal violet / lilac / cyan
      { base: 0x06b6d4, edge: 0xa7f3d0, hi: 0xfbcfe8 }, // Moonlight opal / pale jade / soft rose
      { base: 0xec4899, edge: 0xf472b6, hi: 0xfef08a }, // Sunset lotus / rose / champagne gold
      { base: 0x38bdf8, edge: 0x7df9ff, hi: 0xffffff }, // Icy diamond / neon cyan / moonlight white
    ];

    const chimeChords = [
      [880, 1174, 1760],  // A5, D6, A6
      [659, 880, 1318],   // E5, A5, E6
      [784, 1046, 1568],  // G5, C6, G6
      [1046, 1318, 1976], // C6, E6, B6
      [587, 880, 1174],   // D5, A5, D6
      [698, 1046, 1396],  // F5, C6, F6
    ];

    // Seeded pseudo-random for consistent, artistic placement
    let seed = 98765;
    const random = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };

    const gardenCount = 24;

    for (let i = 1; i <= gardenCount; i++) {
      let dist: number;
      let scale: number;
      let baseY: number;

      // Tiered Rings:
      // Ring 1 (near intimate arm's reach): 6 flowers (dist 0.9m - 1.6m)
      // Ring 2 (mid ocean waves): 10 flowers (dist 2.2m - 5.0m)
      // Ring 3 (vast cosmic horizon): 8 flowers (dist 5.8m - 13.5m)
      if (i <= 6) {
        dist = 0.92 + random() * 0.65;
        baseY = 0.24 + random() * 0.14;
      } else if (i <= 16) {
        dist = 2.2 + random() * 2.8;
        baseY = 0.18 + random() * 0.28;
      } else {
        dist = 5.8 + random() * 7.5;
        baseY = 0.22 + random() * 0.40;
      }

      // Distribute evenly around 360 degrees with natural organic jitter
      const angle = ((i - 1) / gardenCount) * Math.PI * 2 + (random() - 0.5) * 0.45;

      // Keep clear of seated user's central focal corridor (|x| < 0.28 && z in [-0.85, -0.4])
      let x = Math.cos(angle) * dist;
      let z = Math.sin(angle) * dist;
      if (Math.abs(x) < 0.32 && z > -0.95 && z < -0.4) {
        x += x >= 0 ? 0.45 : -0.45;
      }

      // Scale each garden lotus so its apparent size from the seated user's viewpoint (0, 1.2, 0)
      // is ~70-100% of the main centre lotus (which sits at 0.68m distance with scale 1.0),
      // preserving natural variation and clear visibility across all distances.
      const eyeDist = Math.sqrt(x * x + (baseY - 1.2) * (baseY - 1.2) + z * z);
      const apparentRatio = 0.70 + random() * 0.30;
      scale = (eyeDist / 0.68) * apparentRatio;

      const flowerPos = new Vector3(x, baseY, z);
      const rotY = random() * Math.PI * 2;
      const palette = palettes[(i - 1) % palettes.length];
      const chimes = chimeChords[(i - 1) % chimeChords.length];

      const flower = this.createLotusInstance(
        i,
        flowerPos,
        scale,
        rotY,
        false,
        palette,
        chimes
      );

      // Start hidden with small scale
      flower.rootGroup.scale.set(0.001, 0.001, 0.001);
      this.instances.push(flower);
    }
  }

  private buildSparklePool(): void {
    this.sparklePositions = new Float32Array(this.maxSparkles * 3);
    this.sparkleVelocities = new Float32Array(this.maxSparkles * 3);
    this.sparkleColors = new Float32Array(this.maxSparkles * 3);
    this.sparkleAlphas = new Float32Array(this.maxSparkles);
    this.sparkleSizes = new Float32Array(this.maxSparkles);
    this.sparkleTwinkles = new Float32Array(this.maxSparkles);
    this.sparkleLifetimes = new Float32Array(this.maxSparkles);
    this.sparkleMaxLifetimes = new Float32Array(this.maxSparkles);

    for (let i = 0; i < this.maxSparkles; i++) {
      this.sparkleAlphas[i] = 0.0;
      this.sparkleSizes[i] = 0.04;
      this.sparkleTwinkles[i] = Math.random() * Math.PI * 2;
      this.sparkleLifetimes[i] = 0.0;
      this.sparkleMaxLifetimes[i] = 1.6;
    }

    this.sparkleGeo = new BufferGeometry();
    this.sparkleGeo.setAttribute('position', new Float32BufferAttribute(this.sparklePositions, 3));
    this.sparkleGeo.setAttribute('customColor', new Float32BufferAttribute(this.sparkleColors, 3));
    this.sparkleGeo.setAttribute('alpha', new Float32BufferAttribute(this.sparkleAlphas, 1));
    this.sparkleGeo.setAttribute('size', new Float32BufferAttribute(this.sparkleSizes, 1));
    this.sparkleGeo.setAttribute('twinklePhase', new Float32BufferAttribute(this.sparkleTwinkles, 1));

    this.sparkleMat = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        attribute vec3 customColor;
        attribute float alpha;
        attribute float size;
        attribute float twinklePhase;

        varying vec3 vColor;
        varying float vAlpha;

        uniform float uTime;

        void main() {
          vColor = customColor;
          float twinkle = 0.65 + 0.35 * sin(uTime * 24.0 + twinklePhase);
          vAlpha = alpha * twinkle;

          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          float ptSize = size * (260.0 / -mvPosition.z);
          gl_PointSize = clamp(ptSize, 2.5, 42.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          if (vAlpha <= 0.01) discard;

          vec2 coord = gl_PointCoord - vec2(0.5);
          float dist = length(coord);
          if (dist > 0.5) discard;

          float starX = max(0.0, 1.0 - abs(coord.x) * 5.0) * max(0.0, 1.0 - abs(coord.y) * 1.8);
          float starY = max(0.0, 1.0 - abs(coord.y) * 5.0) * max(0.0, 1.0 - abs(coord.x) * 1.8);
          float starCross = max(starX, starY);
          float core = exp(-dist * 16.0) * 1.8;
          float intensity = starCross * 1.4 + core;

          vec3 col = mix(vColor, vec3(1.0, 1.0, 1.0), clamp(core * 0.9, 0.0, 1.0));
          gl_FragColor = vec4(col, vAlpha * clamp(intensity, 0.0, 1.0));
        }
      `,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
    });

    this.sparklePoints = new Points(this.sparkleGeo, this.sparkleMat);
    this.group.add(this.sparklePoints);
  }

  private buildHeroTrail(): void {
    this.trailPositions = new Float32Array(this.maxTrailCount * 3);
    for (let i = 0; i < this.maxTrailCount; i++) {
      this.trailHistory.push(new Vector3().copy(this.spawnOriginPos));
    }
    this.trailGeo = new BufferGeometry();
    this.trailGeo.setAttribute('position', new Float32BufferAttribute(this.trailPositions, 3));

    const trailMat = new ShaderMaterial({
      uniforms: {
        uColor: { value: new Color(0x6be5ff) },
        uOpacity: { value: 0.55 },
      },
      vertexShader: `
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(26.0 / -mvPosition.z, 2.0, 24.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        void main() {
          vec2 c = gl_PointCoord - vec2(0.5);
          float d = length(c);
          if (d > 0.5) discard;
          float falloff = pow(1.0 - d * 2.0, 2.0);
          gl_FragColor = vec4(uColor, falloff * uOpacity);
        }
      `,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.trailPoints = new Points(this.trailGeo, trailMat);
    this.trailGroup.add(this.trailPoints);
    this.group.add(this.trailGroup);
  }

  /**
   * Spawns delicate sparkling stardust particles at a specific world location.
   */
  private emitSparkleBurst(pos: Vector3, count = 12, speedMult = 1.0): void {
    for (let i = 0; i < count; i++) {
      const pIdx = this.nextSparkleIndex;
      this.nextSparkleIndex = (this.nextSparkleIndex + 1) % this.maxSparkles;
      const p3 = pIdx * 3;

      this.sparklePositions[p3] = pos.x + (Math.random() - 0.5) * 0.03;
      this.sparklePositions[p3 + 1] = pos.y + (Math.random() - 0.5) * 0.03;
      this.sparklePositions[p3 + 2] = pos.z + (Math.random() - 0.5) * 0.03;

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2.0 * Math.random() - 1.0);
      const spd = (0.22 + Math.random() * 0.50) * speedMult;

      this.sparkleVelocities[p3] = Math.sin(phi) * Math.cos(theta) * spd;
      this.sparkleVelocities[p3 + 1] = Math.sin(phi) * Math.sin(theta) * spd + 0.20;
      this.sparkleVelocities[p3 + 2] = Math.cos(phi) * spd;

      const roll = Math.random();
      if (roll < 0.28) {
        this.sparkleColors[p3] = 0.0;
        this.sparkleColors[p3 + 1] = 0.95;
        this.sparkleColors[p3 + 2] = 1.0;
      } else if (roll < 0.55) {
        this.sparkleColors[p3] = 0.96;
        this.sparkleColors[p3 + 1] = 0.45;
        this.sparkleColors[p3 + 2] = 0.72;
      } else if (roll < 0.78) {
        this.sparkleColors[p3] = 0.75;
        this.sparkleColors[p3 + 1] = 0.62;
        this.sparkleColors[p3 + 2] = 1.0;
      } else {
        this.sparkleColors[p3] = 1.0;
        this.sparkleColors[p3 + 1] = 0.96;
        this.sparkleColors[p3 + 2] = 0.88;
      }

      this.sparkleAlphas[pIdx] = 1.0;
      this.sparkleSizes[pIdx] = 0.034 + Math.random() * 0.026;
      this.sparkleLifetimes[pIdx] = 0.0;
      this.sparkleMaxLifetimes[pIdx] = 1.3 + Math.random() * 0.7;
    }

    this.sparkleGeo.attributes.customColor.needsUpdate = true;
    this.sparkleGeo.attributes.size.needsUpdate = true;
  }

  /**
   * Computes stationary XR focal target position for Hero Lotus:
   * 0.68m directly in front of seated user at comfortable chest level (1.12m).
   */
  updateFocalTarget(world?: World, camera?: Camera): void {
    if (!camera) return;

    const xrCam = (world?.renderer as any)?.xr?.getCamera ? (world?.renderer as any).xr.getCamera() : null;
    const isPresenting = (world?.renderer as any)?.xr?.isPresenting;

    if (isPresenting && xrCam) {
      xrCam.getWorldPosition(this.scratchHeadPos);
    } else {
      camera.getWorldPosition(this.scratchHeadPos);
    }

    camera.getWorldDirection(this.scratchForward);
    this.scratchForward.y = 0;
    if (this.scratchForward.lengthSq() < 0.001) {
      this.scratchForward.set(0, 0, -1);
    } else {
      this.scratchForward.normalize();
    }

    const targetDistance = 0.68;
    this.targetFocalPos.copy(this.scratchHeadPos).addScaledVector(this.scratchForward, targetDistance);
    this.targetFocalPos.y = Math.max(1.08, this.scratchHeadPos.y - 0.12);

    this.spawnOriginPos.set(
      this.targetFocalPos.x + 2.5,
      this.targetFocalPos.y + 3.8,
      this.targetFocalPos.z - 9.5
    );

    this.controlPos.set(
      this.targetFocalPos.x + 0.9,
      this.targetFocalPos.y + 1.8,
      this.targetFocalPos.z - 4.5
    );
  }

  /**
   * Main touch reaction trigger for a specific flower instance by id.
   * Toggles blooming open <-> closing, and illuminates the touched petal.
   */
  triggerFlowerTouch(flowerId: number, petalIndex?: number): boolean {
    if (flowerId < 0 || flowerId >= this.instances.length) return false;
    const flower = this.instances[flowerId];

    if (flower.isHero && !this.heroArrived) return false;
    if (flower.touchCooldownRemaining > 0) return false;

    // Toggle bloom state
    if (flower.targetBloom < 0.5) {
      flower.targetBloom = 1.0;
      flower.isBlooming = true;
    } else {
      flower.targetBloom = 0.0;
      flower.isBlooming = false;
    }

    let pIdx = petalIndex !== undefined ? petalIndex : 0;
    if (pIdx < 0 || pIdx >= flower.petalData.length) pIdx = 0;

    const touchedPetal = flower.petalData[pIdx];
    touchedPetal.touchGlow = 1.0;
    touchedPetal.flexOffset = 0.08;

    // Sympathetic ripple on adjacent petals in the same tier
    const tierPetals = flower.petalData.filter((p) => p.tier === touchedPetal.tier);
    const localTierIdx = tierPetals.findIndex((p) => p.index === touchedPetal.index);
    if (localTierIdx >= 0) {
      const prev = tierPetals[(localTierIdx - 1 + tierPetals.length) % tierPetals.length];
      const next = tierPetals[(localTierIdx + 1) % tierPetals.length];
      prev.touchGlow = Math.max(prev.touchGlow, 0.45);
      prev.flexOffset = Math.max(prev.flexOffset, 0.03);
      next.touchGlow = Math.max(next.touchGlow, 0.45);
      next.flexOffset = Math.max(next.flexOffset, 0.03);
    }

    this.emitSparkleBurst(touchedPetal.worldTip, 14, 1.1);

    // Debounce to allow clean, responsive toggling without multi-frame stutter
    flower.touchCooldownRemaining = 0.50;

    this.playLotusChime(flower.chimeFreqs, flower.isBlooming);
    return true;
  }

  /**
   * For backward compatibility with existing single-flower triggerTouch call.
   * Triggers touch on Hero Lotus (index 0).
   */
  triggerTouch(petalIndex?: number): boolean {
    return this.triggerFlowerTouch(0, petalIndex);
  }

  /**
   * Triggers touch on whichever flower is near targetPos.
   */
  triggerTouchNear(targetPos: Vector3, maxDist = 0.22): boolean {
    for (let f = 0; f < this.instances.length; f++) {
      const flower = this.instances[f];
      const flowerPos = flower.rootGroup.position;
      const hitRadius = flower.collisionSphere.geometry ? 0.16 * flower.scale : maxDist;
      if (targetPos.distanceTo(flowerPos) < Math.max(hitRadius, maxDist)) {
        return this.triggerFlowerTouch(f);
      }
    }
    return false;
  }

  get touched(): boolean {
    return this.instances[0].touchCooldownRemaining > 0;
  }

  getBloomProgress(): number {
    return this.instances[0].bloomProgress;
  }

  isOpen(): boolean {
    return this.instances[0].bloomProgress > 0.65;
  }

  /**
   * Main per-frame update.
   */
  update(deltaSec: number, relativeTime: number, metrics?: AudioMetrics, world?: World, camera?: Camera): void {
    if (world && !this.xrWorld) {
      this.xrWorld = world;
      const session = (world.renderer as any)?.xr?.getSession() || (world as any).session;
      if (session) this.bindXRSession(session);
    }

    // Detect seek backwards / song loop
    if (relativeTime < this.lastRelativeTime - 1.0) {
      this.reset();
    }
    this.lastRelativeTime = relativeTime;

    // Outside Phase 2 window: reset and hide
    if (relativeTime < FLOWER_TIMELINE.t_spawn || relativeTime >= FLOWER_TIMELINE.t_dissolve_end) {
      if (this.group.visible || this.heroSpawned) {
        this.reset();
      }
      this.group.visible = false;
      return;
    }

    this.group.visible = true;

    // Audio reactivity metrics
    const high = metrics ? metrics.high : 0;
    const energy = metrics ? metrics.overall : 0;

    // Phase 2 Dissolve/Fade Progress (55.0s -> 65.0s)
    let gardenAlpha = 1.0;
    if (relativeTime < FLOWER_TIMELINE.t_arrival) {
      gardenAlpha = Math.max(0, Math.min(1, (relativeTime - FLOWER_TIMELINE.t_spawn) / (FLOWER_TIMELINE.t_arrival - FLOWER_TIMELINE.t_spawn)));
    } else if (relativeTime > FLOWER_TIMELINE.t_touch_window_end) {
      const dissolveProgress = Math.max(0, Math.min(1, (relativeTime - FLOWER_TIMELINE.t_touch_window_end) / (FLOWER_TIMELINE.t_dissolve_end - FLOWER_TIMELINE.t_touch_window_end)));
      gardenAlpha = Math.max(0, 1.0 - dissolveProgress);
    }

    // 1. Update Hero Lotus (Instance 0)
    const hero = this.instances[0];
    if (relativeTime >= FLOWER_TIMELINE.t_hero_spawn && relativeTime < FLOWER_TIMELINE.t_arrival) {
      this.heroArrived = false;
      if (!this.heroSpawned) {
        this.heroSpawned = true;
        this.updateFocalTarget(world, camera);
      }

      const duration = FLOWER_TIMELINE.t_arrival - FLOWER_TIMELINE.t_hero_spawn;
      const rawT = (relativeTime - FLOWER_TIMELINE.t_hero_spawn) / duration;
      const t = Math.max(0, Math.min(1, rawT));

      const easeT = 1.0 - Math.pow(1.0 - t, 2.6);
      const omt = 1.0 - easeT;

      this.scratchCurrentPos.set(0, 0, 0)
        .addScaledVector(this.spawnOriginPos, omt * omt)
        .addScaledVector(this.controlPos, 2 * omt * easeT)
        .addScaledVector(this.targetFocalPos, easeT * easeT);

      hero.rootGroup.position.copy(this.scratchCurrentPos);
      hero.rootGroup.rotation.set(0, 0, 0);

      const scale = Math.min(1.0, 0.2 + easeT * 0.8);
      hero.rootGroup.scale.set(scale, scale, scale);

      this.updateTrail(this.scratchCurrentPos, easeT);
    } else if (relativeTime >= FLOWER_TIMELINE.t_arrival && relativeTime <= FLOWER_TIMELINE.t_touch_window_end) {
      this.heroArrived = true;
      hero.rootGroup.position.copy(this.targetFocalPos);
      hero.rootGroup.rotation.set(0, 0, 0);
      hero.rootGroup.scale.set(1.0, 1.0, 1.0);
      this.trailPoints.visible = false;
    } else if (relativeTime > FLOWER_TIMELINE.t_touch_window_end) {
      this.heroArrived = false;
      const ease = (1.0 - gardenAlpha);
      const scale = 1.0 + ease * 1.2;
      hero.rootGroup.scale.set(scale, scale, scale);
    }

    // 2. Update Garden Lotuses (Instances 1..24)
    for (let f = 1; f < this.instances.length; f++) {
      const fl = this.instances[f];

      // Subtle water bobbing on the cosmic ocean
      const bob = Math.sin(relativeTime * 1.5 + fl.bobPhase) * Math.min(0.045, 0.014 * Math.sqrt(fl.scale));
      fl.rootGroup.position.set(fl.basePosition.x, fl.baseY + bob, fl.basePosition.z);

      // Smooth scale fade-in during 55s-65s
      const scale = fl.scale * gardenAlpha;
      fl.rootGroup.scale.set(scale, scale, scale);
    }

    // 3. Update Individual Bloom Animation, Petals, and Stamen Cores for ALL 25 lotuses
    for (let f = 0; f < this.instances.length; f++) {
      const fl = this.instances[f];

      if (fl.touchCooldownRemaining > 0) {
        fl.touchCooldownRemaining -= deltaSec;
      }

      // Smooth organic spring bloom interpolation
      const prevBloom = fl.bloomProgress;
      const bloomSpeed = 1.8;
      fl.bloomProgress += (fl.targetBloom - fl.bloomProgress) * (1.0 - Math.exp(-deltaSec * bloomSpeed));
      fl.bloomVelocity = Math.abs(fl.bloomProgress - prevBloom) / Math.max(0.001, deltaSec);

      // Radial petal opening sequence:
      // Inner petals open first (0.0 -> 0.70)
      // Outer petals open second (0.22 -> 1.0)
      const b = fl.bloomProgress;
      const uInner = Math.max(0.0, Math.min(1.0, b / 0.70));
      const smoothInner = uInner * uInner * (3.0 - 2.0 * uInner);

      const uOuter = Math.max(0.0, Math.min(1.0, (b - 0.22) / (1.0 - 0.22)));
      const smoothOuter = uOuter * uOuter * (3.0 - 2.0 * uOuter);

      fl.rootGroup.updateMatrixWorld();

      for (let pIdx = 0; pIdx < fl.petalData.length; pIdx++) {
        const p = fl.petalData[pIdx];

        if (p.touchGlow > 0) {
          p.touchGlow = Math.max(0, p.touchGlow - deltaSec * 1.5);
        }

        if (Math.abs(p.flexOffset) > 0.001) {
          p.flexOffset += (0.0 - p.flexOffset) * (1.0 - Math.exp(-deltaSec * 5.0));
        } else {
          p.flexOffset = 0.0;
        }

        const smoothTier = p.tier === 0 ? smoothInner : smoothOuter;
        const baseTilt = p.tiltClosed + (p.tiltOpen - p.tiltClosed) * smoothTier;
        p.currentTilt = baseTilt + p.flexOffset;
        p.hingeGroup.rotation.x = p.currentTilt;

        p.mesh.updateMatrixWorld();
        this.scratchVec.copy(p.localTip);
        p.mesh.localToWorld(this.scratchVec);
        p.worldTip.copy(this.scratchVec);

        this.scratchVec.set(0, p.length * 0.5, 0);
        p.mesh.localToWorld(this.scratchVec);
        p.worldCenter.copy(this.scratchVec);

        // Petal material uniforms
        p.mat.uniforms.uTime.value = relativeTime;
        p.mat.uniforms.uBloomProgress.value = fl.bloomProgress;
        p.mat.uniforms.uTouchGlow.value = p.touchGlow;
        p.mat.uniforms.uHover.value = p.hoverIntensity;
        p.mat.uniforms.uHigh.value = high;
        p.mat.uniforms.uOpacity.value = 0.90 * gardenAlpha;
      }

      // Center Stamen Core & Halo
      fl.centerCoreMat.uniforms.uTime.value = relativeTime;
      fl.centerCoreMat.uniforms.uBloom.value = fl.bloomProgress;
      const coreScale = 0.80 + fl.bloomProgress * 0.40 + energy * 0.08;
      fl.centerCore.scale.set(coreScale, coreScale, coreScale);

      fl.centerGlowMat.uniforms.uTime.value = relativeTime;
      fl.centerGlowMat.uniforms.uBloom.value = fl.bloomProgress;
      fl.centerGlowMat.uniforms.uAlpha.value = (0.10 + fl.bloomProgress * 0.65) * (0.85 + 0.15 * Math.sin(relativeTime * 3.0)) * gardenAlpha;
      const haloScale = 0.70 + fl.bloomProgress * 0.80;
      fl.centerGlow.scale.set(haloScale, haloScale, haloScale);

      // Stardust sparkle emission during active blooming motion
      if (fl.bloomVelocity > 0.08 && Math.random() < 0.25) {
        const randomPetal = fl.petalData[Math.floor(Math.random() * fl.petalData.length)];
        this.emitSparkleBurst(randomPetal.worldTip, 2, 0.6);
      }
    }

    // 4. Test VR Interactions across ALL 25 lotuses
    this.processVRInteraction();

    // 5. Update Active Sparkles
    this.updateSparkles(deltaSec, relativeTime);
  }

  /**
   * Gathers all VR interaction points and ray spaces.
   * Tests proximity and ray selection across ALL 25 lotuses in the 360° environment.
   */
  private processVRInteraction(): void {
    if (!this.group.visible) return;

    const probePoints: { pos: Vector3; isFinger: boolean }[] = [];
    const pointingRays: { origin: Vector3; dir: Vector3 }[] = [];

    if (this.xrWorld) {
      const p = this.xrWorld.player;
      if (p) {
        // Hand tracking index fingertips
        const rightIndex = p.indexTipSpaces?.right;
        const leftIndex = p.indexTipSpaces?.left;
        if (rightIndex && (rightIndex.visible || rightIndex.matrixWorld?.elements[15] > 0)) {
          rightIndex.updateMatrixWorld();
          this.scratchProbePos.setFromMatrixPosition(rightIndex.matrixWorld);
          probePoints.push({ pos: this.scratchProbePos.clone(), isFinger: true });
        }
        if (leftIndex && (leftIndex.visible || leftIndex.matrixWorld?.elements[15] > 0)) {
          leftIndex.updateMatrixWorld();
          this.scratchProbePos.setFromMatrixPosition(leftIndex.matrixWorld);
          probePoints.push({ pos: this.scratchProbePos.clone(), isFinger: true });
        }

        // Controller grips
        const rightGrip = p.gripSpaces?.right;
        const leftGrip = p.gripSpaces?.left;
        if (rightGrip && (rightGrip.visible || rightGrip.matrixWorld?.elements[15] > 0)) {
          rightGrip.updateMatrixWorld();
          this.scratchProbePos.setFromMatrixPosition(rightGrip.matrixWorld);
          probePoints.push({ pos: this.scratchProbePos.clone(), isFinger: false });
        }
        if (leftGrip && (leftGrip.visible || leftGrip.matrixWorld?.elements[15] > 0)) {
          leftGrip.updateMatrixWorld();
          this.scratchProbePos.setFromMatrixPosition(leftGrip.matrixWorld);
          probePoints.push({ pos: this.scratchProbePos.clone(), isFinger: false });
        }

        // Controller / Hand pointing rays
        const rightRay = p.raySpaces?.right;
        const leftRay = p.raySpaces?.left;
        if (rightRay && (rightRay.visible || rightRay.matrixWorld?.elements[15] > 0)) {
          rightRay.updateMatrixWorld();
          const o = new Vector3().setFromMatrixPosition(rightRay.matrixWorld);
          const d = new Vector3(0, 0, -1).transformDirection(rightRay.matrixWorld).normalize();
          pointingRays.push({ origin: o, dir: d });
        }
        if (leftRay && (leftRay.visible || leftRay.matrixWorld?.elements[15] > 0)) {
          leftRay.updateMatrixWorld();
          const o = new Vector3().setFromMatrixPosition(leftRay.matrixWorld);
          const d = new Vector3(0, 0, -1).transformDirection(leftRay.matrixWorld).normalize();
          pointingRays.push({ origin: o, dir: d });
        }
      }
    }

    // Test across ALL 25 flowers
    for (let f = 0; f < this.instances.length; f++) {
      const flower = this.instances[f];
      if (flower.isHero && !this.heroArrived) continue;

      let closestTouchedPetal: PetalData | null = null;
      let minTouchDist = Infinity;

      for (let i = 0; i < flower.petalData.length; i++) {
        const petal = flower.petalData[i];
        let targetHover = 0.0;

        // 1. Physical probe test (index fingertip / controller grip)
        for (let k = 0; k < probePoints.length; k++) {
          const probe = probePoints[k];
          const distToTip = probe.pos.distanceTo(petal.worldTip);
          const distToCenter = probe.pos.distanceTo(petal.worldCenter);
          const dist = Math.min(distToTip, distToCenter);

          const hoverRange = 0.16 * flower.scale;
          if (dist < hoverRange) {
            const h = 1.0 - (dist / hoverRange);
            if (h > targetHover) targetHover = h;
          }

          const touchThreshold = (probe.isFinger ? 0.052 : 0.075) * flower.scale;
          if (dist <= touchThreshold && dist < minTouchDist) {
            minTouchDist = dist;
            closestTouchedPetal = petal;
          }
        }

        // 2. Pointing ray hover test
        if (pointingRays.length > 0 && targetHover < 0.9) {
          for (let r = 0; r < pointingRays.length; r++) {
            const ray = pointingRays[r];
            this.scratchVec.copy(petal.worldCenter).sub(ray.origin);
            const projection = this.scratchVec.dot(ray.dir);
            if (projection > 0 && projection < 15.0) {
              this.scratchClosestPoint.copy(ray.origin).addScaledVector(ray.dir, projection);
              const dist = this.scratchClosestPoint.distanceTo(petal.worldCenter);
              const hoverThreshold = 0.14 * flower.scale;
              if (dist < hoverThreshold) {
                const h = 1.0 - (dist / hoverThreshold);
                if (h > targetHover) targetHover = h;
              }
            }
          }
        }

        petal.hoverIntensity += (targetHover - petal.hoverIntensity) * 0.25;
      }

      if (closestTouchedPetal) {
        this.triggerFlowerTouch(f, closestTouchedPetal.index);
      }
    }
  }

  /**
   * Handle WebXR selectstart (trigger pull or hand pinch raycast).
   */
  private handleXRSelect(e: any): void {
    if (!this.group.visible || !this.xrWorld) return;
    const handedness = e.inputSource?.handedness || 'right';

    const p = this.xrWorld.player;
    if (!p) return;
    const raySpace = handedness === 'left' ? p.raySpaces?.left : p.raySpaces?.right;
    if (!raySpace) return;

    raySpace.updateMatrixWorld();
    this.scratchRayOrigin.setFromMatrixPosition(raySpace.matrixWorld);
    this.scratchRayDir.set(0, 0, -1).transformDirection(raySpace.matrixWorld).normalize();

    this.hitTest(this.scratchRayOrigin, this.scratchRayDir);
  }

  /**
   * Tests ray intersection against all flowers and individual petals.
   * Returns touched petal index or null.
   */
  hitTest(rayOrigin: Vector3, rayDir: Vector3): number | null {
    if (!this.group.visible) return null;

    let closestFlowerId = -1;
    let closestPetalIdx = -1;
    let closestDist = Infinity;

    for (let f = 0; f < this.instances.length; f++) {
      const flower = this.instances[f];
      if (flower.isHero && !this.heroArrived) continue;

      for (let i = 0; i < flower.petalData.length; i++) {
        const petal = flower.petalData[i];
        this.scratchVec.copy(petal.worldCenter).sub(rayOrigin);
        const projection = this.scratchVec.dot(rayDir);

        if (projection > 0 && projection < 30.0) {
          this.scratchClosestPoint.copy(rayOrigin).addScaledVector(rayDir, projection);
          const dist = this.scratchClosestPoint.distanceTo(petal.worldCenter);
          const hitRadius = petal.width * 1.4 * flower.scale;

          if (dist < hitRadius && projection < closestDist) {
            closestDist = projection;
            closestFlowerId = f;
            closestPetalIdx = petal.index;
          }
        }
      }

      // Core collision test
      const flowerPos = flower.rootGroup.position;
      this.scratchVec.copy(flowerPos).sub(rayOrigin);
      const proj = this.scratchVec.dot(rayDir);
      if (proj > 0 && proj < 30.0) {
        this.scratchClosestPoint.copy(rayOrigin).addScaledVector(rayDir, proj);
        const colRadius = 0.16 * flower.scale;
        if (this.scratchClosestPoint.distanceTo(flowerPos) < colRadius && proj < closestDist) {
          closestDist = proj;
          closestFlowerId = f;
          closestPetalIdx = 0;
        }
      }
    }

    if (closestFlowerId >= 0) {
      this.triggerFlowerTouch(closestFlowerId, closestPetalIdx);
      return closestPetalIdx;
    }

    return null;
  }

  /**
   * Desktop mouse hover test across all lotuses.
   */
  hoverTest(rayOrigin: Vector3, rayDir: Vector3): void {
    if (!this.group.visible) return;

    for (let f = 0; f < this.instances.length; f++) {
      const flower = this.instances[f];
      if (flower.isHero && !this.heroArrived) continue;

      for (let i = 0; i < flower.petalData.length; i++) {
        const petal = flower.petalData[i];
        this.scratchVec.copy(petal.worldCenter).sub(rayOrigin);
        const projection = this.scratchVec.dot(rayDir);

        if (projection > 0 && projection < 25.0) {
          this.scratchClosestPoint.copy(rayOrigin).addScaledVector(rayDir, projection);
          const dist = this.scratchClosestPoint.distanceTo(petal.worldCenter);
          if (dist < 0.16 * flower.scale) {
            petal.hoverIntensity = Math.min(1.0, petal.hoverIntensity + 0.22);
          }
        }
      }
    }
  }

  private updateSparkles(deltaSec: number, t: number): void {
    let hasActive = false;

    for (let p = 0; p < this.maxSparkles; p++) {
      if (this.sparkleAlphas[p] <= 0.001) continue;
      hasActive = true;

      this.sparkleLifetimes[p] += deltaSec;
      const prog = this.sparkleLifetimes[p] / this.sparkleMaxLifetimes[p];

      if (prog >= 1.0) {
        this.sparkleAlphas[p] = 0.0;
        continue;
      }

      const p3 = p * 3;
      this.sparkleVelocities[p3] *= 0.92;
      this.sparkleVelocities[p3 + 1] = (this.sparkleVelocities[p3 + 1] + 0.20 * deltaSec) * 0.93;
      this.sparkleVelocities[p3 + 2] *= 0.92;

      this.sparklePositions[p3] += this.sparkleVelocities[p3] * deltaSec;
      this.sparklePositions[p3 + 1] += this.sparkleVelocities[p3 + 1] * deltaSec;
      this.sparklePositions[p3 + 2] += this.sparkleVelocities[p3 + 2] * deltaSec;

      const fade = Math.sin(prog * Math.PI);
      this.sparkleAlphas[p] = Math.pow(fade, 0.75);
    }

    if (hasActive) {
      this.sparkleGeo.attributes.position.needsUpdate = true;
      this.sparkleGeo.attributes.alpha.needsUpdate = true;
    }
    this.sparkleMat.uniforms.uTime.value = t;
  }

  private updateTrail(pos: Vector3, alpha: number): void {
    this.trailHistory.pop();
    this.trailHistory.unshift(pos.clone());

    for (let i = 0; i < this.maxTrailCount; i++) {
      const i3 = i * 3;
      const p = this.trailHistory[Math.min(i, this.trailHistory.length - 1)];
      this.trailPositions[i3] = p.x;
      this.trailPositions[i3 + 1] = p.y;
      this.trailPositions[i3 + 2] = p.z;
    }
    this.trailGeo.attributes.position.needsUpdate = true;
    (this.trailPoints.material as ShaderMaterial).uniforms.uOpacity.value = alpha * 0.55;
    this.trailPoints.visible = true;
  }

  private playLotusChime(freqs: number[], opening: boolean): void {
    try {
      if (!this.audioCtx) {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        if (AC) this.audioCtx = new AC();
      }
      if (!this.audioCtx) return;

      const ctx = this.audioCtx;
      if (ctx.state === 'suspended') ctx.resume();

      const now = ctx.currentTime;
      const order = opening ? freqs : [...freqs].reverse();

      order.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.04);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.98, now + idx * 0.04 + 0.35);

        gain.gain.setValueAtTime(0.045, now + idx * 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.04 + 0.38);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now + idx * 0.04);
        osc.stop(now + idx * 0.04 + 0.40);

        osc.onended = () => {
          osc.disconnect();
          gain.disconnect();
        };
      });
    } catch (_) {
      // Audio errors ignored silently
    }
  }

  reset(): void {
    this.heroSpawned = false;
    this.heroArrived = false;
    this.group.visible = false;

    for (let f = 0; f < this.instances.length; f++) {
      const fl = this.instances[f];
      fl.isBlooming = false;
      fl.bloomProgress = 0.0;
      fl.targetBloom = 0.0;
      fl.bloomVelocity = 0.0;
      fl.touchCooldownRemaining = 0.0;

      if (fl.isHero) {
        fl.rootGroup.scale.set(0.001, 0.001, 0.001);
        fl.rootGroup.position.copy(this.spawnOriginPos);
      } else {
        fl.rootGroup.scale.set(0.001, 0.001, 0.001);
        fl.rootGroup.position.copy(fl.basePosition);
      }

      for (let i = 0; i < fl.petalData.length; i++) {
        const p = fl.petalData[i];
        p.currentTilt = p.tiltClosed;
        p.hingeGroup.rotation.x = p.tiltClosed;
        p.hoverIntensity = 0.0;
        p.touchGlow = 0.0;
        p.flexOffset = 0.0;
        p.mat.uniforms.uOpacity.value = 0.90;
        p.mat.uniforms.uTouchGlow.value = 0.0;
        p.mat.uniforms.uHover.value = 0.0;
        p.mat.uniforms.uBloomProgress.value = 0.0;
      }

      if (fl.centerCoreMat) fl.centerCoreMat.uniforms.uBloom.value = 0.0;
      if (fl.centerGlowMat) fl.centerGlowMat.uniforms.uBloom.value = 0.0;
    }

    for (let p = 0; p < this.maxSparkles; p++) {
      this.sparkleAlphas[p] = 0.0;
    }
    if (this.sparkleGeo && this.sparkleGeo.attributes.alpha) {
      this.sparkleGeo.attributes.alpha.needsUpdate = true;
    }
  }

  dispose(): void {
    this.clearXRWorld();
    for (const fl of this.instances) {
      for (const mat of fl.petalMaterials) {
        mat.dispose();
      }
      fl.centerCoreMat.dispose();
      fl.centerGlowMat.dispose();
      fl.petalData.length = 0;
      fl.petals.length = 0;
    }
    this.innerPetalGeo.dispose();
    this.outerPetalGeo.dispose();
    this.coreGeo.dispose();
    this.haloGeo.dispose();
    this.colGeo.dispose();
    this.sparkleGeo.dispose();
    this.sparkleMat.dispose();
    this.trailGeo.dispose();
    this.group.clear();
    this.instances.length = 0;
  }
}
