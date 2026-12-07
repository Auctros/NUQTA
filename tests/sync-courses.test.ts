// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { backfillCoursesIfNeeded, seedBaselineFromStorage } from '../src/lib/sync/changeCapture';
import { courseFromPayload } from '../src/lib/youtubeClient';
import { readOutbox } from '../src/lib/sync/outbox';

const BASELINE_KEY = 'nuqta_sync_baseline_v1';

describe('courses sync backfill', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('uploads the existing course library when an older baseline has no courses section', () => {
    localStorage.setItem(BASELINE_KEY, JSON.stringify({ tasks: {}, habits: {} }));
    const courses = [
      { id: 'course-a', title: 'Course A', playlistId: 'PL-A' },
      { id: 'course-b', title: 'Course B', playlistId: 'PL-B' }
    ];

    const result = backfillCoursesIfNeeded(courses);

    expect(result?.created).toBe(2);
    expect(readOutbox().entries).toHaveLength(2);
    expect(readOutbox().entries.map((entry) => entry.section)).toEqual(['courses', 'courses']);
    expect(readOutbox().entries.map((entry) => entry.recordId)).toEqual(['course-a', 'course-b']);
  });

  it('backfills courses once on a fresh baseline and does not enqueue them again', () => {
    seedBaselineFromStorage(() => []);
    const courses = [{ id: 'course-a', title: 'Course A' }];

    const first = backfillCoursesIfNeeded(courses);
    const second = backfillCoursesIfNeeded(courses);

    expect(first?.created).toBe(1);
    expect(second).toBeNull();
    expect(readOutbox().entries).toHaveLength(1);
  });

  it('reconciles a course library that becomes available after the migration marker was set', () => {
    seedBaselineFromStorage(() => []);
    localStorage.setItem('nuqta_courses_sync_backfill_v4', 'done');
    const courses = [{ id: 'restored-course', title: 'Restored Course' }];

    const first = backfillCoursesIfNeeded(courses);
    const second = backfillCoursesIfNeeded(courses);

    expect(first?.created).toBe(1);
    expect(second).toBeNull();
    expect(readOutbox().entries).toHaveLength(1);
  });

  it('backfills even when an older baseline already has the courses section populated', () => {
    const courses = [{ id: 'course-a', title: 'Course A' }];
    seedBaselineFromStorage((section) => section === 'courses' ? courses : []);

    const first = backfillCoursesIfNeeded(courses);
    const second = backfillCoursesIfNeeded(courses);

    expect(first?.created).toBe(1);
    expect(second).toBeNull();
    expect(readOutbox().entries).toHaveLength(1);
  });

  it('assigns a fresh sync record id to a re-import while refreshes retain an existing id', () => {
    const payload = {
      playlistId: 'PL-restored',
      title: 'Restored course',
      itemCount: 1,
      truncated: false,
      videos: [{ videoId: 'video-1', title: 'Video 1', position: 0, unavailable: false }]
    };
    const first = courseFromPayload(payload);
    const reimported = courseFromPayload(payload);
    const refreshed = courseFromPayload(payload, {
      id: first.id,
      createdAt: first.createdAt,
      linkedGoalId: undefined
    });

    expect(first.id).toMatch(/^course-[0-9a-f-]{36}$/i);
    expect(reimported.id).not.toBe(first.id);
    expect(refreshed.id).toBe(first.id);
    expect(reimported.playlistId).toBe(first.playlistId);
  });
});
