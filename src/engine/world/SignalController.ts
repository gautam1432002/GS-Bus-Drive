import * as THREE from 'three';
import { ROAD_CLASS_SPECS } from '../../store/constants';
import { WORLD_EDGES, WORLD_NODES, getEdgeSpline } from './WorldGraph';

export type SignalLightState = 'go' | 'slow' | 'stop';

export interface SignalQueryResult {
  state: SignalLightState;
  countdown: number;
  nodeName: string;
  isSquare: boolean;
}

const STREET_BLADES: Record<string, string> = {
  downtown: 'CENTRAL BLVD',
  commercial: 'MARKET AVE',
  tech: 'TECH CORRIDOR PKWY',
  waterfront: 'BAYVIEW PKWY',
  residential: 'OAKWOOD BLVD',
  industrial: 'LOGISTICS HWY',
  suburban: 'WESTFIELD DR',
};

const STREET_BLADE_CACHE = new Map<string, THREE.CanvasTexture>();
function getStreetBladeTexture(title: string): THREE.CanvasTexture {
  const existing = STREET_BLADE_CACHE.get(title);
  if (existing) return existing;
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 96;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#065f46';
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.strokeRect(5, 5, 502, 86);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px Inter, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title.toUpperCase(), 256, 49, 470);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  STREET_BLADE_CACHE.set(title, tex);
  return tex;
}

