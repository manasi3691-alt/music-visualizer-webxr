/**
 * ExperienceWorld: Central Three.js scene root for the visual systems.
 * Manages one continuous world, coordinating atmosphere, forms,
 * structures, waves, particles, lighting, dense architecture, and bubbles.
 */

import { Group, Vector3 } from '@iwsdk/core';
import { Atmosphere } from './Atmosphere.js';
import { OrganicForms } from './OrganicForms.js';
import { Structures } from './Structures.js';
import { Waves } from './Waves.js';
import { Particles } from './Particles.js';
import { LightingSystem } from './LightingSystem.js';
import { CitySystem } from '../city/CitySystem.js';
import { ImmersiveArchitecture } from './ImmersiveArchitecture.js';
import { GoldenSanctuary } from './GoldenSanctuary.js';
import { SoundBubbles } from './SoundBubbles.js';
import { AudioMetrics } from '../audio/AudioAnalyzer';
// Removed duplicate import
import { audioEngine } from '../audio/AudioEngine.js';
import type { ConductorFrameData } from '../conductor/MusicalConductor';
import { FinalCinematic } from './FinalCinematic.js';
import { musicExcerpt } from '../audio/MusicExcerpt.js';

import { ShootingStarUniverse } from '../cinematic/ShootingStarUniverse.js';
import { SolarSystem } from '../cinematic/SolarSystem.js';
import { GlowingFlower } from './GlowingFlower.js';
import { OceanOfLight } from './OceanOfLight.js';
import { CosmicFireworks } from './CosmicFireworks.js';
import { LightTrails } from './LightTrails.js';
import { VoxelEasterEgg } from './VoxelEasterEgg.js';
import { InfiniteBloomLotusField } from './InfiniteBloomLotusField.js';
import { Camera, World } from '@iwsdk/core';
// Removed duplicate import

export class ExperienceWorld {
  readonly rootGroup: Group = new Group();

  // Core subsystems
  readonly atmosphere: Atmosphere;
  readonly organicForms: OrganicForms;
  readonly structures: Structures;
  readonly waves: Waves;
  readonly particles: Particles;
  readonly lighting: LightingSystem;
  readonly citySystem: CitySystem;
  readonly glowingFlower: GlowingFlower;
  readonly oceanOfLight: OceanOfLight;
  readonly cosmicFireworks: CosmicFireworks;
  readonly lightTrails: LightTrails;
  readonly shootingStarUniverse: ShootingStarUniverse;
  readonly solarSystem: SolarSystem;
  readonly immersiveArchitecture: ImmersiveArchitecture;
  readonly goldenSanctuary: GoldenSanctuary;
  readonly soundBubbles: SoundBubbles;
  readonly voxelEasterEgg: VoxelEasterEgg;
  readonly infiniteBloomField: InfiniteBloomLotusField;

  // Final cinematic controller (official ending)
  public finalCinematic: FinalCinematic;
  private hasTriggeredEnding: boolean = false;

  private waveOrigin = new Vector3(0, 1.1, -1.0);
  private scratchHandPos = new Vector3();
  private originalSceneGroups: Group[] = [];
  private savedVisibilityMap: Map<Group, boolean> = new Map();

