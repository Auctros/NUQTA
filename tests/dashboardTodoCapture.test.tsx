import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DashboardView } from '../src/components/DashboardView';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import { localDateKey } from '../src/lib/dateKey';

describe('dashboard to-do quick capture', () => {
  it('renders without a panel and reveals the input from the plus trigger', () => {
    useNuqtaStore.getState().initializeStore();
    render(<DashboardView />);

    const section = screen.getByRole('region', { name: /today overview|ملخص اليوم/i });
    expect(section.querySelector('.panel')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();

    fireEvent.click(document.querySelector<HTMLButtonElement>('.dashboard-add-button')!);
    expect(screen.getByRole('textbox')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /close task entry|إغلاق إضافة المهمة/i }));
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('captures a task for today and collapses after submission', () => {
    useNuqtaStore.getState().initializeStore();
    render(<DashboardView />);

    fireEvent.click(document.querySelector<HTMLButtonElement>('.dashboard-add-button')!);
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'Read 10 pages' } });
    fireEvent.submit(input.closest('form')!);

    expect(useNuqtaStore.getState().tasks.some((task) => task.title === 'Read 10 pages' && task.scheduledDate === localDateKey())).toBe(true);
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
