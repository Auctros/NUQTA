import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { ExtensionsStudiosSettings } from '../src/components/ExtensionsStudiosSettings';
import { DialogHost } from '../src/components/ui/DialogHost';
import { DrawingView } from '../src/components/DrawingView';
import { QuranView } from '../src/components/QuranView';
import { ReadingView } from '../src/components/ReadingView';
import { WorkoutView } from '../src/components/WorkoutView';
import { WalkingView } from '../src/components/WalkingView';
import { getNativeStudioRenderer } from '../src/components/studios/nativeStudioRenderers';
import { useNuqtaStore } from '../src/store/nuqtaStore';
import {
  NuqtaStorageEngine,
  STUDIO_INSTALLATIONS_STORAGE_KEY,
  STUDIO_USER_DATA_STORAGE_KEY
} from '../src/lib/storage';
import { NuqtaIndexedDB, STORES } from '../src/lib/indexedDB';
import { applyRoute, resetNavigationForTests } from '../src/lib/navigation';
import { refreshStudioRegistry } from '../src/lib/studioRegistryStore';
import { isStudioPackage, type NativeStudioPackage, type StudioInstallation } from '../studio-marketplace/shared/schema';
import { getStudioRegistry } from '../src/lib/studioRegistryStore';
import rituals from '../studio-marketplace/packages/rituals-1.0.1.json';
import languageLab from '../studio-marketplace/packages/language-lab.json';

if (!isStudioPackage(rituals)) throw new Error('Rituals test package failed schema validation.');

const installation: StudioInstallation = {
  id: rituals.id,
  installedAt: '2026-12-16T00:00:00.000Z',
  source: 'marketplace' as const,
  package: rituals
};

const nativeDrawing: NativeStudioPackage = {
  schemaVersion: 1,
  id: 'drawing',
  version: '1.0.0',
  minimumNuqtaVersion: '0.1.0',
  runtime: 'nuqta-web-pwa',
  name: { en: 'Creative Art Studio', ar: 'استوديو الرسم' },
  description: { en: 'A dedicated space for drawing practice.', ar: 'مساحة مخصصة لممارسة الرسم.' },
  category: 'creative',
  icon: 'brush',
  contributionType: 'native',
  rendererKey: 'drawing-view'
};

const saveRitualsInstallation = () => {
  expect(NuqtaStorageEngine.saveStudioUserData([{ id: 'rituals', notes: { intention: 'Keep my note' } }])).toBe(true);
  expect(NuqtaStorageEngine.saveStudioInstallations([installation])).toBe(true);
};

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
const rail = () => screen.getByRole('complementary', { name: /Primary navigation/i });

