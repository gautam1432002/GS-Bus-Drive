import * as THREE from 'three';
import { WORLD_EDGES, WORLD_NODES, getEdgeSpline } from './WorldGraph';

export type SignalLightState = 'go' | 'slow' | 'stop';

export interface SignalQueryResult {
  state: SignalLightState;
  countdown: number;
  nodeName: string;
  isSquare: boolean;
}

/**
 * Multi-phase synchronized signal timing with green-wave offsets and All-Red clearance.
 * Phase A (NS-dominant |angle| < PI/4 or > 3PI/4): Green -> Amber -> All-Red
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

  // Deterministic green-wave phase offset based on spatial coordinates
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

  private redOnMat = new THREE.MeshStandardMaterial({ color: 0xff2b2b, emissive: new THREE.Color(0xff1e1e), emissiveIntensity: 2.6 });
  private amberOnMat = new THREE.MeshStandardMaterial({ color: 0xffc107, emissive: new THREE.Color(0xffb300), emissiveIntensity: 2.5 });
  private greenOnMat = new THREE.MeshStandardMaterial({ color: 0x22e568, emissive: new THREE.Color(0x16d959), emissiveIntensity: 2.5 });
  private offMat = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.5 });

  public build(): void {
    this.dispose();
    this.group = new THREE.Group();
    this.heads = [];

    const steelMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.42, metalness: 0.72 });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x11151a, roughness: 0.45, metalness: 0.4 });
    const lensGeo = new THREE.SphereGeometry(0.24, 10, 8);

    for (const node of WORLD_NODES) {
      if (node.kind !== 'signal' && node.kind !== 'square') continue;
      const isSq = node.kind === 'square';
      const dist = isSq ? (node.squareRadius || 28) + 4.5 : 16.5;

      const connected = WORLD_EDGES.filter((e) => e.from === node.id || e.to === node.id);
      for (const edge of connected) {
        const isFrom = edge.from === node.id;
        const { samples } = getEdgeSpline(edge.id);
        const sp = isFrom ? samples[1] : samples[samples.length - 2];
        // Vector pointing OUT from node along approach
        const outX = isFrom ? sp.tx : -sp.tx;
        const outZ = isFrom ? sp.tz : -sp.tz;
        // Approach travel direction INTO the node is (-outX, -outZ)
        const appTx = -outX;
        const appTz = -outZ;
        const yaw = Math.atan2(outX, outZ);

        const gx = node.x + outX * dist;
        const gz = node.z + outZ * dist;

        const gantry = new THREE.Group();
        gantry.position.set(gx, node.y, gz);
        gantry.rotation.y = yaw;

        if (isSq) {
          // Stylish powder-coated arched steel overhead gantry with digital countdown display
          const span = 15.5;
          [-span * 0.5, span * 0.5].forEach((px) => {
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 6.8, 10), steelMat);
            post.position.set(px, 3.4, 0);
            post.castShadow = true;
            gantry.add(post);
          });
          const truss = new THREE.Mesh(new THREE.BoxGeometry(span + 0.8, 0.52, 0.58), steelMat);
          truss.position.set(0, 6.6, 0);
          truss.castShadow = true;
          gantry.add(truss);

          // Glowing LED signal pod
          const pod = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.9, 0.45), housingMat);
          pod.position.set(-2.6, 5.5, 0);
          gantry.add(pod);

          const rLens = new THREE.Mesh(lensGeo, this.offMat);
          rLens.position.set(-2.6, 6.05, 0.24);
          const aLens = new THREE.Mesh(lensGeo, this.offMat);
          aLens.position.set(-2.6, 5.5, 0.24);
          const gLens = new THREE.Mesh(lensGeo, this.offMat);
          gLens.position.set(-2.6, 4.95, 0.24);
          gantry.add(rLens, aLens, gLens);

          // Real-time glowing digital countdown screen
          const cv = document.createElement('canvas');
          cv.width = 128;
          cv.height = 64;
          const ctx = cv.getContext('2d')!;
          const tex = new THREE.CanvasTexture(cv);
          tex.colorSpace = THREE.SRGBColorSpace;
          const timerPanel = new THREE.Mesh(
            new THREE.PlaneGeometry(2.1, 1.05),
            new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
          );
          timerPanel.position.set(0.6, 5.6, 0.32);
          gantry.add(timerPanel);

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
          // Arterial Smart Cantilever Mast
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 6.2, 8), steelMat);
          post.position.set(-7.6, 3.1, 0);
          post.castShadow = true;
          const arm = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.2, 0.2), steelMat);
          arm.position.set(-4.8, 5.9, 0);
          const pod = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.85, 0.42), housingMat);
          pod.position.set(-3.2, 5.2, 0);
          gantry.add(post, arm, pod);

          const rLens = new THREE.Mesh(lensGeo, this.offMat);
          rLens.position.set(-3.2, 5.75, 0.22);
          const aLens = new THREE.Mesh(lensGeo, this.offMat);
          aLens.position.set(-3.2, 5.2, 0.22);
          const gLens = new THREE.Mesh(lensGeo, this.offMat);
          gLens.position.set(-3.2, 4.65, 0.22);
          gantry.add(rLens, aLens, gLens);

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
        ctx.fillStyle = '#090d14';
        ctx.fillRect(0, 0, 128, 64);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 4;
        ctx.strokeRect(2, 2, 124, 60);
        ctx.fillStyle =
          res.state === 'go' ? '#4ade80' : res.state === 'slow' ? '#fbbf24' : '#f87171';
        ctx.font = 'bold 42px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(res.countdown).padStart(2, '0'), 64, 34);
        h.countdownTex.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    this.heads.forEach((h) => h.countdownTex?.dispose());
    this.heads = [];
  }
}
