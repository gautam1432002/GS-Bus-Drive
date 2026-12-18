import * as THREE from 'three';

export interface WaterUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uDeepColor: THREE.IUniform<THREE.Color>;
  uShallowColor: THREE.IUniform<THREE.Color>;
  uSkyColor: THREE.IUniform<THREE.Color>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uFlowSpeed: THREE.IUniform<number>;
}

const WATER_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    // Gentle surface swell
    worldPos.y += sin(worldPos.x * 0.35 + uTime * 1.4) * 0.03 + cos(worldPos.z * 0.25 + uTime * 1.1) * 0.03;
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uDeepColor;
  uniform vec3 uShallowColor;
  uniform vec3 uSkyColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uFlowSpeed;

  varying vec3 vWorldPos;
  varying vec2 vUv;

  float waveHeight(vec2 p, float t) {
    float w1 = sin(p.x * 0.42 + p.y * 0.18 + t * 1.6);
    float w2 = cos(p.x * 0.28 - p.y * 0.51 + t * 1.25);
    float w3 = sin((p.x + p.y) * 0.85 - t * 2.1) * 0.45;
    return (w1 + w2 + w3) * 0.33;
  }

  void main() {
    vec2 flowUv = vWorldPos.xz + vec2(0.0, uTime * uFlowSpeed * 3.5);
    float eps = 0.18;
    float h0 = waveHeight(flowUv, uTime);
    float hx = waveHeight(flowUv + vec2(eps, 0.0), uTime);
    float hz = waveHeight(flowUv + vec2(0.0, eps), uTime);

    vec3 normal = normalize(vec3((h0 - hx) * 0.9, 1.0, (h0 - hz) * 0.9));
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    // Fresnel sky reflection
    float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.2);
    vec3 baseWater = mix(uDeepColor, uShallowColor, 0.45 + 0.35 * h0);
    vec3 color = mix(baseWater, uSkyColor, clamp(fresnel * 0.72, 0.08, 0.78));

    // Specular sun/moon sparkle
    vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
    float spec = pow(max(dot(normal, halfVec), 0.0), 96.0);
    color += uSunColor * spec * 1.15;

    // Subtle edge shoreline foam along river banks
    float edgeDist = min(vUv.x, 1.0 - vUv.x);
    float foam = smoothstep(0.08, 0.0, edgeDist) * (0.4 + 0.6 * sin(vWorldPos.z * 0.5 + uTime * 2.4));
    color = mix(color, vec3(0.88, 0.95, 1.0), clamp(foam * 0.35, 0.0, 0.45));

    gl_FragColor = vec4(color, 0.94);
  }
`;

export function createWaterMaterial(flowSpeed = 1.0): {
  material: THREE.ShaderMaterial;
  uniforms: WaterUniforms;
} {
  const uniforms: WaterUniforms = {
    uTime: { value: 0 },
    uDeepColor: { value: new THREE.Color(0x16537e) },
    uShallowColor: { value: new THREE.Color(0x2f8ab8) },
    uSkyColor: { value: new THREE.Color(0xa6d2f0) },
    uSunDir: { value: new THREE.Vector3(-0.45, 0.8, 0.35).normalize() },
    uSunColor: { value: new THREE.Color(0xfff1d0) },
    uFlowSpeed: { value: flowSpeed },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    transparent: true,
  });

  return { material, uniforms };
}
