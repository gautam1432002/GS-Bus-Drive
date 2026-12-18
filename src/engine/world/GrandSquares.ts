import * as THREE from 'three';
import { MaterialLibrary } from '../materials/MaterialLibrary';
import { createWaterMaterial, WaterUniforms } from '../shaders/WaterShader';
import { createLabelSprite } from './DistrictBuildings';
import { WORLD_NODES } from './WorldGraph';

export interface GrandSquaresResult {
  group: THREE.Group;
  waterUniforms: WaterUniforms[];
  kineticObjects: THREE.Object3D[];
}

let CLOCK_FACE_TEX: THREE.CanvasTexture | null = null;
function getClockFaceTexture(): THREE.CanvasTexture {
  if (CLOCK_FACE_TEX) return CLOCK_FACE_TEX;
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#fff9e6';
  ctx.beginPath();
  ctx.arc(128, 128, 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 10;
  ctx.stroke();

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate(a);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-3.5, -104, 7, i % 3 === 0 ? 22 : 12);
    ctx.restore();
  }

  // Clock hands (10:10 iconic pose)
  ctx.strokeStyle = '#0f172a';
  ctx.lineCap = 'round';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(80, 96);
  ctx.stroke();

  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(128, 128);
  ctx.lineTo(186, 78);
  ctx.stroke();

  ctx.fillStyle = '#d97706';
  ctx.beginPath();
  ctx.arc(128, 128, 9, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  CLOCK_FACE_TEX = tex;
  return tex;
}

