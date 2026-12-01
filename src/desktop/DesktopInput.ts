/**
 * DesktopInput: Full desktop fallback interaction support.
 * Implements mouse look (clamped seated field), click-to-touch,
 * drag-to-grab, and scroll-to-scale.
 */

import { Vector2, Vector3, Raycaster, Camera, Object3D } from '@iwsdk/core';
import { interactionRegistry } from '../interaction/InteractionRegistry.js';
import { ScaleElement } from '../interaction/ScaleElement.js';
import { experienceWorld } from '../app/ExperienceApp.js';
import { experienceState } from '../app/ExperienceState.js';


export class DesktopInput {
  private camera: Camera | null = null;
  private domElement: HTMLElement | null = null;
  private isPointerDown = false;
  private isDraggingGrab = false;
  private isDraggingCityBlock = false;
  private isDraggingPlanet = false;
  private isDraggingVoxelBlock = false;
  private voxelGrabDistance = 1.25;
  private lastFrameTimeMs = performance.now();
  private cityDragCumulative = new Vector3();
  private planetDragCumulative = new Vector3();
  private lastMouseX = 0;
  private lastMouseY = 0;

  // Seated head rotation angles (radians) — full 360° horizontal look with clamped pitch
  private yaw = 0;
  private pitch = 0;
  private readonly maxPitch = Math.PI * 0.42;
  private readonly minPitch = -Math.PI * 0.32;

  private raycaster = new Raycaster();
  private mouseVec = new Vector2();
  private scaleElement = new ScaleElement();

  private boundOnMouseDown: (e: MouseEvent) => void;
  private boundOnMouseMove: (e: MouseEvent) => void;
  private boundOnMouseUp: (e: MouseEvent) => void;
  private boundOnWheel: (e: WheelEvent) => void;

  constructor() {
    this.boundOnMouseDown = this.onMouseDown.bind(this);
    this.boundOnMouseMove = this.onMouseMove.bind(this);
    this.boundOnMouseUp = this.onMouseUp.bind(this);
    this.boundOnWheel = this.onWheel.bind(this);
  }

  attach(camera: Camera, domElement: HTMLElement, interactiveObjects: Object3D[]): void {
    this.camera = camera;
    this.domElement = domElement;

    domElement.addEventListener('mousedown', this.boundOnMouseDown);
    window.addEventListener('mousemove', this.boundOnMouseMove);
    window.addEventListener('mouseup', this.boundOnMouseUp);
    domElement.addEventListener('wheel', this.boundOnWheel, { passive: true });
  }

  detach(): void {
    if (this.domElement) {
      this.domElement.removeEventListener('mousedown', this.boundOnMouseDown);
      this.domElement.removeEventListener('wheel', this.boundOnWheel);
    }
    window.removeEventListener('mousemove', this.boundOnMouseMove);
    window.removeEventListener('mouseup', this.boundOnMouseUp);
  }

