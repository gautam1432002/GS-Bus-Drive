import * as THREE from 'three';
import { WORLD_EDGES, WORLD_NODES, getEdgeSpline } from './WorldGraph';

export type SignalLightState = 'go' | 'slow' | 'stop';

export interface SignalQueryResult {
  state: SignalLightState;
  countdown: number;
  nodeName: string;
  isSquare: boolean;
}

const DISTRICT_SIGN_CACHE = new Map<string, THREE.CanvasTexture>();
function getDistrictSignTexture(title: string): THREE.CanvasTexture {
  const existing = DISTRICT_SIGN_CACHE.get(title);
  if (existing) return existing;
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 112;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#065f46';
  ctx.fillRect(0, 0, 512, 112);
  ctx.strokeStyle = '#ecfdf5';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, 500, 100);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title.toUpperCase(), 256, 56, 468);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  DISTRICT_SIGN_CACHE.set(title, tex);
  return tex;
}

/**
 * Multi-phase synchronized signal timing with green-wave offsets and All-Red clearance.
 * Phase A (NS-dominant): Green -> Amber -> All-Red
 * Phase B (EW-dominant): All-Red -> Green -> Amber -> All-Red
 */
export function getSignalState(
  nodeId: string,
  approachTx: number,
  approachTz: number,
  simTime: number,
  cycleSpeed: number
): SignalQueryResult {
  const node = WORLD_NODES.find((n) => n.id === nodeId);
  if (!node || (node.kind !== 'signal' && node.kind !== 'square')) {
    return { state: 'go', countdown: 0, nodeName: node?.name || '', isSquare: false };
  }

  const isSquare = node.kind === 'square';
  const cycle = isSquare ? 32 : 24;
  const half = cycle / 2;
  const amber = 2.5;
  const allRed = 1.5;

  const offset = (node.x * 0.017 + node.z * 0.023) % cycle;
  const p = ((simTime * cycleSpeed + offset) % cycle + cycle) % cycle;

  const isNorthSouth = Math.abs(approachTz) >= Math.abs(approachTx);

  if (isNorthSouth) {
    const greenEnd = half - amber - allRed;
    const amberEnd = half - allRed;
    if (p < greenEnd) return { state: 'go', countdown: Math.ceil(greenEnd - p), nodeName: node.name, isSquare };
    if (p < amberEnd) return { state: 'slow', countdown: Math.ceil(amberEnd - p), nodeName: node.name, isSquare };
    return { state: 'stop', countdown: Math.ceil(cycle - p), nodeName: node.name, isSquare };
  } else {
    const greenStart = half;
    const greenEnd = cycle - amber - allRed;
    const amberEnd = cycle - allRed;
    if (p < greenStart) return { state: 'stop', countdown: Math.ceil(greenStart - p), nodeName: node.name, isSquare };
    if (p < greenEnd) return { state: 'go', countdown: Math.ceil(greenEnd - p), nodeName: node.name, isSquare };
    if (p < amberEnd) return { state: 'slow', countdown: Math.ceil(amberEnd - p), nodeName: node.name, isSquare };
    return { state: 'stop', countdown: Math.ceil(cycle - p), nodeName: node.name, isSquare };
  }
}

interface GantryHead {
  nodeId: string;
  tx: number;
  tz: number;
  redMesh: THREE.Mesh;
  amberMesh: THREE.Mesh;
  greenMesh: THREE.Mesh;
  countdownCtx?: CanvasRenderingContext2D;
  countdownTex?: THREE.CanvasTexture;
  lastSec: number;
  lastState: SignalLightState | '';
}

export class SignalVisualController {
  public group = new THREE.Group();
  private heads: GantryHead[] = [];

