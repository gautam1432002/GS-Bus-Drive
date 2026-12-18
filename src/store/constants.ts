import { BusArchetype, PaintScheme, DistrictId, RoadClass } from '../types/game';

export const WORLD_SIZE = 5400; // 5,400m x 5,400m regional world
export const WORLD_HALF = WORLD_SIZE / 2;

export const LANE_WIDTH = 3.75; // >= 3.7m realistic lane width
export const KERB_HEIGHT = 0.16;

export const ROAD_CLASS_SPECS: Record<
  RoadClass,
  { lanes: number; laneWidth: number; medianWidth: number; speedLimit: number; sidewalk: number; label: string }
> = {
  boulevard6: { lanes: 6, laneWidth: 3.75, medianWidth: 2.6, speedLimit: 16.5, sidewalk: 3.5, label: '6-Lane Boulevard' },
  arterial4: { lanes: 4, laneWidth: 3.75, medianWidth: 1.2, speedLimit: 15.0, sidewalk: 3.0, label: '4-Lane Arterial' },
  highway4: { lanes: 4, laneWidth: 3.85, medianWidth: 3.2, speedLimit: 24.0, sidewalk: 0, label: '4-Lane Ring Bypass' },
  collector2: { lanes: 2, laneWidth: 3.75, medianWidth: 0, speedLimit: 13.0, sidewalk: 2.6, label: '2-Lane Collector' },
  rural2: { lanes: 2, laneWidth: 3.7, medianWidth: 0, speedLimit: 18.0, sidewalk: 0, label: '2-Lane Regional Highway' },
};

export const BUS_ARCHETYPES: BusArchetype[] = [
  {
    id: 0,
    category: 'city',
    name: 'Urban Low-Floor 12m',
    topSpeed: 18.5,
    capacity: 54,
    length: 12.0,
    width: 2.58,
    wheelbase: 6.1,
    accel: 4.4,
    height: 3.05,
    tinted: false,
    description: 'Sleek 12m metro transit bus with kneeling suspension and dual pneumatic doors.',
  },
  {
    id: 1,
    category: 'city',
    name: 'Metro Express Low-Floor 12.5m',
    topSpeed: 21.5,
    capacity: 60,
    length: 12.5,
    width: 2.6,
    wheelbase: 6.4,
    accel: 4.8,
    height: 3.25,
    tinted: true,
    description: 'Flagship rapid-transit coach with tinted panoramic glass and chrome trim.',
  },
  {
    id: 2,
    category: 'intercity',
    name: 'Regional Mini-Shuttle 7.2m',
    topSpeed: 23.0,
    capacity: 24,
    length: 7.2,
    width: 2.32,
    wheelbase: 4.0,
    accel: 6.0,
    height: 2.82,
    tinted: false,
    description: 'Agile short-wheelbase shuttle engineered for winding village & regional highways.',
  },
  {
    id: 3,
    category: 'intercity',
    name: 'Town Sprinter Mini-Coach 8.0m',
    topSpeed: 25.0,
    capacity: 30,
    length: 8.0,
    width: 2.38,
    wheelbase: 4.5,
    accel: 5.8,
    height: 3.02,
    tinted: true,
    description: 'Premium intercity touring mini-coach linking city terminals to outlying towns.',
  },
];

export const PAINT_SCHEMES: PaintScheme[] = [
  { name: 'Metro Blue', body: '#1f5fa8', roof: '#f4f7fa', stripe: '#ffc20e' },
  { name: 'Emerald Transit', body: '#1b7a4b', roof: '#eef7f1', stripe: '#a3e635' },
  { name: 'Golden Express', body: '#e09100', roof: '#ffffff', stripe: '#991b1b' },
  { name: 'Royal Plum', body: '#582882', roof: '#f4effa', stripe: '#eab308' },
  { name: 'Crimson Line', body: '#b3202f', roof: '#f8fafc', stripe: '#1e293b' },
  { name: 'Ocean Teal', body: '#0a7ea4', roof: '#e6f7fc', stripe: '#f8fafc' },
  { name: 'Graphite Pro', body: '#272c35', roof: '#94a3b8', stripe: '#fbbf24' },
  { name: 'Arctic Pearl', body: '#edf2f7', roof: '#1d4ed8', stripe: '#dc2626' },
  { name: 'Saffron Regional', body: '#d9531e', roof: '#fff7ed', stripe: '#0f172a' },
  { name: 'Alpine Cyan', body: '#0f766e', roof: '#ecfeff', stripe: '#f59e0b' },
  { name: 'Midnight Cobalt', body: '#1e293b', roof: '#0f172a', stripe: '#38bdf8' },
  { name: 'Heritage Burgundy', body: '#7f1d1d', roof: '#fef3c7', stripe: '#d97706' },
];

export const CAMERA_MODES = [
  'Default Camera',
  '360-Degree Follow',
  'Interior Cockpit',
  'Rear / Reverse',
  'Smart Camera',
  "Free / Bird's-Eye",
];

export const CAMERA_ZOOM_RANGES: [number, number][] = [
  [0.6, 1.8], // 1: Default
  [0.45, 2.4], // 2: 360 Follow
  [0.75, 1.25], // 3: Interior Cockpit
  [0.65, 1.8], // 4: Rear / Reverse
  [0.65, 1.8], // 5: Smart Camera
  [0.12, 4.5], // 6: Free / Bird's-Eye
];

export const DISTRICT_META: Record<
  DistrictId,
  { name: string; mapColor: string; accent: string }
> = {
  downtown: { name: 'Financial Downtown', mapColor: '#475569', accent: '#38bdf8' },
  commercial: { name: 'Commercial & Old Market', mapColor: '#78716c', accent: '#fb923c' },
  tech: { name: 'Tech & Innovation Corridor', mapColor: '#334155', accent: '#22d3ee' },
  waterfront: { name: 'Waterfront & Central Park', mapColor: '#3f7d4c', accent: '#34d399' },
  residential: { name: 'Urban Residential', mapColor: '#6b655c', accent: '#fbbf24' },
  industrial: { name: 'Industrial & Logistics', mapColor: '#52525b', accent: '#f59e0b' },
  suburban: { name: 'Suburban Belt', mapColor: '#5b7052', accent: '#a3e635' },
  greenvale: { name: 'Greenvale Village', mapColor: '#4d7c47', accent: '#86efac' },
  riverbend: { name: 'Riverbend Town', mapColor: '#496e68', accent: '#5eead4' },
  hillcrest: { name: 'Hillcrest Settlement', mapColor: '#6d6654', accent: '#fcd34d' },
  meadowbrook: { name: 'Meadowbrook Market', mapColor: '#5c734b', accent: '#bef264' },
  pinecrest: { name: 'Pinecrest Hollow', mapColor: '#3f6a4f', accent: '#6ee7b7' },
  oakridge: { name: 'Oakridge Crossing', mapColor: '#686048', accent: '#fde047' },
};