  private onMouseDown(e: MouseEvent): void {
    // Only left click
    if (e.button !== 0) return;
    this.isPointerDown = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;

    if (!this.domElement || !this.camera) return;



    const rect = this.domElement.getBoundingClientRect();
    this.mouseVec.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseVec.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    // Check if user clicked the secret Voxel Easter Egg collectible
    if (experienceWorld?.voxelEasterEgg?.canTrigger()) {
      this.raycaster.setFromCamera(this.mouseVec, this.camera);
      if (experienceWorld.voxelEasterEgg.hitTest(this.raycaster.ray.origin, this.raycaster.ray.direction, 8.0)) {
        experienceWorld.triggerVoxelEasterEgg('collectible');
        return;
      }
    }

    // Check if user clicked an interactive voxel block or floating collectible inside the Voxel Universe
    if (experienceWorld?.voxelEasterEgg?.isVoxelWorldInteractive()) {
      this.raycaster.setFromCamera(this.mouseVec, this.camera);
      if (experienceWorld.voxelEasterEgg.tryCollectFloatingCube(this.raycaster.ray.origin, this.raycaster.ray.direction, 6.0)) {
        return;
      }
      const hitVoxel = experienceWorld.voxelEasterEgg.hitTestVoxelBlock(this.raycaster.ray.origin, this.raycaster.ray.direction, 6.0);
      if (hitVoxel) {
        this.isDraggingVoxelBlock = true;
        this.voxelGrabDistance = Math.max(0.7, Math.min(3.0, this.camera.position.distanceTo(hitVoxel.pos)));
        const startPos = new Vector3().copy(this.raycaster.ray.origin).addScaledVector(this.raycaster.ray.direction, this.voxelGrabDistance);
        experienceWorld.voxelEasterEgg.handleVoxelGrabStart('desktop', hitVoxel, startPos);
        return;
      }
    }

    // Check if user clicked an interactive planet in the SolarSystem
    if (experienceWorld?.solarSystem?.group.visible) {
      this.raycaster.setFromCamera(this.mouseVec, this.camera);
      const hitPlanet = experienceWorld.solarSystem.hitTest(this.raycaster.ray.origin, this.raycaster.ray.direction, 6.0);
      if (hitPlanet) {
        this.isDraggingPlanet = true;
        this.planetDragCumulative.set(0, 0, 0);
        // Start grab using ray origin
        const startPos = new Vector3().copy(this.raycaster.ray.origin).addScaledVector(this.raycaster.ray.direction, 2.5);
        experienceWorld.solarSystem.handleGrabStart('desktop', hitPlanet, startPos);
        return;
      }
    }

    // Check if user clicked an interactive sound bubble
    if (experienceWorld?.soundBubbles?.group.visible) {
      this.raycaster.setFromCamera(this.mouseVec, this.camera);
      const popped = experienceWorld.soundBubbles.hitTest(this.raycaster.ray.origin, this.raycaster.ray.direction);
      if (popped) return;
    }

    // Check if user clicked an interactive city building block
    if (experienceWorld?.citySystem?.group.visible) {
      const hitBlock = experienceWorld.citySystem.interaction.hitTest(this.camera, this.mouseVec);
      if (hitBlock) {
        this.isDraggingCityBlock = true;
        this.cityDragCumulative.set(0, 0, 0);
        experienceWorld.citySystem.interaction.startGrab(hitBlock.id, hitBlock.group.position);
        return;
      }
    }

    // Check if user clicked the glowing flower or individual petals
    if (experienceWorld?.glowingFlower?.group.visible) {
      this.raycaster.setFromCamera(this.mouseVec, this.camera);
      const hitPetal = experienceWorld.glowingFlower.hitTest(this.raycaster.ray.origin, this.raycaster.ray.direction);
      if (hitPetal !== null) {
        experienceWorld.handleTouch(experienceWorld.glowingFlower.flowerRoot.position);
        return;
      }
      const intersects = this.raycaster.intersectObject(experienceWorld.glowingFlower.collisionSphere, true);
      if (intersects.length > 0) {
        if (experienceWorld.glowingFlower.triggerTouch()) {
          experienceWorld.handleTouch(intersects[0].point);
          return;
        }
      }
    }

    // Check if user clicked any flower in the Infinite Bloom Lotus Field (Phase 3)
    if (experienceWorld?.infiniteBloomField?.group.visible) {
      this.raycaster.setFromCamera(this.mouseVec, this.camera);
      const hitFlower = experienceWorld.infiniteBloomField.hitTest(this.raycaster.ray.origin, this.raycaster.ray.direction);
      if (hitFlower) {
        experienceWorld.handleTouch(hitFlower.worldPos);
        return;
      }
    }

    // Trigger touch ripple on forward click
    if (interactionRegistry.isTouchAvailable()) {
      interactionRegistry.onTouch('primary-ribbon');
    }

    // Only grab the floating orb if the cursor actually hits grabOrbMesh; otherwise drag rotates 360° camera look
    if (interactionRegistry.isGrabAvailable() && experienceWorld?.structures?.grabOrbMesh) {
      this.raycaster.setFromCamera(this.mouseVec, this.camera);
      const orbHits = this.raycaster.intersectObject(experienceWorld.structures.grabOrbMesh, true);
      if (orbHits.length > 0) {
        this.isDraggingGrab = true;
        interactionRegistry.onGrabStart('grab-orb', new Vector3(this.mouseVec.x * 0.5, this.mouseVec.y * 0.5, -1.0));
        return;
      }
    }
  }

