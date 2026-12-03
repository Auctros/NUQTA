import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SegmentedControl } from '../src/components/ui/SegmentedControl';
import { RubberSegment } from '../src/components/ui/RubberSegment';

/* jsdom reports every rect as zero, so both controls would measure nothing and
   never position the thumb. The prototypes are patched for the duration of a
   test: the track spans a known width and each option gets a fixed slot. */

const SLOT = 100;
const PAD = 3;
const TRACK_WIDTH = PAD * 2 + SLOT * 3;

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top, toJSON() {} }) as DOMRect;

const realGetRect = Element.prototype.getBoundingClientRect;

function installLayout() {
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this.classList?.contains('segmented-control') || this.classList?.contains('rubber-segment')) {
      return rect(0, 0, TRACK_WIDTH, 40);
    }
    const option = this.closest?.('.segmented-option, .rubber-segment-option');
    if (option && option === this) {
      const siblings = Array.from(option.parentElement!.querySelectorAll('button'));
      const index = siblings.indexOf(option as HTMLButtonElement);
      return rect(PAD + index * SLOT, PAD, SLOT, 34);
    }
    if (this.classList?.contains('segmented-thumb') || this.classList?.contains('rubber-segment-thumb')) {
      return rect(PAD, PAD, SLOT, 34);
    }
    return rect(0, 0, 0, 0);
  };
}

function restoreLayout() {
  Element.prototype.getBoundingClientRect = realGetRect;
}

const OPTIONS = [
  { value: 'a' as const, label: 'Alpha' },
  { value: 'b' as const, label: 'Bravo' },
  { value: 'c' as const, label: 'Charlie' }
];

describe('SegmentedControl', () => {
  beforeEach(() => {
    installLayout();
    // rAF is the spring's clock; running it synchronously would spin forever, so
    // the frame is simply not scheduled and the reduced-motion path is used.
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => {
    restoreLayout();
    cleanup();
    vi.unstubAllGlobals();
  });

  it('exposes the radio-group pattern with roving tabindex', () => {
    render(<SegmentedControl ariaLabel="Pick one" options={OPTIONS} value="b" onChange={() => {}} />);

    expect(screen.getByRole('radiogroup', { name: 'Pick one' })).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1]);
  });

  it('selects on click and ignores a re-pick of the active option', () => {
    const onChange = vi.fn();
    render(<SegmentedControl ariaLabel="Pick one" options={OPTIONS} value="a" onChange={onChange} />);

    act(() => {
      screen.getByRole('radio', { name: 'Alpha' }).click();
    });
    expect(onChange).not.toHaveBeenCalled();

    act(() => {
      screen.getByRole('radio', { name: 'Bravo' }).click();
    });
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('moves with arrow keys and skips disabled options', () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        ariaLabel="Pick one"
        options={[OPTIONS[0], { ...OPTIONS[1], disabled: true }, OPTIONS[2]]}
        value="a"
        onChange={onChange}
      />
    );

    const group = screen.getByRole('radiogroup');
    act(() => {
      fireEvent.keyDown(group, { key: 'ArrowRight' });
    });
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('jumps to the ends with Home and End', () => {
    const onChange = vi.fn();
    render(<SegmentedControl ariaLabel="Pick one" options={OPTIONS} value="b" onChange={onChange} />);
    const group = screen.getByRole('radiogroup');

    act(() => {
      fireEvent.keyDown(group, { key: 'Home' });
    });
    expect(onChange).toHaveBeenLastCalledWith('a');

    act(() => {
      fireEvent.keyDown(group, { key: 'End' });
    });
    expect(onChange).toHaveBeenLastCalledWith('c');
  });

  it('positions the thumb on the selected option', () => {
    // Reduced motion writes the resting box directly instead of starting a
    // spring, which is what makes the geometry assertable without a frame clock.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {}
    }));

    render(<SegmentedControl ariaLabel="Pick one" options={OPTIONS} value="c" onChange={() => {}} />);
    const thumb = document.querySelector('.segmented-thumb') as HTMLElement;
    expect(thumb.style.transform).toBe(`translateX(${PAD + SLOT * 2}px)`);
    expect(thumb.style.width).toBe(`${SLOT}px`);
  });
});

describe('RubberSegment', () => {
  beforeEach(() => {
    installLayout();
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => {
    restoreLayout();
    cleanup();
    vi.unstubAllGlobals();
  });

  it('exposes a radio group with roving tabindex', () => {
    render(<RubberSegment ariaLabel="Sections" options={OPTIONS} value="a" onChange={() => {}} />);
    expect(screen.getByRole('radiogroup', { name: 'Sections' })).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false']);
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1]);
  });

  it('selects on click', () => {
    const onChange = vi.fn();
    render(<RubberSegment ariaLabel="Sections" options={OPTIONS} value="a" onChange={onChange} />);
    act(() => {
      screen.getByRole('radio', { name: 'Charlie' }).click();
    });
    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('moves with arrow keys', () => {
    const onChange = vi.fn();
    render(<RubberSegment ariaLabel="Sections" options={OPTIONS} value="a" onChange={onChange} />);
    act(() => {
      fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowRight' });
    });
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('drags only from the selected segment', () => {
    render(<RubberSegment ariaLabel="Sections" options={OPTIONS} value="a" onChange={() => {}} />);
    const group = screen.getByRole('radiogroup');
    const [first, second] = screen.getAllByRole('radio');

    // Pressing a non-selected segment must not start a drag.
    act(() => {
      fireEvent.pointerDown(second, { pointerId: 1, clientX: PAD + SLOT + 10, clientY: 10 });
    });
    expect(group.getAttribute('data-dragging')).toBe('false');

    act(() => {
      fireEvent.pointerDown(first, { pointerId: 2, clientX: PAD + 10, clientY: 10 });
    });
    expect(group.getAttribute('data-dragging')).toBe('true');

    act(() => {
      fireEvent.pointerUp(first, { pointerId: 2, clientX: PAD + 10, clientY: 10 });
    });
    expect(group.getAttribute('data-dragging')).toBe('false');
  });
});
