import type { ComponentType } from 'react';
import { QuranView } from '../QuranView';
import { ReadingView } from '../ReadingView';
import { WorkoutView } from '../WorkoutView';
import { DrawingView } from '../DrawingView';
import { WalkingView } from '../WalkingView';
import { LanguageLabView } from '../LanguageLabView';
import {
  NATIVE_RENDERER_STUDIO_IDS,
  resolveNativeRendererKey,
  type NativeStudioRendererKey
} from '../../lib/studioRegistry';

type NativeRenderer = ComponentType<{ isAr: boolean }>;

export const NATIVE_STUDIO_RENDERERS: Record<NativeStudioRendererKey, NativeRenderer> = {
  'quran-view': QuranView,
  'reading-view': ReadingView,
  'workout-view': WorkoutView,
  'drawing-view': DrawingView,
  'walking-view': WalkingView,
  'language-lab-view': LanguageLabView
};

export function getNativeStudioRenderer(rendererKey: unknown): NativeRenderer | null {
  const trustedKey = resolveNativeRendererKey(rendererKey);
  return trustedKey ? NATIVE_STUDIO_RENDERERS[trustedKey] : null;
}

export function getNativeStudioRendererForStudioId(id: string): NativeRenderer | null {
  const rendererKey = (Object.keys(NATIVE_RENDERER_STUDIO_IDS) as NativeStudioRendererKey[])
    .find((key) => NATIVE_RENDERER_STUDIO_IDS[key] === id);
  return rendererKey ? NATIVE_STUDIO_RENDERERS[rendererKey] : null;
}
