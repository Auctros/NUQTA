/**
 * Create menu — the surface that replaced the navigate-only Quick Capture button.
 *
 * Its whole job is to be a real menu: open from the trigger or the keyboard, move
 * with arrow keys, close on Escape, and dispatch the intent of whichever action was
 * chosen. The tests also pin the dispatch contract, because an option that fires an
 * event nobody listens for is indistinguishable from a dead button.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { CreateMenu, CREATE_EVENT, requestCreate, useCreateIntent } from '../src/components/ui/CreateMenu';
import React from 'react';

const options = [
  { kind: 'task' as const, label: 'Task', hint: 'Something to do', icon: <span>t</span> },
  { kind: 'habit' as const, label: 'Habit', hint: 'Daily rhythm', icon: <span>h</span> },
  { kind: 'goal' as const, label: 'Goal', hint: 'Long horizon', icon: <span>g</span> }
];

const itemLabels = (): string[] =>
  screen.getAllByRole('menuitem').map((el) => el.querySelector('.create-menu-item-label')?.textContent ?? '');

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CreateMenu', () => {
  it('is closed until the trigger is clicked', () => {
    render(<CreateMenu options={options} label="Create" triggerText="Create" />);

    const trigger = screen.getByRole('button', { name: 'Create' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(itemLabels()).toEqual(['Task', 'Habit', 'Goal']);
  });

  it('moves the active item with the arrow keys and wraps around', () => {
    render(<CreateMenu options={options} label="Create" />);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));

    const menu = screen.getByRole('menu');
    expect(itemLabels().length).toBe(3);

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(screen.getAllByRole('menuitem')[1].getAttribute('data-active')).toBe('true');

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    // Wraps past the last item back to the first rather than dead-ending.
    expect(screen.getAllByRole('menuitem')[0].getAttribute('data-active')).toBe('true');

    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(screen.getAllByRole('menuitem')[2].getAttribute('data-active')).toBe('true');
  });

  it('closes on Escape and returns focus to the trigger', () => {
    render(<CreateMenu options={options} label="Create" />);
    const trigger = screen.getByRole('button', { name: 'Create' });
    fireEvent.click(trigger);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('dispatches the chosen kind and closes', () => {
    const seen: string[] = [];
    const listener = (event: Event) => seen.push((event as CustomEvent<string>).detail);
    window.addEventListener(CREATE_EVENT, listener);

    render(<CreateMenu options={options} label="Create" />);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    fireEvent.click(screen.getAllByRole('menuitem')[1]);

    expect(seen).toEqual(['habit']);
    expect(screen.queryByRole('menu')).toBeNull();

    window.removeEventListener(CREATE_EVENT, listener);
  });

  it('lets the app override what a selection does', () => {
    const onSelect = vi.fn();
    const listener = vi.fn();
    window.addEventListener(CREATE_EVENT, listener);

    render(<CreateMenu options={options} label="Create" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    fireEvent.click(screen.getAllByRole('menuitem')[0]);

    expect(onSelect).toHaveBeenCalledWith('task');
    // The default dispatch must not also run, or the app would act twice.
    expect(listener).not.toHaveBeenCalled();

    window.removeEventListener(CREATE_EVENT, listener);
  });

  it('opens from the C shortcut, but not while typing in a field', () => {
    render(
      <>
        <input aria-label="field" />
        <CreateMenu options={options} label="Create" />
      </>
    );

    fireEvent.keyDown(document, { key: 'c' });
    expect(screen.queryByRole('menu')).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });

    fireEvent.keyDown(screen.getByLabelText('field'), { key: 'c' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes when the pointer goes down outside it', () => {
    render(<CreateMenu options={options} label="Create" />);
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(screen.queryByRole('menu')).not.toBeNull();

    fireEvent.pointerDown(document.body);

    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('useCreateIntent', () => {
  const Consumer: React.FC<{ kind: 'task' | 'habit'; onFire: () => void }> = ({ kind, onFire }) => {
    useCreateIntent(kind, onFire);
    return null;
  };

  it('runs only for the kind it asked for', () => {
    const onFire = vi.fn();
    render(<Consumer kind="habit" onFire={onFire} />);

    act(() => requestCreate('task'));
    expect(onFire).not.toHaveBeenCalled();

    act(() => requestCreate('habit'));
    expect(onFire).toHaveBeenCalledTimes(1);
  });

  it('calls the latest handler without re-subscribing', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<Consumer kind="task" onFire={first} />);
    rerender(<Consumer kind="task" onFire={second} />);

    act(() => requestCreate('task'));

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
