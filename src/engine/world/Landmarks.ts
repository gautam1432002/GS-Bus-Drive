import * as THREE from 'three';
import { createLabelSprite } from './DistrictBuildings';
import { Terrain } from './TerrainBuilder';

export interface AnimatedLandmarks {
  group: THREE.Group;
  planeMesh: THREE.Group;
  trainMesh: THREE.Group;
  radarMesh: THREE.Object3D;
  update: (dt: number, simTime: number, pedDensity: number) => void;
}

function buildJet(): THREE.Group {
  const g = new THREE.Group();
  const whiteMat = new THREE.MeshPhysicalMaterial({ color: 0xf4f7fa, roughness: 0.25, clearcoat: 0.9 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x162a3a, roughness: 0.1, metalness: 0.65 });

  const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 30, 16), whiteMat);
  fuselage.rotation.z = Math.PI / 2;
  fuselage.position.y = 3.4;
  fuselage.castShadow = true;

  const nose = new THREE.Mesh(new THREE.SphereGeometry(2.3, 12, 10), whiteMat);
  nose.position.set(15, 3.4, 0);
  const cockpit = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, 2.2), glassMat);
  cockpit.position.set(14.6, 4.4, 0);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.45, 38), whiteMat);
  wing.position.set(0, 3.0, 0);
  wing.castShadow = true;

  const vTail = new THREE.Mesh(new THREE.BoxGeometry(4.8, 7.0, 0.48), tailMat);
  vTail.position.set(-13, 6.5, 0);
  const hTail = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.38, 12), whiteMat);
  hTail.position.set(-13, 4.2, 0);

  g.add(fuselage, nose, cockpit, wing, vTail, hTail);
  return g;
}

