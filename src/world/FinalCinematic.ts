// FinalCinematic: 30‑second ending using InstancedMesh for stars, lotus flowers, and a golden wave.
import {
  Group,
  InstancedMesh,
  Object3D,
  ShaderMaterial,
  BufferGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  Color,
  Mesh,
  SphereGeometry,
  PlaneGeometry,
  Vector3,
} from '@iwsdk/core';
import { audioEngine } from '../audio/AudioEngine.js';
import { musicExcerpt } from '../audio/MusicExcerpt.js';
import { experienceState } from '../app/ExperienceState.js';
import { OceanOfLight } from './OceanOfLight.js';

/** Helper to create a tiny sphere geometry used for stars and lotus instances */
function createSphereGeometry(radius: number): BufferGeometry {
  return new SphereGeometry(radius, 6, 6);
}

export class FinalCinematic {
  readonly group: Group = new Group();

  private started = false;
  private finished = false;
  private triggerSent = false;

  private readonly starCount = 800; // enough for a dense canopy
  private readonly lotusCount = 800;

  private starInstanced: InstancedMesh | null = null;
  private lotusInstanced: InstancedMesh | null = null;
  private waveMesh: Mesh | null = null;

  // per‑instance data for stars
  private starPos = new Float32Array(0);
  private starVel = new Float32Array(0);
  private dummy = new Object3D();

  private ocean: OceanOfLight;

  // current cinematic phase (0‑5)
  private currentPhase = -1;

  constructor(ocean: OceanOfLight) {
    this.ocean = ocean;
    this.group.name = 'FinalCinematicRoot';
    this.prepareInstancedMeshes();
    this.createGoldenWave();
  }

  /** Public entry point – called once when the trigger fires */
  start(): void {
    if (this.started) return;
    this.started = true;
    console.log('[FinalCinematic] Starting ending sequence');
    // Position slightly in front of the camera (viewer at origin)
    this.group.position.set(0, 1.5, -2);
    if (this.starInstanced) this.starInstanced.visible = true;
    if (this.lotusInstanced) this.lotusInstanced.visible = true;
    if (this.waveMesh) this.waveMesh.visible = true;
    this.triggerSent = true;
  }

