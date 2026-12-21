import React from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CanvasView } from '../src/components/CanvasView';
import { canvasStrings } from '../src/components/canvas/strings';
import { resetCanvasAssetCacheForTests } from '../src/lib/canvas/assets';

beforeEach(() => {
  cleanup();
  localStorage.clear();
  resetCanvasAssetCacheForTests();
});

describe('CanvasView smoke', () => {
  it('starts with the empty library and creates a working canvas in English', async () => {
    const en = canvasStrings(false);
    render(<CanvasView isAr={false} />);

    expect(screen.getByText(en.libraryEmptyTitle)).toBeTruthy();
    expect(screen.getByText(en.libraryEmptyDesc)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: en.createCanvas }));

    expect(screen.getByTestId('canvas-surface')).toBeTruthy();
    expect(document.querySelectorAll('.nq-canvas-rail-btn')).toHaveLength(13);
    expect((screen.getByLabelText(en.canvasTitleLabel) as HTMLInputElement).value).toBe(en.untitledCanvas);
    expect(screen.getByRole('application', { name: en.minimapAria })).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toContain(en.saved);
      const stored = JSON.parse(localStorage.getItem('nuqta_canvas_v1') ?? 'null');
      expect(stored?.schemaVersion).toBe(2);
      expect(stored?.canvases).toHaveLength(1);
    });

    // The minimap is reachable from the keyboard: an arrow key pans the viewport.
    const minimap = screen.getByRole('application', { name: en.minimapAria });
    minimap.focus();
    fireEvent.keyDown(minimap, { key: 'ArrowRight' });
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('nuqta_canvas_v1') ?? 'null');
      expect(stored?.canvases?.[0]?.viewport?.x).toBeGreaterThan(0);
    });
  });

  it('renders the Arabic empty state and Arabic editor chrome', () => {
    const ar = canvasStrings(true);
    const en = canvasStrings(false);
    expect(ar.libraryEmptyTitle).not.toBe(en.libraryEmptyTitle);
    render(<CanvasView isAr />);

    expect(screen.getByText(ar.libraryEmptyTitle)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ar.createCanvas }));

    expect(screen.getByTestId('canvas-surface')).toBeTruthy();
    expect((screen.getByLabelText(ar.canvasTitleLabel) as HTMLInputElement).value).toBe(ar.untitledCanvas);
    expect(screen.getByRole('application', { name: ar.minimapAria })).toBeTruthy();
    expect(screen.queryByText(en.libraryEmptyTitle)).toBeNull();
  });
});
