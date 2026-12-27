import React, { useEffect, useRef, useState } from 'react';
import { NuqtaIcon } from '../NuqtaIcon';
import { laneCreateCopy, type TimelineCreateKind } from '../../lib/timeline/creation';
import type { TimelineDomain } from '../../lib/timeline/types';

export interface TimelineInlineDraftProps {
  kind: TimelineCreateKind;
  domain: TimelineDomain;
  dateLabel: string;
  left: number;
  isAr: boolean;
  onCommit: (title: string) => void;
  onCancel: () => void;
}

const KIND_ICON = {
  task: 'check',
  goal: 'target',
  habit: 'repeat',
  project: 'layers',
  milestone: 'flag'
} as const;

/**
 * A tiny in-place creation editor. It belongs to a lane and a date, so the
 * person never leaves the canvas to create a record. Enter commits, Escape
 * cancels, and leaving the editor commits only when a real title exists.
 */
export const TimelineInlineDraft: React.FC<TimelineInlineDraftProps> = ({
  kind,
  domain,
  dateLabel,
  left,
  isAr,
  onCommit,
  onCancel
}) => {
  const [title, setTitle] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);
  const laneKind = kind;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const finish = (commit: boolean) => {
    if (doneRef.current) return;
    doneRef.current = true;
    const value = title.trim();
    if (commit && value) onCommit(value);
    else onCancel();
  };

  return (
    <form
      className="tl-draft"
      dir={isAr ? 'rtl' : 'ltr'}
      style={{ left }}
      onSubmit={(event) => {
        event.preventDefault();
        finish(true);
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          finish(false);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          finish(true);
        }
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        // A modal opened from the tab chrome must not blur the editor into a
        // silent commit or cancel; the guard is asking whether to close.
        if (document.querySelector('[aria-modal="true"]')) return;
        finish(true);
      }}
      aria-label={laneCreateCopy(laneKind, isAr)}
    >
      <span className="tl-draft-type" aria-hidden="true">
        <NuqtaIcon name={KIND_ICON[laneKind]} className="w-3.5 h-3.5" />
        {laneCreateCopy(laneKind, isAr)}
      </span>
      <div className="tl-draft-row">
        <input
          ref={inputRef}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={
            isAr
              ? laneKind === 'task'
                ? 'عنوان المهمة'
                : laneKind === 'goal'
                  ? 'عنوان الهدف'
                  : laneKind === 'habit'
                    ? 'اسم العادة'
                    : laneKind === 'project'
                      ? 'اسم المشروع'
                      : 'عنوان المحطة'
              : laneKind === 'task'
                ? 'Task title'
                : laneKind === 'goal'
                  ? 'Goal title'
                  : laneKind === 'habit'
                    ? 'Habit name'
                    : laneKind === 'project'
                      ? 'Project name'
                      : 'Milestone title'
          }
          aria-label={isAr ? 'عنوان العنصر الجديد' : 'New item title'}
          dir="auto"
        />
        <span className="tl-draft-date">{dateLabel}</span>
        <button type="submit" className="tl-draft-save" aria-label={isAr ? 'حفظ' : 'Save'}>
          <NuqtaIcon name="check" className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          className="tl-draft-cancel"
          aria-label={isAr ? 'إلغاء' : 'Cancel'}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => finish(false)}
        >
          <NuqtaIcon name="close" className="w-3.5 h-3.5" />
        </button>
      </div>
      <span className="tl-draft-hint">{isAr ? 'Enter للحفظ · Esc للإلغاء' : 'Enter to save · Esc to cancel'}</span>
    </form>
  );
};

export default TimelineInlineDraft;