  /** Build instanced meshes – hidden until start */
  private prepareInstancedMeshes(): void {
    // ----- Stars -----
    const starGeo = createSphereGeometry(0.03);
    const starMat = new MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.8,
    });
    this.starInstanced = new InstancedMesh(starGeo, starMat, this.starCount);
    this.starInstanced.frustumCulled = false;
    this.starInstanced.visible = false;
    this.group.add(this.starInstanced);

    // ----- Lotus -----
    const lotusGeo = createSphereGeometry(0.06);
    const lotusMat = new MeshStandardMaterial({
      color: 0xffd700,
      emissive: 0xffd700,
      emissiveIntensity: 0.6,
    });
    this.lotusInstanced = new InstancedMesh(lotusGeo, lotusMat, this.lotusCount);
    this.lotusInstanced.frustumCulled = false;
    this.lotusInstanced.visible = false;
    this.group.add(this.lotusInstanced);

    // Initialise per‑instance arrays for stars
    const starPos = new Float32Array(this.starCount * 3);
    const starVel = new Float32Array(this.starCount * 3);
    for (let i = 0; i < this.starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 30 + Math.random() * 5;
      const x = r * Math.sin(phi) * Math.cos(theta);
      const y = r * Math.sin(phi) * Math.sin(theta) + 5; // start high above viewer
      const z = r * Math.cos(phi);
      starPos[i * 3] = x;
      starPos[i * 3 + 1] = y;
      starPos[i * 3 + 2] = z;
      starVel[i * 3] = 0;
      starVel[i * 3 + 1] = -0.15 - Math.random() * 0.07; // gentle fall speed
      starVel[i * 3 + 2] = 0;
    }
    this.starPos = starPos;
    this.starVel = starVel;
    // Set initial matrices for stars
    for (let i = 0; i < this.starCount; i++) {
      this.dummy.position.set(starPos[i * 3], starPos[i * 3 + 1], starPos[i * 3 + 2]);
      this.dummy.updateMatrix();
      this.starInstanced.setMatrixAt(i, this.dummy.matrix);
    }
    this.starInstanced.instanceMatrix.needsUpdate = true;
  }

  /** Golden wave that sweeps across the horizon during the 8‑3 s phase */
  private createGoldenWave(): void {
    const geo = new PlaneGeometry(60, 30, 1, 1);
    const mat = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uProgress: { value: 0 } },
      vertexShader: `
        uniform float uProgress;
        varying vec2 vUv;
        void main(){
          vUv = uv;
          vec3 pos = position;
          // Push the plane forward as progress goes 0→1
          pos.z += uProgress * 40.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos,1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        void main(){
          float glow = sin(vUv.x * 10.0 + uTime * 2.0) * 0.2 + 0.8;
          gl_FragColor = vec4(1.0,0.9,0.4,glow);
        }
      `,
      transparent: true,
      side: 2, // DoubleSide
    });
    this.waveMesh = new Mesh(geo, mat);
    this.waveMesh.rotation.x = -Math.PI / 2;
    this.waveMesh.position.set(0, 0.5, -20);
    this.waveMesh.visible = false;
    this.group.add(this.waveMesh);
  }

  /** Main per‑frame update – called from ExperienceWorld.update */
  update(deltaSec: number): void {
    // --- Trigger check before start ---
    if (!this.started) {
      const remaining = musicExcerpt.sourceEnd - audioEngine.currentTime;
      if (remaining <= 30 && !this.triggerSent) {
        this.triggerSent = true;
        this.start();
        // make meshes visible immediately after start
        if (this.starInstanced) this.starInstanced.visible = true;
        if (this.lotusInstanced) this.lotusInstanced.visible = true;
        if (this.waveMesh) this.waveMesh.visible = true;
      }
      return;
    }

    if (this.finished) return;

    this.updatePhase();
    this.animateStars(deltaSec);
    this.updateWave(deltaSec);
    this.updateBloom();
    this.checkCompletion();
  }

  /** Determine which cinematic phase we are in based on remaining audio time */
  private updatePhase(): void {
    const remaining = musicExcerpt.sourceEnd - audioEngine.currentTime;
    let phase = -1;
    if (remaining <= 30 && remaining > 25) phase = 0; // canopy
    else if (remaining <= 25 && remaining > 20) phase = 1; // falling meteors
    else if (remaining <= 20 && remaining > 15) phase = 2; // transform to lotus
    else if (remaining <= 15 && remaining > 8) phase = 3; // lotus ocean
    else if (remaining <= 8 && remaining > 3) phase = 4; // golden wave
    else if (remaining <= 3) phase = 5; // settle
    this.currentPhase = phase;
  }

  /** Animate stars (and optionally transform them into lotus flowers) */
  private animateStars(deltaSec: number): void {
    if (!this.starInstanced) return;
    const pos = this.starPos;
    const vel = this.starVel;
    const count = this.starCount;

    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      switch (this.currentPhase) {
        case 0: // canopy – subtle twinkle
          const wobble = Math.sin((audioEngine.currentTime + i) * 5) * 0.01;
          this.dummy.position.set(pos[idx] + wobble, pos[idx + 1] + wobble, pos[idx + 2] + wobble);
          break;
        case 1: // falling meteors – apply gravity
        case 2: // transform – continue falling until surface then switch
        case 3: // lotus ocean – stars stay hidden, lotus active
        case 4: // golden wave – stars static (already transformed)
        case 5: // settle – static
        default:
          if (pos[idx + 1] > 2.0) {
            // apply gravity while above surface (y > 2)
            pos[idx + 1] += vel[idx + 1] * deltaSec;
          }
          this.dummy.position.set(pos[idx], pos[idx + 1], pos[idx + 2]);
          break;
      }
      this.dummy.updateMatrix();
      this.starInstanced.setMatrixAt(i, this.dummy.matrix);
    }
    this.starInstanced.instanceMatrix.needsUpdate = true;

    // Transform to lotus when reaching water surface (phase >=2)
    if (this.currentPhase >= 2 && this.lotusInstanced) {
      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        if (pos[idx + 1] <= 2.0) {
          // place lotus at y = 0 (water surface)
          this.dummy.position.set(pos[idx], 0, pos[idx + 2]);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          this.lotusInstanced.setMatrixAt(i, this.dummy.matrix);
        }
      }
      this.lotusInstanced.instanceMatrix.needsUpdate = true;
    }
  }

  /** Animate the golden wave during the 8‑3 s phase */
  private updateWave(deltaSec: number): void {
    if (!this.waveMesh) return;
    const shader = this.waveMesh.material as any;
    const remaining = musicExcerpt.sourceEnd - audioEngine.currentTime;
    if (remaining <= 8 && remaining > 3) {
      const progress = 1 - (remaining - 3) / 5; // 0→1 over 5 seconds
      shader.uniforms.uProgress.value = progress;
    } else if (remaining <= 3) {
      shader.uniforms.uProgress.value = 1;
    }
    shader.uniforms.uTime.value += deltaSec;
    shader.needsUpdate = true;
  }

  /** Increase ocean bloom as the song reaches its end */
  private updateBloom(): void {
    const remaining = musicExcerpt.sourceEnd - audioEngine.currentTime;
    const bloom = Math.min(1, (30 - remaining) / 30);
    this.ocean.setFinalBloom(bloom);
  }

  /** Mark the cinematic as finished and move the experience into COMPLETE state */
  private checkCompletion(): void {
    const remaining = musicExcerpt.sourceEnd - audioEngine.currentTime;
    if (remaining <= 5) {
      this.finished = true;
      console.log('[FinalCinematic] Ending sequence complete');
      if (experienceState.phase !== 'COMPLETE') experienceState.setPhase('COMPLETE');
    }
  }

  /** Reset everything – used when replaying the song */
  reset(): void {
    this.started = false;
    this.finished = false;
    this.triggerSent = false;
    this.currentPhase = -1;
    // reposition stars
    for (let i = 0; i < this.starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 30 + Math.random() * 5;
      const x = r * Math.sin(phi) * Math.cos(theta);
      const y = r * Math.sin(phi) * Math.sin(theta) + 5;
      const z = r * Math.cos(phi);
      this.starPos[i * 3] = x;
      this.starPos[i * 3 + 1] = y;
      this.starPos[i * 3 + 2] = z;
      this.starVel[i * 3] = 0;
      this.starVel[i * 3 + 1] = -0.15 - Math.random() * 0.07;
    }
    if (this.starInstanced) this.starInstanced.instanceMatrix.needsUpdate = true;
    if (this.lotusInstanced) this.lotusInstanced.visible = false;
    if (this.waveMesh) this.waveMesh.visible = false;
    this.ocean.setFinalBloom(0);
  }

  /** Clean up resources */
  dispose(): void {
    this.group.clear();
  }
}
