/**
 * VoxelEasterEgg: Secret Voxel Universe Glitch + Interactive Voxel World + Giant Star Explosion.
 *
 * Sequence (~18s total, music uninterrupted):
 *  1. Discoverable soft-glowing cyan/magenta voxel crystal at (-1.12, 1.18, -0.58).
 *     No floating text notifications — discoverable purely through visual design.
 *  2. Triggering initiates:
 *     - GLITCH (0.0s - 1.0s): Wireframe glitch cage, chromatic flashes, scene micro-jitter.
 *     - VOXEL_UNIVERSE (1.0s - 16.0s, 15s visible): Original voxel-style terrain,
 *       floating islands, voxel clouds, cubic stars, and interactive voxel sandbox:
 *         * Grab, move, stack, and throw 10 interactive voxel blocks (lightweight AABB physics).
 *         * Touch/collect 6 floating glowing cubes with synthesized chime & pop animation.
 *     - GIANT STAR FORMATION (9.5s - 13.5s, 4s): Giant glowing geometric star forms and
 *       charges up in sync with AudioAnalyzer metrics while voxel world remains visible.
 *     - STAR EXPLOSION (13.5s - 16.0s, 2.5s): Star detonates into pooled voxel debris,
 *       expanding shockwave ring, and CosmicFireworks bursts.
 *     - RESTORING (16.0s - 18.0s, 2s): Smooth restoration of original universe state.
 *  3. Zero per-frame heap allocations; optimized for Meta Quest 3 / 3S.
 */

import {
  Group,
  Mesh,
  Points,
  InstancedMesh,
  BoxGeometry,
  SphereGeometry,
  OctahedronGeometry,
  IcosahedronGeometry,
  TorusGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  MeshBasicMaterial,
  PointsMaterial,
  Object3D,
  Vector3,
  Color,
  Camera,
  BackSide,
  DoubleSide,
  AdditiveBlending,
  MathUtils,
} from '@iwsdk/core';
import { AudioMetrics } from '../audio/AudioAnalyzer';
import { audioEngine } from '../audio/AudioEngine.js';
import { CosmicFireworks } from './CosmicFireworks.js';

export type EasterEggStage =
  | 'IDLE'
  | 'GLITCH'
  | 'VOXEL_UNIVERSE'
  | 'RESTORING';

interface VoxelBlockData {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  delay: number;
  baseY: number;
  bobPhase: number;
}

interface VoxelDebrisData {
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  scale: number;
}

export interface InteractiveVoxelBlock {
  id: number;
  mesh: Mesh;
  material: MeshStandardMaterial;
  basePos: Vector3;
  pos: Vector3;
  vel: Vector3;
  halfSize: number;
  isGrabbed: boolean;
  heldBy: string | null;
  hovered: boolean;
  baseEmissiveIntensity: number;
}

interface FloatingCollectibleCube {
  mesh: Mesh;
  material: MeshStandardMaterial;
  basePos: Vector3;
  phase: number;
  collected: boolean;
  collectAnim: number; // 0 -> 1
  hovered: boolean;
}

const STAGE_TIMINGS = {
  glitchEnd: 1.0,        // ~1s glitch transition
  starFormStart: 9.5,    // ~4s giant star formation (9.5s - 13.5s)
  starExplode: 13.5,     // ~2.5s star explosion (13.5s - 16.0s)
  restoreStart: 16.0,    // 15s voxel universe (1.0s - 16.0s)
  sequenceEnd: 18.0,     // ~2s smooth restoration (16.0s - 18.0s)
  cooldownDuration: 8.0,
};

const WORKBENCH_BOUNDS = {
  minX: -1.25,
  maxX: 1.25,
  minZ: -1.65,
  maxZ: -0.45,
  topY: 0.72,
};

export class VoxelEasterEgg {
  readonly group: Group = new Group();
  readonly collectibleGroup: Group = new Group();
  readonly collectibleHitMesh: Mesh;

  private isQuest: boolean;
  private fireworks: CosmicFireworks;

  // State machine
  private stage: EasterEggStage = 'IDLE';
  private elapsed = 0;
  private cooldownRemaining = 0;
  private hasExploded = false;
  private isHovered = false;
  private hoverBlend = 0;
  private idleTime = 0;

  // Hidden Collectible visuals (softer glow, no excessive cage or text)
  private collectibleCrystal: Mesh;
  private collectibleCrystalMat: MeshStandardMaterial;
  private collectibleCore: Mesh;
  private collectibleCoreMat: MeshStandardMaterial;
  private collectibleAura: Mesh;
  private collectibleAuraMat: MeshBasicMaterial;
  private collectibleRing: Mesh;
  private collectibleRingMat: MeshBasicMaterial;
  private collectibleSparks: Points;
  private collectibleSparkGeo: BufferGeometry;
  private collectibleSparkMat: PointsMaterial;
  private collectibleSparkPos: Float32Array;
  private collectibleSparkAngles: Float32Array;
  private collectibleSparkRadii: Float32Array;
  private collectibleSparkSpeeds: Float32Array;
  private readonly collectiblePos = new Vector3(-1.12, 1.18, -0.58);

  // Glitch visuals (low-poly wireframe + flash shell)
  private glitchGroup: Group = new Group();
  private glitchCage: Mesh;
  private glitchCageMat: MeshBasicMaterial;
  private glitchFlashSphere: Mesh;
  private glitchFlashMat: MeshBasicMaterial;

  // Voxel Universe visuals (InstancedMesh pools)
  private voxelWorldGroup: Group = new Group();
  private voxelSkyDome: Mesh;
  private voxelSkyMat: MeshBasicMaterial;
  private terrainInstanced: InstancedMesh;
  private terrainBlocks: VoxelBlockData[] = [];
  private skyInstanced: InstancedMesh;
  private skyBlocks: VoxelBlockData[] = [];

  // Interactive Voxel Workbench, Grab/Stack/Throw Blocks, and Floating Collectibles
  private interactiveGroup: Group = new Group();
  private workbenchMesh: Mesh;
  private workbenchMat: MeshStandardMaterial;
  private interactiveBlocks: InteractiveVoxelBlock[] = [];
  private floatingCubes: FloatingCollectibleCube[] = [];
  private activeGrabbedBlocks: Map<string, InteractiveVoxelBlock> = new Map();
  private grabOffsets: Map<string, Vector3> = new Map();
  private grabPrevPos: Map<string, Vector3> = new Map();
  private grabVelocities: Map<string, Vector3> = new Map();

  // Giant Glowing Star
  private starGroup: Group = new Group();
  private starCore: Mesh;
  private starCoreMat: MeshBasicMaterial;
  private starOuterA: Mesh;
  private starOuterAMat: MeshStandardMaterial;
  private starOuterB: Mesh;
  private starOuterBMat: MeshStandardMaterial;
  private starHalo: Mesh;
  private starHaloMat: MeshBasicMaterial;
  private readonly starCenter = new Vector3(0, 2.65, -5.4);

  // Star Explosion Debris + Shockwave
  private debrisInstanced: InstancedMesh;
  private debrisData: VoxelDebrisData[] = [];
  private shockwaveRing: Mesh;
  private shockwaveMat: MeshBasicMaterial;

  // Scratch objects (zero per-frame allocations)
  private dummy = new Object3D();
  private scratchVec = new Vector3();
  private scratchVec2 = new Vector3();
  private scratchToTarget = new Vector3();
  private readonly worldJitterOffset = new Vector3();

  // Callbacks to ExperienceWorld for preserving/restoring scene state
  private onHideOriginalScene: (() => void) | null = null;
  private onRestoreOriginalScene: (() => void) | null = null;
  private onSetOriginalVisibility: ((visible: boolean) => void) | null = null;