let RADIAL_PLAZA_TEX: THREE.CanvasTexture | null = null;
function getRadialPlazaTexture(): THREE.CanvasTexture {
  if (RADIAL_PLAZA_TEX) return RADIAL_PLAZA_TEX;
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 512;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#cfc8ba';
  ctx.fillRect(0, 0, 512, 512);

  for (let r = 240; r >= 40; r -= 40) {
    ctx.strokeStyle = r % 80 === 0 ? '#8c8578' : '#aba496';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(108,100,90,0.45)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(256 + Math.cos(a) * 40, 256 + Math.sin(a) * 40);
    ctx.lineTo(256 + Math.cos(a) * 250, 256 + Math.sin(a) * 250);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.userData = { shared: true };
  RADIAL_PLAZA_TEX = tex;
  return tex;
}

export function buildGrandSquares(): GrandSquaresResult {
  const group = new THREE.Group();
  const waterUniforms: WaterUniforms[] = [];
  const kineticObjects: THREE.Object3D[] = [];

  const asphaltMat = MaterialLibrary.getRoadMaterial('urban', 2.4, 2.4);
  asphaltMat.polygonOffset = true;
  asphaltMat.polygonOffsetFactor = -1;
  asphaltMat.polygonOffsetUnits = -1;

  const concreteMat = MaterialLibrary.getConcreteMaterial(2, 2, 0xd4cfc4);
  const plazaStoneMat = new THREE.MeshStandardMaterial({
    map: getRadialPlazaTexture(),
    roughness: 0.78,
    metalness: 0.04,
  });
  const graniteMat = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.55, metalness: 0.15 });
  const marbleMat = new THREE.MeshStandardMaterial({ color: 0xe6e1d6, roughness: 0.42, metalness: 0.08 });
  const kerbMat = new THREE.MeshStandardMaterial({ color: 0x9e988e, roughness: 0.8 });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x3f783a, roughness: 0.88 });
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x2f6336, roughness: 0.82 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x563d28, roughness: 0.9 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c5838, roughness: 0.72 });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: 0xc99635, roughness: 0.26, metalness: 0.84 });
  const chromeMat = MaterialLibrary.getRimMaterial('chrome');
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x222a35, roughness: 0.36, metalness: 0.78 });

  const cyanGlowMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: new THREE.Color(0x0ea5e9),
    emissiveIntensity: 2.4,
    toneMapped: false,
  });
  const warmGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 2.2,
    toneMapped: false,
  });
  const clockFaceMat = new THREE.MeshBasicMaterial({
    map: getClockFaceTexture(),
    toneMapped: false,
  });

  const laneRingMat = new THREE.MeshBasicMaterial({
    color: 0xf4f0dc,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  for (const node of WORLD_NODES) {
    if (node.kind !== 'square') continue;
    const outerR = node.squareRadius || 28;
    const islandR = Math.round(outerR * 0.36);

    const sq = new THREE.Group();
    sq.position.set(node.x, node.y, node.z);

    // 1. Paved roundabout apron cleanly above incoming roads (top at +0.01)
    const apron = new THREE.Mesh(new THREE.CylinderGeometry(outerR, outerR + 0.6, 0.02, 56), asphaltMat);
    apron.position.y = 0.0;
    apron.receiveShadow = true;
    sq.add(apron);

    // Outer dashed yield line + concentric circulatory lane divider at +0.045m
    const laneRing = new THREE.Mesh(
      new THREE.RingGeometry(islandR + 6.6, islandR + 7.0, 56),
      laneRingMat
    );
    laneRing.rotation.x = -Math.PI / 2;
    laneRing.position.y = 0.045;
    sq.add(laneRing);

    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(outerR - 0.8, outerR - 0.45, 56),
      laneRingMat
    );
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.045;
    sq.add(outerRing);

    // 2. Stepped Central Island Kerb + Radial Stone Plaza Deck + Turf Border
    const kerb = new THREE.Mesh(new THREE.CylinderGeometry(islandR, islandR + 0.42, 0.28, 48), kerbMat);
    kerb.position.y = 0.14;
    kerb.receiveShadow = true;
    sq.add(kerb);

    const plazaDeck = new THREE.Mesh(
      new THREE.CylinderGeometry(islandR - 0.45, islandR - 0.45, 0.32, 48),
      plazaStoneMat
    );
    plazaDeck.position.y = 0.16;
    plazaDeck.receiveShadow = true;
    sq.add(plazaDeck);

    const gardenRing = new THREE.Mesh(new THREE.RingGeometry(islandR * 0.64, islandR - 1.0, 44), grassMat);
    gardenRing.rotation.x = -Math.PI / 2;
    gardenRing.position.y = 0.34;
    sq.add(gardenRing);

    // Perimeter Warm Illuminated Bollards + Shrubs + Benches around the plaza ring
    const perimeterItems = 8;
    for (let i = 0; i < perimeterItems; i++) {
      const a = (i / perimeterItems) * Math.PI * 2;
      const bx = Math.cos(a) * (islandR - 0.85);
      const bz = Math.sin(a) * (islandR - 0.85);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.95, 10), steelMat);
      post.position.set(bx, 0.78, bz);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.18, 10), warmGlowMat);
      cap.position.set(bx, 1.28, bz);
      sq.add(post, cap);

      if (i % 2 === 0) {
        // Ornamental trimmed tree/shrub in planter
        const ta = a + Math.PI / perimeterItems;
        const tx = Math.cos(ta) * (islandR - 2.1);
        const tz = Math.sin(ta) * (islandR - 2.1);
        const planter = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.42, 12), graniteMat);
        planter.position.set(tx, 0.52, tz);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 2.2, 8), trunkMat);
        trunk.position.set(tx, 1.7, tz);
        trunk.castShadow = true;
        const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(1.45, 1), foliageMat);
        canopy.position.set(tx, 3.3, tz);
        canopy.castShadow = true;
        sq.add(planter, trunk, canopy);
      } else {
        // Plaza wood-and-steel bench facing monument
        const ba = a + Math.PI / perimeterItems;
        const bnx = Math.cos(ba) * (islandR - 2.3);
        const bnz = Math.sin(ba) * (islandR - 2.3);
        const bench = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.12, 0.56), woodMat);
        bench.position.set(bnx, 0.72, bnz);
        bench.rotation.y = -ba + Math.PI / 2;
        sq.add(bench);
      }
    }

    // 3. Distinct Landmark Architecture per Grand Square Theme
    if (node.squareTheme === 'clock') {
      // Multi-tiered granite plinth + Modernist Illuminated Clock Obelisk + 4 Clock Faces
      const base1 = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 4.3, 0.9, 8), graniteMat);
      base1.position.y = 0.76;
      base1.receiveShadow = true;
      const base2 = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 3.2, 1.8, 8), marbleMat);
      base2.position.y = 2.05;
      base2.castShadow = true;

      const tower = new THREE.Mesh(new THREE.BoxGeometry(2.35, 14.5, 2.35), graniteMat);
      tower.position.y = 10.0;
      tower.castShadow = true;

      // Vertical brass/bronze corner ribs + illuminated accent strip
      [-1.18, 1.18].forEach((cx) => {
        [-1.18, 1.18].forEach((cz) => {
          const rib = new THREE.Mesh(new THREE.BoxGeometry(0.18, 14.8, 0.18), bronzeMat);
          rib.position.set(cx, 10.0, cz);
          sq.add(rib);
        });
      });

      const belfry = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.65, 2.8), bronzeMat);
      belfry.position.y = 16.5;
      const crown = new THREE.Mesh(new THREE.ConeGeometry(1.85, 4.4, 4), bronzeMat);
      crown.position.y = 19.0;
      crown.rotation.y = Math.PI / 4;
      crown.castShadow = true;
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), warmGlowMat);
      beacon.position.y = 21.35;
      sq.add(base1, base2, tower, belfry, crown, beacon);

      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        const bezel = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.08, 0.18, 24), bronzeMat);
        bezel.rotation.x = Math.PI / 2;
        bezel.rotation.z = ang;
        bezel.position.set(Math.sin(ang) * 1.18, 14.2, Math.cos(ang) * 1.18);

        const face = new THREE.Mesh(new THREE.CircleGeometry(0.95, 24), clockFaceMat);
        face.rotation.y = ang;
        face.position.set(Math.sin(ang) * 1.28, 14.2, Math.cos(ang) * 1.28);

        const slit = new THREE.Mesh(new THREE.BoxGeometry(0.18, 7.6, 0.08), warmGlowMat);
        slit.rotation.y = ang;
        slit.position.set(Math.sin(ang) * 1.19, 8.2, Math.cos(ang) * 1.19);
        sq.add(bezel, face, slit);
      }
    } else if (node.squareTheme === 'fountain') {
      // Tiered Marble Circular Basin + Curved Balustrade + GLSL Water + Jet Plumes + Uplights
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(7.3, 7.6, 0.4, 40), graniteMat);
      plinth.position.y = 0.42;
      const basinWall = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.0, 0.85, 40), marbleMat);
      basinWall.position.y = 0.85;
      basinWall.castShadow = true;

      const water = createWaterMaterial(0.5);
      waterUniforms.push(water.uniforms);
      const waterDisc = new THREE.Mesh(new THREE.CircleGeometry(6.4, 40), water.material);
      waterDisc.rotation.x = -Math.PI / 2;
      waterDisc.position.y = 1.18;

      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 2.2, 20), marbleMat);
      pedestal.position.y = 1.9;
      const bowl1 = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 1.3, 0.7, 28), bronzeMat);
      bowl1.position.y = 3.0;
      const upperStem = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, 1.8, 18), marbleMat);
      upperStem.position.y = 4.1;
      const bowl2 = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 0.6, 0.5, 24), bronzeMat);
      bowl2.position.y = 5.0;

      const centerPlume = new THREE.Mesh(new THREE.ConeGeometry(0.55, 4.4, 14), cyanGlowMat);
      centerPlume.position.y = 7.1;

      sq.add(plinth, basinWall, waterDisc, pedestal, bowl1, upperStem, bowl2, centerPlume);

      // 8 angled outer water jets + submerged uplights
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const uplight = new THREE.Mesh(
          new THREE.CylinderGeometry(0.2, 0.2, 0.12, 10),
          i % 2 === 0 ? cyanGlowMat : warmGlowMat
        );
        uplight.position.set(Math.cos(a) * 4.4, 1.16, Math.sin(a) * 4.4);

        const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.22, 2.6, 8), cyanGlowMat);
        jet.position.set(Math.cos(a) * 4.4, 2.2, Math.sin(a) * 4.4);
        jet.rotation.z = Math.cos(a) * 0.38;
        jet.rotation.x = -Math.sin(a) * 0.38;
        sq.add(uplight, jet);
      }
    } else if (node.squareTheme === 'arch') {
      // Tech Metro Square — Double Intersecting Stainless Steel Arches + Kinetic Ring + Glass Totems
      const terrace = new THREE.Mesh(new THREE.CylinderGeometry(islandR * 0.58, islandR * 0.64, 0.65, 6), graniteMat);
      terrace.position.y = 0.58;
      const grassTop = new THREE.Mesh(new THREE.CylinderGeometry(islandR * 0.52, islandR * 0.52, 0.68, 6), grassMat);
      grassTop.position.y = 0.61;
      sq.add(terrace, grassTop);

      const arch1 = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.44, 14, 36, Math.PI), chromeMat);
      arch1.position.y = 0.6;
      arch1.rotation.y = Math.PI * 0.18;
      arch1.castShadow = true;

      const arch2 = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.36, 14, 36, Math.PI), steelMat);
      arch2.position.y = 0.6;
      arch2.rotation.y = -Math.PI * 0.32;
      arch2.castShadow = true;

      const kineticRing = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.14, 12, 32), cyanGlowMat);
      kineticRing.position.y = 4.6;
      sq.add(arch1, arch2, kineticRing);
      kineticObjects.push(kineticRing);

      // 4 sleek glass data pylons
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.55, 3.4, 0.22), steelMat);
        pylon.position.set(Math.cos(a) * 5.2, 2.0, Math.sin(a) * 5.2);
        pylon.rotation.y = -a;
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.8, 0.26), cyanGlowMat);
        strip.position.copy(pylon.position);
        strip.rotation.copy(pylon.rotation);
        sq.add(pylon, strip);
      }
    } else {
      // Commercial Grand Circle — Sculptural Bronze Globe & Orbital Rings on Basalt Pedestal
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 1.4, 16), graniteMat);
      plinth.position.y = 0.95;
      plinth.receiveShadow = true;
      const column = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.7, 3.6, 16), steelMat);
      column.position.y = 3.4;
      column.castShadow = true;

      const orbGroup = new THREE.Group();
      orbGroup.position.y = 7.4;
      const globe = new THREE.Mesh(new THREE.SphereGeometry(1.85, 24, 18), bronzeMat);
      globe.castShadow = true;
      const ringA = new THREE.Mesh(new THREE.TorusGeometry(2.75, 0.12, 12, 36), warmGlowMat);
      ringA.rotation.x = 0.55;
      const ringB = new THREE.Mesh(new THREE.TorusGeometry(3.25, 0.09, 10, 36), chromeMat);
      ringB.rotation.x = -0.65;
      ringB.rotation.y = 0.45;
      orbGroup.add(globe, ringA, ringB);

      sq.add(plinth, column, orbGroup);
      kineticObjects.push(orbGroup);
    }

    const lbl = createLabelSprite(node.name, 19, '#fef08a', '#0f172a');
    lbl.position.set(0, node.squareTheme === 'clock' ? 23.5 : 15.5, 0);
    sq.add(lbl);

    group.add(sq);
  }

  return { group, waterUniforms, kineticObjects };
}
