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

export function buildGrandSquares(): GrandSquaresResult {
  const group = new THREE.Group();
  const waterUniforms: WaterUniforms[] = [];
  const kineticObjects: THREE.Object3D[] = [];

  const asphaltMat = MaterialLibrary.getRoadMaterial('urban', 2.4, 2.4);
  const concreteMat = MaterialLibrary.getConcreteMaterial(2, 2, 0xd4cfc4);
  const kerbMat = new THREE.MeshStandardMaterial({ color: 0xa6a198, roughness: 0.8 });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x457d3e, roughness: 0.9 });
  const bronzeMat = new THREE.MeshStandardMaterial({ color: 0xc29338, roughness: 0.28, metalness: 0.82 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x242c36, roughness: 0.35, metalness: 0.78 });
  const cyanGlowMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x0ea5e9),
    emissiveIntensity: 1.9,
  });
  const warmGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    emissive: new THREE.Color(0xf59e0b),
    emissiveIntensity: 1.8,
  });

  for (const node of WORLD_NODES) {
    if (node.kind !== 'square') continue;
    const outerR = node.squareRadius || 28;
    const islandR = Math.round(outerR * 0.36); // 10..11.5m central architectural plaza island

    const sq = new THREE.Group();
    sq.position.set(node.x, node.y, node.z);

    // Paved roundabout apron
    const apron = new THREE.Mesh(new THREE.CylinderGeometry(outerR, outerR + 0.8, 0.09, 48), asphaltMat);
    apron.position.y = 0.025; // top at 0.07
    apron.receiveShadow = true;
    sq.add(apron);

    // Concentric lane divider ring
    const laneRing = new THREE.Mesh(
      new THREE.RingGeometry(islandR + 6.8, islandR + 7.18, 48),
      new THREE.MeshBasicMaterial({
        color: 0xf4f0dc,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    laneRing.rotation.x = -Math.PI / 2;
    laneRing.position.y = 0.088;
    sq.add(laneRing);

    // Chamfered concrete kerb & central island
    const kerb = new THREE.Mesh(new THREE.CylinderGeometry(islandR, islandR + 0.45, 0.4, 40), kerbMat);
    kerb.position.y = 0.2;
    kerb.receiveShadow = true;
    sq.add(kerb);

    const plazaDeck = new THREE.Mesh(new THREE.CylinderGeometry(islandR - 0.5, islandR - 0.5, 0.44, 40), concreteMat);
    plazaDeck.position.y = 0.22;
    plazaDeck.receiveShadow = true;
    sq.add(plazaDeck);

    const gardenRing = new THREE.Mesh(new THREE.RingGeometry(islandR * 0.58, islandR - 1.1, 36), grassMat);
    gardenRing.rotation.x = -Math.PI / 2;
    gardenRing.position.y = 0.45;
    sq.add(gardenRing);

    // Distinct central architectural monument per theme
    if (node.squareTheme === 'clock') {
      // Tiered Stone Pedestal + Illuminated Modern Clock Obelisk
      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.2, 2.2, 8), concreteMat);
      base.position.y = 1.4;
      base.castShadow = true;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(2.4, 14, 2.4), steelMat);
      tower.position.y = 9.2;
      tower.castShadow = true;
      const crown = new THREE.Mesh(new THREE.ConeGeometry(2.0, 3.8, 4), bronzeMat);
      crown.position.y = 18.1;
      crown.rotation.y = Math.PI / 4;
      sq.add(base, tower, crown);

      // 4 glowing clock faces
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        const face = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.14, 20), warmGlowMat);
        face.rotation.x = Math.PI / 2;
        face.rotation.z = ang;
        face.position.set(Math.sin(ang) * 1.24, 13.5, Math.cos(ang) * 1.24);
        sq.add(face);
      }
    } else if (node.squareTheme === 'fountain') {
      // Animated Tiered GLSL Fountain with Uplights
      const basin = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.2, 0.75, 36), concreteMat);
      basin.position.y = 0.6;
      basin.castShadow = true;
      const water = createWaterMaterial(0.45);
      waterUniforms.push(water.uniforms);
      const waterDisc = new THREE.Mesh(new THREE.CircleGeometry(6.3, 36), water.material);
      waterDisc.rotation.x = -Math.PI / 2;
      waterDisc.position.y = 1.0;
      const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 1.2, 1.8, 24), bronzeMat);
      tier1.position.y = 1.8;
      const jet = new THREE.Mesh(new THREE.ConeGeometry(0.55, 4.5, 12), cyanGlowMat);
      jet.position.y = 4.6;
      sq.add(basin, waterDisc, tier1, jet);
    } else if (node.squareTheme === 'arch') {
      // Kinetic Steel Arch & Rotating Cyber Ring
      const arch = new THREE.Mesh(new THREE.TorusGeometry(6.2, 0.48, 12, 32, Math.PI), steelMat);
      arch.position.y = 0.45;
      arch.castShadow = true;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.14, 10, 28), cyanGlowMat);
      ring.position.y = 4.2;
      sq.add(arch, ring);
      kineticObjects.push(ring);
    } else {
      // Commercial Grand Circle — Sculptural Bronze Spire
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.0, 1.6, 12), concreteMat);
      plinth.position.y = 1.1;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(1.4, 10.5, 6), bronzeMat);
      spire.position.y = 7.1;
      spire.castShadow = true;
      const halo = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.12, 10, 28), warmGlowMat);
      halo.position.y = 6.2;
      halo.rotation.x = 0.4;
      sq.add(plinth, spire, halo);
      kineticObjects.push(halo);
    }

    const lbl = createLabelSprite(node.name, 18, '#fef08a', '#0f172a');
    lbl.position.set(0, 19, 0);
    sq.add(lbl);

    group.add(sq);
  }

  return { group, waterUniforms, kineticObjects };
}