  constructor(isQuest = false) {
    this.atmosphere = new Atmosphere();
    this.organicForms = new OrganicForms();
    this.structures = new Structures();
    this.waves = new Waves();
    this.particles = new Particles(isQuest);
    this.lighting = new LightingSystem();
    this.citySystem = new CitySystem(isQuest);
    this.glowingFlower = new GlowingFlower(isQuest);
    this.oceanOfLight = new OceanOfLight(isQuest);
    this.cosmicFireworks = new CosmicFireworks(isQuest);
    this.lightTrails = new LightTrails(isQuest);
    this.shootingStarUniverse = new ShootingStarUniverse(isQuest);
    this.shootingStarUniverse.setCityRef(this.citySystem.group);
    this.solarSystem = new SolarSystem(isQuest);
    this.immersiveArchitecture = new ImmersiveArchitecture(isQuest);
    this.goldenSanctuary = new GoldenSanctuary(isQuest);
    this.soundBubbles = new SoundBubbles(isQuest);
    this.voxelEasterEgg = new VoxelEasterEgg(isQuest, this.cosmicFireworks);
    this.infiniteBloomField = new InfiniteBloomLotusField(isQuest);

    // Final cinematic controller
    this.finalCinematic = new FinalCinematic(this.oceanOfLight);

    // Development helper: expose manual start in console (non‑production only)
    if (typeof (globalThis as any).process !== 'undefined' && (globalThis as any).process.env.NODE_ENV !== 'production') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).startFinalCinematic = () => {
        console.log('[Dev] Manual invocation of FinalCinematic.start()');
        this.finalCinematic.start();
      };
    }

    // Assemble single persistent scene graph
    this.rootGroup.add(this.atmosphere.group);
    this.rootGroup.add(this.lighting.group);
    this.rootGroup.add(this.oceanOfLight.group);
    this.rootGroup.add(this.cosmicFireworks.group);
    this.rootGroup.add(this.lightTrails.group);
    this.rootGroup.add(this.citySystem.group);
    this.rootGroup.add(this.structures.group);
    this.rootGroup.add(this.organicForms.group);
    this.rootGroup.add(this.glowingFlower.group);
    this.rootGroup.add(this.particles.group);
    this.rootGroup.add(this.waves.group);
    this.rootGroup.add(this.shootingStarUniverse.group);
    this.rootGroup.add(this.solarSystem.group);
    this.rootGroup.add(this.immersiveArchitecture.group);
    this.rootGroup.add(this.goldenSanctuary.group);
    this.rootGroup.add(this.soundBubbles.group);
    this.rootGroup.add(this.finalCinematic.group);
    this.rootGroup.add(this.infiniteBloomField.group);
    this.rootGroup.add(this.voxelEasterEgg.group);

    this.originalSceneGroups = [
      this.atmosphere.group,
      this.lighting.group,
      this.oceanOfLight.group,
      this.lightTrails.group,
      this.citySystem.group,
      this.structures.group,
      this.organicForms.group,
      this.glowingFlower.group,
      this.particles.group,
      this.waves.group,
      this.shootingStarUniverse.group,
      this.solarSystem.group,
      this.immersiveArchitecture.group,
      this.goldenSanctuary.group,
      this.soundBubbles.group,
      this.finalCinematic.group,
      this.infiniteBloomField.group,
    ];

    this.voxelEasterEgg.setSceneHooks({
      onHideOriginalScene: () => {
        for (const g of this.originalSceneGroups) {
          g.visible = false;
        }
      },
      onRestoreOriginalScene: () => {
        for (const g of this.originalSceneGroups) {
          const prev = this.savedVisibilityMap.get(g);
          if (prev !== undefined) {
            g.visible = prev;
          }
        }
      },
      onSetOriginalVisibility: (visible: boolean) => {
        for (const g of this.originalSceneGroups) {
          const prev = this.savedVisibilityMap.get(g) ?? false;
          g.visible = prev && visible;
        }
      },
    });
  }

  /** Trigger the secret Voxel Universe + Giant Star Explosion Easter Egg */
  triggerVoxelEasterEgg(source: 'collectible' | 'dev' = 'collectible'): boolean {
    if (!this.voxelEasterEgg.canTrigger()) return false;
    this.savedVisibilityMap.clear();
    for (const g of this.originalSceneGroups) {
      this.savedVisibilityMap.set(g, g.visible);
    }
    return this.voxelEasterEgg.trigger(source);
  }

  /** Called when user touches/pokes an element */
  handleTouch(targetPos?: Vector3): void {
    this.organicForms.triggerTouchRipple();
    const pos = targetPos || this.waveOrigin;
    this.waves.emitWave(pos, 3.8, 3.0);

    // If touching specifically near any crystal lotus flower, trigger petal reaction
    if (this.glowingFlower.group.visible && targetPos) {
      this.glowingFlower.triggerTouchNear(targetPos, 0.25);
    }

    // If touching near any infinite bloom lotus flower in Phase 3
    if (this.infiniteBloomField.group.visible && targetPos) {
      this.infiniteBloomField.hitTest(targetPos, new Vector3(0, -1, 0));
    }

    if (pos.y <= 0.45 && this.oceanOfLight.group.visible) {
      this.waves.emitWave(new Vector3(pos.x, 0.08, pos.z), 4.8, 2.4, [0.15, 0.85, 0.95]);
    }
  }

  /** Called when user grabs/drags an element */
  handleGrab(dx: number, dy: number, dz: number): void {
    this.structures.setGrabDisplacement(dx, dy, dz);
    if (this.citySystem.interaction.isGrabbing()) {
      this.citySystem.interaction.updateGrab(new Vector3(dx, dy, dz));
    }
  }

  /** Called when grab is released */
  handleGrabRelease(): void {
    this.structures.resetGrabDisplacement();
    if (this.citySystem.interaction.isGrabbing()) {
      this.citySystem.interaction.endGrab();
    }
    this.waves.emitWave(this.structures.grabOrbMesh.position, 4.0, 2.5);
  }

  /** Wire XR world into SoundBubbles and GlowingFlower for proximity detection */
  onXRSessionStart(world: World): void {
    this.soundBubbles.setXRWorld(world);
    this.glowingFlower.setXRWorld(world);
    this.infiniteBloomField.setXRWorld(world);
    const session = (world.renderer as any)?.xr?.getSession() || (world as any).session;
    if (session) {
      this.soundBubbles.bindXRSession(session);
      this.glowingFlower.bindXRSession(session);
      this.infiniteBloomField.bindXRSession(session);
    }
  }

  onXRSessionEnd(): void {
    this.soundBubbles.clearXRWorld();
    this.glowingFlower.clearXRWorld();
    this.infiniteBloomField.clearXRWorld();
  }

  /** Update visual systems in strict order */
  update(frameData: ConductorFrameData, metrics: AudioMetrics, deltaSec: number, world?: World, camera?: Camera): void {
    this.voxelEasterEgg.update(deltaSec, metrics, camera);
    this.rootGroup.position.copy(this.voxelEasterEgg.getWorldJitterOffset());

    if (this.voxelEasterEgg.isReplacingOriginalScene()) {
      // Keep CosmicFireworks updating for the giant star explosion burst, while preserving original subsystems' state
      this.cosmicFireworks.update(deltaSec, frameData.relativeTime, metrics);
      return;
    }

    this.lighting.update(frameData, metrics);
    this.atmosphere.update(frameData, metrics);

    this.citySystem.update(frameData, metrics, deltaSec);

    this.immersiveArchitecture.update(frameData, metrics, deltaSec);
    this.goldenSanctuary.update(frameData, metrics, deltaSec);

    this.glowingFlower.update(deltaSec, frameData.relativeTime, metrics, world, camera);

    this.cosmicFireworks.update(deltaSec, frameData.relativeTime, metrics);
    this.lightTrails.update(deltaSec, frameData.relativeTime, metrics);

    const fireworkFlashes = this.cosmicFireworks.getActiveFlashes();
    this.oceanOfLight.update(deltaSec, frameData.relativeTime, metrics, fireworkFlashes);

    if (world?.renderer?.xr?.isPresenting) {
      for (let i = 0; i < 2; i++) {
        const controller = world.renderer.xr.getController(i);
        if (controller) {
          controller.getWorldPosition(this.scratchHandPos);
          if (this.oceanOfLight.group.visible && this.scratchHandPos.y <= 0.25 && this.scratchHandPos.y >= -0.2) {
            if (Math.random() < 0.1) {
              this.waves.emitWave(new Vector3(this.scratchHandPos.x, 0.08, this.scratchHandPos.z), 3.6, 2.2, [0.15, 0.85, 0.95]);
            }
          }
        }
      }
    }

    this.organicForms.update(frameData, metrics, deltaSec);
    this.structures.update(frameData, metrics, deltaSec);

    this.particles.update(frameData, metrics, deltaSec);
    this.waves.update(frameData, metrics, deltaSec);

    this.soundBubbles.update(frameData, metrics, deltaSec, world);

    this.shootingStarUniverse.update(deltaSec, frameData.relativeTime, metrics, world, camera);
    this.solarSystem.update(deltaSec, frameData.relativeTime, metrics, world, camera);

    // 9. Phase 3 Finale: A Sky Full of Stars: The Infinite Bloom
    this.infiniteBloomField.update(deltaSec, frameData.relativeTime, metrics, world, camera);

    // Final cinematic ending sequence
    // Development logging – show audio timing and trigger state
    if (!this.hasTriggeredEnding && audioEngine.currentTime >= (musicExcerpt.sourceEnd - 30)) {
      if (typeof (globalThis as any).process !== 'undefined' && (globalThis as any).process.env.NODE_ENV !== 'production') {
        console.log('[Dev] Audio time:', audioEngine.currentTime.toFixed(2),
          'sourceEnd:', musicExcerpt.sourceEnd.toFixed(2),
          'remaining:', (musicExcerpt.sourceEnd - audioEngine.currentTime).toFixed(2),
          'hasTriggeredEnding:', this.hasTriggeredEnding,
          'isPlaying:', audioEngine.isPlaying);
      }
      this.hasTriggeredEnding = true;
      this.finalCinematic.start();
    }

    this.finalCinematic.update(deltaSec);
  }

  reset(): void {
    this.citySystem.reset();
    this.structures.reset();
    this.organicForms.reset();
    this.glowingFlower.reset();
    this.oceanOfLight.reset();
    this.cosmicFireworks.reset();
    this.lightTrails.reset();
    this.shootingStarUniverse.reset();
    this.solarSystem.reset();
    this.immersiveArchitecture.reset();
    this.goldenSanctuary.reset();
    this.soundBubbles.reset();
    this.infiniteBloomField.reset();
    this.voxelEasterEgg.reset();
    this.rootGroup.position.set(0, 0, 0);
  }

  dispose(): void {
    this.voxelEasterEgg.dispose();
    this.atmosphere.dispose();
    this.organicForms.dispose();
    this.structures.dispose();
    this.citySystem.dispose();
    this.glowingFlower.dispose();
    this.oceanOfLight.dispose();
    this.cosmicFireworks.dispose();
    this.lightTrails.dispose();
    this.waves.dispose();
    this.particles.dispose();
    this.lighting.dispose();
    this.shootingStarUniverse.dispose();
    this.solarSystem.dispose();
    this.immersiveArchitecture.dispose();
    this.goldenSanctuary.dispose();
    this.soundBubbles.dispose();
    this.infiniteBloomField.dispose();
    this.rootGroup.clear();
  }
}
