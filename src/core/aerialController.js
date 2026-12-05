import * as THREE from 'three';

/**
 * Smooth 6-DoF aerial flight controller with configurable cylindrical/altitude
 * perimeter clamping and viewpoint transitions.
 */
export class AerialController {
  constructor(camera, domElement, options = {}) {
    this.camera = camera;
    this.domElement = domElement;

    this.bounds = {
      centerX: options.centerX ?? 0,
      centerZ: options.centerZ ?? 0,
      maxRadius: options.maxRadius ?? 235,
      minY: options.minY ?? 4,
      maxY: options.maxY ?? 170,
      groundClearance: options.groundClearance ?? 4.5,
      sampleGroundHeight: options.sampleGroundHeight ?? null,
    };

    this.onBoundaryProximity = options.onBoundaryProximity ?? null;

    this.yaw = 0;
    this.pitch = -0.22;
    this.baseSpeed = options.baseSpeed ?? 42;
    this.speedMultiplier = 1.0;

    this.velocity = new THREE.Vector3();
    this.keys = new Set();
    this.touchDirs = new Set();

    this.isDragging = false;
    this.lastPointerX = 0;
    this.lastPointerY = 0;
    this.activePointers = new Map();
    this.prevPinchDist = null;

    // Smooth viewpoint transition state
    this.transition = null;

    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');

    this._bindEvents();
  }

  setBounds(newBounds) {
    Object.assign(this.bounds, newBounds);
  }

