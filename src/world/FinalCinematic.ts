// FinalCinematic: 30‑second ending using InstancedMesh for stars and lotus flowers.
import {
  Group,
  InstancedMesh,
  Object3D,
  ShaderMaterial,
  BufferGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  Color,
  PointsMaterial,
  Points,
  Mesh,
  SphereGeometry,
} from '@iwsdk/core';
import { audioEngine } from '../audio/AudioEngine';
import { musicExcerpt } from '../audio/MusicExcerpt.js';
import { experienceState } from '../app/ExperienceState.js';
import { OceanOfLight } from './OceanOfLight.js';

/** Helper to create a simple lotus mesh used when an InstancedMesh is not required */
function createLotusMesh(): Mesh {
  const geo = new SphereGeometry(0.06, 8, 8);
  const mat = new MeshStandardMaterial({
    color: new Color(0xffd700),
    emissive: new Color(0xffd700),
    emissiveIntensity: 0.6,
    metalness: 0.2,
    roughness: 0.4,
  });
  return new Mesh(geo, mat);
}

export class FinalCinematic {
  readonly group: Group = new Group();

  private started = false;
  private finished = false;
  private triggerSent = false;

  private readonly starCount = 500;
  private readonly lotusCount = 500;

  private starInstanced: InstancedMesh | null = null;
  private lotusInstanced: InstancedMesh | null = null;

  // per‑instance state
  private starPos = new Float32Array(0);
  private starVel = new Float32Array(0);
  private dummy = new Object3D();

  private ocean: OceanOfLight;

  constructor(ocean: OceanOfLight) {
    this.ocean = ocean;
    this.group.name = 'FinalCinematicRoot';
    this.prepareInstancedMeshes();
  }

  /** Public entry point from ExperienceWorld */
  start(): void {
    if (this.started) return;
    this.started = true;
    console.log('[FinalCinematic] Starting ending sequence');
    // Ensure the group is positioned where the viewer can see it.
    // Move it slightly forward and upward (relative to the camera at origin).
    this.group.position.set(0, 1.5, -2);
    // Make the instanced meshes visible (they start hidden).
    if (this.starInstanced) this.starInstanced.visible = true;
    if (this.lotusInstanced) this.lotusInstanced.visible = true;
    this.triggerSent = true;
  }


