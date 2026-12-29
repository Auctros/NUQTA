import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNuqtaStore } from '../store/nuqtaStore';
import {
  GOAL_ENTITY_META,
  GOAL_RELATIONSHIP_WEIGHT_MAX,
  GOAL_RELATIONSHIP_WEIGHT_MIN,
  legacyRelationshipsForGoal,
  migrateGoalRelationships,
  relationshipIdFor,
  type GoalRelationshipPatch
} from '../lib/goalRelationships';
import type { Goal, GoalEntityType, GoalRelationship } from '../types';
import { Badge, Button, Input, Modal, NuqtaDatePicker, SpringCheck } from './ui';
import { feedback } from './ui/dialogController';
import { NuqtaIcon } from './NuqtaIcon';

export interface EntityGoalLink {
  goal: Goal;
  relationship: GoalRelationship;
  /** False when the link only exists as a legacy single-goal field and has not been canonicalised yet. */
  backed: boolean;
}

/**
 * Resolve every goal that currently links `entityType:entityId`.
 * `relationships` is authoritative once present on a goal; a goal without one falls
 * back to its legacy id lists. `legacyGoalId` covers an old source record whose
 * reverse `linkedGoalId` was never mirrored into the goal's legacy list.
 */
export function getEntityGoalLinks(
  goals: Goal[],
  entityType: GoalEntityType,
  entityId: string,
  legacyGoalId?: string
): EntityGoalLink[] {
  if (!entityId) return [];
  const now = new Date().toISOString();
  const found = new Map<string, EntityGoalLink>();
  for (const goal of goals) {
    const rels = Array.isArray(goal.relationships)
      ? goal.relationships
      : legacyRelationshipsForGoal(goal, now);
    const relationship = rels.find((r) => r.entityType === entityType && r.entityId === entityId);
    if (relationship) found.set(goal.id, { goal, relationship, backed: true });
  }
  if (legacyGoalId && !found.has(legacyGoalId)) {
    const goal = goals.find((g) => g.id === legacyGoalId);
    if (goal) {
      const createdAt = goal.createdAt || now;
      found.set(goal.id, {
        goal,
        backed: false,
        relationship: {
          id: relationshipIdFor(goal.id, entityType, entityId),
          goalId: goal.id,
          entityType,
          entityId,
          weight: 1,
          contributionMode: 'weighted',
          included: true,
          includePriorProgress: true,
          createdAt,
          updatedAt: createdAt
        }
      });
    }
  }
  return Array.from(found.values());
}

const STATUS_META: Record<Goal['status'], { en: string; ar: string; tone: 'success' | 'info' | 'warning' | 'neutral' }> = {
  active: { en: 'Active', ar: 'نشط', tone: 'success' },
  completed: { en: 'Completed', ar: 'مكتمل', tone: 'info' },
  paused: { en: 'Paused', ar: 'متوقف', tone: 'warning' },
  archived: { en: 'Archived', ar: 'مؤرشف', tone: 'neutral' }
};

const STATUS_ORDER: Record<Goal['status'], number> = {
  active: 0,
  paused: 1,
  completed: 2,
  archived: 3
};

const ERROR_LABEL: Record<string, { en: string; ar: string }> = {
  missing_source: { en: 'This record no longer exists.', ar: 'لم يعد هذا السجل موجوداً.' },
  goal_not_found: { en: 'That goal no longer exists.', ar: 'لم يعد هذا الهدف موجوداً.' },
  invalid_entity: { en: 'This record cannot be linked.', ar: 'تعذّر ربط هذا السجل.' },
  invalid_weight: { en: 'Weight must be a number between 0.1 and 10.', ar: 'يجب أن يكون الوزن رقماً بين 0.1 و10.' },
  invalid_mode: { en: 'Unsupported contribution mode.', ar: 'نمط المساهمة غير مدعوم.' },
  not_found: { en: 'The link could not be found.', ar: 'تعذّر العثور على الربط.' }
};

