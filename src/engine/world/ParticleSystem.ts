import * as THREE from 'three';
import { GraphicsQuality, TimeOfDay } from '../../types/game';

export class AtmosphericParticles {
  public points: THREE.Points;
  private positions: Float32Array;
  private seeds: Float32Array;
  private count: number;
  private material: THREE.PointsMaterial;

  constructor(quality: GraphicsQuality, timeOfDay: TimeOfDay) {
    this.count = quality === 2 ? 420 : quality === 1 ? 180 : 50;
    this.positions = new Float32Array(this.count * 3);
    this.seeds = new Float32Array(this.count);

    for (let i = 0; i < this.count; i++) {
      this.positions[i * 3] = (Math.random() - 0.5) * 900;
      this.positions[i * 3 + 1] = 1.5 + Math.random() * 24;
      this.positions[i * 3 + 2] = (Math.random() - 0.5) * 600;
      this.seeds[i] = Math.random() * 100;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    this.material = new THREE.PointsMaterial({
      size: timeOfDay === 0 ? 0.55 : 0.72,
      color: timeOfDay === 0 ? 0xd9f99d : timeOfDay === 1 ? 0xfde047 : 0x7dd3fc,
      transparent: true,
      opacity: timeOfDay === 0 ? 0.45 : 0.8,
      depthWrite: false,
      blending: timeOfDay === 0 ? THREE.NormalBlending : THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
  }

  setTimeOfDay(timeOfDay: TimeOfDay): void {
    this.material.color.setHex(timeOfDay === 0 ? 0xd9f99d : timeOfDay === 1 ? 0xfde047 : 0x7dd3fc);
    this.material.size = timeOfDay === 0 ? 0.55 : 0.72;
    this.material.opacity = timeOfDay === 0 ? 0.45 : 0.8;
    this.material.blending = timeOfDay === 0 ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.material.needsUpdate = true;
  }

  update(dt: number, elapsed: number): void {
    const arr = this.positions;
    for (let i = 0; i < this.count; i++) {
      const idx = i * 3;
      const seed = this.seeds[i];
      arr[idx] += Math.sin(elapsed * 0.6 + seed) * dt * 2.2 + dt * 1.1;
      arr[idx + 1] += Math.cos(elapsed * 0.9 + seed) * dt * 0.65;
      arr[idx + 2] += Math.cos(elapsed * 0.5 + seed) * dt * 1.4;

      if (arr[idx] > 450) arr[idx] = -450;
      if (arr[idx + 1] < 0.8) arr[idx + 1] = 22;
      if (arr[idx + 1] > 26) arr[idx + 1] = 1.2;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