  private redOnMat = new THREE.MeshStandardMaterial({
    color: 0xff2b2b,
    emissive: new THREE.Color(0xff1e1e),
    emissiveIntensity: 3.2,
    toneMapped: false,
  });
  private amberOnMat = new THREE.MeshStandardMaterial({
    color: 0xffc107,
    emissive: new THREE.Color(0xffb300),
    emissiveIntensity: 3.0,
    toneMapped: false,
  });
  private greenOnMat = new THREE.MeshStandardMaterial({
    color: 0x22e568,
    emissive: new THREE.Color(0x16d959),
    emissiveIntensity: 3.1,
    toneMapped: false,
  });
  private offMat = new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.55 });

  public build(): void {
    this.dispose();
    this.group = new THREE.Group();
    this.heads = [];

    const steelMat = new THREE.MeshStandardMaterial({ color: 0x1d232b, roughness: 0.4, metalness: 0.74 });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x0f1318, roughness: 0.45, metalness: 0.45 });
    const lensGeo = new THREE.SphereGeometry(0.24, 12, 10);
    const hoodGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.28, 12, 1, true, -Math.PI * 0.65, Math.PI * 1.3);

    const addSignalPod = (parent: THREE.Group, x: number, y: number, z: number) => {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.98, 0.46), housingMat);
      pod.position.set(x, y, z);
      parent.add(pod);

      const rLens = new THREE.Mesh(lensGeo, this.offMat);
      rLens.position.set(x, y + 0.56, z + 0.24);
      const aLens = new THREE.Mesh(lensGeo, this.offMat);
      aLens.position.set(x, y, z + 0.24);
      const gLens = new THREE.Mesh(lensGeo, this.offMat);
      gLens.position.set(x, y - 0.56, z + 0.24);

      for (const ly of [y + 0.56, y, y - 0.56]) {
        const hood = new THREE.Mesh(hoodGeo, housingMat);
        hood.rotation.x = Math.PI / 2;
        hood.position.set(x, ly + 0.04, z + 0.3);
        parent.add(hood);
      }

      parent.add(rLens, aLens, gLens);
      return { rLens, aLens, gLens };
    };

    for (const node of WORLD_NODES) {
      if (node.kind !== 'signal' && node.kind !== 'square') continue;
      const isSq = node.kind === 'square';
      const dist = isSq ? (node.squareRadius || 28) + 4.5 : 16.5;

      const connected = WORLD_EDGES.filter((e) => e.from === node.id || e.to === node.id);
      for (const edge of connected) {
        const isFrom = edge.from === node.id;
        const { samples } = getEdgeSpline(edge.id);
        const sp = isFrom ? samples[1] : samples[samples.length - 2];
        const outX = isFrom ? sp.tx : -sp.tx;
        const outZ = isFrom ? sp.tz : -sp.tz;
        const appTx = -outX;
        const appTz = -outZ;
        const yaw = Math.atan2(outX, outZ);

        const gx = node.x + outX * dist;
        const gz = node.z + outZ * dist;

        const gantry = new THREE.Group();
        gantry.position.set(gx, node.y, gz);
        gantry.rotation.y = yaw;

        if (isSq) {
          // Architectural Powder-Coated Portal Truss Gantry with Gussets, Wayfinding Sign & 256x256 Digital Timer
          const span = 16.4;
          [-span * 0.5, span * 0.5].forEach((px, sideIdx) => {
            const flange = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.25, 0.95), steelMat);
            flange.position.set(px, 0.125, 0);
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 7.0, 12), steelMat);
            post.position.set(px, 3.5, 0);
            post.castShadow = true;
            const gusset = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 0.22), steelMat);
            gusset.position.set(px + (sideIdx === 0 ? 0.85 : -0.85), 5.95, 0);
            gusset.rotation.z = sideIdx === 0 ? -0.78 : 0.78;
            gantry.add(flange, post, gusset);
          });

          const mainBeam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.9, 0.55, 0.62), steelMat);
          mainBeam.position.set(0, 6.85, 0);
          mainBeam.castShadow = true;
          const upperCord = new THREE.Mesh(new THREE.BoxGeometry(span + 0.5, 0.18, 0.45), steelMat);
          upperCord.position.set(0, 7.35, 0);
          gantry.add(mainBeam, upperCord);

          // Overhead illuminated green district signboard
          const signMesh = new THREE.Mesh(
            new THREE.PlaneGeometry(5.6, 1.2),
            new THREE.MeshBasicMaterial({
              map: getDistrictSignTexture(node.name),
              toneMapped: false,
            })
          );
          signMesh.position.set(3.8, 6.1, 0.34);
          gantry.add(signMesh);

          const { rLens, aLens, gLens } = addSignalPod(gantry, -3.8, 5.75, 0);

          // High-resolution 256x256 digital LED countdown screen
          const cv = document.createElement('canvas');
          cv.width = 256;
          cv.height = 256;
          const ctx = cv.getContext('2d')!;
          const tex = new THREE.CanvasTexture(cv);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;

          const frame = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.8, 0.36), housingMat);
          frame.position.set(-0.6, 5.75, 0.08);
          const timerPanel = new THREE.Mesh(
            new THREE.PlaneGeometry(2.0, 1.6),
            new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
          );
          timerPanel.position.set(-0.6, 5.75, 0.28);
          gantry.add(frame, timerPanel);

          this.heads.push({
            nodeId: node.id,
            tx: appTx,
            tz: appTz,
            redMesh: rLens,
            amberMesh: aLens,
            greenMesh: gLens,
            countdownCtx: ctx,
            countdownTex: tex,
            lastSec: -1,
            lastState: '',
          });
        } else {
          // Arterial Smart Cantilever Mast with Base Flange, Gusset & Hooded Signal Pod
          const flange = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.22, 0.75), steelMat);
          flange.position.set(-7.6, 0.11, 0);
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 6.4, 10), steelMat);
          post.position.set(-7.6, 3.2, 0);
          post.castShadow = true;
          const arm = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.24, 0.24), steelMat);
          arm.position.set(-4.8, 6.05, 0);
          const gusset = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.8, 0.16), steelMat);
          gusset.position.set(-6.9, 5.35, 0);
          gusset.rotation.z = -0.78;
          gantry.add(flange, post, arm, gusset);

          const { rLens, aLens, gLens } = addSignalPod(gantry, -3.2, 5.25, 0);

          this.heads.push({
            nodeId: node.id,
            tx: appTx,
            tz: appTz,
            redMesh: rLens,
            amberMesh: aLens,
            greenMesh: gLens,
            lastSec: -1,
            lastState: '',
          });
        }

        this.group.add(gantry);
      }
    }
  }

  public update(simTime: number, cycleSpeed: number): void {
    for (const h of this.heads) {
      const res = getSignalState(h.nodeId, h.tx, h.tz, simTime, cycleSpeed);
      if (res.state !== h.lastState) {
        h.lastState = res.state;
        h.redMesh.material = res.state === 'stop' ? this.redOnMat : this.offMat;
        h.amberMesh.material = res.state === 'slow' ? this.amberOnMat : this.offMat;
        h.greenMesh.material = res.state === 'go' ? this.greenOnMat : this.offMat;
      }

      if (h.countdownCtx && h.countdownTex && res.countdown !== h.lastSec) {
        h.lastSec = res.countdown;
        const ctx = h.countdownCtx;
        ctx.fillStyle = '#05080f';
        ctx.fillRect(0, 0, 256, 256);

        const col = res.state === 'go' ? '#4ade80' : res.state === 'slow' ? '#fbbf24' : '#f87171';
        ctx.strokeStyle = col;
        ctx.lineWidth = 8;
        ctx.strokeRect(8, 8, 240, 240);

        ctx.fillStyle = col;
        ctx.font = 'bold 126px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(res.countdown).padStart(2, '0'), 128, 114);

        ctx.font = 'bold 34px Inter, sans-serif';
        ctx.fillText(res.state === 'go' ? 'PROCEED' : res.state === 'slow' ? 'YIELD' : 'HOLD', 128, 206);
        h.countdownTex.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    this.heads.forEach((h) => h.countdownTex?.dispose());
    this.heads = [];
  }
}