export function buildRegionalLandmarks(): AnimatedLandmarks {
  const group = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x262f3a, roughness: 0.45, metalness: 0.65 });
  const concMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.78 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1c3d52, roughness: 0.12, metalness: 0.55 });
  const walkMat = new THREE.MeshStandardMaterial({ color: 0xbab7ae, roughness: 0.85 });

  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, p: THREE.Group = group) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = h > 0.5;
    m.receiveShadow = true;
    p.add(m);
    return m;
  };

  /* ---- REGIONAL AIRPORT (North beyond Bypass at x=360, z=-960) ---- */
  const apX = 360;
  const apZ = -960;
  const apY = Terrain.getTerrainHeight(apX, apZ);
  const apGroup = new THREE.Group();
  apGroup.position.set(apX, apY, apZ);

  box(170, 0.14, 70, new THREE.MeshStandardMaterial({ color: 0x4b525a, roughness: 0.88 }), 0, 0.08, 0, apGroup);
  box(620, 0.14, 38, new THREE.MeshStandardMaterial({ color: 0x262b30, roughness: 0.9 }), 0, 0.08, -72, apGroup);
  box(540, 0.04, 1.0, new THREE.MeshBasicMaterial({ color: 0xf8fafc }), 0, 0.18, -72, apGroup);
  box(120, 14, 24, new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35 }), 0, 7.2, 22, apGroup);
  box(130, 1.0, 32, new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.4 }), 0, 14.8, 22, apGroup);

  const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 44, 16), concMat);
  tower.position.set(78, 22, 16);
  tower.castShadow = true;
  apGroup.add(tower);
  box(10, 6.2, 10, glassMat, 78, 47, 16, apGroup);

  const radarMesh = new THREE.Mesh(
    new THREE.BoxGeometry(6.5, 1.2, 0.4),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.7, roughness: 0.3 })
  );
  radarMesh.position.set(78, 51.5, 16);
  apGroup.add(radarMesh);

  const airLabel = createLabelSprite('Regional Airport', 28);
  airLabel.position.set(0, 26, 22);
  apGroup.add(airLabel);

  const planeMesh = buildJet();
  planeMesh.position.set(-180, 0.4, -72);
  apGroup.add(planeMesh);

  [-40, 40].forEach((px) => {
    const parked = buildJet();
    parked.position.set(px, 0, -14);
    parked.rotation.y = -Math.PI / 2;
    apGroup.add(parked);
  });
  group.add(apGroup);

  /* ---- METRO RAILWAY STATION (South at x=-280, z=910) ---- */
  const rsX = -280;
  const rsZ = 910;
  const rsY = Terrain.getTerrainHeight(rsX, rsZ);
  const rsGroup = new THREE.Group();
  rsGroup.position.set(rsX, rsY, rsZ);

  box(82, 16, 28, new THREE.MeshStandardMaterial({ color: 0xb5654a, roughness: 0.75 }), 0, 8.2, 0, rsGroup);
  box(10, 32, 10, new THREE.MeshStandardMaterial({ color: 0x9b4d37, roughness: 0.75 }), 46, 16, 0, rsGroup);
  box(250, 1, 16, walkMat, 0, 0.5, 42, rsGroup);
  box(230, 0.5, 14, new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.45 }), 0, 7.2, 42, rsGroup);
  for (let i = 0; i < 8; i++) {
    box(0.5, 6.8, 0.5, steelMat, -98 + i * 28, 3.6, 42, rsGroup);
  }
  box(1200, 0.2, 18, new THREE.MeshStandardMaterial({ color: 0x6b6458, roughness: 0.9 }), 0, 0.1, 62, rsGroup);
  [56, 58].forEach((rz) => {
    box(1200, 0.3, 0.4, new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.4, metalness: 0.65 }), 0, 0.35, rz, rsGroup);
  });

  const railLabel = createLabelSprite('Central Railway Station', 24);
  railLabel.position.set(0, 23, 0);
  rsGroup.add(railLabel);

  const trainMesh = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    box(18, 5.6, 5, new THREE.MeshStandardMaterial({ color: i === 0 || i === 5 ? 0x1e3a5f : 0xc0392b, roughness: 0.38 }), i * 19.5, 3.5, 0, trainMesh);
    box(16.5, 1.4, 5.12, glassMat, i * 19.5, 4.1, 0, trainMesh);
  }
  trainMesh.position.set(-340, 0, 57);
  rsGroup.add(trainMesh);
  group.add(rsGroup);

  /* ---- SPORTS STADIUM (x=-480, z=-410) ---- */
  const stX = -480;
  const stZ = -410;
  const stY = Terrain.getTerrainHeight(stX, stZ);
  const stadiumApron = new THREE.Mesh(
    new THREE.CylinderGeometry(46, 47, 0.35, 36),
    walkMat
  );
  stadiumApron.position.set(stX, stY + 0.05, stZ);
  stadiumApron.receiveShadow = true;
  const stadiumBowl = new THREE.Mesh(
    new THREE.CylinderGeometry(36, 30, 14, 32, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.65, side: THREE.DoubleSide })
  );
  stadiumBowl.position.set(stX, stY + 7.2, stZ);
  stadiumBowl.castShadow = true;
  const pitch = new THREE.Mesh(
    new THREE.CylinderGeometry(29.5, 29.5, 0.3, 32),
    new THREE.MeshStandardMaterial({ color: 0x3b8c42, roughness: 0.9 })
  );
  pitch.position.set(stX, stY + 0.35, stZ);
  const stLbl = createLabelSprite('Metro Stadium', 20);
  stLbl.position.set(stX, stY + 20, stZ);
  group.add(stadiumApron, stadiumBowl, pitch, stLbl);

  /* ---- SIDEWALK PEDESTRIANS ---- */
  const pedestrians: { mesh: THREE.Group; originX: number; originZ: number; phase: number; axis: 0 | 1 }[] = [];
  const shirtPalette = [0xe63946, 0x2563eb, 0x059669, 0xd97706, 0x7c3aed, 0xf43f5e];
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe4b892, roughness: 0.8 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });

  for (let i = 0; i < 44; i++) {
    const pg = new THREE.Group();
    const shirt = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.56, 0.28),
      new THREE.MeshStandardMaterial({ color: shirtPalette[i % shirtPalette.length], roughness: 0.8 })
    );
    shirt.position.y = 1.05;
    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.65, 0.24), pantsMat);
    legs.position.y = 0.45;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), skinMat);
    head.position.y = 1.52;
    pg.add(legs, shirt, head);

    const px = ((i * 73) % 700) - 350;
    const pz = ((i * 107) % 600) - 300;
    pg.position.set(px, Terrain.getTerrainHeight(px, pz) + 0.15, pz);
    group.add(pg);
    pedestrians.push({ mesh: pg, originX: px, originZ: pz, phase: i * 0.7, axis: i % 2 === 0 ? 0 : 1 });
  }

  return {
    group,
    planeMesh,
    trainMesh,
    radarMesh,
    update: (dt, simTime, pedDensity) => {
      planeMesh.position.x += dt * 46;
      if (planeMesh.position.x > 380) planeMesh.position.x = -200;
      const climb = Math.max(0, planeMesh.position.x - 160);
      planeMesh.position.y = 0.4 + climb * 0.36;
      planeMesh.rotation.z = climb > 0 ? 0.18 : 0;

      trainMesh.position.x += dt * 26;
      if (trainMesh.position.x > 540) trainMesh.position.x = -580;

      radarMesh.rotation.y = simTime * 1.4;

      const activePeds = Math.round((pedDensity / 100) * pedestrians.length);
      for (let i = 0; i < pedestrians.length; i++) {
        const p = pedestrians[i];
        p.mesh.visible = i < activePeds;
        if (!p.mesh.visible) continue;
        const offset = Math.sin(simTime * 0.45 + p.phase) * 14;
        const nx = p.axis === 0 ? p.originX + offset : p.originX;
        const nz = p.axis === 1 ? p.originZ + offset : p.originZ;
        p.mesh.position.set(nx, Terrain.getTerrainHeight(nx, nz) + 0.15 + Math.abs(Math.sin(simTime * 6 + i)) * 0.05, nz);
        const dirSign = Math.cos(simTime * 0.45 + p.phase) >= 0 ? 1 : -1;
        p.mesh.rotation.y = p.axis === 0 ? (dirSign > 0 ? Math.PI / 2 : -Math.PI / 2) : dirSign > 0 ? 0 : Math.PI;
      }
    },
  };
}
