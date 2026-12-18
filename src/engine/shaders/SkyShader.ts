import * as THREE from 'three';

export interface SkyUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uTopColor: THREE.IUniform<THREE.Color>;
  uHorizonColor: THREE.IUniform<THREE.Color>;
  uSunColor: THREE.IUniform<THREE.Color>;
  uStarIntensity: THREE.IUniform<number>;
  uCloudIntensity: THREE.IUniform<number>;
  uTime: THREE.IUniform<number>;
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunColor;
  uniform float uStarIntensity;
  uniform float uCloudIntensity;
  uniform float uTime;

  varying vec3 vWorldDir;

  float hash31(vec3 p) {
    p = fract(p * vec3(443.897, 441.423, 437.195));
    p += dot(p, p.yzx + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise2(p);
      p *= 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = clamp(dir.y, -0.2, 1.0);

    // Rayleigh-inspired horizon-to-zenith curve
    float horizonFactor = pow(1.0 - clamp(elev, 0.0, 1.0), 2.3);
    vec3 sky = mix(uTopColor, uHorizonColor, horizonFactor);

    // Mie scattering sun/moon halo + disc
    vec3 sunDir = normalize(uSunDir);
    float sunDot = max(dot(dir, sunDir), 0.0);
    float mieGlow = pow(sunDot, 8.0) * 0.45 + pow(sunDot, 48.0) * 0.35;
    float sunDisc = smoothstep(0.9978, 0.9995, sunDot);
    sky += uSunColor * (mieGlow + sunDisc * 2.1);

    // Soft layered high-altitude atmospheric clouds
    if (dir.y > 0.03 && uCloudIntensity > 0.01) {
      vec2 cloudUv = dir.xz / (dir.y + 0.22) * 1.45 + vec2(uTime * 0.008, uTime * 0.003);
      float n = fbm(cloudUv);
      float cloudMask = smoothstep(0.48, 0.78, n) * smoothstep(0.03, 0.22, dir.y);
      vec3 cloudCol = mix(uHorizonColor * 1.05, uSunColor * 1.1, pow(sunDot, 3.0) * 0.55);
      sky = mix(sky, cloudCol, cloudMask * 0.48 * uCloudIntensity);
    }

    if (dir.y < 0.0) {
      sky = mix(sky, uHorizonColor * 0.65, clamp(-dir.y * 4.0, 0.0, 1.0));
    }

    // Crisp twinkling stars at night
    if (uStarIntensity > 0.01 && dir.y > 0.03) {
      vec3 grid = floor(dir * 280.0);
      float n = hash31(grid);
      if (n > 0.992) {
        float twinkle = 0.55 + 0.45 * sin(uTime * 2.4 + n * 180.0);
        float fade = smoothstep(0.03, 0.3, dir.y);
        sky += vec3(0.88, 0.93, 1.0) * twinkle * uStarIntensity * fade * 1.5;
      }
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

export function createSkyMaterial(): { material: THREE.ShaderMaterial; uniforms: SkyUniforms } {
  const uniforms: SkyUniforms = {
    uSunDir: { value: new THREE.Vector3(-0.45, 0.8, 0.35).normalize() },
    uTopColor: { value: new THREE.Color(0x2f74b8) },
    uHorizonColor: { value: new THREE.Color(0xcce6f8) },
    uSunColor: { value: new THREE.Color(0xfff3d1) },
    uStarIntensity: { value: 0.0 },
    uCloudIntensity: { value: 1.0 },
    uTime: { value: 0.0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  return { material, uniforms };
}
