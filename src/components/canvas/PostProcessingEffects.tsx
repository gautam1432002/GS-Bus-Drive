import React from 'react';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import { GraphicsQuality } from '../../types/game';

interface Props {
  quality: GraphicsQuality;
}

export const PostProcessingEffects: React.FC<Props> = ({ quality }) => {
  if (quality === 0) return null;

  const bloomIntensity = quality === 2 ? 0.34 : 0.2;

  return (
    <EffectComposer multisampling={0}>
      <Bloom
        intensity={bloomIntensity}
        luminanceThreshold={1.08}
        luminanceSmoothing={0.22}
        mipmapBlur
      />
      <Vignette eskil={false} offset={0.24} darkness={quality === 2 ? 0.3 : 0.18} />
    </EffectComposer>
  );
};
