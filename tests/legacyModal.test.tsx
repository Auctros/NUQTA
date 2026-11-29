import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LegacyModal } from '../src/components/ui/overlays';
import { resetOverlayStack } from '../src/lib/overlayStack';
import { resetScrollLock } from '../src/lib/scrollLock';

beforeEach(() => {
  resetOverlayStack();
  resetScrollLock();
});

afterEach(() => {
  resetOverlayStack();
  resetScrollLock();
  vi.useRealTimers();
});

const Harness: React.FC<{ open: boolean; onClose?: () => void }> = ({
  open,
  onClose = () => {}
}) => (
  <LegacyModal open={open} onClose={onClose} label="Goal form">
    <p>Body</p>
  </LegacyModal>
);

describe('LegacyModal', () => {
  it('stays mounted through the exit and unmounts when it finishes', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Harness open />);

    expect(screen.getByRole('dialog', { name: 'Goal form' })).toBeTruthy();

    rerender(<Harness open={false} />);

    // Still present, flagged as leaving — this is the half the old markup lacked.
    // `inert` and `aria-hidden` deliberately take it out of the a11y tree, so the
    // exiting node is read straight from the DOM.
    const dialog = document.querySelector('.modal') as HTMLElement;
    expect(dialog.getAttribute('data-state')).toBe('closed');
    expect(dialog.getAttribute('aria-hidden')).toBe('true');

    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(document.querySelector('.modal')).toBeNull();
  });

  it('renders nothing while closed and idle', () => {
    render(<Harness open={false} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(<Harness open onClose={onClose} />);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on backdrop press but not on a press inside the panel', () => {
    const onClose = vi.fn();
    render(<Harness open onClose={onClose} />);

    fireEvent.mouseDown(screen.getByText('Body'));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(document.querySelector('.modal-backdrop')!);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stops answering Escape once the exit starts', () => {
    const onClose = vi.fn();
    const { rerender } = render(<Harness open onClose={onClose} />);

    rerender(<Harness open={false} onClose={onClose} />);
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onClose).not.toHaveBeenCalled();
  });
});