  constructor(isQuest: boolean, fireworks: CosmicFireworks) {
    this.isQuest = isQuest;
    this.fireworks = fireworks;
    this.group.name = 'VoxelEasterEggRoot';

    // ─── 1. Hidden Discoverable Collectible (Soft, Mysterious Glow) ─────────
    this.collectibleGroup.name = 'VoxelCollectible';
    this.collectibleGroup.position.copy(this.collectiblePos);

    // Faceted soft-cyan crystal core
    const crystalGeo = new OctahedronGeometry(0.085, 0);
    this.collectibleCrystalMat = new MeshStandardMaterial({
      color: 0x45c8d8,
      emissive: 0x16687a,
      emissiveIntensity: 0.42,
      roughness: 0.25,
      metalness: 0.3,
      transparent: true,
      opacity: 0.88,
    });
    this.collectibleCrystal = new Mesh(crystalGeo, this.collectibleCrystalMat);
    this.collectibleGroup.add(this.collectibleCrystal);

    // Nested soft-magenta inner voxel cube
    const coreGeo = new BoxGeometry(0.086, 0.086, 0.086);
    this.collectibleCoreMat = new MeshStandardMaterial({
      color: 0xa8559e,
      emissive: 0x4a1d48,
      emissiveIntensity: 0.34,
      roughness: 0.3,
      metalness: 0.25,
      transparent: true,
      opacity: 0.65,
    });
    this.collectibleCore = new Mesh(coreGeo, this.collectibleCoreMat);
    this.collectibleGroup.add(this.collectibleCore);

    // Subtle soft aura (reduced size & opacity so nearby objects aren't washed out)
    const auraGeo = new SphereGeometry(0.135, 12, 10);
    this.collectibleAuraMat = new MeshBasicMaterial({
      color: 0x35b8cc,
      transparent: true,
      opacity: 0.075,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.collectibleAura = new Mesh(auraGeo, this.collectibleAuraMat);
    this.collectibleGroup.add(this.collectibleAura);

    // Subtle animated energy ring beneath the crystal
    const ringGeo = new TorusGeometry(0.145, 0.006, 6, 24);
    this.collectibleRingMat = new MeshBasicMaterial({
      color: 0x4ec8d8,
      transparent: true,
      opacity: 0.26,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.collectibleRing = new Mesh(ringGeo, this.collectibleRingMat);
    this.collectibleRing.rotation.x = Math.PI * 0.5;
    this.collectibleRing.position.set(0, -0.14, 0);
    this.collectibleGroup.add(this.collectibleRing);

    // Small orbiting sparkling particles around the crystal
    const sparkCount = isQuest ? 14 : 22;
    this.collectibleSparkPos = new Float32Array(sparkCount * 3);
    this.collectibleSparkAngles = new Float32Array(sparkCount);
    this.collectibleSparkRadii = new Float32Array(sparkCount);
    this.collectibleSparkSpeeds = new Float32Array(sparkCount);
    const sparkColors = new Float32Array(sparkCount * 3);
    for (let i = 0; i < sparkCount; i++) {
      this.collectibleSparkAngles[i] = (i / sparkCount) * Math.PI * 2;
      this.collectibleSparkRadii[i] = 0.14 + (i % 4) * 0.024;
      this.collectibleSparkSpeeds[i] = 0.7 + (i % 4) * 0.3;
      const isMagenta = i % 2 === 0;
      sparkColors[i * 3] = isMagenta ? 0.78 : 0.32;
      sparkColors[i * 3 + 1] = isMagenta ? 0.36 : 0.84;
      sparkColors[i * 3 + 2] = 0.92;
    }
    this.collectibleSparkGeo = new BufferGeometry();
    this.collectibleSparkGeo.setAttribute('position', new Float32BufferAttribute(this.collectibleSparkPos, 3));
    this.collectibleSparkGeo.setAttribute('color', new Float32BufferAttribute(sparkColors, 3));
    this.collectibleSparkMat = new PointsMaterial({
      size: isQuest ? 0.018 : 0.021,
      vertexColors: true,
      transparent: true,
      opacity: 0.65,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.collectibleSparks = new Points(this.collectibleSparkGeo, this.collectibleSparkMat);
    this.collectibleGroup.add(this.collectibleSparks);

    const hitGeo = new SphereGeometry(0.19, 10, 10);
    const hitMat = new MeshBasicMaterial({ visible: false });
    this.collectibleHitMesh = new Mesh(hitGeo, hitMat);
    this.collectibleHitMesh.name = 'voxel-collectible-hit';
    this.collectibleGroup.add(this.collectibleHitMesh);

    this.group.add(this.collectibleGroup);

    // ─── 2. Glitch Cage & Flash Shell ─────────────────────────────────────
    this.glitchGroup.visible = false;
    const glitchCageGeo = new IcosahedronGeometry(3.4, 1);
    this.glitchCageMat = new MeshBasicMaterial({
      color: 0x00ffff,
      wireframe: true,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.glitchCage = new Mesh(glitchCageGeo, this.glitchCageMat);
    this.glitchCage.position.set(0, 1.2, 0);
    this.glitchGroup.add(this.glitchCage);

    const flashGeo = new SphereGeometry(2.6, 12, 8);
    this.glitchFlashMat = new MeshBasicMaterial({
      color: 0xffffff,
      side: BackSide,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.glitchFlashSphere = new Mesh(flashGeo, this.glitchFlashMat);
    this.glitchFlashSphere.position.set(0, 1.2, 0);
    this.glitchGroup.add(this.glitchFlashSphere);
    this.group.add(this.glitchGroup);

    // ─── 3. Voxel Universe Group ──────────────────────────────────────────
    this.voxelWorldGroup.visible = false;
    this.group.add(this.voxelWorldGroup);

    const skyDomeGeo = new SphereGeometry(34, 12, 8);
    this.voxelSkyMat = new MeshBasicMaterial({
      color: 0x090d26,
      side: BackSide,
      depthWrite: false,
    });
    this.voxelSkyDome = new Mesh(skyDomeGeo, this.voxelSkyMat);
    this.voxelSkyDome.renderOrder = -90;
    this.voxelWorldGroup.add(this.voxelSkyDome);

    // Procedural Voxel Terrain & Floating Islands (1 draw call)
    const unitCubeGeo = new BoxGeometry(1, 1, 1);
    const terrainMat = new MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.08,
    });
    const terrainCount = isQuest ? 170 : 260;
    this.terrainInstanced = new InstancedMesh(unitCubeGeo, terrainMat, terrainCount);
    this.terrainInstanced.frustumCulled = false;
    this.buildTerrainInstances(terrainCount);
    this.voxelWorldGroup.add(this.terrainInstanced);

    // Procedural Voxel Clouds & Cubic Stars (1 draw call)
    const skyMat = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });
    const skyCount = isQuest ? 64 : 110;
    this.skyInstanced = new InstancedMesh(unitCubeGeo, skyMat, skyCount);
    this.skyInstanced.frustumCulled = false;
    this.buildSkyInstances(skyCount);
    this.voxelWorldGroup.add(this.skyInstanced);

    // ─── 4. Interactive Voxel Workbench, Blocks & Floating Collectibles ───
    this.voxelWorldGroup.add(this.interactiveGroup);

    const benchW = WORKBENCH_BOUNDS.maxX - WORKBENCH_BOUNDS.minX;
    const benchD = WORKBENCH_BOUNDS.maxZ - WORKBENCH_BOUNDS.minZ;
    const benchGeo = new BoxGeometry(benchW, 0.14, benchD);
    this.workbenchMat = new MeshStandardMaterial({
      color: 0x263552,
      emissive: 0x0b1628,
      emissiveIntensity: 0.3,
      roughness: 0.8,
      metalness: 0.12,
    });
    this.workbenchMesh = new Mesh(benchGeo, this.workbenchMat);
    this.workbenchMesh.position.set(
      (WORKBENCH_BOUNDS.minX + WORKBENCH_BOUNDS.maxX) * 0.5,
      WORKBENCH_BOUNDS.topY - 0.07,
      (WORKBENCH_BOUNDS.minZ + WORKBENCH_BOUNDS.maxZ) * 0.5,
    );
    this.interactiveGroup.add(this.workbenchMesh);

    this.initInteractiveBlocks();
    this.initFloatingCollectibles();

    // ─── 5. Giant Glowing Star ────────────────────────────────────────────
    this.starGroup.position.copy(this.starCenter);
    this.starGroup.visible = false;
    this.voxelWorldGroup.add(this.starGroup);

    const starCoreGeo = new OctahedronGeometry(0.62, 0);
    this.starCoreMat = new MeshBasicMaterial({
      color: 0xfff8d6,
      transparent: true,
      opacity: 1.0,
    });
    this.starCore = new Mesh(starCoreGeo, this.starCoreMat);
    this.starGroup.add(this.starCore);

    const starOuterAGeo = new BoxGeometry(0.95, 0.95, 0.95);
    this.starOuterAMat = new MeshStandardMaterial({
      color: 0xffd24d,
      emissive: 0xffaa00,
      emissiveIntensity: 1.1,
      roughness: 0.22,
      metalness: 0.2,
      transparent: true,
      opacity: 0.88,
    });
    this.starOuterA = new Mesh(starOuterAGeo, this.starOuterAMat);
    this.starGroup.add(this.starOuterA);

    const starOuterBGeo = new BoxGeometry(0.95, 0.95, 0.95);
    this.starOuterBMat = new MeshStandardMaterial({
      color: 0x4df2ff,
      emissive: 0x00c8e8,
      emissiveIntensity: 0.95,
      roughness: 0.22,
      metalness: 0.2,
      transparent: true,
      opacity: 0.72,
    });
    this.starOuterB = new Mesh(starOuterBGeo, this.starOuterBMat);
    this.starOuterB.rotation.set(Math.PI * 0.25, Math.PI * 0.25, 0);
    this.starGroup.add(this.starOuterB);

    const haloGeo = new TorusGeometry(1.15, 0.055, 8, 24);
    this.starHaloMat = new MeshBasicMaterial({
      color: 0xffe484,
      transparent: true,
      opacity: 0.7,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.starHalo = new Mesh(haloGeo, this.starHaloMat);
    this.starGroup.add(this.starHalo);

    // ─── 6. Pooled Voxel Explosion Debris + Shockwave ─────────────────────
    const debrisCount = isQuest ? 88 : 140;
    const debrisMat = new MeshBasicMaterial({ color: 0xffffff });
    this.debrisInstanced = new InstancedMesh(unitCubeGeo, debrisMat, debrisCount);
    this.debrisInstanced.frustumCulled = false;
    this.debrisInstanced.visible = false;
    this.initDebrisPool(debrisCount);
    this.voxelWorldGroup.add(this.debrisInstanced);

    const shockGeo = new TorusGeometry(1.0, 0.08, 8, 28);
    this.shockwaveMat = new MeshBasicMaterial({
      color: 0x99f6ff,
      transparent: true,
      opacity: 0,
      side: DoubleSide,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.shockwaveRing = new Mesh(shockGeo, this.shockwaveMat);
    this.shockwaveRing.position.copy(this.starCenter);
    this.shockwaveRing.visible = false;
    this.voxelWorldGroup.add(this.shockwaveRing);
  }

  private initInteractiveBlocks(): void {
    const blockSize = 0.18;
    const halfSize = blockSize * 0.5;
    const blockGeo = new BoxGeometry(blockSize, blockSize, blockSize);

    const blockConfigs: { pos: [number, number, number]; color: number; emissive: number }[] = [
      { pos: [-0.62, WORKBENCH_BOUNDS.topY + halfSize, -0.95], color: 0x35b878, emissive: 0x0d3822 },
      { pos: [-0.36, WORKBENCH_BOUNDS.topY + halfSize, -1.05], color: 0x38a8c8, emissive: 0x0d2f3c },
      { pos: [-0.10, WORKBENCH_BOUNDS.topY + halfSize, -0.92], color: 0xd9a844, emissive: 0x3c2a0a },
      { pos: [0.16, WORKBENCH_BOUNDS.topY + halfSize, -1.08], color: 0x4b6a9b, emissive: 0x14223a },
      { pos: [0.42, WORKBENCH_BOUNDS.topY + halfSize, -0.96], color: 0x35b878, emissive: 0x0d3822 },
      { pos: [0.68, WORKBENCH_BOUNDS.topY + halfSize, -1.04], color: 0xb86ca8, emissive: 0x341830 },
      // Second layer starter stack so stacking is immediately obvious
      { pos: [-0.36, WORKBENCH_BOUNDS.topY + halfSize * 3, -1.05], color: 0xd9a844, emissive: 0x3c2a0a },
      { pos: [0.42, WORKBENCH_BOUNDS.topY + halfSize * 3, -0.96], color: 0x38a8c8, emissive: 0x0d2f3c },
      { pos: [-0.72, WORKBENCH_BOUNDS.topY + halfSize, -1.30], color: 0x4b6a9b, emissive: 0x14223a },
      { pos: [0.72, WORKBENCH_BOUNDS.topY + halfSize, -1.28], color: 0x35b878, emissive: 0x0d3822 },
    ];

    blockConfigs.forEach((cfg, idx) => {
      const mat = new MeshStandardMaterial({
        color: cfg.color,
        emissive: cfg.emissive,
        emissiveIntensity: 0.25,
        roughness: 0.6,
        metalness: 0.12,
      });
      const mesh = new Mesh(blockGeo, mat);
      mesh.name = `voxel-interactive-block-${idx}`;
      mesh.position.set(cfg.pos[0], cfg.pos[1], cfg.pos[2]);
      this.interactiveGroup.add(mesh);

      this.interactiveBlocks.push({
        id: idx,
        mesh,
        material: mat,
        basePos: new Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
        pos: new Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
        vel: new Vector3(0, 0, 0),
        halfSize,
        isGrabbed: false,
        heldBy: null,
        hovered: false,
        baseEmissiveIntensity: 0.25,
      });
    });
  }

  private initFloatingCollectibles(): void {
    const cubeGeo = new BoxGeometry(0.105, 0.105, 0.105);
    const positions: [number, number, number][] = [
      [-0.88, 1.24, -0.82],
      [-0.45, 1.38, -1.32],
      [0.0, 1.44, -1.42],
      [0.46, 1.36, -1.30],
      [0.90, 1.24, -0.82],
      [0.0, 1.22, -0.78],
    ];

    positions.forEach((p, idx) => {
      const isGold = idx % 2 === 0;
      const mat = new MeshStandardMaterial({
        color: isGold ? 0xf2c94c : 0x45d8e8,
        emissive: isGold ? 0x996d14 : 0x166d7a,
        emissiveIntensity: 0.5,
        roughness: 0.22,
        metalness: 0.28,
        transparent: true,
        opacity: 0.92,
      });
      const mesh = new Mesh(cubeGeo, mat);
      mesh.name = `voxel-floating-collectible-${idx}`;
      mesh.position.set(p[0], p[1], p[2]);
      this.interactiveGroup.add(mesh);

      this.floatingCubes.push({
        mesh,
        material: mat,
        basePos: new Vector3(p[0], p[1], p[2]),
        phase: idx * 1.15,
        collected: false,
        collectAnim: 0,
        hovered: false,
      });
    });
  }

  private resetInteractiveWorld(): void {
    this.activeGrabbedBlocks.clear();
    this.grabOffsets.clear();
    this.grabPrevPos.clear();
    this.grabVelocities.clear();

    for (const block of this.interactiveBlocks) {
      block.pos.copy(block.basePos);
      block.vel.set(0, 0, 0);
      block.isGrabbed = false;
      block.heldBy = null;
      block.hovered = false;
      block.mesh.position.copy(block.basePos);
      block.mesh.scale.setScalar(1);
      block.material.emissiveIntensity = block.baseEmissiveIntensity;
    }

    for (const cube of this.floatingCubes) {
      cube.collected = false;
      cube.collectAnim = 0;
      cube.hovered = false;
      cube.mesh.visible = true;
      cube.mesh.position.copy(cube.basePos);
      cube.mesh.scale.setScalar(1);
      cube.material.opacity = 0.92;
      cube.material.emissiveIntensity = 0.5;
    }
  }

  setSceneHooks(hooks: {
    onHideOriginalScene: () => void;
    onRestoreOriginalScene: () => void;
    onSetOriginalVisibility: (visible: boolean) => void;
  }): void {
    this.onHideOriginalScene = hooks.onHideOriginalScene;
    this.onRestoreOriginalScene = hooks.onRestoreOriginalScene;
    this.onSetOriginalVisibility = hooks.onSetOriginalVisibility;
  }

  private buildTerrainInstances(count: number): void {
    const palette = [
      new Color(0x28b878),
      new Color(0x1f8e68),
      new Color(0x3a4870),
      new Color(0x252d4a),
      new Color(0x38e8ff),
      new Color(0xffc94a),
    ];

    for (let i = 0; i < count; i++) {
      const isIsland = i >= Math.floor(count * 0.72);
      const angle = (i * 2.399963) % (Math.PI * 2);
      let radius: number;
      let y: number;
      let sx: number;
      let sy: number;
      let sz: number;

      if (!isIsland) {
        radius = 2.8 + Math.pow(i / (count * 0.72), 0.75) * 12.5;
        const stepHeight = Math.floor((Math.sin(angle * 3.0) * 0.5 + 0.5) * 3) * 0.55;
        y = -0.35 + stepHeight + (radius > 9.0 ? 0.55 : 0);
        const blockSize = 0.75 + ((i * 7) % 5) * 0.22;
        sx = blockSize;
        sy = blockSize * (0.7 + ((i * 3) % 4) * 0.35);
        sz = blockSize;
      } else {
        radius = 4.8 + ((i * 13) % 10) * 0.95;
        y = 1.4 + ((i * 5) % 6) * 0.65;
        sx = 0.7 + ((i * 3) % 4) * 0.25;
        sy = 0.45 + ((i * 2) % 3) * 0.2;
        sz = 0.7 + ((i * 7) % 4) * 0.25;
      }

      const x = Math.sin(angle) * radius;
      const z = -Math.cos(angle) * radius;

      this.terrainBlocks.push({
        x,
        y,
        z,
        sx,
        sy,
        sz,
        delay: (i / count) * 0.65,
        baseY: y,
        bobPhase: i * 0.43,
      });

      const colorIdx = isIsland
        ? (i % 5 === 0 ? 4 : i % 7 === 0 ? 5 : 0)
        : (i % 11 === 0 ? 4 : i % 17 === 0 ? 5 : i % 3 === 0 ? 2 : i % 2);
      this.terrainInstanced.setColorAt(i, palette[colorIdx]);

      this.dummy.position.set(x, y, z);
      this.dummy.scale.set(0.001, 0.001, 0.001);
      this.dummy.updateMatrix();
      this.terrainInstanced.setMatrixAt(i, this.dummy.matrix);
    }

    this.terrainInstanced.instanceMatrix.needsUpdate = true;
    if (this.terrainInstanced.instanceColor) {
      this.terrainInstanced.instanceColor.needsUpdate = true;
    }
  }

  private buildSkyInstances(count: number): void {
    const cloudColor = new Color(0xcfe8ff);
    const starColor = new Color(0xfff1a8);
    const cyanStarColor = new Color(0x66f5ff);

    for (let i = 0; i < count; i++) {
      const isCloud = i < Math.floor(count * 0.38);
      const angle = (i * 2.399963 + 0.5) % (Math.PI * 2);
      let radius: number;
      let y: number;
      let sx: number;
      let sy: number;
      let sz: number;

      if (isCloud) {
        radius = 8.0 + (i % 6) * 2.2;
        y = 5.5 + (i % 4) * 0.9;
        sx = 1.6 + (i % 3) * 0.7;
        sy = 0.42;
        sz = 1.1 + (i % 2) * 0.5;
        this.skyInstanced.setColorAt(i, cloudColor);
      } else {
        radius = 12.0 + (i % 7) * 2.0;
        const elev = 0.18 + ((i * 7) % 10) * 0.075;
        y = 2.0 + Math.sin(elev * Math.PI * 0.5) * radius;
        const starSize = 0.18 + (i % 4) * 0.08;
        sx = starSize;
        sy = starSize;
        sz = starSize;
        this.skyInstanced.setColorAt(i, i % 3 === 0 ? cyanStarColor : starColor);
      }

      const x = Math.sin(angle) * radius;
      const z = -Math.cos(angle) * radius;

      this.skyBlocks.push({
        x,
        y,
        z,
        sx,
        sy,
        sz,
        delay: (i / count) * 0.5,
        baseY: y,
        bobPhase: i * 0.71,
      });

      this.dummy.position.set(x, y, z);
      this.dummy.scale.set(0.001, 0.001, 0.001);
      this.dummy.updateMatrix();
      this.skyInstanced.setMatrixAt(i, this.dummy.matrix);
    }

    this.skyInstanced.instanceMatrix.needsUpdate = true;
    if (this.skyInstanced.instanceColor) {
      this.skyInstanced.instanceColor.needsUpdate = true;
    }
  }

  private initDebrisPool(count: number): void {
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const debrisColors = [
      new Color(0xfff8cc),
      new Color(0xffcc33),
      new Color(0x38f8ff),
      new Color(0xff66dd),
    ];

    for (let i = 0; i < count; i++) {
      const y = 1 - (i / Math.max(1, count - 1)) * 2;
      const rad = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i + (Math.random() - 0.5) * 0.25;
      const speed = 5.5 + Math.random() * 8.5;

      this.debrisData.push({
        px: this.starCenter.x,
        py: this.starCenter.y,
        pz: this.starCenter.z,
        vx: Math.cos(theta) * rad * speed,
        vy: y * speed + 1.8,
        vz: Math.sin(theta) * rad * speed,
        rx: Math.random() * Math.PI,
        ry: Math.random() * Math.PI,
        rz: Math.random() * Math.PI,
        vrx: (Math.random() - 0.5) * 8.0,
        vry: (Math.random() - 0.5) * 8.0,
        scale: 0.14 + Math.random() * 0.20,
      });

      this.debrisInstanced.setColorAt(i, debrisColors[i % debrisColors.length]);
    }
    if (this.debrisInstanced.instanceColor) {
      this.debrisInstanced.instanceColor.needsUpdate = true;
    }
  }

  private resetDebrisPool(): void {
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const count = this.debrisData.length;
    for (let i = 0; i < count; i++) {
      const d = this.debrisData[i];
      const y = 1 - (i / Math.max(1, count - 1)) * 2;
      const rad = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i + (Math.random() - 0.5) * 0.25;
      const speed = 5.5 + Math.random() * 8.5;

      d.px = this.starCenter.x;
      d.py = this.starCenter.y;
      d.pz = this.starCenter.z;
      d.vx = Math.cos(theta) * rad * speed;
      d.vy = y * speed + 1.8;
      d.vz = Math.sin(theta) * rad * speed;
    }
  }

  // ─── INTERACTION & TRIGGERING ──────────────────────────────────────────

  canTrigger(): boolean {
    return this.stage === 'IDLE' && this.cooldownRemaining <= 0;
  }

  isReplacingOriginalScene(): boolean {
    return this.stage === 'VOXEL_UNIVERSE';
  }

  isVoxelWorldInteractive(): boolean {
    return this.stage === 'VOXEL_UNIVERSE';
  }

  isSequenceActive(): boolean {
    return this.stage !== 'IDLE';
  }

  getWorldJitterOffset(): Vector3 {
    return this.worldJitterOffset;
  }

  hitTest(rayOrigin: Vector3, rayDirection: Vector3, maxDistance = 6.0): boolean {
    if (!this.canTrigger() || !this.collectibleGroup.visible) return false;

    this.collectibleGroup.getWorldPosition(this.scratchVec);
    this.scratchToTarget.subVectors(this.scratchVec, rayOrigin);
    const tca = this.scratchToTarget.dot(rayDirection);
    if (tca < 0 || tca > maxDistance) return false;

    const d2 = this.scratchToTarget.lengthSq() - tca * tca;
    const hitRadius = 0.20;
    return d2 <= hitRadius * hitRadius;
  }

  hitTestPoint(point: Vector3, radius = 0.18): boolean {
    if (!this.canTrigger() || !this.collectibleGroup.visible) return false;
    this.collectibleGroup.getWorldPosition(this.scratchVec);
    return this.scratchVec.distanceTo(point) <= radius;
  }

  hoverTest(rayOrigin: Vector3, rayDirection: Vector3, maxDistance = 6.0): boolean {
    this.isHovered = this.hitTest(rayOrigin, rayDirection, maxDistance);
    return this.isHovered;
  }

  // ─── INTERACTIVE VOXEL BLOCKS & COLLECTIBLES API ───────────────────────

  hitTestVoxelBlock(rayOrigin: Vector3, rayDirection: Vector3, maxDistance = 6.0): InteractiveVoxelBlock | null {
    if (!this.isVoxelWorldInteractive()) return null;

    let closest: InteractiveVoxelBlock | null = null;
    let closestT = Infinity;

    for (const block of this.interactiveBlocks) {
      if (block.isGrabbed) continue;
      block.mesh.getWorldPosition(this.scratchVec);
      this.scratchToTarget.subVectors(this.scratchVec, rayOrigin);
      const tca = this.scratchToTarget.dot(rayDirection);
      if (tca < 0 || tca > maxDistance) continue;
      const d2 = this.scratchToTarget.lengthSq() - tca * tca;
      const hitR = block.halfSize * 1.45;
      if (d2 <= hitR * hitR && tca < closestT) {
        closestT = tca;
        closest = block;
      }
    }
    return closest;
  }

  hitTestVoxelBlockPoint(point: Vector3, radius = 0.18): InteractiveVoxelBlock | null {
    if (!this.isVoxelWorldInteractive()) return null;

    let closest: InteractiveVoxelBlock | null = null;
    let closestDist = Infinity;

    for (const block of this.interactiveBlocks) {
      if (block.isGrabbed) continue;
      block.mesh.getWorldPosition(this.scratchVec);
      const d = this.scratchVec.distanceTo(point);
      if (d <= radius && d < closestDist) {
        closestDist = d;
        closest = block;
      }
    }
    return closest;
  }

  hoverTestVoxelWorld(rayOrigin: Vector3, rayDirection: Vector3, maxDistance = 6.0): boolean {
    if (!this.isVoxelWorldInteractive()) return false;

    const hitBlock = this.hitTestVoxelBlock(rayOrigin, rayDirection, maxDistance);
    if (hitBlock) {
      hitBlock.hovered = true;
      return true;
    }

    for (const cube of this.floatingCubes) {
      if (cube.collected) continue;
      cube.mesh.getWorldPosition(this.scratchVec);
      this.scratchToTarget.subVectors(this.scratchVec, rayOrigin);
      const tca = this.scratchToTarget.dot(rayDirection);
      if (tca < 0 || tca > maxDistance) continue;
      const d2 = this.scratchToTarget.lengthSq() - tca * tca;
      if (d2 <= 0.12 * 0.12) {
        cube.hovered = true;
        return true;
      }
    }
    return false;
  }

  isHoldingVoxelBlock(handIdentifier: string): boolean {
    return this.activeGrabbedBlocks.has(handIdentifier);
  }

  handleVoxelGrabStart(handIdentifier: string, block: InteractiveVoxelBlock, pointerWorldPos: Vector3): boolean {
    if (!this.isVoxelWorldInteractive()) return false;
    if (this.activeGrabbedBlocks.has(handIdentifier) || block.isGrabbed) return false;

    block.isGrabbed = true;
    block.heldBy = handIdentifier;
    block.vel.set(0, 0, 0);
    block.material.emissiveIntensity = 0.65;
    block.mesh.scale.setScalar(1.05);

    block.mesh.getWorldPosition(this.scratchVec);
    const offset = new Vector3().subVectors(this.scratchVec, pointerWorldPos);
    this.activeGrabbedBlocks.set(handIdentifier, block);
    this.grabOffsets.set(handIdentifier, offset);
    this.grabPrevPos.set(handIdentifier, this.scratchVec.clone());
    this.grabVelocities.set(handIdentifier, new Vector3(0, 0, 0));
    return true;
  }

  handleVoxelGrabUpdate(handIdentifier: string, pointerWorldPos: Vector3, deltaSec: number): void {
    const block = this.activeGrabbedBlocks.get(handIdentifier);
    const offset = this.grabOffsets.get(handIdentifier);
    const prevPos = this.grabPrevPos.get(handIdentifier);
    const vel = this.grabVelocities.get(handIdentifier);
    if (!block || !offset || !prevPos || !vel) return;

    this.scratchVec.copy(pointerWorldPos).add(offset);
    // Keep above floor
    const minY = this.getFloorYAt(this.scratchVec.x, this.scratchVec.z) + block.halfSize;
    if (this.scratchVec.y < minY) {
      this.scratchVec.y = minY;
    }

    const dt = Math.max(0.005, Math.min(0.05, deltaSec));
    this.scratchVec2.subVectors(this.scratchVec, prevPos).divideScalar(dt);
    // Smooth throw velocity to avoid noisy spikes
    vel.lerp(this.scratchVec2, 0.35);
    prevPos.copy(this.scratchVec);

    block.pos.copy(this.scratchVec);
    block.mesh.position.copy(this.scratchVec);
  }

  handleVoxelGrabEnd(handIdentifier: string): void {
    const block = this.activeGrabbedBlocks.get(handIdentifier);
    const vel = this.grabVelocities.get(handIdentifier);
    if (!block) return;

    block.isGrabbed = false;
    block.heldBy = null;
    block.material.emissiveIntensity = block.baseEmissiveIntensity;
    block.mesh.scale.setScalar(1.0);

    if (vel) {
      const speed = vel.length();
      if (speed > 0.35) {
        // Clamp max throw speed for comfortable VR visibility
        if (speed > 8.5) vel.setLength(8.5);
        block.vel.copy(vel);
      } else {
        block.vel.set(0, 0, 0);
      }
    }

    this.activeGrabbedBlocks.delete(handIdentifier);
    this.grabOffsets.delete(handIdentifier);
    this.grabPrevPos.delete(handIdentifier);
    this.grabVelocities.delete(handIdentifier);
  }

  tryCollectFloatingCube(rayOrigin: Vector3, rayDirection: Vector3, maxDistance = 6.0): boolean {
    if (!this.isVoxelWorldInteractive()) return false;

    for (const cube of this.floatingCubes) {
      if (cube.collected) continue;
      cube.mesh.getWorldPosition(this.scratchVec);
      this.scratchToTarget.subVectors(this.scratchVec, rayOrigin);
      const tca = this.scratchToTarget.dot(rayDirection);
      if (tca < 0 || tca > maxDistance) continue;
      const d2 = this.scratchToTarget.lengthSq() - tca * tca;
      if (d2 <= 0.13 * 0.13) {
        this.collectCube(cube);
        return true;
      }
    }
    return false;
  }

  tryCollectFloatingCubePoint(point: Vector3, radius = 0.18): boolean {
    if (!this.isVoxelWorldInteractive()) return false;

    for (const cube of this.floatingCubes) {
      if (cube.collected) continue;
      cube.mesh.getWorldPosition(this.scratchVec);
      if (this.scratchVec.distanceTo(point) <= radius) {
        this.collectCube(cube);
        return true;
      }
    }
    return false;
  }

  private collectCube(cube: FloatingCollectibleCube): void {
    cube.collected = true;
    cube.collectAnim = 0.001;
    this.playOriginalCollectSound();
  }

  private playOriginalCollectSound(): void {
    const ctx = audioEngine.context;
    if (!ctx || ctx.state !== 'running') return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.11); // D6 chime

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    } catch {
      // Ignore audio synthesis errors silently
    }
  }

  trigger(source: 'collectible' | 'dev' = 'collectible'): boolean {
    if (!this.canTrigger()) {
      console.log(`[VoxelEasterEgg] Trigger ignored (stage=${this.stage}, cooldown=${this.cooldownRemaining.toFixed(1)}s)`);
      return false;
    }

    this.stage = 'GLITCH';
    this.elapsed = 0;
    this.hasExploded = false;
    this.isHovered = false;
    this.collectibleGroup.visible = false;
    this.glitchGroup.visible = true;
    this.glitchFlashMat.opacity = 0.72;
    this.voxelWorldGroup.visible = false;
    this.voxelWorldGroup.scale.set(1, 1, 1);
    this.starGroup.visible = false;
    this.debrisInstanced.visible = false;
    this.shockwaveRing.visible = false;
    this.worldJitterOffset.set(0, 0, 0);
    this.resetInteractiveWorld();

    console.log(`[VoxelEasterEgg] Triggered (${source}) -> Stage: GLITCH`);
    return true;
  }

  // ─── PER-FRAME UPDATE ──────────────────────────────────────────────────

  update(deltaSec: number, metrics: AudioMetrics, _camera?: Camera): void {
    const dt = Math.min(0.05, Math.max(0.001, deltaSec));
    this.idleTime += dt;

    if (this.cooldownRemaining > 0) {
      this.cooldownRemaining = Math.max(0, this.cooldownRemaining - dt);
    }

    // 1. Idle collectible animation & cooldown fade-in (no text labels)
    if (this.stage === 'IDLE') {
      this.worldJitterOffset.set(0, 0, 0);
      this.collectibleGroup.visible = true;

      const isSelectable = this.canTrigger();
      const readyFactor = this.cooldownRemaining > 0
        ? Math.max(0.15, 1.0 - this.cooldownRemaining / STAGE_TIMINGS.cooldownDuration) * 0.45
        : 1.0;

      const targeted = isSelectable && this.isHovered;
      this.hoverBlend += ((targeted ? 1.0 : 0.0) - this.hoverBlend) * Math.min(1, dt * 10);

      const pulse = 1.0 + Math.sin(this.idleTime * 2.0) * 0.04 + metrics.high * 0.08 + this.hoverBlend * 0.16;

      this.collectibleGroup.position.set(
        this.collectiblePos.x,
        this.collectiblePos.y + Math.sin(this.idleTime * 1.5) * 0.032,
        this.collectiblePos.z,
      );
      this.collectibleGroup.scale.setScalar(pulse * (0.85 + readyFactor * 0.15));

      const rotBoost = 1.0 + this.hoverBlend * 1.6;
      this.collectibleCrystal.rotation.y += dt * 0.75 * rotBoost;
      this.collectibleCrystal.rotation.z = Math.sin(this.idleTime * 1.1) * 0.12;
      this.collectibleCore.rotation.y -= dt * 0.9 * rotBoost;
      this.collectibleCore.rotation.x += dt * 0.55 * rotBoost;

      // Subtle energy ring beneath crystal
      this.collectibleRing.rotation.z += dt * (1.0 + this.hoverBlend * 2.0);
      const ringScale = 1.0 + Math.sin(this.idleTime * 2.4) * 0.08 + this.hoverBlend * 0.18;
      this.collectibleRing.scale.setScalar(ringScale);
      this.collectibleRingMat.color.setHex(Math.sin(this.idleTime * 1.6) > 0 ? 0x4ec8d8 : 0xa864b8);
      this.collectibleRingMat.opacity = (0.24 + this.hoverBlend * 0.28) * readyFactor;

      // Orbiting sparkling particles around the crystal
      const sparkCount = this.collectibleSparkAngles.length;
      for (let i = 0; i < sparkCount; i++) {
        this.collectibleSparkAngles[i] += dt * this.collectibleSparkSpeeds[i] * rotBoost;
        const a = this.collectibleSparkAngles[i];
        const r = this.collectibleSparkRadii[i] * (1.0 + this.hoverBlend * 0.15);
        const i3 = i * 3;
        this.collectibleSparkPos[i3] = Math.cos(a) * r;
        this.collectibleSparkPos[i3 + 1] = Math.sin(a * 1.6 + i) * 0.085;
        this.collectibleSparkPos[i3 + 2] = Math.sin(a) * r;
      }
      this.collectibleSparkGeo.attributes.position.needsUpdate = true;
      this.collectibleSparkMat.opacity = (0.55 + this.hoverBlend * 0.3) * readyFactor;

      // Soft glow & hover feedback
      this.collectibleCrystalMat.emissiveIntensity = (0.38 + metrics.energy * 0.25 + this.hoverBlend * 0.65) * readyFactor;
      this.collectibleCrystalMat.opacity = 0.88 * readyFactor;
      this.collectibleCoreMat.emissiveIntensity = (0.32 + metrics.high * 0.22 + this.hoverBlend * 0.55) * readyFactor;
      this.collectibleCoreMat.opacity = 0.65 * readyFactor;
      this.collectibleAuraMat.opacity = (0.07 + this.hoverBlend * 0.12) * readyFactor;
      this.collectibleAuraMat.color.setHex(this.hoverBlend > 0.35 ? 0xb462b8 : 0x35b8cc);

      this.isHovered = false;
      return;
    }

    this.elapsed += dt;

    // 2. Stage: GLITCH (0.0s - 1.0s)
    if (this.stage === 'GLITCH') {
      const p = MathUtils.clamp(this.elapsed / STAGE_TIMINGS.glitchEnd, 0, 1);
      const jitterMag = 0.045 * (0.4 + p * 0.9);
      this.worldJitterOffset.set(
        (Math.random() - 0.5) * jitterMag,
        (Math.random() - 0.5) * jitterMag * 0.6,
        (Math.random() - 0.5) * jitterMag,
      );

      const flickerOn = Math.sin(this.elapsed * 52.0) > -0.25;
      this.onSetOriginalVisibility?.(flickerOn);

      this.glitchCage.rotation.y += dt * 7.5;
      this.glitchCage.rotation.x += dt * 4.2;
      this.glitchCage.scale.setScalar(0.95 + Math.sin(this.elapsed * 38.0) * 0.12);
      this.glitchCageMat.color.setHex(Math.floor(this.elapsed * 22) % 2 === 0 ? 0x00ffff : 0xff44ee);
      this.glitchCageMat.opacity = 0.35 + Math.random() * 0.4;
      this.glitchFlashMat.opacity = p > 0.78 ? (p - 0.78) * 2.5 : Math.random() * 0.12;

      if (this.elapsed >= STAGE_TIMINGS.glitchEnd) {
        this.stage = 'VOXEL_UNIVERSE';
        this.worldJitterOffset.set(0, 0, 0);
        this.onHideOriginalScene?.();
        this.voxelWorldGroup.visible = true;
        this.glitchCageMat.opacity = 0.18;
        this.glitchFlashMat.opacity = 0.3;
        console.log('[VoxelEasterEgg] Stage: VOXEL_UNIVERSE (15s)');
      }
      return;
    }

    // 3. Stage: VOXEL_UNIVERSE (1.0s - 16.0s, 15 seconds visible)
    if (this.stage === 'VOXEL_UNIVERSE') {
      const voxelTime = this.elapsed - STAGE_TIMINGS.glitchEnd;

      this.glitchFlashMat.opacity = Math.max(0, this.glitchFlashMat.opacity - dt * 2.2);
      this.glitchCageMat.opacity = Math.max(0, this.glitchCageMat.opacity - dt * 1.4);
      if (this.glitchFlashMat.opacity <= 0.005 && this.glitchCageMat.opacity <= 0.005) {
        this.glitchGroup.visible = false;
      }

      this.updateTerrainInstances(voxelTime, metrics);
      this.updateSkyInstances(voxelTime, metrics);
      this.updateInteractiveBlocks(dt);
      this.updateFloatingCollectibles(dt, voxelTime);

      // Giant Star Formation (9.5s - 13.5s, 4 seconds)
      if (this.elapsed >= STAGE_TIMINGS.starFormStart && !this.hasExploded) {
        if (!this.starGroup.visible) {
          this.starGroup.visible = true;
          console.log('[VoxelEasterEgg] Stage: GIANT_STAR_FORMING (4s)');
        }
        const formDuration = STAGE_TIMINGS.starExplode - STAGE_TIMINGS.starFormStart;
        const formProgress = MathUtils.clamp((this.elapsed - STAGE_TIMINGS.starFormStart) / formDuration, 0, 1);
        const eased = 1 - Math.pow(1 - formProgress, 3);

        const audioBoost = 1.0 + metrics.low * 0.22 + metrics.beat * 0.25 + metrics.energy * 0.15;
        const starScale = Math.max(0.01, eased * 1.65 * audioBoost);

        this.starGroup.scale.setScalar(starScale);
        this.starGroup.position.set(
          this.starCenter.x,
          this.starCenter.y + Math.sin(this.elapsed * 3.0) * 0.08,
          this.starCenter.z,
        );

        const spinSpeed = 1.1 + formProgress * 5.6;
        this.starCore.rotation.y += dt * spinSpeed;
        this.starOuterA.rotation.y -= dt * spinSpeed * 0.85;
        this.starOuterA.rotation.x += dt * spinSpeed * 0.45;
        this.starOuterB.rotation.z += dt * spinSpeed * 0.9;
        this.starHalo.rotation.x = Math.PI * 0.35 + Math.sin(this.elapsed * 2.5) * 0.3;
        this.starHalo.rotation.y += dt * spinSpeed * 0.6;
        this.starHalo.scale.setScalar(1.0 + metrics.beat * 0.35 + formProgress * 0.35);

        this.starOuterAMat.emissiveIntensity = 1.0 + formProgress * 1.6 + metrics.beat * 0.7;
        this.starOuterBMat.emissiveIntensity = 0.85 + formProgress * 1.4 + metrics.high * 0.6;
        this.starHaloMat.opacity = 0.5 + formProgress * 0.4;
      }

      // Star Explosion (13.5s - 16.0s, 2.5 seconds)
      if (this.elapsed >= STAGE_TIMINGS.starExplode && !this.hasExploded) {
        this.triggerStarExplosion();
      }

      if (this.hasExploded) {
        const explodeAge = this.elapsed - STAGE_TIMINGS.starExplode;
        this.updateExplosionDebris(dt, explodeAge);
      }

      if (this.elapsed >= STAGE_TIMINGS.restoreStart) {
        // Release any still-held voxel blocks before restoring
        for (const [hand] of this.activeGrabbedBlocks) {
          this.handleVoxelGrabEnd(hand);
        }
        this.stage = 'RESTORING';
        this.glitchGroup.visible = true;
        this.glitchFlashMat.opacity = 0.25;
        this.glitchCageMat.opacity = 0.28;
        console.log('[VoxelEasterEgg] Stage: RESTORING (2s)');
      }
      return;
    }

    // 4. Stage: RESTORING (16.0s - 18.0s, 2 seconds)
    if (this.stage === 'RESTORING') {
      const restoreDur = STAGE_TIMINGS.sequenceEnd - STAGE_TIMINGS.restoreStart;
      const p = MathUtils.clamp((this.elapsed - STAGE_TIMINGS.restoreStart) / restoreDur, 0, 1);

      const voxelScale = Math.max(0.001, 1.0 - p * p);
      this.voxelWorldGroup.scale.setScalar(voxelScale);

      const explodeAge = this.elapsed - STAGE_TIMINGS.starExplode;
      this.updateExplosionDebris(dt, explodeAge);

      this.glitchFlashMat.opacity = (1.0 - p) * 0.25;
      this.glitchCageMat.opacity = (1.0 - p) * 0.28;
      this.glitchCage.rotation.y += dt * 3.0;

      if (p >= 0.45) {
        this.onRestoreOriginalScene?.();
      }

      if (this.elapsed >= STAGE_TIMINGS.sequenceEnd) {
        this.finishSequence();
      }
    }
  }

  private getFloorYAt(x: number, z: number): number {
    if (
      x >= WORKBENCH_BOUNDS.minX &&
      x <= WORKBENCH_BOUNDS.maxX &&
      z >= WORKBENCH_BOUNDS.minZ &&
      z <= WORKBENCH_BOUNDS.maxZ
    ) {
      return WORKBENCH_BOUNDS.topY;
    }
    return 0.0;
  }

  private updateInteractiveBlocks(dt: number): void {
    const count = this.interactiveBlocks.length;

    for (let i = 0; i < count; i++) {
      const b = this.interactiveBlocks[i];

      // Subtle hover feedback
      if (!b.isGrabbed) {
        const targetEmissive = b.hovered ? 0.55 : b.baseEmissiveIntensity;
        b.material.emissiveIntensity += (targetEmissive - b.material.emissiveIntensity) * Math.min(1, dt * 12);
        b.hovered = false;
      }

      if (b.isGrabbed) continue;

      // Apply lightweight gravity & velocity integration
      b.vel.y -= 9.8 * dt;
      b.pos.x += b.vel.x * dt;
      b.pos.y += b.vel.y * dt;
      b.pos.z += b.vel.z * dt;

      // Floor / workbench collision
      const floorY = this.getFloorYAt(b.pos.x, b.pos.z) + b.halfSize;
      if (b.pos.y <= floorY) {
        b.pos.y = floorY;
        if (b.vel.y < -0.6) {
          b.vel.y = -b.vel.y * 0.35;
        } else {
          b.vel.y = 0;
        }
        b.vel.x *= 0.82;
        b.vel.z *= 0.82;
        if (Math.abs(b.vel.x) < 0.02) b.vel.x = 0;
        if (Math.abs(b.vel.z) < 0.02) b.vel.z = 0;
      }

      // Lightweight AABB block-to-block collision & stacking
      for (let j = 0; j < count; j++) {
        if (i === j) continue;
        const other = this.interactiveBlocks[j];
        if (other.isGrabbed) continue;

        const minSep = b.halfSize + other.halfSize;
        const dx = b.pos.x - other.pos.x;
        const dy = b.pos.y - other.pos.y;
        const dz = b.pos.z - other.pos.z;

        if (Math.abs(dx) < minSep && Math.abs(dy) < minSep && Math.abs(dz) < minSep) {
          const ox = minSep - Math.abs(dx);
          const oy = minSep - Math.abs(dy);
          const oz = minSep - Math.abs(dz);

          if (oy <= ox && oy <= oz) {
            // Vertical stacking resolution
            if (dy >= 0) {
              b.pos.y = other.pos.y + minSep;
              if (b.vel.y < 0) {
                b.vel.y = b.vel.y < -0.8 ? -b.vel.y * 0.25 : 0;
              }
              b.vel.x *= 0.84;
              b.vel.z *= 0.84;
            } else {
              b.pos.y = other.pos.y - minSep;
              if (b.vel.y > 0) b.vel.y = 0;
            }
          } else if (ox <= oz) {
            const sign = dx >= 0 ? 1 : -1;
            b.pos.x += sign * ox * 0.5;
            other.pos.x -= sign * ox * 0.5;
            b.vel.x *= -0.35;
          } else {
            const sign = dz >= 0 ? 1 : -1;
            b.pos.z += sign * oz * 0.5;
            other.pos.z -= sign * oz * 0.5;
            b.vel.z *= -0.35;
          }
        }
      }

      b.mesh.position.copy(b.pos);
    }
  }

  private updateFloatingCollectibles(dt: number, voxelTime: number): void {
    for (const cube of this.floatingCubes) {
      if (cube.collected) {
        if (cube.collectAnim > 0 && cube.collectAnim < 1) {
          cube.collectAnim = Math.min(1, cube.collectAnim + dt * 3.5);
          const s = cube.collectAnim < 0.3
            ? 1.0 + (cube.collectAnim / 0.3) * 0.45
            : Math.max(0.001, 1.45 * (1.0 - (cube.collectAnim - 0.3) / 0.7));
          cube.mesh.scale.setScalar(s);
          cube.mesh.rotation.y += dt * 10.0;
          cube.material.opacity = Math.max(0, 1.0 - cube.collectAnim);
          if (cube.collectAnim >= 1) {
            cube.mesh.visible = false;
          }
        }
        continue;
      }

      cube.mesh.position.set(
        cube.basePos.x,
        cube.basePos.y + Math.sin(voxelTime * 2.0 + cube.phase) * 0.055,
        cube.basePos.z,
      );
      cube.mesh.rotation.y += dt * 1.2;
      cube.mesh.rotation.x += dt * 0.7;

      const targetEmissive = cube.hovered ? 0.9 : 0.5;
      cube.material.emissiveIntensity += (targetEmissive - cube.material.emissiveIntensity) * Math.min(1, dt * 12);
      const targetScale = cube.hovered ? 1.18 : 1.0;
      cube.mesh.scale.setScalar(cube.mesh.scale.x + (targetScale - cube.mesh.scale.x) * Math.min(1, dt * 12));
      cube.hovered = false;
    }
  }

  private updateTerrainInstances(voxelTime: number, metrics: AudioMetrics): void {
    const count = this.terrainBlocks.length;
    const bounce = metrics.low * 0.14;
    for (let i = 0; i < count; i++) {
      const b = this.terrainBlocks[i];
      const localP = MathUtils.clamp((voxelTime - b.delay) / 0.55, 0, 1);
      const pop = 1 - Math.pow(1 - localP, 3);
      if (pop <= 0.001) continue;

      const bob = Math.sin(voxelTime * 1.4 + b.bobPhase) * 0.08 + (i % 5 === 0 ? bounce : 0);
      this.dummy.position.set(b.x, b.baseY + bob, b.z);
      this.dummy.scale.set(b.sx * pop, b.sy * pop, b.sz * pop);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.terrainInstanced.setMatrixAt(i, this.dummy.matrix);
    }
    this.terrainInstanced.instanceMatrix.needsUpdate = true;
  }

  private updateSkyInstances(voxelTime: number, metrics: AudioMetrics): void {
    const count = this.skyBlocks.length;
    const twinkle = 1.0 + metrics.high * 0.35;
    for (let i = 0; i < count; i++) {
      const b = this.skyBlocks[i];
      const localP = MathUtils.clamp((voxelTime - b.delay) / 0.5, 0, 1);
      const pop = 1 - Math.pow(1 - localP, 3);
      if (pop <= 0.001) continue;

      const driftX = Math.sin(voxelTime * 0.35 + b.bobPhase) * 0.35;
      const pulse = i >= Math.floor(count * 0.38) ? twinkle : 1.0;
      this.dummy.position.set(b.x + driftX, b.baseY, b.z);
      this.dummy.scale.set(b.sx * pop * pulse, b.sy * pop * pulse, b.sz * pop * pulse);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.skyInstanced.setMatrixAt(i, this.dummy.matrix);
    }
    this.skyInstanced.instanceMatrix.needsUpdate = true;
  }

  private triggerStarExplosion(): void {
    this.hasExploded = true;
    this.starGroup.visible = false;
    this.debrisInstanced.visible = true;
    this.shockwaveRing.visible = true;
    this.shockwaveRing.scale.setScalar(0.5);
    this.shockwaveMat.opacity = 0.95;

    this.glitchGroup.visible = true;
    this.glitchFlashMat.opacity = 0.55;

    this.resetDebrisPool();

    this.scratchVec2.copy(this.starCenter);
    this.fireworks.triggerCustomBurst(this.scratchVec2, this.isQuest ? 2 : 3);

    console.log('[VoxelEasterEgg] Stage: STAR_EXPLOSION (2.5s)');
  }

  private updateExplosionDebris(dt: number, explodeAge: number): void {
    const count = this.debrisData.length;
    const fade = Math.max(0.001, 1.0 - MathUtils.clamp(explodeAge / 2.5, 0, 1));

    for (let i = 0; i < count; i++) {
      const d = this.debrisData[i];
      d.vy -= 2.4 * dt;
      d.vx *= Math.exp(-0.45 * dt);
      d.vz *= Math.exp(-0.45 * dt);

      d.px += d.vx * dt;
      d.py += d.vy * dt;
      d.pz += d.vz * dt;
      d.rx += d.vrx * dt;
      d.ry += d.vry * dt;

      this.dummy.position.set(d.px, d.py, d.pz);
      this.dummy.rotation.set(d.rx, d.ry, d.rz);
      this.dummy.scale.setScalar(d.scale * fade);
      this.dummy.updateMatrix();
      this.debrisInstanced.setMatrixAt(i, this.dummy.matrix);
    }
    this.debrisInstanced.instanceMatrix.needsUpdate = true;

    if (this.shockwaveRing.visible) {
      const waveScale = 0.5 + explodeAge * 8.5;
      this.shockwaveRing.scale.setScalar(waveScale);
      this.shockwaveMat.opacity = Math.max(0, 0.95 - explodeAge * 0.75);
      if (this.shockwaveMat.opacity <= 0.01) {
        this.shockwaveRing.visible = false;
      }
    }
  }

  private finishSequence(): void {
    this.stage = 'IDLE';
    this.elapsed = 0;
    this.hasExploded = false;
    this.cooldownRemaining = STAGE_TIMINGS.cooldownDuration;

    this.resetInteractiveWorld();
    this.voxelWorldGroup.visible = false;
    this.voxelWorldGroup.scale.set(1, 1, 1);
    this.glitchGroup.visible = false;
    this.starGroup.visible = false;
    this.debrisInstanced.visible = false;
    this.shockwaveRing.visible = false;
    this.worldJitterOffset.set(0, 0, 0);

    this.onRestoreOriginalScene?.();
    this.collectibleGroup.visible = true;

    console.log('[VoxelEasterEgg] Restored original universe cleanly');
  }

  reset(): void {
    if (this.stage !== 'IDLE') {
      this.onRestoreOriginalScene?.();
    }
    this.stage = 'IDLE';
    this.elapsed = 0;
    this.cooldownRemaining = 0;
    this.hasExploded = false;
    this.isHovered = false;
    this.hoverBlend = 0;

    this.resetInteractiveWorld();
    this.voxelWorldGroup.visible = false;
    this.voxelWorldGroup.scale.set(1, 1, 1);
    this.glitchGroup.visible = false;
    this.starGroup.visible = false;
    this.debrisInstanced.visible = false;
    this.shockwaveRing.visible = false;
    this.collectibleGroup.visible = true;
    this.worldJitterOffset.set(0, 0, 0);
  }

  dispose(): void {
    this.reset();
    this.collectibleCrystal.geometry.dispose();
    this.collectibleCrystalMat.dispose();
    this.collectibleCore.geometry.dispose();
    this.collectibleCoreMat.dispose();
    this.collectibleAura.geometry.dispose();
    this.collectibleAuraMat.dispose();
    this.collectibleRing.geometry.dispose();
    this.collectibleRingMat.dispose();
    this.collectibleSparkGeo.dispose();
    this.collectibleSparkMat.dispose();
    this.collectibleHitMesh.geometry.dispose();
    (this.collectibleHitMesh.material as MeshBasicMaterial).dispose();

    this.workbenchMesh.geometry.dispose();
    this.workbenchMat.dispose();
    for (const b of this.interactiveBlocks) {
      b.mesh.geometry.dispose();
      b.material.dispose();
    }
    for (const c of this.floatingCubes) {
      c.mesh.geometry.dispose();
      c.material.dispose();
    }

    this.glitchCage.geometry.dispose();
    this.glitchCageMat.dispose();
    this.glitchFlashSphere.geometry.dispose();
    this.glitchFlashMat.dispose();

    this.voxelSkyDome.geometry.dispose();
    this.voxelSkyMat.dispose();
    this.terrainInstanced.geometry.dispose();
    (this.terrainInstanced.material as MeshStandardMaterial).dispose();
    this.skyInstanced.geometry.dispose();
    (this.skyInstanced.material as MeshBasicMaterial).dispose();

    this.starCore.geometry.dispose();
    this.starCoreMat.dispose();
    this.starOuterA.geometry.dispose();
    this.starOuterAMat.dispose();
    this.starOuterB.geometry.dispose();
    this.starOuterBMat.dispose();
    this.starHalo.geometry.dispose();
    this.starHaloMat.dispose();

    this.debrisInstanced.geometry.dispose();
    (this.debrisInstanced.material as MeshBasicMaterial).dispose();
    this.shockwaveRing.geometry.dispose();
    this.shockwaveMat.dispose();

    this.group.clear();
  }
}