  lookAtPoint(target) {
    const dir = new THREE.Vector3().subVectors(target, this.camera.position).normalize();
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(dir.y, -0.98, 0.98)), -1.35, 1.25);
    this._applyOrientation();
  }

  flyTo(position, target, duration = 1.25) {
    const startPos = this.camera.position.clone();
    const startYaw = this.yaw;
    const startPitch = this.pitch;

    const dir = new THREE.Vector3().subVectors(target, position).normalize();
    const endYaw = Math.atan2(-dir.x, -dir.z);
    const endPitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(dir.y, -0.98, 0.98)), -1.35, 1.25);

    this.velocity.set(0, 0, 0);
    this.transition = {
      elapsed: 0,
      duration,
      startPos,
      endPos: position.clone(),
      startYaw,
      endYaw,
      startPitch,
      endPitch,
    };
  }

  setTouchDirection(dir, active) {
    if (active) this.touchDirs.add(dir);
    else this.touchDirs.delete(dir);
  }

  update(dt) {
    const clampedDt = Math.min(dt, 0.05);

    if (this.transition) {
      this.transition.elapsed += clampedDt;
      const t = Math.min(1, this.transition.elapsed / this.transition.duration);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      this.camera.position.lerpVectors(this.transition.startPos, this.transition.endPos, ease);

      // Shortest angular interpolation for yaw
      let dyaw = this.transition.endYaw - this.transition.startYaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;

      this.yaw = this.transition.startYaw + dyaw * ease;
      this.pitch = THREE.MathUtils.lerp(this.transition.startPitch, this.transition.endPitch, ease);
      this._applyOrientation();

      if (t >= 1) {
        this.transition = null;
      }
    }

    // Compute camera-relative movement vector
    this._euler.set(0, this.yaw, 0, 'YXZ');
    this._forward.set(0, 0, -1).applyEuler(this._euler).normalize();
    this._right.set(1, 0, 0).applyEuler(this._euler).normalize();

    const move = new THREE.Vector3();
    const isActive = (code) => this.keys.has(code);

    if (isActive('KeyW') || isActive('ArrowUp') || this.touchDirs.has('forward')) {
      move.add(this._forward);
      move.y += Math.sin(this.pitch) * 0.65;
    }
    if (isActive('KeyS') || isActive('ArrowDown') || this.touchDirs.has('backward')) {
      move.sub(this._forward);
      move.y -= Math.sin(this.pitch) * 0.65;
    }
    if (isActive('KeyD') || isActive('ArrowRight') || this.touchDirs.has('right')) {
      move.add(this._right);
    }
    if (isActive('KeyA') || isActive('ArrowLeft') || this.touchDirs.has('left')) {
      move.sub(this._right);
    }
    if (isActive('Space') || isActive('KeyE') || this.touchDirs.has('ascend')) {
      move.y += 0.95;
    }
    if (isActive('ShiftLeft') || isActive('ShiftRight') || isActive('KeyQ') || this.touchDirs.has('descend')) {
      move.y -= 0.95;
    }

    if (move.lengthSq() > 0) {
      this.transition = null;
      move.normalize();
      const boost = isActive('ControlLeft') || isActive('AltLeft') ? 1.8 : 1.0;
      const targetVel = move.multiplyScalar(this.baseSpeed * this.speedMultiplier * boost);
      this.velocity.lerp(targetVel, 1 - Math.exp(-8.5 * clampedDt));
    } else {
      this.velocity.multiplyScalar(Math.exp(-7.5 * clampedDt));
    }

    if (this.velocity.lengthSq() > 0.0001) {
      this.camera.position.addScaledVector(this.velocity, clampedDt);
    }

    // Enforce navigable aerial boundaries & terrain clearance
    const boundaryStatus = this._enforceBoundaries();
    if (this.onBoundaryProximity) {
      this.onBoundaryProximity(boundaryStatus);
    }
  }

  _enforceBoundaries() {
    const pos = this.camera.position;
    const dx = pos.x - this.bounds.centerX;
    const dz = pos.z - this.bounds.centerZ;
    const dist = Math.hypot(dx, dz);
    const maxR = this.bounds.maxRadius;

    let hitBoundary = false;
    let proximity = Math.max(0, (dist - maxR * 0.85) / (maxR * 0.15));

    if (dist > maxR && dist > 0.0001) {
      const scale = maxR / dist;
      pos.x = this.bounds.centerX + dx * scale;
      pos.z = this.bounds.centerZ + dz * scale;

      // Remove outward radial velocity
      const nx = dx / dist;
      const nz = dz / dist;
      const radialVel = this.velocity.x * nx + this.velocity.z * nz;
      if (radialVel > 0) {
        this.velocity.x -= radialVel * nx;
        this.velocity.z -= radialVel * nz;
      }
      hitBoundary = true;
      proximity = 1;
    }

    let minAllowedY = this.bounds.minY;
    if (this.bounds.sampleGroundHeight) {
      const groundY = this.bounds.sampleGroundHeight(pos.x, pos.z);
      minAllowedY = Math.max(minAllowedY, Math.max(0, groundY) + this.bounds.groundClearance);
    }

    if (pos.y < minAllowedY) {
      pos.y = minAllowedY;
      if (this.velocity.y < 0) this.velocity.y = 0;
    } else if (pos.y > this.bounds.maxY) {
      pos.y = this.bounds.maxY;
      if (this.velocity.y > 0) this.velocity.y = 0;
      hitBoundary = true;
      proximity = Math.max(proximity, 1);
    } else if (pos.y > this.bounds.maxY * 0.92) {
      proximity = Math.max(proximity, (pos.y - this.bounds.maxY * 0.92) / (this.bounds.maxY * 0.08));
    }

    return { hitBoundary, proximity: THREE.MathUtils.clamp(proximity, 0, 1) };
  }

  _applyOrientation() {
    this._euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(this._euler);
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target?.tagName)) return;
      this.keys.add(e.code);
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onPointerDown = (e) => {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activePointers.size === 1) {
        this.isDragging = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      } else if (this.activePointers.size === 2) {
        this.isDragging = false;
        const pts = [...this.activePointers.values()];
        this.prevPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    };

    this._onPointerMove = (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (this.prevPinchDist !== null) {
          const delta = dist - this.prevPinchDist;
          this._euler.set(this.pitch, this.yaw, 0, 'YXZ');
          const dir = new THREE.Vector3(0, 0, -1).applyEuler(this._euler);
          this.camera.position.addScaledVector(dir, delta * 0.25);
          this._enforceBoundaries();
        }
        this.prevPinchDist = dist;
        return;
      }

      if (!this.isDragging) return;
      this.transition = null;

      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      const sensitivity = 0.0032;
      this.yaw -= dx * sensitivity;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sensitivity, -1.35, 1.25);
      this._applyOrientation();
    };

    this._onPointerUp = (e) => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) {
        this.prevPinchDist = null;
      }
      if (this.activePointers.size === 0) {
        this.isDragging = false;
      }
    };

    this._onWheel = (e) => {
      e.preventDefault();
      // Scroll adjusts flight speed multiplier subtly AND nudges forward/back
      if (e.ctrlKey || e.metaKey) {
        this.speedMultiplier = THREE.MathUtils.clamp(this.speedMultiplier - e.deltaY * 0.001, 0.4, 2.5);
        return;
      }
      this.transition = null;
      this._euler.set(this.pitch, this.yaw, 0, 'YXZ');
      const forward = new THREE.Vector3(0, 0, -1).applyEuler(this._euler);
      const step = THREE.MathUtils.clamp(-e.deltaY * 0.09, -12, 12);
      this.camera.position.addScaledVector(forward, step);
      this._enforceBoundaries();
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    this.domElement.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    this.domElement.addEventListener('wheel', this._onWheel, { passive: false });
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this.domElement.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    this.domElement.removeEventListener('wheel', this._onWheel);
  }
}
