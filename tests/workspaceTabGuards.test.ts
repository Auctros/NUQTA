import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useWorkspaceTabGuard, workspaceTabHasUnsavedWork } from '../src/lib/workspaceTabGuards';

describe('workspace tab guards', () => {
  it('registers while dirty and releases when clean or unmounted', () => {
    const { rerender, unmount } = renderHook(
      ({ dirty }: { dirty: boolean }) => useWorkspaceTabGuard('timeline', dirty),
      { initialProps: { dirty: true } }
    );

    expect(workspaceTabHasUnsavedWork('timeline')).toBe(true);
    expect(workspaceTabHasUnsavedWork('tasks')).toBe(false);

    rerender({ dirty: false });
    expect(workspaceTabHasUnsavedWork('timeline')).toBe(false);

    rerender({ dirty: true });
    expect(workspaceTabHasUnsavedWork('timeline')).toBe(true);

    act(() => unmount());
    expect(workspaceTabHasUnsavedWork('timeline')).toBe(false);
  });
});