const errorText = (code: string | undefined, isAr: boolean): string => {
  const meta = code ? ERROR_LABEL[code] : undefined;
  if (!meta) return isAr ? 'تعذّر حفظ الربط.' : 'Could not save the link.';
  return isAr ? meta.ar : meta.en;
};

interface RelationshipConfigPanelProps {
  goal: Goal;
  relationship: GoalRelationship;
  isAr: boolean;
  onSaved: (message: string) => void;
}

/**
 * In-place configuration for one goal link. Every edit writes through the canonical
 * `updateGoalRelationship` action so the engine, counters and history share one source.
 */
export const RelationshipConfigPanel: React.FC<RelationshipConfigPanelProps> = ({
  goal,
  relationship,
  isAr,
  onSaved
}) => {
  const updateGoalRelationship = useNuqtaStore((s) => s.updateGoalRelationship);
  const [weightDraft, setWeightDraft] = useState(String(relationship.weight));
  const [noteDraft, setNoteDraft] = useState(relationship.scope?.note ?? '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setWeightDraft(String(relationship.weight));
  }, [relationship.weight]);
  useEffect(() => {
    setNoteDraft(relationship.scope?.note ?? '');
  }, [relationship.scope?.note]);

  const commit = (patch: GoalRelationshipPatch, message: string): boolean => {
    const result = updateGoalRelationship(goal.id, relationship.id, patch);
    if (!result.ok) {
      setError(errorText(result.error, isAr));
      return false;
    }
    setError(null);
    onSaved(message);
    return true;
  };

  const commitWeight = (): void => {
    const parsed = Number(weightDraft.trim());
    if (!Number.isFinite(parsed) || parsed < GOAL_RELATIONSHIP_WEIGHT_MIN || parsed > GOAL_RELATIONSHIP_WEIGHT_MAX) {
      setError(errorText('invalid_weight', isAr));
      return;
    }
    if (parsed === relationship.weight) {
      setError(null);
      return;
    }
    commit({ weight: parsed }, isAr ? `الوزن ${parsed}×` : `Weight ${parsed}×`);
  };

  const commitNote = (): void => {
    const next = noteDraft.trim();
    if (next === (relationship.scope?.note ?? '')) return;
    const scope = {
      ...(relationship.scope ?? {}),
      note: next || undefined
    };
    const hasContent = Boolean(scope.startDate || scope.endDate || scope.note);
    commit(
      { scope: hasContent ? scope : (null as unknown as undefined) },
      isAr ? 'حُفظ نطاق الربط' : 'Scope saved'
    );
  };

  const commitScopeDates = (patch: { startDate?: string; endDate?: string }): void => {
    const nextScope = { ...(relationship.scope ?? {}), ...patch };
    if (!nextScope.startDate) delete nextScope.startDate;
    if (!nextScope.endDate) delete nextScope.endDate;
    const hasContent = Boolean(nextScope.startDate || nextScope.endDate || nextScope.note);
    commit(
      { scope: hasContent ? nextScope : (null as unknown as undefined) },
      isAr ? 'حُفظ نطاق الربط' : 'Scope saved'
    );
  };

  return (
    <div className="mt-2 rounded-[var(--r-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3 space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="text-[var(--fs-micro)] font-semibold text-[var(--text-secondary)]" htmlFor={`rel-weight-${relationship.id}`}>
            {isAr ? 'وزن الارتباط (0.1 – 10)' : 'Link weight (0.1 – 10)'}
          </label>
          <div className="flex items-center gap-1.5">
            <Input
              id={`rel-weight-${relationship.id}`}
              type="number"
              inputMode="decimal"
              min={GOAL_RELATIONSHIP_WEIGHT_MIN}
              max={GOAL_RELATIONSHIP_WEIGHT_MAX}
              step={0.1}
              value={weightDraft}
              onChange={(e) => setWeightDraft(e.target.value)}
              onBlur={commitWeight}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitWeight();
                }
              }}
              className="h-8 w-24 text-[var(--fs-xs)]"
              aria-label={isAr ? 'وزن الارتباط' : 'Link weight'}
            />
            <span className="text-[var(--fs-micro)] text-[var(--text-tertiary)]">
              {isAr ? '× مضاعف على الوزن الأساسي' : '× multiplier on the base weight'}
            </span>
          </div>
        </div>

        <div className="space-y-1">
          <span className="text-[var(--fs-micro)] font-semibold text-[var(--text-secondary)]">
            {isAr ? 'نمط المساهمة' : 'Contribution mode'}
          </span>
          <div className="inline-flex rounded-[var(--r-sm)] border border-[var(--border-default)] bg-[var(--surface-raised)] p-0.5" role="group" aria-label={isAr ? 'نمط المساهمة' : 'Contribution mode'}>
            <button
              type="button"
              aria-pressed={relationship.contributionMode === 'weighted'}
              onClick={() =>
                relationship.contributionMode !== 'weighted' &&
                commit({ contributionMode: 'weighted' }, isAr ? 'نمط مرجّح' : 'Weighted mode saved')
              }
              className={`px-2.5 py-1 rounded-[var(--r-xs)] text-[var(--fs-micro)] font-semibold ${
                relationship.contributionMode === 'weighted'
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-strong)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {isAr ? 'مرجّح' : 'Weighted'}
            </button>
            <button
              type="button"
              aria-pressed={relationship.contributionMode === 'informational'}
              onClick={() =>
                relationship.contributionMode !== 'informational' &&
                commit({ contributionMode: 'informational' }, isAr ? 'نمط معلوماتي' : 'Informational mode saved')
              }
              className={`px-2.5 py-1 rounded-[var(--r-xs)] text-[var(--fs-micro)] font-semibold ${
                relationship.contributionMode === 'informational'
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-strong)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {isAr ? 'معلوماتي' : 'Informational'}
            </button>
          </div>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="flex items-start gap-2">
          <SpringCheck
            checked={relationship.included}
            onChange={(checked) =>
              commit({ included: checked }, checked ? (isAr ? 'أُدرج في التقدم' : 'Included in progress') : (isAr ? 'استُبعد من التقدم' : 'Excluded from progress'))
            }
            size="sm"
            strike="none"
            ariaLabel={isAr ? 'تضمين هذا الارتباط في حساب التقدم' : 'Include this link in progress'}
          />
          <div className="min-w-0">
            <p className="text-[var(--fs-xs)] font-medium text-[var(--text-primary)]">
              {isAr ? 'تضمين في حساب التقدم' : 'Include in progress'}
            </p>
            <p className="text-[var(--fs-micro)] text-[var(--text-tertiary)] leading-relaxed">
              {relationship.included
                ? isAr
                  ? 'العنصر نشط ومحسوب حسب نمط المساهمة.'
                  : 'Active and counted according to its contribution mode.'
                : isAr
                  ? 'يبقى مرتبطاً لكنه لا يؤثر على النسبة.'
                  : 'Stays linked but does not affect the percentage.'}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-2">
          <SpringCheck
            checked={relationship.includePriorProgress}
            onChange={(checked) =>
              commit(
                { includePriorProgress: checked },
                checked
                  ? isAr
                    ? 'يشمل التقدم السابق'
                    : 'Prior progress counted'
                  : isAr
                    ? 'التقدم بعد الربط فقط'
                    : 'Only progress after linking'
              )
            }
            size="sm"
            strike="none"
            ariaLabel={isAr ? 'احتساب التقدم المنجز قبل الربط' : 'Count progress completed before linking'}
          />
          <div className="min-w-0">
            <p className="text-[var(--fs-xs)] font-medium text-[var(--text-primary)]">
              {isAr ? 'احتساب التقدم السابق' : 'Count prior progress'}
            </p>
            <p className="text-[var(--fs-micro)] text-[var(--text-tertiary)] leading-relaxed">
              {relationship.includePriorProgress
                ? isAr
                  ? 'يشمل ما أُنجز قبل تاريخ الربط.'
                  : 'Includes work that was already done before linking.'
                : isAr
                  ? 'يشمل ما يُنجز بعد تاريخ الربط فقط.'
                  : 'Only work completed after this link was created counts.'}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="block text-[var(--fs-micro)] font-semibold text-[var(--text-secondary)]">
              {isAr ? 'من تاريخ (اختياري)' : 'From date (optional)'}
            </span>
            <NuqtaDatePicker
              value={relationship.scope?.startDate ?? ''}
              onChange={(e) => commitScopeDates({ startDate: e.target.value })}
              isAr={isAr}
              size="sm"
              clearable
              placeholder={isAr ? 'بدون حد أدنى' : 'No start limit'}
              ariaLabel={isAr ? 'تاريخ بداية النطاق' : 'Scope start date'}
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[var(--fs-micro)] font-semibold text-[var(--text-secondary)]">
              {isAr ? 'إلى تاريخ (اختياري)' : 'To date (optional)'}
            </span>
            <NuqtaDatePicker
              value={relationship.scope?.endDate ?? ''}
              onChange={(e) => commitScopeDates({ endDate: e.target.value })}
              isAr={isAr}
              size="sm"
              clearable
              min={relationship.scope?.startDate}
              placeholder={isAr ? 'بدون حد أقصى' : 'No end limit'}
              ariaLabel={isAr ? 'تاريخ نهاية النطاق' : 'Scope end date'}
            />
          </label>
        </div>
        <label className="block space-y-1">
          <span className="block text-[var(--fs-micro)] font-semibold text-[var(--text-secondary)]">
            {isAr ? 'ملاحظة النطاق (اختياري)' : 'Scope note (optional)'}
          </span>
          <Input
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onBlur={commitNote}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitNote();
              }
            }}
            maxLength={240}
            placeholder={isAr ? 'مثال: المرحلة الثانية فقط' : 'e.g. phase two only'}
            className="h-8 text-[var(--fs-xs)]"
            aria-label={isAr ? 'ملاحظة النطاق' : 'Scope note'}
          />
        </label>
      </div>

      <p className="text-[var(--fs-micro)] text-[var(--text-tertiary)] leading-relaxed">
        {isAr
          ? 'الوزن الأساسي مشتق من طبيعة المصدر (أولوية المهمة وحجمها، جدولة العادة وتكرارها، دروس الدورة، خطوات المشروع). الوزن المضبوط هنا مضاعف عليه.'
          : 'Base weights come from the source itself (task priority and size, habit schedule, course lessons, project steps). The configured weight multiplies that base.'}
      </p>

      {error && (
        <p className="text-[var(--fs-micro)] text-[var(--tone-danger)]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};

export interface GoalLinkControlProps {
  entityType: GoalEntityType;
  entityId: string;
  entityTitle: string;
  isAr: boolean;
  /** `icon` is the subtle trigger used in dense rows; `button` is the labelled trigger. */
  variant?: 'icon' | 'button';
  className?: string;
  /** Legacy reverse field on the source record, used as a display fallback before canonicalisation. */
  legacyGoalId?: string;
  onOpenGoal?: (goalId: string) => void;
}

/**
 * Contextual goal linking for one source record.
 *
 * The dialog lists every goal with search, current selection, multi-select toggling,
 * per-link configuration, unlink, an empty state, and a direct "create goal & link"
 * action. It writes only through the canonical relationship store, so the same link
 * appears immediately on the goal page and every other picker.
 */
export const GoalLinkControl: React.FC<GoalLinkControlProps> = ({
  entityType,
  entityId,
  entityTitle,
  isAr,
  variant = 'icon',
  className = '',
  legacyGoalId,
  onOpenGoal
}) => {
  const goals = useNuqtaStore((s) => s.goals);
  const addGoalRelationship = useNuqtaStore((s) => s.addGoalRelationship);
  const removeGoalRelationship = useNuqtaStore((s) => s.removeGoalRelationship);
  const updateGoal = useNuqtaStore((s) => s.updateGoal);
  const createGoal = useNuqtaStore((s) => s.createGoal);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newGoalCategory, setNewGoalCategory] = useState<Goal['category']>('personal');

  const meta = GOAL_ENTITY_META[entityType];
  const links = useMemo(
    () => getEntityGoalLinks(goals, entityType, entityId, legacyGoalId),
    [goals, entityType, entityId, legacyGoalId]
  );
  const linkByGoalId = useMemo(() => new Map(links.map((l) => [l.goal.id, l])), [links]);

  const orderedGoals = useMemo(() => {
    return [...goals].sort((a, b) => {
      const aLinked = linkByGoalId.has(a.id) ? 0 : 1;
      const bLinked = linkByGoalId.has(b.id) ? 0 : 1;
      if (aLinked !== bLinked) return aLinked - bLinked;
      const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (statusDiff !== 0) return statusDiff;
      return a.title.localeCompare(b.title);
    });
  }, [goals, linkByGoalId]);

  const visibleGoals = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return orderedGoals;
    return orderedGoals.filter((g) => {
      const category = isAr ? g.category : g.category;
      return (
        g.title.toLowerCase().includes(q) ||
        (g.description ?? '').toLowerCase().includes(q) ||
        category.includes(q)
      );
    });
  }, [orderedGoals, query, isAr]);

  const notifySaved = (message: string): void => {
    setSaved(message);
  };

  const close = (): void => {
    setOpen(false);
    setSaved(null);
    setExpandedId(null);
    setQuery('');
    setCreating(false);
  };

  const openDialog = (): void => {
    setSaved(null);
    setOpen(true);
  };

  const backLink = (link: EntityGoalLink): void => {
    if (link.backed) return;
    const now = new Date().toISOString();
    const base = migrateGoalRelationships(link.goal, { now });
    updateGoal(link.goal.id, { relationships: [...(base.relationships ?? []), link.relationship] });
  };

  const linkEntity = (goal: Goal): void => {
    const res = addGoalRelationship(goal.id, { entityType, entityId });
    if (!res.ok) {
      feedback.error(errorText(res.error, isAr));
      return;
    }
    notifySaved(
      res.alreadyLinked
        ? isAr
          ? `"${goal.title}" مرتبط بالفعل.`
          : `Already linked to "${goal.title}".`
        : isAr
          ? `تم الحفظ — رُبط بـ "${goal.title}".`
          : `Saved — linked to "${goal.title}".`
    );
  };

  const unlinkEntity = (link: EntityGoalLink): void => {
    if (!link.backed) backLink(link);
    const res = removeGoalRelationship(link.goal.id, link.relationship.id);
    if (!res.ok) {
      feedback.error(errorText(res.error, isAr));
      return;
    }
    if (expandedId === link.relationship.id) setExpandedId(null);
    notifySaved(
      isAr ? `تم الحفظ — أُلغي الربط مع "${link.goal.title}".` : `Saved — unlinked from "${link.goal.title}".`
    );
  };

  const toggleGoal = (goal: Goal): void => {
    const existing = linkByGoalId.get(goal.id);
    if (existing) unlinkEntity(existing);
    else linkEntity(goal);
  };

  const createAndLink = (event: React.FormEvent): void => {
    event.preventDefault();
    const title = newGoalTitle.trim();
    if (!title) return;
    const before = new Set(useNuqtaStore.getState().goals.map((g) => g.id));
    createGoal({ title, category: newGoalCategory, timeframe: 'quarterly', keyResults: [] });
    const created = useNuqtaStore.getState().goals.find((g) => !before.has(g.id));
    if (!created) {
      feedback.error(isAr ? 'تعذّر إنشاء الهدف.' : 'Could not create the goal.');
      return;
    }
    const res = addGoalRelationship(created.id, { entityType, entityId });
    if (!res.ok) {
      feedback.error(errorText(res.error, isAr));
      return;
    }
    setNewGoalTitle('');
    setCreating(false);
    setSaved(
      isAr
        ? `تم الحفظ — أُنشئ هدف "${created.title}" ورُبط بهذا العنصر.`
        : `Saved — created "${created.title}" and linked this item.`
    );
  };

  const linkedCount = links.length;
  const triggerLabel =
    linkedCount > 0
      ? isAr
        ? `مرتبط بـ ${linkedCount} ${linkedCount === 1 ? 'هدف' : 'أهداف'} — إدارة الروابط`
        : `Linked to ${linkedCount} ${linkedCount === 1 ? 'goal' : 'goals'} — manage links`
      : isAr
        ? `ربط ${meta.singularAr} بهدف`
        : `Link ${meta.singularEn.toLowerCase()} to a goal`;

  return (
    <>
      {variant === 'icon' ? (
        <button
          type="button"
          className={`mini-icon relative ${linkedCount > 0 ? 'text-accent' : ''} ${className}`}
          onClick={openDialog}
          aria-label={triggerLabel}
          title={triggerLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <NuqtaIcon name="target" className="w-4 h-4" />
          {linkedCount > 0 && (
            <span
              className="absolute -top-0.5 -end-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[var(--brand)] text-[var(--text-on-accent)] text-[9px] font-bold grid place-items-center leading-none"
              aria-hidden="true"
            >
              {linkedCount}
            </span>
          )}
        </button>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          onClick={openDialog}
          className={`relative ${linkedCount > 0 ? 'text-accent' : ''} ${className}`}
          aria-label={triggerLabel}
          title={triggerLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <NuqtaIcon name="target" className="w-3.5 h-3.5" />
          <span>
            {linkedCount > 0
              ? isAr
                ? `${linkedCount} ${linkedCount === 1 ? 'هدف مرتبط' : 'أهداف مرتبطة'}`
                : `${linkedCount} linked ${linkedCount === 1 ? 'goal' : 'goals'}`
              : isAr
                ? 'ربط بهدف'
                : 'Link to a goal'}
          </span>
        </Button>
      )}

      {typeof document !== 'undefined' && createPortal(
        <div dir={isAr ? 'rtl' : 'ltr'}>
        <Modal
        open={open}
        onClose={close}
        size="md"
        title={isAr ? `ربط ${meta.singularAr} بهدف` : `Link ${meta.singularEn.toLowerCase()} to a goal`}
        description={
          isAr
            ? `"${entityTitle}" — يمكن ربط نفس العنصر بعدة أهداف، ولكل هدف وزنه ونمطه الخاص.`
            : `"${entityTitle}" — one item can link to several goals, each with its own weight and mode.`
        }
        closeLabel={isAr ? 'إغلاق' : 'Close'}
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="text-[var(--fs-micro)] text-[var(--text-tertiary)]">
              {isAr
                ? 'التغييرات تُحفظ فوراً.'
                : 'Changes are saved immediately.'}
            </span>
            <Button variant="secondary" size="sm" onClick={close}>
              {isAr ? 'تم' : 'Done'}
            </Button>
          </div>
        }
      >
        <div className="min-w-0 space-y-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isAr ? 'ابحث في الأهداف…' : 'Search goals…'}
                aria-label={isAr ? 'بحث في الأهداف' : 'Search goals'}
                className="h-9 text-[var(--fs-xs)]"
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              icon="plus"
              onClick={() => setCreating((v) => !v)}
              aria-expanded={creating}
            >
              {isAr ? 'هدف جديد' : 'New goal'}
            </Button>
          </div>

          <div aria-live="polite" role="status" className="min-h-[20px]">
            {saved && (
              <div className="flex items-center gap-2 rounded-[var(--r-sm)] border border-[var(--tone-success-line)] bg-[var(--tone-success-wash)] px-2.5 py-1.5 text-[var(--fs-xs)] text-[var(--tone-success)]">
                <NuqtaIcon name="check" className="w-3.5 h-3.5 shrink-0" />
                <span>{saved}</span>
              </div>
            )}
          </div>

          {creating && (
            <form
              onSubmit={createAndLink}
              className="rounded-[var(--r-md)] border border-[var(--border-default)] bg-[var(--surface-inset)] p-3 space-y-2"
            >
              <p className="text-[var(--fs-xs)] font-semibold text-[var(--text-primary)]">
                {isAr ? 'إنشاء هدف وربطه فوراً' : 'Create a goal and link it now'}
              </p>
              <Input
                value={newGoalTitle}
                onChange={(e) => setNewGoalTitle(e.target.value)}
                placeholder={isAr ? 'عنوان الهدف الجديد…' : 'New goal title…'}
                aria-label={isAr ? 'عنوان الهدف الجديد' : 'New goal title'}
                maxLength={120}
                autoFocus
                required
                className="h-9 text-[var(--fs-xs)]"
              />
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className="select h-9 flex-1 min-w-[140px] text-[var(--fs-xs)]"
                  value={newGoalCategory}
                  onChange={(e) => setNewGoalCategory(e.target.value as Goal['category'])}
                  aria-label={isAr ? 'تصنيف الهدف' : 'Goal category'}
                >
                  <option value="personal">{isAr ? 'شخصي' : 'Personal'}</option>
                  <option value="career">{isAr ? 'مهني' : 'Career'}</option>
                  <option value="health">{isAr ? 'صحة' : 'Health'}</option>
                  <option value="finance">{isAr ? 'مالي' : 'Finance'}</option>
                  <option value="intellect">{isAr ? 'فكري' : 'Intellect'}</option>
                </select>
                <Button type="submit" size="sm" disabled={!newGoalTitle.trim()}>
                  {isAr ? 'إنشاء وربط' : 'Create & link'}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setCreating(false)}>
                  {isAr ? 'إلغاء' : 'Cancel'}
                </Button>
              </div>
            </form>
          )}

          {goals.length === 0 ? (
            <div className="rounded-[var(--r-md)] border border-dashed border-[var(--border-default)] bg-[var(--surface-inset)] px-4 py-6 text-center space-y-2">
              <span className="inline-grid place-items-center w-9 h-9 rounded-[var(--r-md)] bg-[var(--surface-chip)] text-accent">
                <NuqtaIcon name="target" className="w-4 h-4" />
              </span>
              <p className="text-[var(--fs-sm)] font-semibold text-[var(--text-primary)]">
                {isAr ? 'لا توجد أهداف بعد' : 'No goals yet'}
              </p>
              <p className="text-[var(--fs-xs)] text-[var(--text-secondary)] max-w-sm mx-auto">
                {isAr
                  ? 'أنشئ هدفاً أولاً ثم اربط هذا العنصر به. ستُحتسب مساهمته تلقائياً من بياناته الفعلية.'
                  : 'Create a first goal and link this item to it. Its contribution will be derived from real records automatically.'}
              </p>
              <Button size="sm" icon="plus" onClick={() => setCreating(true)}>
                {isAr ? 'إنشاء هدف وربطه' : 'Create a goal and link it'}
              </Button>
            </div>
          ) : visibleGoals.length === 0 ? (
            <div className="rounded-[var(--r-md)] border border-dashed border-[var(--border-default)] bg-[var(--surface-inset)] px-4 py-5 text-center space-y-2">
              <p className="text-[var(--fs-sm)] font-semibold text-[var(--text-primary)]">
                {isAr ? 'لا أهداف تطابق البحث' : 'No goals match your search'}
              </p>
              <Button variant="ghost" size="sm" icon="close" onClick={() => setQuery('')}>
                {isAr ? 'مسح البحث' : 'Clear search'}
              </Button>
            </div>
          ) : (
            <ul className="space-y-2">
              {visibleGoals.map((goal) => {
                const link = linkByGoalId.get(goal.id);
                const linked = Boolean(link);
                const statusMeta = STATUS_META[goal.status];
                const expanded = linked && expandedId === link!.relationship.id;
                return (
                  <li
                    key={goal.id}
                    className={`min-w-0 rounded-[var(--r-md)] border p-2.5 ${
                      linked
                        ? 'border-[var(--brand-soft-border)] bg-[var(--brand-soft)]/40'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-raised)]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <SpringCheck
                        checked={linked}
                        onChange={() => toggleGoal(goal)}
                        size="sm"
                        strike="none"
                        ariaLabel={
                          linked
                            ? isAr
                              ? `إلغاء الربط مع ${goal.title}`
                              : `Unlink from ${goal.title}`
                            : isAr
                              ? `ربط بـ ${goal.title}`
                              : `Link to ${goal.title}`
                        }
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[var(--fs-sm)] font-semibold text-[var(--text-primary)] break-words">
                            {goal.title}
                          </span>
                          <Badge tone={statusMeta.tone}>{isAr ? statusMeta.ar : statusMeta.en}</Badge>
                          {linked && (
                            <>
                              <Badge tone="info">{link!.relationship.weight}×</Badge>
                              <Badge tone="neutral">
                                {link!.relationship.contributionMode === 'weighted'
                                  ? isAr
                                    ? 'مرجّح'
                                    : 'Weighted'
                                  : isAr
                                    ? 'معلوماتي'
                                    : 'Informational'}
                              </Badge>
                              {!link!.relationship.included && (
                                <Badge tone="warning">{isAr ? 'مستبعد' : 'Excluded'}</Badge>
                              )}
                              {!link!.relationship.includePriorProgress && (
                                <Badge tone="warning">{isAr ? 'بعد الربط فقط' : 'After linking only'}</Badge>
                              )}
                              {!link!.backed && (
                                <Badge tone="neutral">{isAr ? 'رابط قديم' : 'Legacy link'}</Badge>
                              )}
                            </>
                          )}
                        </div>
                        {goal.description && (
                          <p className="text-[var(--fs-micro)] text-[var(--text-tertiary)] mt-0.5 line-clamp-1">
                            {goal.description}
                          </p>
                        )}
                        {linked && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              className="btn subtle small text-[var(--fs-micro)]"
                              onClick={() => setExpandedId(expanded ? null : link!.relationship.id)}
                              aria-expanded={expanded}
                            >
                              <NuqtaIcon name="settings" className="w-3 h-3" />
                              {expanded ? (isAr ? 'إخفاء الإعدادات' : 'Hide settings') : isAr ? 'إعدادات الربط' : 'Link settings'}
                            </button>
                            {onOpenGoal && (
                              <button
                                type="button"
                                className="btn subtle small text-[var(--fs-micro)]"
                                onClick={() => {
                                  close();
                                  onOpenGoal(goal.id);
                                }}
                              >
                                <NuqtaIcon name="target" className="w-3 h-3" />
                                {isAr ? 'فتح الهدف' : 'Open goal'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    {expanded && link && (
                      <RelationshipConfigPanel
                        goal={goal}
                        relationship={link.relationship}
                        isAr={isAr}
                        onSaved={(message) =>
                          notifySaved(
                            isAr
                              ? `تم الحفظ — ${message} في "${goal.title}".`
                              : `Saved — ${message} on "${goal.title}".`
                          )
                        }
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {links.length > 0 && (
            <p className="text-[var(--fs-micro)] text-[var(--text-tertiary)] leading-relaxed">
              {isAr
                ? `مرتبط حالياً بـ ${links.length} ${links.length === 1 ? 'هدف' : 'أهداف'}. إلغاء الربط يزيل الصلة الإحصائية فقط ولا يحذف السجل الأصلي.`
                : `Currently linked to ${links.length} ${links.length === 1 ? 'goal' : 'goals'}. Unlinking removes the statistical link only; the source record is never deleted.`}
            </p>
          )}
        </div>
        </Modal>
        </div>,
        document.body
      )}
    </>
  );
};

export default GoalLinkControl;
