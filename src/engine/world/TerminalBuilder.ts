import * as THREE from 'three';
import { RouteCategory, TerminalDef } from '../../types/game';
import { MaterialLibrary } from '../materials/MaterialLibrary';
import { createLabelSprite } from './DistrictBuildings';
import { NODE_MAP, WORLD_NODES } from './WorldGraph';

function buildTerminalDefinitions(): TerminalDef[] {
  const specs: {
    id: string;
    name: string;
    nodeId: string;
    offsetX: number;
    offsetZ: number;
    yaw: number;
    cityBays: number;
    intercityBays: number;
  }[] = [
    {
      id: 'north',
      name: 'North Gateway Terminal',
      nodeId: 'term_north',
      offsetX: 0,
      offsetZ: -52,
      yaw: 0,
      cityBays: 3,
      intercityBays: 2,
    },
    {
      id: 'west',
      name: 'West Metro Hub',
      nodeId: 'term_west',
      offsetX: -52,
      offsetZ: 0,
      yaw: Math.PI / 2,
      cityBays: 3,
      intercityBays: 2,
    },
    {
      id: 'south',
      name: 'South Regional Terminal',
      nodeId: 'term_south',
      offsetX: 0,
      offsetZ: 52,
      yaw: Math.PI,
      cityBays: 3,
      intercityBays: 2,
    },
    {
      id: 'east',
      name: 'East Bypass Terminal',
      nodeId: 'term_east',
      offsetX: 52,
      offsetZ: 0,
      yaw: -Math.PI / 2,
      cityBays: 3,
      intercityBays: 2,
    },
  ];

  return specs.map((sp) => {
    const node = NODE_MAP.get(sp.nodeId)!;
    const cx = node.x + sp.offsetX;
    const cz = node.z + sp.offsetZ;
    const totalBays = sp.cityBays + sp.intercityBays;
    const cosY = Math.cos(sp.yaw);
    const sinY = Math.sin(sp.yaw);

    const toWorld = (lx: number, lz: number): [number, number] => [
      cx + lx * cosY + lz * sinY,
      cz - lx * sinY + lz * cosY,
    ];

    const bayPoses: TerminalDef['bayPoses'] = [];
    for (let i = 0; i < totalBays; i++) {
      const lx = (i - (totalBays - 1) / 2) * 8.5;
      const lz = 6;
      const [wx, wz] = toWorld(lx, lz);
      const category: RouteCategory = i < sp.cityBays ? 'city' : 'intercity';
      bayPoses.push({
        bayIndex: i + 1,
        category,
        x: wx,
        y: node.y,
        z: wz,
        yaw: sp.yaw,
      });
    }

    const loopLocal: [number, number][] = [
      [-16, 26],
      [-24, 6],
      [-18, -14],
      [18, -14],
      [24, 6],
      [16, 26],
    ];
    const loopPoints = loopLocal.map(([lx, lz]) => toWorld(lx, lz));

    return {
      id: sp.id,
      name: sp.name,
      nodeId: sp.nodeId,
      x: cx,
      z: cz,
      yaw: sp.yaw,
      district: node.district,
      cityBays: sp.cityBays,
      intercityBays: sp.intercityBays,
      bayPoses,
      loopPoints,
    };
  });
}

export const TERMINALS: TerminalDef[] = buildTerminalDefinitions();
export const TERMINAL_MAP = new Map<string, TerminalDef>(TERMINALS.map((t) => [t.id, t]));
export const TERMINAL_BY_NODE = new Map<string, TerminalDef>(TERMINALS.map((t) => [t.nodeId, t]));

export function buildTerminals(): THREE.Group {
  const group = new THREE.Group();

  const asphaltMat = MaterialLibrary.getRoadMaterial('urban', 3, 2);
  const concreteMat = MaterialLibrary.getConcreteMaterial(3, 2, 0xd4cfc4);
  const concourseMat = MaterialLibrary.getFacadeMaterial('curtainGlass', 0, 4, 2, 0.35);
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.72 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.35, metalness: 0.3 });
  const intercityCanopyMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.3 });

  for (const term of TERMINALS) {
    const node = WORLD_NODES.find((n) => n.id === term.nodeId)!;
    const tg = new THREE.Group();
    tg.position.set(term.x, node.y, term.z);
    tg.rotation.y = term.yaw;

    // Terminal paved apron & turnaround loop deck
    const apron = new THREE.Mesh(new THREE.BoxGeometry(66, 0.1, 56), asphaltMat);
    apron.position.set(0, 0.01, 4);
    apron.receiveShadow = true;
    tg.add(apron);

    // Main Concourse Building
    const hall = new THREE.Mesh(new THREE.BoxGeometry(48, 8.5, 14), concourseMat);
    hall.position.set(0, 4.3, -15);
    hall.castShadow = true;
    hall.receiveShadow = true;
    tg.add(hall);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(52, 0.65, 18), steelMat);
    roof.position.set(0, 8.85, -15);
    roof.castShadow = true;
    tg.add(roof);

    // Raised Passenger Boarding Platform
    const plat = new THREE.Mesh(new THREE.BoxGeometry(50, 0.28, 7.5), concreteMat);
    plat.position.set(0, 0.14, -4.5);
    plat.receiveShadow = true;
    tg.add(plat);

    // Covered Numbered Boarding Bays (City vs Intercity wings)
    const totalBays = term.cityBays + term.intercityBays;
    for (let i = 0; i < totalBays; i++) {
      const bx = (i - (totalBays - 1) / 2) * 8.5;
      const isCity = i < term.cityBays;

      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(6.8, 0.26, 9.5),
        isCity ? canopyMat : intercityCanopyMat
      );
      canopy.position.set(bx, 4.8, 2.5);
      canopy.castShadow = true;
      tg.add(canopy);

      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 4.8, 8), steelMat);
      pillar.position.set(bx, 2.4, -1.8);
      tg.add(pillar);

      const bayTag = createLabelSprite(
        `Bay ${i + 1} · ${isCity ? 'CITY' : 'INTERCITY'}`,
        5.5,
        '#ffffff',
        isCity ? '#0369a1' : '#b45309'
      );
      bayTag.position.set(bx, 5.8, 2.5);
      tg.add(bayTag);
    }

    const termLabel = createLabelSprite(term.name, 26, '#0f172a', '#ffc20e');
    termLabel.position.set(0, 13.5, -15);
    tg.add(termLabel);

    group.add(tg);
  }

  return group;
}
