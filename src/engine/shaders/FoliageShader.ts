import * as THREE from 'three';

export interface FoliageTimeUniform {
  value: number;
}

/**
 * Enhances a standard foliage material with a custom GLSL wind-sway vertex shader
 * while preserving PBR lighting, shadows, and instancing support.
 */
export function applyFoliageWindShader(
  material: THREE.MeshStandardMaterial,
  timeUniform: FoliageTimeUniform,
  swayAmplitude = 0.18
): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = timeUniform;
    shader.uniforms.uSwayAmp = { value: swayAmplitude };

    shader.vertexShader =
      `
      uniform float uWindTime;
      uniform float uSwayAmp;
      ` + shader.vertexShader;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      float swayMask = clamp((position.y + 1.0) * 0.35, 0.0, 1.5);
      #ifdef USE_INSTANCING
        vec4 wOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float phase = wOrigin.x * 0.17 + wOrigin.z * 0.23;
      #else
        float phase = position.x * 0.5 + position.z * 0.5;
      #endif
      transformed.x += sin(uWindTime * 1.9 + phase) * uSwayAmp * swayMask;
      transformed.z += cos(uWindTime * 1.4 + phase * 1.3) * (uSwayAmp * 0.7) * swayMask;
      `
    );
  };
  material.customProgramCacheKey = () => `foliage-wind-${swayAmplitude}`;
  return material;
}