beforeEach(async () => {
  await NuqtaIndexedDB.wipeAll();
  localStorage.clear();
  resetNavigationForTests();
  window.history.replaceState(null, '', '/');
  useNuqtaStore.getState().initializeStore();
  useNuqtaStore.getState().setActiveNavTab('today');
  applyRoute({ tab: 'today', view: null }, { replace: true });
  refreshStudioRegistry([]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Studio host integration', () => {
  it('resolves native renderers only through the trusted key map', () => {
    expect(getNativeStudioRenderer('quran-view')).toBe(QuranView);
    expect(getNativeStudioRenderer('reading-view')).toBe(ReadingView);
    expect(getNativeStudioRenderer('workout-view')).toBe(WorkoutView);
    expect(getNativeStudioRenderer('drawing-view')).toBe(DrawingView);
    expect(getNativeStudioRenderer('walking-view')).toBe(WalkingView);
    expect(getNativeStudioRenderer('remote-component')).toBeNull();
  });

  it('prefills a project-linked practice session and falls back safely for archived projects', () => {
    useNuqtaStore.getState().createHabit({
      name: 'Drawing practice',
      anchor: 'After work, draw for a while',
      category: 'mind',
      timeOfDay: 'evening',
      specializedType: 'drawing'
    });
    const drawingHabit = useNuqtaStore.getState().habits.find((habit) => habit.specializedType === 'drawing');
    if (!drawingHabit) throw new Error('Drawing habit was not created.');
    useNuqtaStore.getState().addOrUpdateArtProject(drawingHabit!.id, {
      id: 'watercolor-study',
      title: 'Watercolor study',
      stage: 'coloring',
      medium: 'watercolor',
      startedDate: '2026-12-16',
      totalMinutesSpent: 12,
      sessionsCount: 1
    });
    useNuqtaStore.getState().addOrUpdateArtProject(drawingHabit!.id, {
      id: 'archived-study',
      title: 'Archived study',
      stage: 'archived',
      medium: 'digital',
      startedDate: '2026-12-15',
      totalMinutesSpent: 8,
      sessionsCount: 1
    });

    render(<DrawingView />);
    fireEvent.click(screen.getByRole('tab', { name: /^Projects/ }));
    fireEvent.click(screen.getByRole('button', { name: /Watercolor study/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Log session' }));

    let selectors = screen.getAllByRole('combobox');
    expect(selectors[0].textContent).toContain('Watercolour');
    expect(selectors[1].textContent).toContain('Watercolor study');
    expect(selectors[2].textContent).toContain('Colouring');

    fireEvent.click(screen.getByRole('tab', { name: /^Projects/ }));
    fireEvent.click(screen.getByRole('button', { name: /Archived study/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Log session' }));

    selectors = screen.getAllByRole('combobox');
    expect(selectors[0].textContent).toContain('Digital');
    expect(selectors[1].textContent).toContain('Archived study');
    expect(selectors[2].textContent).toContain('Sketching');
  });

  it('updates the Sidebar after install and opens a declarative package in the app host', async () => {
    const addListener = vi.spyOn(window, 'addEventListener');
    render(<App />);
    await waitFor(() => {
      expect(addListener.mock.calls.some(([type]) => type === 'hashchange')).toBe(true);
    });
    expect(within(rail()).queryByRole('button', { name: 'Rituals Studio' })).toBeNull();

    act(() => {
      saveRitualsInstallation();
      refreshStudioRegistry();
    });
    await waitFor(() => expect(within(rail()).getByRole('button', { name: 'Rituals Studio' })).toBeTruthy());

    fireEvent.click(within(rail()).getByRole('button', { name: 'Rituals Studio' }));
    await waitFor(() => expect(screen.getByText('A gentler start')).toBeTruthy());

    expect(window.location.hash).toBe('#/studio/rituals');
    expect(screen.getByLabelText("Today's intention")).toBeTruthy();
  });

  it('recovers a mirrored installation before syncing a direct studio route', async () => {
    saveRitualsInstallation();
    await waitFor(async () => {
      expect(await NuqtaIndexedDB.getAll<StudioInstallation>(STORES.STUDIO_INSTALLS)).toEqual([installation]);
    });
    localStorage.removeItem(STUDIO_INSTALLATIONS_STORAGE_KEY);
    localStorage.removeItem(STUDIO_USER_DATA_STORAGE_KEY);
    expect(localStorage.getItem(STUDIO_INSTALLATIONS_STORAGE_KEY)).toBeNull();

    window.history.replaceState(null, '', '/#/studio/rituals');
    resetNavigationForTests();
    useNuqtaStore.getState().setActiveNavTab('studio');
    render(<App />);

    await waitFor(() => expect(getStudioRegistry().get('rituals')).toBeDefined());
    await waitFor(() => expect(screen.getByText('A gentler start')).toBeTruthy());
    expect(window.location.hash).toBe('#/studio/rituals');
    expect(NuqtaStorageEngine.getStudioInstallations()).toEqual([installation]);
    expect(NuqtaStorageEngine.getStudioNotes('rituals')).toEqual({ intention: 'Keep my note' });
  });

  it('rejects an actually uninstalled studio route on startup', async () => {
    window.history.replaceState(null, '', '/#/studio/rituals');
    resetNavigationForTests();
    useNuqtaStore.getState().setActiveNavTab('studio');

    render(<App />);
    await waitFor(() => expect(window.location.hash).toBe('#/today'));
    expect(getStudioRegistry().get('rituals')).toBeUndefined();
  });

  it('keeps native studio deep links valid after startup', async () => {
    window.history.replaceState(null, '', '/#/quran');
    resetNavigationForTests();
    useNuqtaStore.getState().setActiveNavTab('quran');

    const { container } = render(<App />);
    await waitFor(() => expect(container.querySelector('.studio-root[data-studio="quran"]')).not.toBeNull());
    expect(window.location.hash).toBe('#/quran');
  });

  it('does not leave navigation listeners behind when unmounted during recovery', async () => {
    let completeRecovery!: (recovered: boolean) => void;
    const pendingRecovery = new Promise<boolean>((resolve) => { completeRecovery = resolve; });
    vi.spyOn(NuqtaStorageEngine, 'recoverFromMirrorIfNeeded').mockReturnValue(pendingRecovery);
    const addListener = vi.spyOn(window, 'addEventListener');
    const { unmount } = render(<App />);

    expect(addListener.mock.calls.filter(([type]) => type === 'hashchange' || type === 'popstate')).toHaveLength(0);
    unmount();
    await act(async () => {
      completeRecovery(false);
      await pendingRecovery;
    });
    expect(addListener.mock.calls.filter(([type]) => type === 'hashchange' || type === 'popstate')).toHaveLength(0);
  });

  it('removes a studio from Settings without deleting its package notes', async () => {
    saveRitualsInstallation();
    refreshStudioRegistry();
    render(<><ExtensionsStudiosSettings isAr={false} /><DialogHost /></>);
    await settle();

    fireEvent.click(screen.getByRole('tab', { name: 'My studios' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove studio' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await settle();

    expect(NuqtaStorageEngine.getStudioInstallations()).toEqual([]);
    expect(NuqtaStorageEngine.getStudioNotes('rituals')).toEqual({ intention: 'Keep my note' });
    expect(getStudioRegistry().get('rituals')).toBeUndefined();
  });

  it('refreshes updated contribution metadata without resetting personal notes', () => {
    saveRitualsInstallation();
    refreshStudioRegistry();
    const updatedPackage = { ...rituals, version: '1.0.2' };
    if (!isStudioPackage(updatedPackage)) throw new Error('Updated Rituals test package failed schema validation.');
    expect(NuqtaStorageEngine.saveStudioInstallations([{ ...installation, package: updatedPackage }])).toBe(true);
    refreshStudioRegistry();

    expect(getStudioRegistry().get('rituals')?.version).toBe('1.0.2');
    expect(NuqtaStorageEngine.getStudioNotes('rituals')).toEqual({ intention: 'Keep my note' });
  });

  it('keeps native routes and renders their existing studio component', async () => {
    const { container } = render(<App />);
    await settle();

    fireEvent.click(within(rail()).getByRole('button', { name: 'Quran Studio' }));
    await settle();

    expect(window.location.hash).toBe('#/quran');
    expect(container.querySelector('.studio-root[data-studio="quran"]')).not.toBeNull();
  });

  it('removes an uninstalled destination, recovers its route, and retains notes', async () => {
    saveRitualsInstallation();
    refreshStudioRegistry();
    const { container } = render(<App />);
    await settle();

    fireEvent.click(within(rail()).getByRole('button', { name: 'Rituals Studio' }));
    await settle();
    expect(window.location.hash).toBe('#/studio/rituals');

    act(() => {
      expect(NuqtaStorageEngine.saveStudioInstallations([])).toBe(true);
      refreshStudioRegistry();
    });
    await settle();

    expect(within(rail()).queryByRole('button', { name: 'Rituals Studio' })).toBeNull();
    expect(window.location.hash).toBe('#/today');
    expect(NuqtaStorageEngine.getStudioInstallations()).toEqual([]);
    expect(NuqtaStorageEngine.getStudioNotes('rituals')).toEqual({ intention: 'Keep my note' });
    expect(container.querySelector('.studio-runtime')).toBeNull();
  });

  it('opens a Marketplace-native studio from both Settings and the Sidebar', async () => {
    const languageLabInstallation: StudioInstallation = {
      id: languageLab.id,
      installedAt: '2026-12-17T00:00:00.000Z',
      source: 'marketplace',
      package: languageLab as NativeStudioPackage
    };
    expect(NuqtaStorageEngine.saveStudioInstallations([languageLabInstallation])).toBe(true);
    refreshStudioRegistry();

    const app = render(<App />);
    await settle();
    expect(within(rail()).getByRole('button', { name: 'Language Lab' })).toBeTruthy();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Language Lab' }));
    await waitFor(() => expect(window.location.hash).toBe('#/studio/language-lab'));
    await waitFor(() => expect(app.container.querySelector('.studio-page h1')).not.toBeNull());
    app.unmount();

    // Exercise the Settings action independently: it must target the same route.
    render(<ExtensionsStudiosSettings isAr={false} />);
    await settle();
    fireEvent.click(screen.getByRole('tab', { name: 'My studios' }));
    const languageLabCard = screen.getByText('Language Lab').closest('article');
    expect(languageLabCard).not.toBeNull();
    fireEvent.click(within(languageLabCard as HTMLElement).getByRole('button', { name: 'Open' }));
    expect(window.location.hash).toBe('#/studio/language-lab');
  });
  it('integrates a native Marketplace manifest with the trusted Drawing renderer and removes only its package record', async () => {
    useNuqtaStore.getState().createHabit({
      name: 'Drawing practice',
      anchor: 'After work, draw for a while',
      category: 'mind',
      timeOfDay: 'evening',
      specializedType: 'drawing'
    });
    const drawingHabit = useNuqtaStore.getState().habits.find((habit) => habit.specializedType === 'drawing');
    if (!drawingHabit) throw new Error('Drawing habit was not created.');
    useNuqtaStore.getState().addOrUpdateArtProject(drawingHabit!.id, {
      id: 'preserved-project',
      title: 'Watercolor study',
      stage: 'coloring',
      medium: 'watercolor',
      startedDate: '2026-12-16',
      totalMinutesSpent: 12,
      sessionsCount: 1
    });
    expect(NuqtaStorageEngine.saveStudioUserData([{ id: 'drawing', notes: { intention: 'Keep drawing notes' } }])).toBe(true);
    expect(NuqtaStorageEngine.saveStudioInstallations([{
      id: nativeDrawing.id,
      installedAt: '2026-12-16T00:00:00.000Z',
      source: 'marketplace',
      package: nativeDrawing
    }])).toBe(true);
    refreshStudioRegistry();

    render(<><App /><ExtensionsStudiosSettings isAr={false} /></>);
    await settle();
    expect(within(rail()).getByRole('button', { name: 'Creative Art Studio' })).toBeTruthy();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Creative Art Studio' }));
    await settle();

    expect(window.location.hash).toBe('#/drawing');
    expect(screen.getByText('Watercolor study')).toBeTruthy();
    expect(getStudioRegistry().get('drawing')?.rendererKey).toBe('drawing-view');

    fireEvent.click(screen.getByRole('tab', { name: 'My studios' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove studio' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await settle();

    expect(NuqtaStorageEngine.getStudioInstallations()).toEqual([]);
    expect(NuqtaStorageEngine.getStudioNotes('drawing')).toEqual({ intention: 'Keep drawing notes' });
    expect(useNuqtaStore.getState().habits.find((habit) => habit.specializedType === 'drawing')?.drawingData?.projects?.[0]?.id)
      .toBe('preserved-project');
    expect(getStudioRegistry().get('drawing')).toBeUndefined();
    expect(within(rail()).queryByRole('button', { name: 'Creative Art Studio' })).toBeNull();
    expect(window.location.hash).toBe('#/drawing');
  });
});
