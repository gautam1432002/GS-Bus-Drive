import React from 'react';
import * as THREE from 'three';
import { EffectComposer, Bloom, Vignette, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { GraphicsQuality } from '../../types/game';

interface Props {
  quality: GraphicsQuality;
}

export const PostProcessingEffects: React.FC<Props> = ({ quality }) => {
  if (quality === 0) return null;

  const bloomIntensity = quality === 2 ? 0.42 : 0.28;

  return (
    <EffectComposer
      multisampling={quality === 2 ? 4 : 2}
      frameBufferType={THREE.HalfFloatType}
    >
      <Bloom
        intensity={bloomIntensity}
        luminanceThreshold={1.08}
        luminanceSmoothing={0.2}
        mipmapBlur
      />
      <Vignette eskil={false} offset={0.24} darkness={quality === 2 ? 0.26 : 0.16} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
};