/**
 * Multi-phase synchronized signal timing with green-wave offsets and All-Red clearance.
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
  redMeshes: THREE.Mesh[];
  amberMeshes: THREE.Mesh[];
  greenMeshes: THREE.Mesh[];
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

    const steelMat = new THREE.MeshStandardMaterial({ color: 0x2a313b, roughness: 0.38, metalness: 0.78 });
    const housingYellowMat = new THREE.MeshStandardMaterial({ color: 0xd99b16, roughness: 0.35, metalness: 0.15 });
    const backplateMat = new THREE.MeshStandardMaterial({ color: 0x0f1318, roughness: 0.5, metalness: 0.3 });
    const lensGeo = new THREE.SphereGeometry(0.22, 12, 10);
    const hoodGeo = new THREE.CylinderGeometry(0.27, 0.27, 0.28, 12, 1, true, -Math.PI * 0.65, Math.PI * 1.3);

    const addAmericanSignalHead = (parent: THREE.Group, x: number, y: number, z: number) => {
      // Matte black backplate frame behind yellow MUTCD signal body + hooded visors
      const backplate = new THREE.Mesh(new THREE.BoxGeometry(0.88, 2.05, 0.08), backplateMat);
      backplate.position.set(x, y, z - 0.12);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.66, 1.85, 0.42), housingYellowMat);
      body.position.set(x, y, z);
      parent.add(backplate, body);

      const rLens = new THREE.Mesh(lensGeo, this.offMat);
      rLens.position.set(x, y + 0.54, z + 0.21);
      const aLens = new THREE.Mesh(lensGeo, this.offMat);
      aLens.position.set(x, y, z + 0.21);
      const gLens = new THREE.Mesh(lensGeo, this.offMat);
      gLens.position.set(x, y - 0.54, z + 0.21);

      for (const ly of [y + 0.54, y, y - 0.54]) {
        const hood = new THREE.Mesh(hoodGeo, backplateMat);
        hood.rotation.x = Math.PI / 2;
        hood.position.set(x, ly + 0.04, z + 0.28);
        parent.add(hood);
      }

      parent.add(rLens, aLens, gLens);
      return { rLens, aLens, gLens };
    };

    for (const node of WORLD_NODES) {
      if (node.kind !== 'signal' && node.kind !== 'square') continue;
      const isSq = node.kind === 'square';
      const dist = isSq ? (node.squareRadius || 28) + 4.5 : 17.5;

      const connected = WORLD_EDGES.filter((e) => e.from === node.id || e.to === node.id);
      for (const edge of connected) {
        const spec = ROAD_CLASS_SPECS[edge.roadClass];
        const isFrom = edge.from === node.id;
        const { samples } = getEdgeSpline(edge.id);
        const sp = isFrom ? samples[1] : samples[samples.length - 2];
        const outX = isFrom ? sp.tx : -sp.tx;
        const outZ = isFrom ? sp.tz : -sp.tz;
        const appTx = -outX;
        const appTz = -outZ;
        const yaw = Math.atan2(outX, outZ);
        const roadHalfW = (spec.lanes * spec.laneWidth + spec.medianWidth) * 0.5;

        const gx = node.x + outX * dist;
        const gz = node.z + outZ * dist;

        const gantry = new THREE.Group();
        gantry.position.set(gx, node.y, gz);
        gantry.rotation.y = yaw;

        // Approaching lanes occupy local -X side (since local +Z points OUT toward oncoming traffic,
        // and facing -Z into the junction puts right-hand curb on local -X!)
        const redMeshes: THREE.Mesh[] = [];
        const amberMeshes: THREE.Mesh[] = [];
        const greenMeshes: THREE.Mesh[] = [];

        if (isSq) {
          // Full-span American Portal Truss over Grand Square approaches
          const span = Math.max(16.5, roadHalfW * 2 + 2.5);
          [-span * 0.5, span * 0.5].forEach((px, sideIdx) => {
            const flange = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.28, 0.95), steelMat);
            flange.position.set(px, 0.14, 0);
            const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 7.1, 12), steelMat);
            post.position.set(px, 3.55, 0);
            post.castShadow = true;
            const gusset = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 0.22), steelMat);
            gusset.position.set(px + (sideIdx === 0 ? 0.85 : -0.85), 6.0, 0);
            gusset.rotation.z = sideIdx === 0 ? -0.78 : 0.78;
            gantry.add(flange, post, gusset);
          });

          const mainBeam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.9, 0.48, 0.54), steelMat);
          mainBeam.position.set(0, 6.85, 0);
          mainBeam.castShadow = true;
          const upperCord = new THREE.Mesh(new THREE.BoxGeometry(span + 0.5, 0.18, 0.42), steelMat);
          upperCord.position.set(0, 7.35, 0);
          gantry.add(mainBeam, upperCord);

          // Green illuminated MUTCD street name blade
          const bladeTitle = STREET_BLADES[edge.district] || node.name;
          const signMesh = new THREE.Mesh(
            new THREE.PlaneGeometry(5.6, 1.05),
            new THREE.MeshBasicMaterial({ map: getStreetBladeTexture(bladeTitle), toneMapped: false })
          );
          signMesh.position.set(3.4, 6.85, 0.3);
          gantry.add(signMesh);

          // Lane-aligned American yellow-and-black signal heads over approaching lanes (left -X)
          const lanesPerSide = spec.lanes / 2;
          for (let l = 0; l < Math.min(2, lanesPerSide); l++) {
            const hx = -(spec.medianWidth * 0.5 + (l + 0.5) * spec.laneWidth);
            const h = addAmericanSignalHead(gantry, hx, 5.45, 0);
            redMeshes.push(h.rLens);
            amberMeshes.push(h.aLens);
            greenMeshes.push(h.gLens);
          }

          // Large 256x256 LED digital countdown screen beside primary signal head
          const cv = document.createElement('canvas');
          cv.width = 256;
          cv.height = 256;
          const ctx = cv.getContext('2d')!;
          const tex = new THREE.CanvasTexture(cv);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;

          const frame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.75, 0.36), backplateMat);
          frame.position.set(-0.6, 5.55, 0.08);
          const timerPanel = new THREE.Mesh(
            new THREE.PlaneGeometry(1.9, 1.55),
            new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
          );
          timerPanel.position.set(-0.6, 5.55, 0.28);
          gantry.add(frame, timerPanel);

          this.heads.push({
            nodeId: node.id,
            tx: appTx,
            tz: appTz,
            redMeshes,
            amberMeshes,
            greenMeshes,
            countdownCtx: ctx,
            countdownTex: tex,
            lastSec: -1,
            lastState: '',
          });
        } else {
          // Modern American Cantilevered Mast-Arm Gantry anchored cleanly on right curb (-X)
          const poleX = -(roadHalfW + 1.4);
          const armLen = Math.min(13.5, roadHalfW + 2.8);

          const basePed = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.55, 8), steelMat);
          basePed.position.set(poleX, 0.27, 0);
          const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 6.9, 12), steelMat);
          mast.position.set(poleX, 3.45, 0);
          mast.castShadow = true;

          // Long horizontal tapered mast arm extending over approaching lanes
          const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.19, armLen, 10), steelMat);
          arm.rotation.z = -Math.PI / 2;
          arm.position.set(poleX + armLen * 0.5, 6.55, 0);
          arm.castShadow = true;
          gantry.add(basePed, mast, arm);

          // Illuminated green MUTCD street name blade along the mast arm
          const bladeTitle = STREET_BLADES[edge.district] || node.name;
          const blade = new THREE.Mesh(
            new THREE.PlaneGeometry(4.4, 0.85),
            new THREE.MeshBasicMaterial({ map: getStreetBladeTexture(bladeTitle), toneMapped: false })
          );
          blade.position.set(poleX + armLen * 0.34, 6.55, 0.22);
          gantry.add(blade);

          // Suspended American yellow-and-black hooded signal heads directly over lanes
          const lanesPerSide = spec.lanes / 2;
          for (let l = 0; l < Math.min(2, lanesPerSide); l++) {
            const hx = -(spec.medianWidth * 0.5 + (l + 0.5) * spec.laneWidth);
            const h = addAmericanSignalHead(gantry, hx, 5.45, 0);
            redMeshes.push(h.rLens);
            amberMeshes.push(h.aLens);
            greenMeshes.push(h.gLens);
          }

          this.heads.push({
            nodeId: node.id,
            tx: appTx,
            tz: appTz,
            redMeshes,
            amberMeshes,
            greenMeshes,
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
        const rMat = res.state === 'stop' ? this.redOnMat : this.offMat;
        const aMat = res.state === 'slow' ? this.amberOnMat : this.offMat;
        const gMat = res.state === 'go' ? this.greenOnMat : this.offMat;
        h.redMeshes.forEach((m) => (m.material = rMat));
        h.amberMeshes.forEach((m) => (m.material = aMat));
        h.greenMeshes.forEach((m) => (m.material = gMat));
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
