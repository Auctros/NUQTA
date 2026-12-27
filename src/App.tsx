import { NuqtaStorageEngine } from './lib/storage';
import { useSyncStatus } from './lib/sync/useSyncStatus';
import { StorageIssueBanner } from './components/StorageIssueBanner';
import { UpdateBanner } from './components/UpdateBanner';
import { SyncStatusBadge } from './components/SyncStatusBadge';
import { localDateKey } from './lib/dateKey';
import { isTopmostOverlay, popOverlay, pushOverlay } from './lib/overlayStack';
import { isTaskPending } from './lib/taskStatus';
import React, { useEffect, useLayoutEffect, useState } from 'react';
import { useNuqtaStore } from './store/nuqtaStore';
import { useGoogleCalendarStore } from './store/googleCalendarStore';
import { courseFromPayload, describeYoutubeError, findCourseByPlaylistId, type PlaylistPayload, YoutubeClient } from './lib/youtubeClient';
import { readSharedPlaylistTarget } from './lib/youtubeShareTarget';
import { feedback } from './components/ui/dialogController';
import { NuqtaIcon } from './components/NuqtaIcon';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { SidebarNavGroup, SidebarNavItem } from './components/sidebar/SidebarNavGroup';
import { AppDock, type DockItem } from './components/dock/AppDock';
import { ActivityCompanion } from './components/ActivityCompanion';
import { applyThemeClass } from './lib/themeTransition';
import { readSidebarCollapsed, readSidebarGroups, writeSidebarCollapsed, writeSidebarGroups } from './lib/uiPrefs';
import { updateDockPrefs, useDockPrefs } from './lib/dockPrefs';
import { resolveDockSelection } from './lib/dockConfig';
import { initNavigationSync, isNavTab, readViewTab } from './lib/navigation';
import { useNavigation } from './lib/useNavigation';
import { NATIVE_STUDIO_IDS } from './lib/studioRegistry';
import { refreshStudioRegistry, useStudioRegistry } from './lib/studioRegistryStore';
import { WorkspaceTabs } from './components/workspace/WorkspaceTabs';
import { WorkspacePageView } from './components/workspace/WorkspacePageView';
import {
  addWorkspaceTab,
  pruneWorkspaceTabs,
  setActiveWorkspaceTab,
  tabIdForRoute,
  useWorkspaceTabs,
  workspacePanelId,
  workspaceTabButtonId,
  type WorkspacePage
} from './lib/workspaceTabs';
import { workspaceTabHasUnsavedWork } from './lib/workspaceTabGuards';

// Modals
import { RescueModal } from './components/RescueModal';
import { SundayRitualModal } from './components/SundayRitualModal';

import { useNuqtaReminders } from './lib/useNuqtaReminders';
import { CommandPalette, CommandItem } from './components/CommandPalette';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { listenForNotificationRoutes } from './lib/notifications';
import { unreadCount } from './lib/notificationEngine';
import { NotificationCenter } from './components/NotificationCenter';
import { DialogHost } from './components/ui/DialogHost';
import { CreateMenu, CreateMenuOption, requestCreate, CreateKind } from './components/ui/CreateMenu';