  /** Initialise InstancedMesh objects – hidden until start */
  private prepareInstancedMeshes(): void {
    // ----- Stars -----
    const starGeo = new BufferGeometry();
    const starPos = new Float32Array(this.starCount * 3);
    const starVel = new Float32Array(this.starCount * 3);
    for (let i = 0; i < this.starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 30 + Math.random() * 5;
      const x = r * Math.sin(phi) * Math.cos(theta);
      const y = r * Math.sin(phi) * Math.sin(theta) + 5; // start high
      const z = r * Math.cos(phi);
      starPos[i * 3] = x;
      starPos[i * 3 + 1] = y;
      starPos[i * 3 + 2] = z;
      starVel[i * 3] = 0;
      starVel[i * 3 + 1] = -0.2 - Math.random() * 0.1; // fall speed
      starVel[i * 3 + 2] = 0;
    }
    starGeo.setAttribute('position', new Float32BufferAttribute(starPos, 3));
    const starMat = new ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        uniform float uTime;
        attribute vec3 position;
        void main(){
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
        }
      `,
      fragmentShader: `
        void main(){
          gl_FragColor = vec4(1.0,0.9,0.5,1.0);
        }
      `,
      transparent: true,
    });
    this.starInstanced = new InstancedMesh(starGeo, starMat, this.starCount);
    this.starInstanced.frustumCulled = false;
    this.starInstanced.visible = false;
    this.group.add(this.starInstanced);

    // ----- Lotus -----
    const lotusGeo = new BufferGeometry(); // placeholder – will use simple points for transform
    const lotusPos = new Float32Array(this.lotusCount * 3); // will be filled at spawn time
    lotusGeo.setAttribute('position', new Float32BufferAttribute(lotusPos, 3));
    const lotusMat = new ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        uniform float uTime;
        attribute vec3 position;
        void main(){
          vec3 pos = position;
          pos.y += sin(uTime + position.x * 0.5) * 0.05; // gentle bobbing
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos,1.0);
        }
      `,
      fragmentShader: `
        void main(){
          gl_FragColor = vec4(1.0,0.84,0.0,1.0);
        }
      `,
      transparent: true,
    });
    this.lotusInstanced = new InstancedMesh(lotusGeo, lotusMat, this.lotusCount);
    this.lotusInstanced.frustumCulled = false;
    this.lotusInstanced.visible = false;
    this.group.add(this.lotusInstanced);

    this.starPos = starPos;
    this.starVel = starVel;
  }

  /** Called each frame from ExperienceWorld.update */
  update(deltaSec: number): void {
    if (!this.started) {
      const remaining = musicExcerpt.sourceEnd - audioEngine.currentTime;
      if (remaining <= 30 && !this.triggerSent) {
        this.triggerSent = true;
        this.start();
        this.starInstanced!.visible = true;
        this.lotusInstanced!.visible = true;
      }
      return;
    }
    if (this.finished) return;
    this.animateStars(deltaSec);
    this.updateBloom();
    this.checkCompletion();
  }

  private animateStars(deltaSec: number): void {
    if (!this.starInstanced) return;
    const pos = this.starPos;
    const vel = this.starVel;
    const count = this.starCount;
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      // apply gravity
      pos[idx + 1] += vel[idx + 1] * deltaSec;
      // when reaching surface (y <= 2.0) switch to lotus
      if (pos[idx + 1] <= 2.0) {
        // hide star instance (scale to zero)
        this.dummy.scale.set(0, 0, 0);
        this.dummy.position.set(pos[idx], pos[idx + 1], pos[idx + 2]);
        this.dummy.updateMatrix();
        this.starInstanced!.setMatrixAt(i, this.dummy.matrix);
        // place lotus at same XZ, Y = 0 (water surface)
        this.dummy.scale.set(0, 0, 0);
        this.dummy.position.set(pos[idx], 0, pos[idx + 2]);
        this.dummy.updateMatrix();
        this.lotusInstanced!.setMatrixAt(i, this.dummy.matrix);
      } else {
        // normal falling star matrix
        this.dummy.scale.set(1, 1, 1);
        this.dummy.position.set(pos[idx], pos[idx + 1], pos[idx + 2]);
        this.dummy.updateMatrix();
        this.starInstanced!.setMatrixAt(i, this.dummy.matrix);
      }
    }
    this.starInstanced.instanceMatrix.needsUpdate = true;
    this.lotusInstanced!.instanceMatrix.needsUpdate = true;
  }

  /** Gradually increase ocean bloom as the song approaches the end */
  private updateBloom(): void {
    const remaining = musicExcerpt.sourceEnd - audioEngine.currentTime;
    const bloom = Math.min(1, (30 - remaining) / 30);
    this.ocean.setFinalBloom(bloom);
  }

  private checkCompletion(): void {
    const remaining = musicExcerpt.sourceEnd - audioEngine.currentTime;
    if (remaining <= 5) {
      this.finished = true;
      console.log('[FinalCinematic] Ending sequence complete');
      if (experienceState.phase !== 'COMPLETE') experienceState.setPhase('COMPLETE');
    }
  }

  /** Reset for replay */
  reset(): void {
    this.started = false;
    this.finished = false;
    this.triggerSent = false;
    // reset star positions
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
      this.starVel[i * 3 + 1] = -0.2 - Math.random() * 0.1;
      this.starVel[i * 3 + 2] = 0;
    }
    if (this.starInstanced) this.starInstanced.instanceMatrix.needsUpdate = true;
    if (this.lotusInstanced) this.lotusInstanced.visible = false;
    this.ocean.setFinalBloom(0);
  }

  /** Dispose resources */
  dispose(): void {
    this.group.clear();
  }
}
