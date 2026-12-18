import React from 'react';
import type { StudioContribution } from '../../lib/studioRegistry';
import { getNativeStudioRenderer } from './nativeStudioRenderers';
import { StudioPackageView } from './StudioPackageView';

export const StudioHost: React.FC<{
  contribution: StudioContribution | undefined;
  isAr: boolean;
}> = ({ contribution, isAr }) => {
  if (!contribution || !contribution.enabled) {
    return <p role="status">{isAr ? 'هذا الاستوديو غير متاح.' : 'This studio is unavailable.'}</p>;
  }

  if (contribution.contributionType === 'native') {
    const Renderer = getNativeStudioRenderer(contribution.rendererKey);
    return Renderer
      ? <Renderer isAr={isAr} />
      : <p role="status">{isAr ? 'تعذر تحميل هذا الاستوديو.' : 'This studio renderer is unavailable.'}</p>;
  }

  return <StudioPackageView installationId={contribution.id} isAr={isAr} />;
};