export default function App() {
  useNuqtaReminders();

  useEffect(() => listenForNotificationRoutes(), []);

  const {
    activeNavTab,
    initializeStore,
    profile,
    setLanguage,
    setTheme,
    requestFocus,
    tasks
  } = useNuqtaStore();

  // A selector rather than a whole-store subscription: the badge must update on every
  // read/dismiss, and deriving it here keeps that dependency explicit.
  const unreadNotifications = useNuqtaStore((s) => unreadCount(s.notifications));

  // One path for every destination change: the URL and the store move together.
  const { route, navigate } = useNavigation();
  const dockPrefs = useDockPrefs();
  // Focus is an immersive timer surface: its controls sit at the bottom of the
  // viewport, so the dock steps aside rather than covering Start / Reset / Log.
  const showDock = dockPrefs.visible && activeNavTab !== 'focus';
  const studioRegistry = useStudioRegistry();
  const studioRegistryRef = React.useRef(studioRegistry);
  studioRegistryRef.current = studioRegistry;
  const activeStudioId = activeNavTab === 'studio'
    ? route.view ?? ''
    : NATIVE_STUDIO_IDS.includes(activeNavTab) ? activeNavTab : '';
  const activeStudioContribution = activeStudioId ? studioRegistry.get(activeStudioId) : undefined;
  const activeSidebarId = activeNavTab === 'studio' && route.view
    ? `studio:${route.view}`
    : activeNavTab;
  const workspaceTabs = useWorkspaceTabs();
  const activeWorkspaceId = tabIdForRoute({ tab: activeNavTab, view: route.view });

  const [isStoreReady, setIsStoreReady] = useState(false);
  const [mountedWorkspacePages, setMountedWorkspacePages] = useState<string[]>([activeWorkspaceId]);
  const workspaceScrollMemory = React.useRef<Map<string, number>>(new Map());
  const previousWorkspaceId = React.useRef(activeWorkspaceId);
  const sharedPlaylistHandledRef = React.useRef(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const sidebarTokenRef = React.useRef<object | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(readSidebarGroups);
  const [sidebarHasMore, setSidebarHasMore] = useState(false);
  const [showNotificationModal, setShowNotificationModal] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [sidebarTooltip, setSidebarTooltip] = useState<{
    id: string;
    label: string;
    badge?: string;
    top: number;
    left?: number;
    right?: number;
  } | null>(null);
  const sidebarRef = React.useRef<HTMLElement | null>(null);
  const sidebarActiveIndicatorRef = React.useRef<HTMLSpanElement | null>(null);
  const topbarToggleRef = React.useRef<HTMLButtonElement | null>(null);

  // One active surface glides between destinations across the whole sidebar,
  // including different navigation groups. Measure in the sidebar's own space
  // so scrolling and RTL layouts remain correct.
  useLayoutEffect(() => {
    const sidebar = sidebarRef.current;
    const indicator = sidebarActiveIndicatorRef.current;
    if (!sidebar || !indicator) return;

    let frame = 0;
    const measure = () => {
      const target = sidebar.querySelector<HTMLElement>('.nav-item[aria-current="page"]');
      if (!target) {
        indicator.style.opacity = '0';
        return;
      }
      const sidebarRect = sidebar.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const x = targetRect.left - sidebarRect.left;
      const y = targetRect.top - sidebarRect.top + sidebar.scrollTop;
      indicator.style.width = `${targetRect.width}px`;
      indicator.style.height = `${targetRect.height}px`;
      indicator.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      indicator.style.opacity = '1';
    };
    const scheduleMeasure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };

    scheduleMeasure();
    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(sidebar);
    sidebar.addEventListener('scroll', scheduleMeasure, { passive: true });
    window.addEventListener('resize', scheduleMeasure, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      sidebar.removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [activeNavTab, sidebarCollapsed, expandedGroups]);

  useEffect(() => {
    let cancelled = false;
    NuqtaStorageEngine.recoverFromMirrorIfNeeded()
      .catch(() => false)
      .then(() => {
        if (!cancelled) {
          NuqtaStorageEngine.migrateStudioInstallationData();
          initializeStore();
          useGoogleCalendarStore.getState().hydrate();
          setIsStoreReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initializeStore]);

  // The browser companion sends a captured playlist into this already-open app tab.
  // Keep the bridge mounted at the app root so it works from every NUQTA section.
  useEffect(() => {
    if (!isStoreReady) return;

    const handleCompanionImport = (event: Event) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse((event as CustomEvent<string>).detail || '');
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== 'object') return;

      const message = parsed as { requestId?: unknown; payload?: unknown };
      if (typeof message.requestId !== 'string' || !message.requestId) return;
      const requestId = message.requestId;
      const respond = (result: Record<string, unknown>) => {
        window.dispatchEvent(new CustomEvent('nuqta:companion-import-result', {
          detail: JSON.stringify({ requestId, ...result })
        }));
      };

      try {
        const envelope = message.payload as {
          format?: unknown;
          version?: unknown;
          course?: PlaylistPayload;
        } | null;
        const payload = envelope?.format === 'nuqta-course-import' && envelope.version === 1
          ? envelope.course
          : undefined;

        if (
          !payload ||
          typeof payload.playlistId !== 'string' ||
          !payload.playlistId.trim() ||
          !Array.isArray(payload.videos) ||
          payload.videos.length === 0 ||
          payload.videos.some((video) =>
            !video || typeof video.videoId !== 'string' || typeof video.title !== 'string'
          )
        ) {
          throw new Error('The playlist data is invalid or incomplete.');
        }

        const store = useNuqtaStore.getState();
        const existing = findCourseByPlaylistId(store.courses, payload.playlistId);
        const course = courseFromPayload(
          payload,
          existing
            ? { id: existing.id, createdAt: existing.createdAt, linkedGoalId: existing.linkedGoalId }
            : undefined
        );

        store.upsertCourse(course);
        navigate('courses');
        respond({
          ok: true,
          title: course.title,
          playlistId: course.playlistId,
          videoCount: course.videos.length,
          updated: Boolean(existing)
        });
      } catch (error) {
        respond({
          ok: false,
          error: error instanceof Error ? error.message : 'NUQTA could not save this playlist.'
        });
      }
    };

    window.addEventListener('nuqta:companion-import', handleCompanionImport);
    return () => window.removeEventListener('nuqta:companion-import', handleCompanionImport);
  }, [isStoreReady, navigate]);

  // Keep the address bar and the screen in step: Back/Forward re-enter the app
  // through here, and a deep link is validated after recovered installations load.
  useEffect(() => {
    if (!isStoreReady) return;

    studioRegistryRef.current = refreshStudioRegistry();
    return initNavigationSync((route) => {
        const store = useNuqtaStore.getState();
        if (store.activeNavTab !== route.tab) store.setActiveNavTab(route.tab);
      }, useNuqtaStore.getState().activeNavTab, (id) => {
        const contribution = studioRegistryRef.current.get(id);
        return Boolean(contribution?.enabled);
      });
  }, [isStoreReady]);

  useEffect(() => {
    if (!isStoreReady || route.tab !== 'studio') return;
    const contribution = route.view ? studioRegistryRef.current.get(route.view) : undefined;
    if (!contribution || !contribution.enabled) {
      navigate('today', null, { replace: true });
    }
  }, [isStoreReady, route.tab, route.view, studioRegistry, navigate]);

  // Starts only when VITE_NUQTA_SYNC_URL is configured; otherwise this hook is inert
  // and the app stays purely local-first. The returned status is rendered in the
  // header so "paused", "offline" and "rejected" are visible rather than silent.
  const syncStatus = useSyncStatus(isStoreReady);

  // Sync html and body theme classes reliably on load and theme changes
  useEffect(() => {
    applyThemeClass(profile.theme, profile.accentColor);
  }, [profile.theme, profile.accentColor]);

  // The narrow-screen sidebar behaves as a drawer over the page, so it takes a
  // place on the overlay stack. Its own z-index decides the ranking, which is
  // what makes an open dialog outrank it.
  useEffect(() => {
    if (!sidebarOpen) return;
    const token = pushOverlay(() => {
      const el = document.querySelector('.sidebar');
      return el instanceof HTMLElement ? el : null;
    });
    sidebarTokenRef.current = token;
    return () => {
      popOverlay(token);
      sidebarTokenRef.current = null;
    };
  }, [sidebarOpen]);

  // Global hotkeys (Q for new task, Escape to close sidebar)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.key === 'f' || e.key === 'F') && e.shiftKey && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setIsSearchOpen((open) => !open);
        return;
      }
      if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setIsPaletteOpen((open) => !open);
        return;
      }
      if (e.key === 'Escape') {
        // The drawer answers Escape only while it is the topmost surface, so a
        // dialog opened over it keeps the key.
        if (sidebarOpen) {
          const token = sidebarTokenRef.current;
          const drawer = document.querySelector('.sidebar');
          if (token && isTopmostOverlay(token, drawer instanceof HTMLElement ? drawer : null)) {
            setSidebarOpen(false);
          }
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditable =
        !!target &&
        ((!!tag && ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) || target.isContentEditable);
      const isComposing = e.isComposing || e.keyCode === 229;
      const isQuickCaptureKey =
        (e.key === 'q' || e.key === 'Q') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;

      if (!isQuickCaptureKey || isEditable || isComposing) return;

      e.preventDefault();
      const focusInput = () => {
        const el = document.getElementById('quick-capture-input') as HTMLInputElement | null;
        if (el) {
          el.focus();
          el.select();
          return true;
        }
        return false;
      };

      if (!focusInput()) {
        navigate('today');
        window.setTimeout(focusInput, 80);
      }
    };
    const handleOpenSearch = () => setIsSearchOpen(true);
    const handleOpenPalette = () => setIsPaletteOpen(true);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('nuqta:open-search', handleOpenSearch);
    window.addEventListener('nuqta:open-palette', handleOpenPalette);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('nuqta:open-search', handleOpenSearch);
      window.removeEventListener('nuqta:open-palette', handleOpenPalette);
    };
  }, [navigate]);

  const isAr = profile.language === 'ar';
  // Android's installed-PWA share target opens NUQTA with ?url= or ?text=.
  // Reuse the same YouTube client and course persistence path as manual imports.
  useEffect(() => {
    if (!isStoreReady || sharedPlaylistHandledRef.current) return;
    const shared = readSharedPlaylistTarget(window.location.search);
    if (shared.status === 'none') return;
    sharedPlaylistHandledRef.current = true;
    // Consume the share payload immediately so refreshing cannot import it twice.
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('title');
    cleanUrl.searchParams.delete('text');
    cleanUrl.searchParams.delete('url');
    window.history.replaceState(window.history.state, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
    navigate('courses');
    if (shared.status === 'invalid') {
      feedback.error(isAr ? 'الرابط المُشارك لا يحتوي على قائمة تشغيل صالحة من يوتيوب.' : 'The shared link is not a valid YouTube playlist.');
      return;
    }
    const client = new YoutubeClient();
    void client.fetchPlaylist(shared.playlistId).then((result) => {
      if (!result.ok) {
        const message = describeYoutubeError(result.error, result.detail);
        feedback.error(isAr ? message.ar : message.en);
        return;
      }
      const store = useNuqtaStore.getState();
      const existing = findCourseByPlaylistId(store.courses, shared.playlistId);
      const course = courseFromPayload(result.value, existing
        ? { id: existing.id, createdAt: existing.createdAt, linkedGoalId: existing.linkedGoalId }
        : undefined);
      store.upsertCourse(course);
      feedback.success(existing
        ? (isAr ? 'تم تحديث الدورة من يوتيوب.' : 'Course refreshed from YouTube.')
        : (isAr ? 'تمت إضافة الدورة إلى مكتبتك.' : 'Course added to your library.'));
    }).catch(() => {
      feedback.error(isAr
        ? 'تعذّر استيراد القائمة. تحقّق من الاتصال وحاول مرة أخرى.'
        : 'Could not import the playlist. Check your connection and try again.');
    });
  }, [isStoreReady, isAr, navigate]);
  const todayStr = localDateKey();
  const todayDueCount = tasks.filter((t) => isTaskPending(t) && t.scheduledDate === todayStr).length;

  useEffect(() => {
    if (!sidebarCollapsed) {
      setSidebarTooltip(null);
    }
    writeSidebarCollapsed(sidebarCollapsed);
  }, [sidebarCollapsed]);

  const showCollapsedTooltip = (
    e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>,
    id: string,
    label: string,
    badge?: string
  ) => {
    if (!sidebarCollapsed || typeof window === 'undefined' || window.innerWidth <= 900) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setSidebarTooltip({
      id,
      label,
      badge,
      top: rect.top + rect.height / 2,
      ...(isAr ? { right: Math.round(window.innerWidth - rect.left + 12) } : { left: Math.round(rect.right + 12) })
    });
  };

  const hideCollapsedTooltip = () => {
    setSidebarTooltip(null);
  };

  // A group with no stored preference is open: the tree never hides a
  // destination the person has not deliberately folded away.
  const isGroupExpanded = (id: string) => expandedGroups[id] !== false;

  const toggleGroup = (id: string) =>
    setExpandedGroups((prev) => ({ ...prev, [id]: prev[id] === false }));

  useEffect(() => {
    writeSidebarGroups(expandedGroups);
  }, [expandedGroups]);

  const handleNavSelect = (destination: string) => {
    if (destination.startsWith('studio:')) {
      const id = destination.slice('studio:'.length);
      const contribution = studioRegistry.get(id);
      if (contribution?.enabled) navigate('studio', id);
    } else if (isNavTab(destination)) {
      navigate(destination);
    }
    if (window.innerWidth <= 900) setSidebarOpen(false);
  };

  // Reveal a bottom fade only while the rail actually has unreachable content
  // below the fold, so the indicator disappears the moment the end is reached.
  const syncSidebarOverflow = React.useCallback(() => {
    const el = sidebarRef.current;
    if (!el) return;
    setSidebarHasMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  }, []);

  useEffect(() => {
    const el = sidebarRef.current;
    if (!el) return;
    syncSidebarOverflow();
    // Observe the rail's box AND its content, so a badge appearing or a label
    // wrapping (which changes scrollHeight but not clientHeight) cannot leave a
    // stale fade behind.
    const observer = new ResizeObserver(syncSidebarOverflow);
    observer.observe(el);
    Array.from(el.children).forEach((child) => observer.observe(child));
    return () => observer.disconnect();
  }, [syncSidebarOverflow, sidebarCollapsed, isAr]);

  useEffect(() => {
    window.addEventListener('resize', syncSidebarOverflow);
    return () => window.removeEventListener('resize', syncSidebarOverflow);
  }, [syncSidebarOverflow]);

  const handleSidebarKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') {
      setSidebarTooltip(null);
      if (typeof window !== 'undefined' && window.innerWidth <= 900 && sidebarOpen) {
        setSidebarOpen(false);
        topbarToggleRef.current?.focus();
      }
      return;
    }

    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const target = e.target as HTMLElement | null;
    if (!target || target.dataset.sidebarNav !== 'true') return;

    const aside = sidebarRef.current;
    if (!aside) return;
    const items = Array.from(aside.querySelectorAll<HTMLButtonElement>('button[data-sidebar-nav="true"]')).filter(
      (btn) => !btn.disabled && btn.tabIndex !== -1 && btn.getAttribute('aria-hidden') !== 'true'
    );
    if (items.length === 0) return;

    const currentIndex = items.indexOf(target as HTMLButtonElement);
    if (currentIndex === -1) return;

    e.preventDefault();
    let nextIndex = currentIndex;
    if (e.key === 'ArrowDown') nextIndex = (currentIndex + 1) % items.length;
    else if (e.key === 'ArrowUp') nextIndex = (currentIndex - 1 + items.length) % items.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = items.length - 1;

    items[nextIndex]?.focus();
  };

  type NavDef = SidebarNavItem<string> & { dockLabel?: string };

  // The home destination stands on its own: it is the app's landing page, so it
  // must stay reachable even when every group is collapsed.
  const homeNav: NavDef[] = [
    { id: 'today', label: isAr ? 'نظرة عامة' : 'Overview', dockLabel: isAr ? 'الرئيسية' : 'Home', icon: 'grid', count: todayDueCount }
  ];

  const workspaceNav: NavDef[] = [
    { id: 'tasks', label: isAr ? 'المهام' : 'Tasks', icon: 'check-square' },
    { id: 'projects', label: isAr ? 'المشاريع' : 'Projects', icon: 'blocks' },
    { id: 'canvas', label: isAr ? 'لوحة الأفكار' : 'Canvas', dockLabel: isAr ? 'لوحة' : 'Canvas', icon: 'layers' },
    { id: 'goals', label: isAr ? 'الأهداف' : 'Goals', icon: 'target' },
    { id: 'focus', label: isAr ? 'التركيز' : 'Focus', icon: 'timer' }
  ];

  // Calendar and Timeline are the two ways NUQTA looks at time, so they read as
  // one planning branch rather than as two unrelated pages.
  const planningNav: NavDef[] = [
    { id: 'calendar', label: isAr ? 'التقويم' : 'Calendar', icon: 'calendar' },
    { id: 'timeline', label: isAr ? 'الجدول الزمني' : 'Timeline', dockLabel: isAr ? 'الزمن' : 'Timeline', icon: 'history' }
  ];

  // Habits is the general tracker; the studios are its specialised rooms, which
  // is why they belong under the same branch.
  const registeredStudios: NavDef[] = studioRegistry.enabled()
    .filter((contribution) => contribution.sidebar.group === 'studios')
    .map((contribution) => ({
      // Legacy built-in native studios have first-class NavTabs.
      // Marketplace-native studios use the shared /studio/:id route like declarative packages.
      id: isNavTab(contribution.id) ? contribution.id : `studio:${contribution.id}`,
      label: isAr ? contribution.name.ar : contribution.name.en,
      icon: contribution.icon
    }));
  const studiosNav: NavDef[] = [
    { id: 'habits', label: isAr ? 'العادات' : 'Habits', icon: 'repeat' },
    ...registeredStudios.filter((item) => !String(item.id).startsWith('studio:')),
    { id: 'courses', label: isAr ? 'استوديو الدورات' : 'Courses Studio', dockLabel: isAr ? 'الدورات' : 'Courses', icon: 'play' },
    ...registeredStudios.filter((item) => String(item.id).startsWith('studio:'))
  ];

  const lifeNav: NavDef[] = [
    { id: 'health', label: isAr ? 'الصحة' : 'Health', icon: 'activity' },
    { id: 'finance', label: isAr ? 'المال' : 'Money', icon: 'wallet' },
    { id: 'journal', label: isAr ? 'اليوميات' : 'Journal', icon: 'notebook' },
    { id: 'insights', label: isAr ? 'الرؤى' : 'Insights', icon: 'chart' },
    { id: 'rewards', label: isAr ? 'المكافآت والاستمرارية' : 'Gamification', dockLabel: isAr ? 'المكافآت' : 'Rewards', icon: 'trophy' },
    { id: 'archive', label: isAr ? 'الذاكرة والأرشيف' : 'Archive & History', dockLabel: isAr ? 'الأرشيف' : 'Archive', icon: 'archive' }
  ];

  /** The tree the rail renders: one disclosure level, no invented containers. */
  const navGroups: { id: string; label: string; items: NavDef[] }[] = [
    { id: 'workspace', label: isAr ? 'مساحة العمل' : 'Workspace', items: workspaceNav },
    { id: 'planning', label: isAr ? 'التخطيط' : 'Planning', items: planningNav },
    { id: 'studios', label: isAr ? 'استوديوهات الإتقان' : 'Habit Studios', items: studiosNav },
    { id: 'life', label: isAr ? 'الحياة والذات' : 'Life & Self', items: lifeNav }
  ];

  const allNavItems: NavDef[] = [
    ...homeNav,
    ...workspaceNav,
    ...planningNav,
    ...studiosNav,
    ...lifeNav
  ];

  // The tab registry is derived from the same destination defs the rail uses, so a
  // renamed or newly installed page appears in the + menu without a second list.
  const workspacePages: WorkspacePage[] = [
    ...homeNav.map((item) => ({
      id: item.id,
      tab: item.id as WorkspacePage['tab'],
      view: null,
      label: item.label,
      icon: item.icon,
      group: isAr ? 'الرئيسية' : 'Home'
    })),
    ...navGroups.flatMap((group) =>
      group.items.map((item) => {
        const studio = item.id.startsWith('studio:');
        return {
          id: item.id,
          tab: (studio ? 'studio' : item.id) as WorkspacePage['tab'],
          view: studio ? item.id.slice('studio:'.length) : null,
          label: item.label,
          icon: item.icon,
          group: group.label
        };
      })
    ),
    {
      id: 'profile',
      tab: 'profile' as WorkspacePage['tab'],
      view: null,
      label: isAr ? 'الملف الشخصي والإعدادات' : 'Profile & Settings',
      icon: 'user',
      group: isAr ? 'المزيد' : 'More'
    },
    {
      id: 'simulator',
      tab: 'simulator' as WorkspacePage['tab'],
      view: null,
      label: isAr ? 'محاكي التراكم' : 'What-If Simulator',
      icon: 'brain',
      group: isAr ? 'المزيد' : 'More'
    }
  ];
  const workspacePageById = new Map(workspacePages.map((page) => [page.id, page]));

  useEffect(() => {
    if (!isStoreReady) return;
    pruneWorkspaceTabs(new Set(workspacePages.map((page) => page.id)));
    // `workspacePages` is derived from the live studio registry; the id set is the
    // only thing the storage layer needs, and pruning is a no-op when it is valid.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStoreReady, studioRegistry]);

  useEffect(() => {
    if (!isStoreReady || !workspaceTabs.enabled) return;
    addWorkspaceTab(activeWorkspaceId);
    setActiveWorkspaceTab(activeWorkspaceId);
  }, [isStoreReady, workspaceTabs.enabled, activeWorkspaceId]);

  useEffect(() => {
    if (!isStoreReady) return;
    if (!workspaceTabs.enabled) {
      setMountedWorkspacePages([activeWorkspaceId]);
      return;
    }
    setMountedWorkspacePages((previous) => {
      const valid = workspaceTabs.tabs.length ? workspaceTabs.tabs : [activeWorkspaceId];
      const kept = previous.filter((id) => valid.includes(id));
      const ordered = [activeWorkspaceId, ...kept.filter((id) => id !== activeWorkspaceId)];
      // Bound the keep-alive set, but never evict a page that reports unsaved work:
      // switching tabs must not silently discard a draft the close guard protects.
      const next = ordered.filter((id, index) => index < 5 || workspaceTabHasUnsavedWork(id));
      return next.length === previous.length && next.every((id, index) => id === previous[index])
        ? previous
        : next;
    });
  }, [isStoreReady, workspaceTabs.enabled, workspaceTabs.tabs, activeWorkspaceId]);

  useEffect(() => {
    const remember = () => workspaceScrollMemory.current.set(activeWorkspaceId, window.scrollY);
    remember();
    window.addEventListener('scroll', remember, { passive: true });
    return () => {
      remember();
      window.removeEventListener('scroll', remember);
    };
  }, [activeWorkspaceId]);

  useLayoutEffect(() => {
    if (previousWorkspaceId.current === activeWorkspaceId) return;
    previousWorkspaceId.current = activeWorkspaceId;
    window.scrollTo(0, workspaceScrollMemory.current.get(activeWorkspaceId) ?? 0);
  }, [activeWorkspaceId]);

  // Dock candidates are the same destinations the rail and command palette use.
  // The persistent preference stores only ids; the registry stays the source of truth.
  const dockCandidates: DockItem[] = [
    ...homeNav.map((item) => ({ ...item, group: 'home', groupLabel: isAr ? 'الرئيسية' : 'Home' })),
    ...navGroups.flatMap((group) =>
      group.items.map((item) => ({ ...item, group: group.id, groupLabel: group.label }))
    )
  ];
  const resolvedDockIds = resolveDockSelection(
    dockCandidates.map((item) => item.id),
    dockPrefs
  ).visible;
  const dockById = new Map(dockCandidates.map((item) => [item.id, item]));
  const dockItems: DockItem[] = resolvedDockIds
    .map((id) => dockById.get(id))
    .filter((item): item is DockItem => Boolean(item));

  const hideDockItem = (id: string) => {
    if (dockPrefs.visibleItems.length <= 1) return;
    updateDockPrefs({ visibleItems: dockPrefs.visibleItems.filter((item) => item !== id) });
  };

  const openDockStudio = () => {
    navigate('profile');
    window.setTimeout(() => {
      document.getElementById('dock-studio')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 80);
  };

  /**
   * The real creation flows. Each item only exists because a view actually
   * listens for that kind — see `requestCreate` in ui/CreateMenu.
   */
  const createOptions: CreateMenuOption[] = [
    {
      kind: 'task',
      label: isAr ? 'مهمة' : 'Task',
      hint: isAr ? 'شيء يجب إنجازه اليوم' : 'Something to get done',
      icon: <NuqtaIcon name="check-square" className="w-4 h-4" />
    },
    {
      kind: 'habit',
      label: isAr ? 'عادة' : 'Habit',
      hint: isAr ? 'إيقاع يومي متكرر' : 'A repeating daily rhythm',
      icon: <NuqtaIcon name="repeat" className="w-4 h-4" />
    },
    {
      kind: 'goal',
      label: isAr ? 'هدف' : 'Goal',
      hint: isAr ? 'نتيجة أبعد مدى' : 'A longer-horizon outcome',
      icon: <NuqtaIcon name="target" className="w-4 h-4" />
    },
    {
      kind: 'project',
      label: isAr ? 'مشروع' : 'Project',
      hint: isAr ? 'عمل متعدد الخطوات' : 'Multi-step work',
      icon: <NuqtaIcon name="blocks" className="w-4 h-4" />
    },
    {
      kind: 'expense',
      label: isAr ? 'مصروف' : 'Expense',
      hint: isAr ? 'تسجيل حركة مالية' : 'Log money going out',
      icon: <NuqtaIcon name="wallet" className="w-4 h-4" />
    },
    {
      kind: 'journal',
      label: isAr ? 'تدوينة' : 'Journal entry',
      hint: isAr ? 'تفريغ الفكرة الحالية' : 'Write today down',
      icon: <NuqtaIcon name="notebook" className="w-4 h-4" />
    }
  ];

  /**
   * Send the person to the screen that owns this kind, then ask that screen to
   * open its form. Navigation is synchronous in the store, but the view has to
   * mount before it can hear the event, so the dispatch waits one frame.
   */
  const handleCreate = (kind: CreateKind) => {
    const destination: Record<CreateKind, typeof activeNavTab> = {
      task: 'tasks',
      habit: 'habits',
      goal: 'goals',
      project: 'projects',
      expense: 'finance',
      journal: 'journal'
    };
    navigate(destination[kind]);
    if (window.innerWidth <= 900) setSidebarOpen(false);
    window.setTimeout(() => requestCreate(kind), 0);
  };

  const paletteItems: CommandItem[] = [
    ...allNavItems.map((item) => ({
      id: `nav-${item.id}`,
      label: item.label,
      hint: isAr ? 'صفحة' : 'Page',
      group: isAr ? 'التنقل' : 'Navigate',
      keywords: [String(item.id)],
      run: () => handleNavSelect(item.id)
    })),
    {
      id: 'act-profile',
      label: isAr ? 'الملف الشخصي والإعدادات' : 'Profile & Settings',
      hint: isAr ? 'إجراء' : 'Action',
      group: isAr ? 'إجراءات' : 'Actions',
      keywords: ['profile', 'settings', 'preferences', 'data', 'backup'],
      run: () => navigate('profile')
    },
    {
      id: 'act-simulator',
      label: isAr ? 'محاكي التراكم (ماذا لو)' : 'What-If Simulator',
      hint: isAr ? 'إجراء' : 'Action',
      group: isAr ? 'إجراءات' : 'Actions',
      keywords: ['simulator', 'what if'],
      run: () => navigate('simulator')
    },
    {
      id: 'act-focus',
      label: isAr ? 'بدء جلسة تركيز' : 'Start a Focus Session',
      hint: isAr ? 'إجراء' : 'Action',
      group: isAr ? 'إجراءات' : 'Actions',
      keywords: ['focus', 'timer', 'pomodoro'],
      run: () => navigate('focus')
    }
  ];

  const handleWorkspaceTabNavigate = React.useCallback(
    (pageId: string) => {
      const page = workspacePageById.get(pageId);
      if (!page) {
        navigate('today');
        return;
      }
      const view = page.tab === 'studio' ? page.view : readViewTab(page.tab);
      navigate(page.tab, view);
    },
    [navigate, workspacePageById]
  );

  const getPageTitle = () => {
    if (activeStudioContribution) {
      return isAr ? activeStudioContribution.name.ar : activeStudioContribution.name.en;
    }
    switch (activeNavTab) {
      case 'today': return isAr ? 'نظرة عامة' : 'Overview';
      case 'tasks': return isAr ? 'المهام' : 'Tasks';
      case 'habits': return isAr ? 'العادات' : 'Habits';
      case 'quran': return isAr ? 'استوديو حفظ القرآن' : 'Quran Studio';
      case 'reading': return isAr ? 'استوديو وخزانة القراءة' : 'Reading Vault';
      case 'workout': return isAr ? 'استوديو اللياقة' : 'Home Workout';
      case 'drawing': return isAr ? 'مرسم الإبداع والفن' : 'Creative Art Studio';
      case 'walking': return isAr ? 'استوديو المشي' : 'Walking Studio';
      case 'courses': return isAr ? 'استوديو الدورات' : 'Courses Studio';
      case 'goals': return isAr ? 'الأهداف' : 'Goals';
      case 'focus': return isAr ? 'التركيز' : 'Focus';
      case 'calendar': return isAr ? 'التقويم' : 'Calendar';
      case 'timeline': return isAr ? 'مساحة الجدول الزمني' : 'Timeline Workspace';
      case 'finance': return isAr ? 'المال' : 'Money';
      case 'health': return isAr ? 'الصحة' : 'Health';
      case 'journal': return isAr ? 'اليوميات' : 'Journal';
      case 'insights': return isAr ? 'الرؤى والأنماط' : 'Insights & Patterns';
      case 'rewards': return isAr ? 'المكافآت والاستمرارية' : 'Gamification & Streaks';
      case 'archive': return isAr ? 'الذاكرة الشاملة والأرشيف الموحد' : 'Universal Archive & History';
      case 'profile': return isAr ? 'الملف الشخصي والإعدادات' : 'Profile & Settings';
      case 'simulator': return isAr ? 'محاكي التراكم' : '"What If" Simulator';
      default: return isAr ? 'نظرة عامة' : 'Overview';
    }
  };

  const renderedWorkspacePages = workspaceTabs.enabled
    ? (mountedWorkspacePages.includes(activeWorkspaceId)
        ? mountedWorkspacePages
        : [activeWorkspaceId, ...mountedWorkspacePages])
    : [activeWorkspaceId];

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className={`app-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${sidebarOpen ? 'drawer-open' : ''} ${showDock ? '' : 'dock-hidden'}`}
      data-dock-position={showDock ? dockPrefs.position : 'none'}
    >
      <AmbientBackdrop />
      <StorageIssueBanner isAr={isAr} />
      <UpdateBanner isAr={isAr} />
      {/* Global Modals */}
      <RescueModal />
      <SundayRitualModal />
      {/* Interaction layer: every in-app confirm/alert/prompt and toast */}
      <DialogHost />
      <CommandPalette
        open={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
        items={paletteItems}
        isAr={isAr}
      />
      <GlobalSearchModal
        open={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        isAr={isAr}
        onOpenResult={(result) => {
          requestFocus(result.domain, result.recordId);
          // History domains are not all sections ('review' has no screen of its own),
          // so only follow the ones that actually navigate.
          if (isNavTab(result.domain)) navigate(result.domain);
        }}
      />

      {/* Mobile Scrim Backdrop */}
      <div
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
        className={`sidebar-scrim ${sidebarOpen ? 'open' : ''}`}
      />

      {/* Collapsed Sidebar Floating Glass Tooltip */}
      {sidebarTooltip && (
        <div
          key={sidebarTooltip.id}
          role="tooltip"
          id={`sidebar-tip-${sidebarTooltip.id}`}
          className="sidebar-tooltip"
          style={{
            top: `${sidebarTooltip.top}px`,
            ...(isAr
              ? { right: `${sidebarTooltip.right ?? 96}px` }
              : { left: `${sidebarTooltip.left ?? 96}px` })
          }}
        >
          <span>{sidebarTooltip.label}</span>
          {sidebarTooltip.badge && (
            <span className="sidebar-tooltip-badge tabular-nums">{sidebarTooltip.badge}</span>
          )}
        </div>
      )}

      {/* ==================== SIDEBAR ==================== */}
      <aside
        ref={sidebarRef}
        aria-label={isAr ? 'التنقل الرئيسي' : 'Primary navigation'}
        onScroll={() => {
          hideCollapsedTooltip();
          syncSidebarOverflow();
        }}
        onKeyDown={handleSidebarKeyDown}
        className={`sidebar ${sidebarOpen ? 'open' : ''} ${sidebarHasMore ? 'has-more' : ''}`}
      >
        <span ref={sidebarActiveIndicatorRef} className="sidebar-active-indicator" aria-hidden="true" />
        {/* Brand Row with Collapse Toggle */}
        <div className="brand-row">
          <button
            type="button"
            className="brand-mark-btn"
            aria-label={
              sidebarCollapsed
                ? isAr
                  ? 'توسيع الشريط الجانبي'
                  : 'Expand Sidebar'
                : isAr
                ? 'نظرة عامة'
                : 'Go to Overview'
            }
            aria-expanded={sidebarCollapsed ? false : undefined}
            aria-describedby={sidebarTooltip?.id === 'brand' ? 'sidebar-tip-brand' : undefined}
            onClick={() => {
              if (sidebarCollapsed && window.innerWidth > 900) {
                setSidebarCollapsed(false);
                hideCollapsedTooltip();
              } else {
                navigate('today');
                if (window.innerWidth <= 900) setSidebarOpen(false);
              }
            }}
            onMouseEnter={(e) =>
              showCollapsedTooltip(e, 'brand', isAr ? 'توسيع الشريط الجانبي' : 'Expand Sidebar')
            }
            onMouseLeave={hideCollapsedTooltip}
            onFocus={(e) =>
              showCollapsedTooltip(e, 'brand', isAr ? 'توسيع الشريط الجانبي' : 'Expand Sidebar')
            }
            onBlur={hideCollapsedTooltip}
          >
            <span className="brand-mark" aria-hidden="true"></span>
          </button>

          <div className="brand-copy" aria-hidden={sidebarCollapsed}>
            <span className="brand-name">
              NUQTA<span className="brand-period">.</span>
            </span>
            <span className="brand-tag">
              {isAr ? 'نظام إدارة الحياة' : 'Life Operating System'}
            </span>
          </div>

          {/* Hide Sidebar button (Desktop & Mobile) */}
          <button
            type="button"
            tabIndex={sidebarCollapsed ? -1 : 0}
            aria-hidden={sidebarCollapsed}
            aria-expanded={!sidebarCollapsed}
            onClick={() => {
              hideCollapsedTooltip();
              if (window.innerWidth <= 900) {
                setSidebarOpen(false);
              } else {
                setSidebarCollapsed(true);
              }
            }}
            className="icon-btn sidebar-collapse-btn text-muted hover:text-[var(--text-primary)]"
            title={isAr ? 'طي الشريط الجانبي' : 'Collapse Sidebar'}
            aria-label={isAr ? 'طي الشريط الجانبي' : 'Collapse Sidebar'}
          >
            <NuqtaIcon name={isAr ? 'chevronRight' : 'chevronLeft'} className="w-4 h-4" />
          </button>
        </div>

        {/* Create menu — every entry runs a real creation flow. */}
        <div className="capture-shortcut" data-sidebar-nav="true">
          <CreateMenu
            isAr={isAr}
            label={isAr ? 'إنشاء عنصر جديد' : 'Create something'}
            triggerText={isAr ? 'إنشاء' : 'Create'}
            options={createOptions}
            onSelect={handleCreate}
          />
        </div>

        <SidebarNavGroup
          items={homeNav}
          activeId={activeSidebarId}
          onNavigate={handleNavSelect}
          tooltipId={sidebarTooltip?.id ?? null}
          onShowTooltip={showCollapsedTooltip}
          onHideTooltip={hideCollapsedTooltip}
          collapsed={sidebarCollapsed}
        />

        {navGroups.map((group) => (
          <SidebarNavGroup
            key={group.id}
            groupId={group.id}
            label={group.label}
            items={group.items}
            activeId={activeSidebarId}
            onNavigate={handleNavSelect}
            tooltipId={sidebarTooltip?.id ?? null}
            onShowTooltip={showCollapsedTooltip}
            onHideTooltip={hideCollapsedTooltip}
            expanded={isGroupExpanded(group.id)}
            onToggleExpanded={() => toggleGroup(group.id)}
            collapsed={sidebarCollapsed}
          />
        ))}

        <div className="sidebar-spacer"></div>

      </aside>

      {/* Profile dock — a standalone destination kept outside the scrolling
          rail so it stays pinned in place and never moves with the nav list. */}
      <div className={`profile-dock ${sidebarOpen ? 'open' : ''}`}>
        <button
          type="button"
          data-sidebar-nav="true"
          aria-label={profile.name || (isAr ? 'الملف الشخصي' : 'Local profile')}
          aria-current={activeNavTab === 'profile' ? 'page' : undefined}
          aria-describedby={sidebarTooltip?.id === 'profile' ? 'sidebar-tip-profile' : undefined}
          onClick={() => {
            hideCollapsedTooltip();
            navigate('profile');
            if (window.innerWidth <= 900) setSidebarOpen(false);
          }}
          onMouseEnter={(e) =>
            showCollapsedTooltip(
              e,
              'profile',
              profile.name || (isAr ? 'الملف الشخصي' : 'Local profile'),
              isAr ? 'محلي' : 'Private'
            )
          }
          onMouseLeave={hideCollapsedTooltip}
          onFocus={(e) =>
            showCollapsedTooltip(
              e,
              'profile',
              profile.name || (isAr ? 'الملف الشخصي' : 'Local profile'),
              isAr ? 'محلي' : 'Private'
            )
          }
          onBlur={hideCollapsedTooltip}
          className="profile-row"
        >
          <span className="avatar" style={profile.avatarDataUrl ? { overflow: 'hidden', padding: 0 } : undefined}>
            {profile.avatarDataUrl ? (
              <img src={profile.avatarDataUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : profile.name ? (
              profile.name.charAt(0)
            ) : (
              <NuqtaIcon name="user" className="w-4 h-4" />
            )}
          </span>
          <div className="profile-details">
            <strong>{profile.name || (isAr ? 'الملف الشخصي' : 'Local profile')}</strong>
            {profile.name && (
              <small>
                {isAr ? 'ملف محلي · خاص' : 'Local profile · Private'}
              </small>
            )}
          </div>
          <span className="more-dots">···</span>
        </button>
      </div>

      {/* ==================== MAIN CONTENT AREA ==================== */}
      <div className="main-area">
        {/* The tab strip belongs to the main panel's upper frame. The panel
            contains the internal topbar and page viewport; the active tab
            opens into its surface. */}
        <div className="workspace-panel-frame" data-tabs={isStoreReady && workspaceTabs.enabled ? 'on' : 'off'}>
          {isStoreReady && workspaceTabs.enabled && (
            <WorkspaceTabs
              pages={workspacePages}
              activeId={activeWorkspaceId}
              isAr={isAr}
              onNavigate={handleWorkspaceTabNavigate}
            />
          )}

          <section className="workspace-panel">
            {/* Internal header: part of the main panel, not a global bar above it. */}
            <header className="topbar">
              <div className="topbar-start">
                <button
                  ref={topbarToggleRef}
                  type="button"
                  onClick={() => {
                    hideCollapsedTooltip();
                    if (window.innerWidth <= 900) {
                      setSidebarOpen(!sidebarOpen);
                    } else {
                      setSidebarCollapsed(!sidebarCollapsed);
                    }
                  }}
                  className={`icon-btn ${sidebarCollapsed ? 'border-accent/40 bg-accent/10 text-accent' : ''}`}
                  aria-label="Toggle sidebar"
                  aria-expanded={typeof window !== 'undefined' && window.innerWidth <= 900 ? sidebarOpen : !sidebarCollapsed}
                  title={isAr ? (sidebarCollapsed ? 'توسيع الشريط الجانبي' : 'طي الشريط الجانبي') : (sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar')}
                >
                  <NuqtaIcon name="menu" className="w-5 h-5" />
                </button>

                {/* Breadcrumbs */}
                <div className="breadcrumbs">
                  <span>{isAr ? 'مساحتك' : 'Workspace'}</span>
                  <span className="breadcrumb-slash">/</span>
                  <strong>{getPageTitle()}</strong>
                </div>
              </div>

              <div className="topbar-actions">
                {/* Local Only Pill */}
                <div className="offline-pill">
                  <span className="status-dot"></span>
                  <span>{isAr ? 'محلي وآمن' : 'Local & private'}</span>
                </div>

                {/* Sync status: compact pill beside the other header actions */}
                <SyncStatusBadge status={syncStatus} isAr={isAr} />

                {/* Global Search */}
                <button
                  onClick={() => setIsSearchOpen(true)}
                  className="icon-btn"
                  title={isAr ? 'البحث الشامل (Ctrl+Shift+F)' : 'Global Search (Ctrl+Shift+F)'}
                  aria-label={isAr ? 'البحث الشامل' : 'Global search'}
                >
                  <NuqtaIcon name="search" className="w-4 h-4" />
                </button>

                {/* Language Toggle */}
                <button
                  onClick={() => setLanguage(isAr ? 'en' : 'ar')}
                  className="icon-btn"
                  title={isAr ? 'التبديل إلى الإنجليزية' : 'Switch to Arabic'}
                >
                  <span className="lang-glyph">{isAr ? 'EN' : 'ع'}</span>
                </button>

                {/* Theme Toggle (Dark / Light) */}
                <button
                  onClick={() => setTheme(profile.theme === 'dark' ? 'light' : 'dark')}
                  className="icon-btn"
                  title={profile.theme === 'dark' ? (isAr ? 'المظهر الفاتح' : 'Light Mode') : (isAr ? 'المظهر الداكن' : 'Dark Mode')}
                >
                  <NuqtaIcon name={profile.theme === 'dark' ? 'sun' : 'moon'} className="w-4 h-4" />
                </button>

                {/* Notification Bell */}
                <div className="relative">
                  <button
                    onClick={() => setShowNotificationModal(!showNotificationModal)}
                    className="icon-btn"
                    title={isAr ? 'مركز الإشعارات والتنبيهات' : 'Notification Center'}
                    aria-expanded={showNotificationModal}
                    aria-haspopup="dialog"
                  >
                    <NuqtaIcon name="bell" className="w-4 h-4" />
                    {unreadNotifications > 0 && (
                      <span
                        className="absolute -top-0.5 -end-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--brand-strong)] px-1 text-[9px] font-bold text-[var(--text-on-accent)]"
                        aria-hidden="true"
                      >
                        {unreadNotifications > 99 ? '99+' : unreadNotifications}
                      </span>
                    )}
                    <span className="sr-only">
                      {isAr
                        ? `مركز الإشعارات، ${unreadNotifications} غير مقروء`
                        : `Notification Center, ${unreadNotifications} unread`}
                    </span>
                  </button>

                  <NotificationCenter
                    open={showNotificationModal}
                    onClose={() => setShowNotificationModal(false)}
                    isAr={isAr}
                  />
                </div>
              </div>
            </header>

            {/* Page Content */}
            <main className={`page-content ${activeNavTab === 'today' || activeNavTab === 'timeline' ? 'dashboard-wide' : ''} ${activeNavTab === 'today' ? 'dashboard-home-page' : ''}`}>
              <div className="workspace-pages">
                {renderedWorkspacePages.map((pageId) => {
                  const page = workspacePageById.get(pageId) ?? {
                    id: activeWorkspaceId,
                    tab: activeNavTab,
                    view: route.view,
                    label: '',
                    icon: 'square' as const,
                    group: ''
                  };
                  const active = pageId === activeWorkspaceId;
                  return (
                    <div
                      key={page.id}
                      id={workspacePanelId(page.id)}
                      className="workspace-page"
                      role="tabpanel"
                      aria-labelledby={active ? workspaceTabButtonId(page.id) : undefined}
                      hidden={!active}
                    >
                      <WorkspacePageView
                        tab={page.tab}
                        view={page.view}
                        isAr={isAr}
                        studioRegistry={studioRegistry}
                        dockItems={dockCandidates}
                      />
                    </div>
                  );
                })}
              </div>

              {/* A living companion across sections, not a Focus-only widget. It lives
                  inside `.page-content` because the `page-in` animation gives that
                  element a stacking context; a dialog rendered here at z 80 then
                  paints over the fixed card (z 23) instead of being trapped below it. */}
              <ActivityCompanion />
            </main>
          </section>
        </div>

        {/* App Footer */}
        <footer className="app-footer">
          <span>
            NUQTA<span style={{ color: 'var(--accent-strong)' }}>.</span>{' '}
            <span>{isAr ? 'وقت أقل في الإدارة. حياة أكثر في عيشها.' : 'Less time managing. More life lived.'}</span>
          </span>
          <span className="footer-privacy">
            <NuqtaIcon name="lock" className="tiny-lock" />
            <span>{isAr ? 'بياناتك لا تغادر هذا الجهاز' : 'Your data stays on this device'}</span>
          </span>
        </footer>
      </div>

      {/* Shortcut layer: three destinations that also live in the rail, kept
          within reach while the rail is folded or parked behind the drawer.
          Unmounting, rather than hiding with CSS, keeps a disabled dock out of
          the tab order, the accessibility tree, and pointer hit-testing. */}
      {showDock && (
        <AppDock
          items={dockItems}
          activeId={activeSidebarId}
          onNavigate={handleNavSelect}
          isAr={isAr}
          prefs={dockPrefs}
          onHideItem={hideDockItem}
          onCustomize={openDockStudio}
        />
      )}
    </div>
  );
}

