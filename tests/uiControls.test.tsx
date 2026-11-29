import React, { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ExpandingSearch } from '../src/components/ui/ExpandingSearch';
import { FloatingField } from '../src/components/ui/forms';

const SearchHarness: React.FC = () => {
  const [q, setQ] = useState('');
  return <ExpandingSearch value={q} onChange={setQ} label="Search courses" placeholder="Find…" />;
};

describe('ExpandingSearch', () => {
  it('starts collapsed as a single labelled trigger', () => {
    render(<SearchHarness />);
    expect(screen.getByRole('button', { name: 'Search courses' })).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('expands and moves focus into the field', () => {
    render(<SearchHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Search courses' }));
    const input = screen.getByRole('searchbox') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(document.activeElement).toBe(input);
  });

  it('writes the typed query through to the caller', () => {
    render(<SearchHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Search courses' }));
    const input = screen.getByRole('searchbox');
    fireEvent.change(input, { target: { value: 'react' } });
    expect((input as HTMLInputElement).value).toBe('react');
  });

  it('names the clear control distinctly from the field', () => {
    render(<SearchHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Search courses' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'react' } });
    // Two controls sharing one accessible name make the field unaddressable.
    expect(screen.getByRole('button', { name: 'Clear Search courses' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Search courses' })).toBeNull();
  });

  it('collapsing clears the query so a hidden filter cannot keep applying', () => {
    render(<SearchHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Search courses' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'react' } });
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    expect(screen.queryByRole('searchbox')).toBeNull();
    // Reopening must start empty rather than restoring the invisible filter.
    fireEvent.click(screen.getByRole('button', { name: 'Search courses' }));
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('');
  });

  it('returns focus to the trigger when Escape collapses the field', () => {
    render(<SearchHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Search courses' }));
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    // Landing on body would strand a keyboard user with no way back.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Search courses' }));
  });

  it('returns focus to the trigger when the clear button collapses the field', () => {
    render(<SearchHarness />);
    fireEvent.click(screen.getByRole('button', { name: 'Search courses' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'react' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear Search courses' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Search courses' }));
  });
});

describe('FloatingField', () => {
  it('binds the label to the input so the caption is a real label', () => {
    render(<FloatingField label="Playlist link" />);
    const input = screen.getByLabelText('Playlist link');
    expect(input).toBeTruthy();
    expect(input.tagName).toBe('INPUT');
  });

  it('starts unraised and raises once a value is present', () => {
    const { rerender } = render(<FloatingField label="Playlist link" value="" onChange={() => {}} />);
    expect(screen.getByLabelText('Playlist link').getAttribute('data-filled')).toBe('false');
    rerender(<FloatingField label="Playlist link" value="https://x" onChange={() => {}} />);
    expect(screen.getByLabelText('Playlist link').getAttribute('data-filled')).toBe('true');
  });

  it('tracks an uncontrolled field from its own input events', () => {
    render(<FloatingField label="Playlist link" defaultValue="" />);
    const input = screen.getByLabelText('Playlist link');
    expect(input.getAttribute('data-filled')).toBe('false');
    fireEvent.change(input, { target: { value: 'abc' } });
    expect(input.getAttribute('data-filled')).toBe('true');
    fireEvent.change(input, { target: { value: '' } });
    expect(input.getAttribute('data-filled')).toBe('false');
  });

  it('marks the field invalid and links the error message', () => {
    render(<FloatingField label="Playlist link" error="That link is not a playlist." />);
    const input = screen.getByLabelText('Playlist link');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const describedBy = input.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)?.textContent).toBe('That link is not a playlist.');
  });

  it('renders a textarea when multiline is set', () => {
    render(<FloatingField label="Notes" multiline />);
    expect(screen.getByLabelText('Notes').tagName).toBe('TEXTAREA');
  });

  it('marks a required field visibly and on the control', () => {
    render(<FloatingField label="Habit Name" required />);
    const input = screen.getByLabelText(/Habit Name/) as HTMLInputElement;
    // `required` alone is invisible until submit, so the caption carries a cue.
    expect(input.required).toBe(true);
    expect(screen.getByText('*')).toBeTruthy();
  });

  it('passes disabled through so the control cannot be edited', () => {
    render(<FloatingField label="Playlist link" disabled />);
    expect((screen.getByLabelText('Playlist link') as HTMLInputElement).disabled).toBe(true);
  });

  it('keeps the label raised for a disabled field that holds a value', () => {
    render(<FloatingField label="Playlist link" value="https://x" onChange={() => {}} disabled />);
    // A disabled field cannot take focus, so `:focus-within` never fires; the
    // raised state has to come from the value or the caption falls onto the text.
    expect(screen.getByLabelText('Playlist link').getAttribute('data-filled')).toBe('true');
  });
});