  private onMouseMove(e: MouseEvent): void {
    if (!this.domElement || !this.camera) return;

    const rect = this.domElement.getBoundingClientRect();
    this.mouseVec.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseVec.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    if (!this.isPointerDown) {
      // Hover test for secret Voxel Easter Egg collectible or Voxel Universe interactive blocks
      if (experienceWorld?.voxelEasterEgg?.canTrigger()) {
        this.raycaster.setFromCamera(this.mouseVec, this.camera);
        const hitEgg = experienceWorld.voxelEasterEgg.hoverTest(this.raycaster.ray.origin, this.raycaster.ray.direction, 8.0);
        this.domElement.style.cursor = hitEgg ? 'pointer' : '';
      } else if (experienceWorld?.voxelEasterEgg?.isVoxelWorldInteractive()) {
        this.raycaster.setFromCamera(this.mouseVec, this.camera);
        const hitVoxel = experienceWorld.voxelEasterEgg.hoverTestVoxelWorld(this.raycaster.ray.origin, this.raycaster.ray.direction, 6.0);
        this.domElement.style.cursor = hitVoxel ? 'pointer' : '';
      } else if (this.domElement.style.cursor === 'pointer') {
        this.domElement.style.cursor = '';
      }

      // Hover test for interactive city blocks
      if (experienceWorld?.citySystem) {
        const hovered = experienceWorld.citySystem.interaction.hitTest(this.camera, this.mouseVec);
        experienceWorld.citySystem.interaction.setHoveredBlock(hovered);
      }

      // Hover test for reachable pearlescent bubbles
      if (experienceWorld?.soundBubbles?.group.visible) {
        this.raycaster.setFromCamera(this.mouseVec, this.camera);
        experienceWorld.soundBubbles.hoverTest(this.raycaster.ray.origin, this.raycaster.ray.direction);
      }

      // Hover test for crystal lotus flower petals
      if (experienceWorld?.glowingFlower?.group.visible) {
        this.raycaster.setFromCamera(this.mouseVec, this.camera);
        experienceWorld.glowingFlower.hoverTest(this.raycaster.ray.origin, this.raycaster.ray.direction);
      }

      // Hover test for Infinite Bloom lotus flowers (Phase 3)
      if (experienceWorld?.infiniteBloomField?.group.visible) {
        this.raycaster.setFromCamera(this.mouseVec, this.camera);
        experienceWorld.infiniteBloomField.hoverTest(this.raycaster.ray.origin, this.raycaster.ray.direction);
      }
      return;
    }

    const deltaX = e.clientX - this.lastMouseX;
    const deltaY = e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;

    if (experienceState.xrState === 'ACTIVE') return;

    if (this.isDraggingVoxelBlock && experienceWorld?.voxelEasterEgg) {
      const nowMs = performance.now();
      const dt = Math.max(0.005, (nowMs - this.lastFrameTimeMs) / 1000);
      this.lastFrameTimeMs = nowMs;
      this.raycaster.setFromCamera(this.mouseVec, this.camera);
      const currentPos = new Vector3().copy(this.raycaster.ray.origin).addScaledVector(this.raycaster.ray.direction, this.voxelGrabDistance);
      experienceWorld.voxelEasterEgg.handleVoxelGrabUpdate('desktop', currentPos, dt);
    } else if (this.isDraggingPlanet && experienceWorld?.solarSystem) {
      if (this.domElement) {
        const rect = this.domElement.getBoundingClientRect();
        this.mouseVec.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.mouseVec.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      }
      this.planetDragCumulative.x += deltaX * 0.003;
      this.planetDragCumulative.y -= deltaY * 0.003;
      this.raycaster.setFromCamera(this.mouseVec, this.camera);
      const currentPos = new Vector3().copy(this.raycaster.ray.origin).addScaledVector(this.raycaster.ray.direction, 2.5);
      experienceWorld.solarSystem.handleGrabUpdate('desktop', currentPos, this.camera.position);
    } else if (this.isDraggingCityBlock && experienceWorld?.citySystem) {
      // Map mouse drag to world-space displacement vector for the city block
      this.cityDragCumulative.x += deltaX * 0.0025;
      this.cityDragCumulative.y -= deltaY * 0.0025;
      experienceWorld.citySystem.interaction.updateGrab(this.cityDragCumulative);
    } else if (this.isDraggingGrab) {
      // Map mouse drag to grab displacement
      const dummyControllerPos = new Vector3(
        deltaX * 0.002,
        -deltaY * 0.002,
        0
      );
      interactionRegistry.onGrabUpdate(dummyControllerPos);
    } else {
      // Rotate camera cleanly across full 360° yaw and comfortable pitch limits
      const sensitivity = 0.003;
      this.yaw -= deltaX * sensitivity;
      this.pitch = Math.max(this.minPitch, Math.min(this.maxPitch, this.pitch - deltaY * sensitivity));

      if (this.camera) {
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.y = this.yaw;
        this.camera.rotation.x = this.pitch;
      }
    }
  }

  private onMouseUp(): void {
    this.isPointerDown = false;
    if (this.isDraggingVoxelBlock && experienceWorld?.voxelEasterEgg) {
      this.isDraggingVoxelBlock = false;
      experienceWorld.voxelEasterEgg.handleVoxelGrabEnd('desktop');
    }
    if (this.isDraggingPlanet && experienceWorld?.solarSystem) {
      this.isDraggingPlanet = false;
      experienceWorld.solarSystem.handleGrabEnd('desktop');
    }
    if (this.isDraggingCityBlock && experienceWorld?.citySystem) {
      this.isDraggingCityBlock = false;
      experienceWorld.citySystem.interaction.endGrab();
    }
    if (this.isDraggingGrab) {
      this.isDraggingGrab = false;
      interactionRegistry.onGrabEnd();
    }
  }

  private onWheel(e: WheelEvent): void {
    if (!interactionRegistry.isPullScaleAvailable()) return;

    const zoomFactor = e.deltaY > 0 ? 0.96 : 1.04;
    this.scaleElement.applyScaleDelta(zoomFactor);
  }
}

export const desktopInput = new DesktopInput();

