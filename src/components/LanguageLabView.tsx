import React from 'react';
import { useNuqtaStore } from '../store/nuqtaStore';
import { languageLabText as t } from '../lib/languageLabTranslations';
import {
  createDefaultLanguageLabState,
  computeActivityTotals,
  type LanguageProfile,
  type LearningSource,
  type LearningGoal,
  type LearningSession,
  type ProgressObservation,
  type VocabNote,
  type Skill,
  type SourceType,
  type ObservationKind,
  type LevelCode,
  SKILLS,
  SOURCE_TYPES,
  OBSERVATION_KINDS,
} from '../lib/languageLab';
import { NuqtaStorageEngine } from '../lib/storage';
import { localDateKey } from '../lib/dateKey';
import { StudioFrame, StudioSection, StudioStat, StudioBars, StudioEmpty, type StudioTab } from './studios/StudioKit';
import { Button, Field, Input, Modal, NuqtaDatePicker, NuqtaSelect, Textarea } from './ui';
import { dialogs, feedback } from './ui/dialogController';
import { NuqtaIcon } from './NuqtaIcon';

type Tab = 'overview' | 'languages' | 'sources' | 'goals' | 'sessions' | 'progress' | 'notes';

const LEVELS: LevelCode[] = ['unknown', 'beginner', 'a1', 'a2', 'b1', 'b2', 'c1', 'c2', 'native'];
const uid = (): string => (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `ll_${Date.now()}_${(Date.now() % 100000).toString(36)}`);
const nowIso = () => new Date().toISOString();
const today = () => localDateKey();

const levelLabel = (v: LevelCode, isAr: boolean) => {
  const map: Record<LevelCode, string> = {
    unknown: isAr ? '??? ????' : 'Not specified',
    beginner: isAr ? '?????' : 'Beginner',
    a1: 'A1', a2: 'A2', b1: 'B1', b2: 'B2', c1: 'C1', c2: 'C2',
    native: isAr ? '??? ??' : 'Native-like',
  };
  return map[v];
};
const skillLabel = (s: Skill, isAr: boolean) => ({ listening: t('Listening',''), reading: t('Reading',''), speaking: t('Speaking',''), writing: t('Writing',''), vocabulary: t('Vocabulary',''), grammar: t('Grammar','') }[s]);
const sourceLabel = (s: SourceType, isAr: boolean) => ({
  course: t('Course/platform',''), teacher: t('Teacher/tutor',''), book: t('Book',''), video: t('Video/channel',''),
  podcast: t('Podcast',''), conversation: t('Conversation partner',''), exchange: t('Language exchange',''), practice: t('Personal practice',''), other: t('Other','')
}[s]);
const kindLabel = (k: ObservationKind, isAr: boolean) => ({
  self_assessment: t('Self-assessment',''), external_result: t('External result',''), teacher_feedback: t('Teacher feedback',''), note: t('Note','')
}[k]);
const statusLabel = (s: string, isAr: boolean) => ({ active: t('Active',''), paused: t('Paused',''), completed: t('Completed',''), archived: t('Archived',''), done: t('Done','') }[s] || s);

const fmtMins = (mins: number, isAr: boolean) => {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h <= 0) return `${m} ${t('min','')}`;
  if (m === 0) return isAr ? `${h} ?` : `${h}h`;
  return isAr ? `${h} ? ${m} ?` : `${h}h ${m}m`;
};

const Pill: React.FC<{ tone?: 'accent' | 'neutral' | 'success' | 'warn'; children: React.ReactNode }> = ({ tone = 'neutral', children }) => (
  <span className={`ll-pill ll-pill--${tone}`}>{children}</span>
);

export const LanguageLabView: React.FC = () => {
  const { profile: appProfile } = useNuqtaStore();
  const isAr = appProfile.language === 'ar';

  const [state, setState] = React.useState(() => NuqtaStorageEngine.getLanguageLabState());
  const [tab, setTab] = React.useState<Tab>('overview');
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [showProfileModal, setShowProfileModal] = React.useState(false);
  const [showSourceModal, setShowSourceModal] = React.useState(false);
  const [showGoalModal, setShowGoalModal] = React.useState(false);
  const [showSessionModal, setShowSessionModal] = React.useState(false);
  const [showObsModal, setShowObsModal] = React.useState(false);
  const [showNoteModal, setShowNoteModal] = React.useState(false);

  const save = (next: ReturnType<typeof createDefaultLanguageLabState>) => {
    const stamped = { ...next, updatedAt: nowIso() };
    const ok = NuqtaStorageEngine.saveLanguageLabState(stamped);
    if (!ok) { setError(t('Could not save. Your previous data is still safe.', '')); return false; }
    setState(stamped); setError(null); return true;
  };
  const flash = (msg: string) => { feedback.success(msg); };

  const profiles = state.profiles;
  const [selectedProfileId, setSelectedProfileId] = React.useState<string>(profiles[0]?.id ?? '');
  const profileId = profiles.some(p => p.id === selectedProfileId) ? selectedProfileId : (profiles[0]?.id ?? '');
  const profile = profiles.find(p => p.id === profileId) ?? null;
  const profileSessions = state.sessions.filter(s => s.profileId === profileId).sort((a,b)=> (b.date+a.createdAt).localeCompare(a.date+a.createdAt));
  const profileSources = state.sources.filter(s => s.profileId === profileId);
  const profileGoals = state.goals.filter(g => g.profileId === profileId);
  const profileObs = state.observations.filter(o => o.profileId === profileId).sort((a,b)=> (b.date+b.createdAt).localeCompare(a.date+a.createdAt));
  const profileNotes = state.vocabNotes.filter(n => n.profileId === profileId).sort((a,b)=> b.updatedAt.localeCompare(a.updatedAt));

  const [editingSessionId, setEditingSessionId] = React.useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = React.useState<string | null>(null);
  React.useEffect(() => { setEditingSessionId(null); setEditingNoteId(null); }, [profileId]);

  const [pForm, setPForm] = React.useState<Partial<LanguageProfile>>({ displayName:'', targetLanguage:'en', nativeLanguage:'ar', currentLevel:'beginner', status:'active' });
  const [sForm, setSForm] = React.useState<Partial<LearningSource>>({ name:'', type:'course', status:'active' });
  const [gForm, setGForm] = React.useState<Partial<LearningGoal>>({ title:'', status:'active' });
  const [sessForm, setSessForm] = React.useState<Partial<LearningSession> & { skillSet?: Skill[] }>({ date: today(), durationMinutes: 30, skills: [], skillSet: [], notes:'', activityType:'' });
  const [oForm, setOForm] = React.useState<Partial<ProgressObservation>>({ date: today(), kind:'self_assessment', level:'beginner' });
  const [nForm, setNForm] = React.useState<Partial<VocabNote>>({ term:'', meaning:'', example:'', notes:'' });

  const addProfile = () => {
    if (!pForm.targetLanguage?.trim()) { feedback.warning(isAr ? '???? ??? ????? ?????????.' : 'Enter a target language code.'); return; }
    const tnow = nowIso();
    const p: LanguageProfile = { id: uid(), displayName: (pForm.displayName||'').trim() || pForm.targetLanguage!.toUpperCase(), targetLanguage: pForm.targetLanguage.trim().toLowerCase(), nativeLanguage: pForm.nativeLanguage?.trim().toLowerCase() || undefined, currentLevel: (pForm.currentLevel as any) || 'unknown', currentLevelSource: pForm.currentLevel && pForm.currentLevel !== 'unknown' ? 'self' : undefined, targetLevel: (pForm.targetLevel as any) || undefined, purpose: pForm.purpose?.trim() || undefined, motivation: pForm.motivation?.trim() || undefined, startDate: pForm.startDate || undefined, status: (pForm.status as any) || 'active', notes: pForm.notes?.trim() || undefined, createdAt: tnow, updatedAt: tnow };
    if (save({ ...state, profiles: [...state.profiles, p] })) { setSelectedProfileId(p.id); setPForm({ displayName:'', targetLanguage:'en', nativeLanguage:'ar', currentLevel:'beginner', status:'active' }); setShowProfileModal(false); flash(t('Language added','')); }
  };
  const updateProfile = (id: string, patch: Partial<LanguageProfile>) => save({ ...state, profiles: state.profiles.map(p => p.id === id ? { ...p, ...patch, updatedAt: nowIso() } : p) });
  const addSource = () => {
    if (!profile) return;
    if (!sForm.name?.trim()) { feedback.warning(isAr ? '???? ??? ?????? ?????.' : 'Enter a source name first.'); return; }
    const tnow = nowIso();
    const s: LearningSource = { id: uid(), profileId: profile.id, name: sForm.name.trim(), type: (sForm.type as any) || 'other', url: sForm.url?.trim() || undefined, provider: sForm.provider?.trim() || undefined, notes: sForm.notes?.trim() || undefined, status:'active', createdAt: tnow, updatedAt: tnow };
    if (save({ ...state, sources: [...state.sources, s] })) { setSForm({ name:'', type:'course', status:'active' }); setShowSourceModal(false); flash(t('Source added','')); }
  };
  const addGoal = () => {
    if (!profile) return;
    if (!gForm.title?.trim()) { feedback.warning(isAr ? '???? ????? ?????.' : 'Enter a goal first.'); return; }
    const tnow = nowIso();
    const g: LearningGoal = { id: uid(), profileId: profile.id, title: gForm.title.trim(), description: gForm.description?.trim() || undefined, targetDate: gForm.targetDate || undefined, status:'active', milestones: [], createdAt: tnow, updatedAt: tnow };
    if (save({ ...state, goals: [...state.goals, g] })) { setGForm({ title:'', status:'active' }); setShowGoalModal(false); flash(t('Goal added','')); }
  };
  const toggleMilestone = (goalId: string, mid: string) => {
    const tnow = nowIso();
    save({ ...state, goals: state.goals.map(g => g.id !== goalId ? g : { ...g, updatedAt: tnow, milestones: g.milestones.map(m => m.id !== mid ? m : { ...m, done: !m.done, doneAt: !m.done ? tnow : undefined }) }) });
  };
  const addMilestone = (goalId: string, title: string) => {
    if (!title.trim()) return;
    const tnow = nowIso();
    save({ ...state, goals: state.goals.map(g => g.id !== goalId ? g : { ...g, updatedAt: tnow, milestones: [...g.milestones, { id: uid(), title: title.trim(), done:false }] }) });
  };
  const addSession = () => {
    if (!profile) return;
    const mins = Math.max(0, Math.min(24*60, Math.floor(Number(sessForm.durationMinutes) || 0)));
    const skills = Array.from(new Set(sessForm.skillSet || []));
    if (mins <= 0 && skills.length === 0 && !sessForm.notes?.trim() && !sessForm.title?.trim() && !sessForm.activityType?.trim()) { feedback.warning(isAr ? '??? ??? ?? ????? ?? ?????? ?????.' : 'Add a duration, skill, or note first.'); return; }
    const sourceId = sessForm.sourceId && profileSources.some(src => src.id === sessForm.sourceId) ? sessForm.sourceId : undefined;
    const goalId = sessForm.goalId && profileGoals.some(g => g.id === sessForm.goalId) ? sessForm.goalId : undefined;
    const tnow = nowIso();
    if (editingSessionId) {
      const existing = state.sessions.find(s => s.id === editingSessionId);
      if (!existing || existing.profileId !== profile.id) { setError(t('This session can no longer be edited in the selected profile.','')); return; }
      const ok = save({ ...state, sessions: state.sessions.map(s => s.id !== editingSessionId ? s : { ...s, date: sessForm.date || today(), durationMinutes: mins, sourceId, skills, activityType: sessForm.activityType?.trim() || undefined, title: sessForm.title?.trim() || undefined, notes: sessForm.notes?.trim() || undefined, goalId, rating: (sessForm.rating as any) || undefined, evidence: sessForm.evidence?.trim() || undefined, updatedAt: tnow }) });
      if (ok) { setEditingSessionId(null); setSessForm({ date: today(), durationMinutes: 30, skills: [], skillSet: [], notes:'', activityType:'', title:'', sourceId: undefined, goalId: undefined }); setShowSessionModal(false); flash(t('Session updated','')); }
      return;
    }
    const s: LearningSession = { id: uid(), profileId: profile.id, date: sessForm.date || today(), durationMinutes: mins, sourceId, skills, activityType: sessForm.activityType?.trim() || undefined, title: sessForm.title?.trim() || undefined, notes: sessForm.notes?.trim() || undefined, goalId, rating: (sessForm.rating as any) || undefined, evidence: sessForm.evidence?.trim() || undefined, createdAt:tnow, updatedAt:tnow };
    if (save({ ...state, sessions: [...state.sessions, s] })) { setSessForm({ date: today(), durationMinutes: 30, skills: [], skillSet: [], notes:'', activityType:'', title:'', sourceId: undefined, goalId: undefined }); setShowSessionModal(false); flash(t('Session recorded','')); }
  };
  const deleteSession = async (id: string) => {
    const ok = await dialogs.confirm({ title: t('Delete',''), description: t('Delete','') + '?', confirmLabel: t('Delete',''), tone: 'danger' });
    if (!ok) return;
    if (save({ ...state, sessions: state.sessions.filter(s => s.id !== id) })) flash(t('Session deleted',''));
  };
  const startEditSession = (s: LearningSession) => {
    setEditingSessionId(s.id);
    setSessForm({ date: s.date, durationMinutes: s.durationMinutes, skillSet: s.skills, skills: s.skills, notes: s.notes || '', activityType: s.activityType || '', title: s.title || '', sourceId: s.sourceId, goalId: s.goalId, rating: s.rating, evidence: s.evidence });
    setShowSessionModal(true);
  };
  const addObservation = () => {
    if (!profile) return;
    const tnow = nowIso();
    const o: ProgressObservation = { id: uid(), profileId: profile.id, date: oForm.date || today(), kind: (oForm.kind as any) || 'note', skill: (oForm.skill as any) || undefined, level: (oForm.level as any) || undefined, rating: (oForm.rating as any) || undefined, title: oForm.title?.trim() || undefined, notes: oForm.notes?.trim() || undefined, evidence: oForm.evidence?.trim() || undefined, createdAt: tnow };
    if (save({ ...state, observations: [...state.observations, o] })) { setOForm({ date: today(), kind:'self_assessment', level:'beginner' }); setShowObsModal(false); flash(t('Observation added','')); }
  };
  const addNote = () => {
    if (!profile) return;
    if (!nForm.term?.trim()) { feedback.warning(isAr ? '???? ?????? ?? ??????? ?????.' : 'Write the term or phrase first.'); return; }
    const tnow = nowIso();
    if (editingNoteId) {
      const existing = state.vocabNotes.find(n => n.id === editingNoteId);
      if (!existing || existing.profileId !== profile.id) { setError(t('This note can no longer be edited in the selected profile.','')); return; }
      const ok = save({ ...state, vocabNotes: state.vocabNotes.map(n => n.id !== editingNoteId ? n : { ...n, term: nForm.term!.trim(), meaning: nForm.meaning?.trim() || undefined, example: nForm.example?.trim() || undefined, notes: nForm.notes?.trim() || undefined, updatedAt: tnow }) });
      if (ok) { setEditingNoteId(null); setNForm({ term:'', meaning:'', example:'', notes:'' }); setShowNoteModal(false); flash(t('Note updated','')); }
      return;
    }
    const n: VocabNote = { id: uid(), profileId: profile.id, term: nForm.term.trim(), meaning: nForm.meaning?.trim() || undefined, example: nForm.example?.trim() || undefined, notes: nForm.notes?.trim() || undefined, status:'active', createdAt:tnow, updatedAt:tnow };
    if (save({ ...state, vocabNotes: [...state.vocabNotes, n] })) { setNForm({ term:'', meaning:'', example:'', notes:'' }); setShowNoteModal(false); flash(t('Note saved','')); }
  };
  const startEditNote = (n: VocabNote) => { setEditingNoteId(n.id); setNForm({ term:n.term, meaning:n.meaning || '', example:n.example || '', notes:n.notes || '' }); setShowNoteModal(true); };

  const totals = profile ? computeActivityTotals(state, { profileId: profile.id }) : null;
  const recent = profileSessions.slice(0, 6);
  const recentObs = profileObs.slice(0, 4);
  const activeGoals = profileGoals.filter(g => g.status === 'active').length;
  const usedSourceCount = new Set(profileSessions.map(s=>s.sourceId).filter(Boolean)).size;
  const maxSkill = totals ? Math.max(1, ...SKILLS.map(sk => totals.bySkillSessions[sk])) : 1;
  const last7 = Array.from({length:7}, (_,i)=>{ const d=new Date(); d.setDate(d.getDate()-(6-i)); return localDateKey(d); });
  const last7Bars = last7.map(dk => ({ label: dk.slice(5), value: state.sessions.filter(s=>s.profileId===profileId && s.date===dk).reduce((a,s)=>a+s.durationMinutes,0) }));
  const topSources = profile ? Object.entries(totals?.bySourceMinutes || {}).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([id, mins]) => ({ name: id === '__none__' ? (isAr?'???? ????':'No source') : (profileSources.find(s=>s.id===id)?.name || (isAr?'????':'Source')), mins })) : [];

  const tabs: StudioTab[] = [
    { id:'overview', label: t('Overview',''), icon:'chart' },
    { id:'languages', label: t('Languages',''), icon:'book-open', count: profiles.filter(p=>p.status!=='archived').length || undefined },
    { id:'sources', label: t('Sources',''), icon:'book', count: profileSources.filter(s=>s.status!=='archived').length || undefined },
    { id:'goals', label: t('Goals',''), icon:'target', count: activeGoals || undefined },
    { id:'sessions', label: t('Sessions',''), icon:'history', count: profileSessions.length || undefined },
    { id:'progress', label: t('Progress',''), icon:'trending-up', count: profileObs.length || undefined },
    { id:'notes', label: t('Notes',''), icon:'notebook', count: profileNotes.filter(n=>n.status!=='archived').length || undefined },
  ];

  const headerActions = (
    <div className="ll-head-actions">
      {profiles.length > 0 && (
        <div className="ll-profile-pick">
          <span className="ll-profile-pick-label">{t('Language','')}</span>
          <NuqtaSelect value={profileId} onChange={(e: any)=>setSelectedProfileId(e.target.value)} aria-label={t('Language','')}>
            {profiles.filter(p=>p.status!=='archived' || p.id===profileId).map(p => <option key={p.id} value={p.id}>{p.displayName} ({p.targetLanguage.toUpperCase()})</option>)}
          </NuqtaSelect>
        </div>
      )}
      <Button variant="primary" onClick={()=> profile ? setShowSessionModal(true) : setShowProfileModal(true)}>
        <NuqtaIcon name="plus" className="w-4 h-4" />
        {profile ? t('Record a session','') : t('Add language','')}
      </Button>
    </div>
  );

  const emptyNoProfile = (
    <StudioEmpty icon="book-open" title={isAr ? '???? ????? ???????' : 'Start your language journey'} description={isAr ? '??? ??? ???? ????? ???????? ?? ???? ?? ????? ????????? ??? ?????.' : 'Add a language you want to track, then log what you do and what you notice over time.'} action={<Button variant="primary" onClick={()=>setShowProfileModal(true)}>{t('Add language profile','')}</Button>} />
  );

  return (
    <StudioFrame studio="language" eyebrow={t('Personal Studio','')} title={t('Language Lab','')} description={isAr ? '???? ????? ??? ?????? ? ?????? ?????? ?????? ????????. ?? ???? ??? ?????? ??? ???? ????? ???????.' : 'Record your journey as you live it ? sources, sessions, goals, and observations. No lessons, no grades, just an honest picture of your progress.'} actions={headerActions} tabs={tabs} activeTab={tab} onTabChange={(id)=>setTab(id as Tab)} navVariant="workspace">
      {error && <div className="ll-notice ll-notice--error" role="alert">{error}</div>}

      {tab === 'overview' && (
        <div className="studio-stack">
          {!profile ? emptyNoProfile : (
            <>
              <div className="studio-grid">
                <StudioStat icon="timer" label={t('Total time','')} value={fmtMins(totals?.totalMinutes || 0, isAr)} hint={isAr ? `${totals?.sessionCount || 0} ???? ??????` : `${totals?.sessionCount || 0} recorded sessions`} tone="accent" />
                <StudioStat icon="target" label={t('Active goals','')} value={activeGoals} hint={isAr ? `?? ${profileGoals.length} ???` : `of ${profileGoals.length} goals`} />
                <StudioStat icon="book" label={t('Sources used','')} value={usedSourceCount} hint={isAr ? `?? ${profileSources.filter(s=>s.status!=='archived').length} ????` : `of ${profileSources.filter(s=>s.status!=='archived').length} sources`} />
                <StudioStat icon="trending-up" label={t('Observations','')} value={profileObs.length} hint={isAr ? '??????? ????????' : 'assessments & notes'} />
              </div>

              <div className="ll-hero">
                <div className="ll-hero-main">
                  <div className="ll-hero-top">
                    <div>
                      <p className="ll-kicker">{t('Activity (recorded)','')}</p>
                      <h2 className="ll-hero-name">{profile.displayName}</h2>
                      <p className="ll-hero-meta">
                        <span className="ll-lang-code">{profile.targetLanguage.toUpperCase()}</span>
                        <span className="ll-dot" aria-hidden="true" />
                        <span>{t('Current level (reported)','')}: <strong>{levelLabel(profile.currentLevel, isAr)}</strong></span>
                        {profile.targetLevel ? <><span className="ll-dot" aria-hidden="true" /><span>{t('Target level','')}: {levelLabel(profile.targetLevel, isAr)}</span></> : null}
                      </p>
                    </div>
                    <Pill tone="accent">{statusLabel(profile.status, isAr)}</Pill>
                  </div>
                  <p className="ll-honesty"><NuqtaIcon name="chart" className="w-4 h-4" />{t('These are activity records, not proof of proficiency.','')}</p>
                  <div className="ll-week">
                    <div className="ll-week-head"><span className="ll-subtle">{isAr ? '??? 7 ???? (????? ??????)' : 'Last 7 days (recorded minutes)'}</span></div>
                    <StudioBars data={last7Bars} unit={t('min','')} />
                  </div>
                </div>
                <div className="ll-hero-side">
                  <h3 className="ll-card-title">{t('Sessions by skill','')}</h3>
                  <div className="ll-skill-list">
                    {SKILLS.map(sk => {
                      const v = totals?.bySkillSessions[sk] || 0;
                      return (
                        <div key={sk} className="ll-skill-row">
                          <span className="ll-skill-name">{skillLabel(sk, isAr)}</span>
                          <div className="ll-skill-track" aria-hidden="true"><span className="ll-skill-fill" style={{ width: `${(v / maxSkill) * 100}%` }} /></div>
                          <span className="ll-skill-val">{v}</span>
                        </div>
                      );
                    })}
                  </div>
                  <p className="ll-fine">{t('A session may include multiple skills; totals count each session once.','')}</p>
                </div>
              </div>

              <div className="studio-grid-2">
                <StudioSection title={t('Recent activity','')} action={<Button variant="ghost" size="sm" onClick={()=>setShowSessionModal(true)}>{t('Record a session','')}</Button>}>
                  {recent.length === 0 ? <p className="ll-muted">{t('Record a session to build your timeline.','')}</p> : (
                    <ul className="ll-timeline">
                      {recent.map(s => {
                        const src = profileSources.find(x=>x.id===s.sourceId);
                        return (
                          <li key={s.id} className="ll-timeline-item">
                            <span className="ll-timeline-dot" aria-hidden="true" />
                            <div className="ll-timeline-body">
                              <div className="ll-timeline-top">
                                <strong className="ll-item-title">{s.title || s.activityType || t('Activity','')}</strong>
                                <span className="ll-item-meta">{s.date}{s.durationMinutes ? ` ? ${fmtMins(s.durationMinutes, isAr)}` : ''}</span>
                              </div>
                              <div className="ll-tag-row">
                                {s.skills.map(sk => <span key={sk} className="ll-tag">{skillLabel(sk, isAr)}</span>)}
                                {src && <span className="ll-tag ll-tag--soft">{src.name}</span>}
                              </div>
                              {s.notes && <p className="ll-item-note">{s.notes}</p>}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </StudioSection>

                <StudioSection title={t('Recent observations','')} action={<Button variant="ghost" size="sm" onClick={()=>setShowObsModal(true)}>{t('Add observation','')}</Button>}>
                  {recentObs.length === 0 ? <p className="ll-muted">{t('Add a self-assessment or external result.','')}</p> : (
                    <ul className="ll-list">
                      {recentObs.map(o => (
                        <li key={o.id} className="ll-list-item">
                          <div className="ll-list-top">
                            <strong className="ll-item-title">{o.title || kindLabel(o.kind, isAr)}</strong>
                            <Pill tone={o.kind === 'external_result' ? 'accent' : o.kind === 'teacher_feedback' ? 'success' : 'neutral'}>{kindLabel(o.kind, isAr)}</Pill>
                          </div>
                          <p className="ll-item-meta">{o.date}{o.skill ? ` ? ${skillLabel(o.skill, isAr)}` : ''}{o.level ? ` ? ${levelLabel(o.level, isAr)}` : ''}</p>
                          {o.notes && <p className="ll-item-note">{o.notes}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="ll-divider" />
                  <div className="ll-mini-stats">
                    <div><span className="ll-mini-k">{t('Recorded time','')}</span><strong className="ll-mini-v">{fmtMins(totals?.totalMinutes || 0, isAr)}</strong></div>
                    <div><span className="ll-mini-k">{t('Sources used','')}</span><strong className="ll-mini-v">{usedSourceCount}</strong></div>
                    <div><span className="ll-mini-k">{t('Goals','')}</span><strong className="ll-mini-v">{activeGoals}/{profileGoals.length}</strong></div>
                  </div>
                  <p className="ll-fine">{t('Activity totals come from sessions you recorded. Levels/notes come from you or external sources.','')}</p>
                </StudioSection>
              </div>

              {topSources.length > 0 && (
                <StudioSection title={isAr ? '??? ???? ????' : 'Where your time goes'} >
                  <div className="ll-source-bars">
                    {topSources.map(s => (
                      <div key={s.name} className="ll-skill-row">
                        <span className="ll-skill-name">{s.name}</span>
                        <div className="ll-skill-track" aria-hidden="true"><span className="ll-skill-fill" style={{ width: `${(s.mins / Math.max(1, totals?.totalMinutes || 1)) * 100}%` }} /></div>
                        <span className="ll-skill-val ll-skill-val--wide">{fmtMins(s.mins, isAr)}</span>
                      </div>
                    ))}
                  </div>
                </StudioSection>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'languages' && (
        <div className="studio-stack">
          <StudioSection title={t('Your languages','')} action={<Button variant="primary" size="sm" onClick={()=>setShowProfileModal(true)}><NuqtaIcon name="plus" className="w-4 h-4" />{t('Add language','')}</Button>}>
            {profiles.length === 0 ? emptyNoProfile : (
              <div className="ll-card-grid">
                {profiles.map(p => (
                  <article key={p.id} className={`ll-profile-card ${p.id===profileId ? 'is-active' : ''}`}>
                    <button type="button" className="ll-profile-card-hit" onClick={()=>setSelectedProfileId(p.id)} aria-label={`${t('Select','')} ${p.displayName}`}>
                      <div className="ll-profile-card-top">
                        <span className="ll-lang-badge">{p.targetLanguage.toUpperCase()}</span>
                        <Pill tone={p.status==='active'?'success':p.status==='paused'?'warn':'neutral'}>{statusLabel(p.status, isAr)}</Pill>
                      </div>
                      <h3 className="ll-profile-name">{p.displayName}</h3>
                      <p className="ll-muted">{t('Current level (reported)','')}: <strong className="ll-strong">{levelLabel(p.currentLevel, isAr)}</strong></p>
                      {p.purpose && <p className="ll-item-note">{p.purpose}</p>}
                      <div className="ll-tag-row ll-mt">
                        <span className="ll-tag ll-tag--soft">{state.sessions.filter(s=>s.profileId===p.id).length} {t('sessions','')}</span>
                        <span className="ll-tag ll-tag--soft">{state.sources.filter(s=>s.profileId===p.id && s.status!=='archived').length} {t('Sources','')}</span>
                      </div>
                    </button>
                    <div className="ll-card-actions">
                      {p.status !== 'archived'
                        ? <button type="button" className="ll-text-btn" onClick={()=>updateProfile(p.id,{status:'archived'})}>{t('Archive','')}</button>
                        : <button type="button" className="ll-text-btn" onClick={()=>updateProfile(p.id,{status:'active'})}>{t('Restore','')}</button>}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </StudioSection>
        </div>
      )}

      {tab === 'sources' && (
        <div className="studio-stack">
          <StudioSection title={t('Sources for this language','')} action={profile ? <Button variant="primary" size="sm" onClick={()=>setShowSourceModal(true)}><NuqtaIcon name="plus" className="w-4 h-4" />{t('Add source','')}</Button> : undefined}>
            {!profile ? <p className="ll-muted">{t('Select a language profile first.','')}</p> : profileSources.length === 0 ? <StudioEmpty icon="book" title={t('No sources yet.','')} description={isAr ? '??? ?????? ?? ?????? ?? ??????? ?? ??????? ???? ?????? ???.' : 'Add the book, channel, teacher, or app you learn from.'} action={<Button variant="primary" onClick={()=>setShowSourceModal(true)}>{t('Add source','')}</Button>} /> : (
              <div className="ll-card-grid">
                {profileSources.map(src => {
                  const count = profileSessions.filter(s=>s.sourceId===src.id).length;
                  return (
                    <article key={src.id} className="ll-card">
                      <div className="ll-list-top">
                        <div>
                          <h3 className="ll-item-title">{src.name}</h3>
                          <p className="ll-item-meta">{sourceLabel(src.type, isAr)}{src.provider ? ` ? ${src.provider}` : ''}</p>
                        </div>
                        <Pill tone={src.status==='active'?'accent':'neutral'}>{statusLabel(src.status, isAr)}</Pill>
                      </div>
                      {src.url && <a className="ll-link" href={src.url} target="_blank" rel="noreferrer">{src.url}</a>}
                      {src.notes && <p className="ll-item-note">{src.notes}</p>}
                      <div className="ll-card-foot">
                        <span className="ll-subtle">{t('Sessions using it','')}: <strong className="ll-strong">{count}</strong></span>
                        {src.status !== 'archived'
                          ? <button type="button" className="ll-text-btn" onClick={()=>save({ ...state, sources: state.sources.map(x=>x.id===src.id?{...x,status:'archived',updatedAt:nowIso()}:x) })}>{t('Archive','')}</button>
                          : <button type="button" className="ll-text-btn" onClick={()=>save({ ...state, sources: state.sources.map(x=>x.id===src.id?{...x,status:'active',updatedAt:nowIso()}:x) })}>{t('Restore','')}</button>}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </StudioSection>
        </div>
      )}

      {tab === 'goals' && (
        <div className="studio-stack">
          <StudioSection title={t('Goals & milestones','')} action={profile ? <Button variant="primary" size="sm" onClick={()=>setShowGoalModal(true)}><NuqtaIcon name="plus" className="w-4 h-4" />{t('Add goal','')}</Button> : undefined}>
            {!profile ? <p className="ll-muted">{t('Select a language profile first.','')}</p> : profileGoals.length === 0 ? <StudioEmpty icon="target" title={t('No goals yet.','')} description={isAr ? '???? ?? ???? ?????? ????? ????? ????? ????? ?????? ?????.' : 'Define what you want to reach, and create small milestones you measure yourself.'} action={<Button variant="primary" onClick={()=>setShowGoalModal(true)}>{t('Add goal','')}</Button>} /> : (
              <div className="ll-card-grid">
                {profileGoals.map(g => {
                  const linked = profileSessions.filter(s=>s.goalId===g.id).length;
                  const doneMs = g.milestones.filter(m=>m.done).length;
                  const pct = g.milestones.length ? Math.round((doneMs/g.milestones.length)*100) : (g.status==='done'?100:0);
                  return (
                    <article key={g.id} className="ll-card">
                      <div className="ll-list-top">
                        <div>
                          <h3 className="ll-item-title">{g.title}</h3>
                          <p className="ll-item-meta">{g.targetDate ? `${t('Target','')}: ${g.targetDate}` : (isAr ? '???? ????? ??????' : 'No target date')}</p>
                        </div>
                        <Pill tone={g.status==='done'?'success':g.status==='active'?'accent':'neutral'}>{statusLabel(g.status, isAr)}</Pill>
                      </div>
                      {g.description && <p className="ll-item-note">{g.description}</p>}
                      <div className="ll-progress">
                        <div className="ll-progress-head"><span className="ll-subtle">{isAr ? '???????' : 'Milestones'} {doneMs}/{g.milestones.length}</span><span className="ll-subtle">{pct}%</span></div>
                        <div className="ll-progress-track" aria-hidden="true"><span className="ll-progress-fill" style={{width:`${pct}%`}} /></div>
                      </div>
                      <ul className="ll-ms-list">
                        {g.milestones.map(m => (
                          <li key={m.id}>
                            <label className="ll-check-row">
                              <input type="checkbox" checked={m.done} onChange={()=>toggleMilestone(g.id,m.id)} />
                              <span className={m.done ? 'll-done' : ''}>{m.title}</span>
                            </label>
                          </li>
                        ))}
                      </ul>
                      <MilestoneAdder onAdd={(title)=>addMilestone(g.id,title)} isAr={isAr} />
                      <div className="ll-card-foot">
                        <span className="ll-subtle">{t('Linked sessions','')}: <strong className="ll-strong">{linked}</strong></span>
                        <div className="ll-inline-actions">
                          {g.status !== 'done' && <button type="button" className="ll-text-btn" onClick={()=>save({ ...state, goals: state.goals.map(x=>x.id===g.id?{...x,status:'done',updatedAt:nowIso()}:x) })}>{t('Mark done','')}</button>}
                          {g.status !== 'archived'
                            ? <button type="button" className="ll-text-btn" onClick={()=>save({ ...state, goals: state.goals.map(x=>x.id===g.id?{...x,status:'archived',updatedAt:nowIso()}:x) })}>{t('Archive','')}</button>
                            : <button type="button" className="ll-text-btn" onClick={()=>save({ ...state, goals: state.goals.map(x=>x.id===g.id?{...x,status:'active',updatedAt:nowIso()}:x) })}>{t('Restore','')}</button>}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </StudioSection>
        </div>
      )}

      {tab === 'sessions' && (
        <div className="studio-stack">
          <StudioSection title={t('Session history','')} action={profile ? <Button variant="primary" size="sm" onClick={()=>{ setEditingSessionId(null); setSessForm({ date: today(), durationMinutes: 30, skills: [], skillSet: [], notes:'', activityType:'', title:'', sourceId: undefined, goalId: undefined }); setShowSessionModal(true); }}><NuqtaIcon name="plus" className="w-4 h-4" />{t('Record a session','')}</Button> : undefined}>
            {!profile ? <p className="ll-muted">{t('Select a language profile first.','')}</p> : profileSessions.length === 0 ? <StudioEmpty icon="history" title={t('No sessions recorded yet.','')} description={isAr ? '???? ?? ????? ?????: ??????? ?????? ??????? ?? ?? ??????.' : 'Log what you did today: watching, reading, a conversation, or any practice.'} action={<Button variant="primary" onClick={()=>setShowSessionModal(true)}>{t('Record a session','')}</Button>} /> : (
              <ul className="ll-session-list">
                {profileSessions.map(s => {
                  const src = profileSources.find(x=>x.id===s.sourceId);
                  const goal = profileGoals.find(x=>x.id===s.goalId);
                  return (
                    <li key={s.id} className="ll-session-row">
                      <div className="ll-session-date">
                        <span className="ll-session-day">{s.date.slice(8,10)}</span>
                        <span className="ll-session-mon">{s.date.slice(0,7)}</span>
                      </div>
                      <div className="ll-session-main">
                        <div className="ll-list-top">
                          <strong className="ll-item-title">{s.title || s.activityType || t('Activity','')}</strong>
                          <span className="ll-item-meta">{fmtMins(s.durationMinutes, isAr)}</span>
                        </div>
                        <div className="ll-tag-row">
                          {s.skills.map(sk => <span key={sk} className="ll-tag">{skillLabel(sk, isAr)}</span>)}
                          {src && <span className="ll-tag ll-tag--soft">{t('Source','')}: {src.name}</span>}
                          {goal && <span className="ll-tag ll-tag--soft">{t('Goal','')}: {goal.title}</span>}
                        </div>
                        {s.notes && <p className="ll-item-note">{s.notes}</p>}
                      </div>
                      <div className="ll-session-actions">
                        <button type="button" className="ll-text-btn" onClick={()=>startEditSession(s)}>{t('Edit','')}</button>
                        <button type="button" className="ll-text-btn ll-text-btn--danger" onClick={()=>deleteSession(s.id)}>{t('Delete','')}</button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </StudioSection>
        </div>
      )}

      {tab === 'progress' && (
        <div className="studio-stack">
          <div className="studio-grid">
            <StudioStat icon="timer" label={t('Recorded time','')} value={fmtMins(totals?.totalMinutes || 0, isAr)} tone="accent" />
            <StudioStat icon="history" label={t('Sessions','')} value={totals?.sessionCount || 0} />
            <StudioStat icon="trending-up" label={t('Observations','')} value={profileObs.length} />
          </div>
          <StudioSection title={t('Progress observations','')} action={profile ? <Button variant="primary" size="sm" onClick={()=>setShowObsModal(true)}><NuqtaIcon name="plus" className="w-4 h-4" />{t('Add observation','')}</Button> : undefined}>
            <p className="ll-honesty ll-honesty--block"><NuqtaIcon name="chart" className="w-4 h-4" />{t('Activity vs assessment','')}: {t('Observations are self-reported or externally provided. NUQTA does not infer proficiency from hours.','')}</p>
            {!profile ? <p className="ll-muted">{t('Select a language profile first.','')}</p> : profileObs.length === 0 ? <StudioEmpty icon="trending-up" title={t('No observations yet.','')} description={t('Add a self-assessment or external result.','')} action={<Button variant="primary" onClick={()=>setShowObsModal(true)}>{t('Add observation','')}</Button>} /> : (
              <ul className="ll-list">
                {profileObs.map(o => (
                  <li key={o.id} className="ll-list-item">
                    <div className="ll-list-top">
                      <div>
                        <strong className="ll-item-title">{o.title || kindLabel(o.kind, isAr)}</strong>
                        <p className="ll-item-meta">{o.date}{o.skill ? ` ? ${skillLabel(o.skill, isAr)}` : ''}{o.level ? ` ? ${levelLabel(o.level, isAr)}` : ''}</p>
                      </div>
                      <Pill tone={o.kind === 'external_result' ? 'accent' : o.kind === 'teacher_feedback' ? 'success' : 'neutral'}>{kindLabel(o.kind, isAr)}</Pill>
                    </div>
                    {o.notes && <p className="ll-item-note">{o.notes}</p>}
                    {o.evidence && <p className="ll-item-meta">{t('Evidence','')}: {o.evidence}</p>}
                  </li>
                ))}
              </ul>
            )}
          </StudioSection>
        </div>
      )}

      {tab === 'notes' && (
        <div className="studio-stack">
          <StudioSection title={t('Personal vocabulary / notes','')} action={profile ? <Button variant="primary" size="sm" onClick={()=>{ setEditingNoteId(null); setNForm({ term:'', meaning:'', example:'', notes:'' }); setShowNoteModal(true); }}><NuqtaIcon name="plus" className="w-4 h-4" />{t('Save note','')}</Button> : undefined}>
            {!profile ? <p className="ll-muted">{t('Select a language profile first.','')}</p> : profileNotes.length === 0 ? <StudioEmpty icon="notebook" title={t('No notes yet.','')} description={isAr ? '???? ????? ??????? ??????? ???????. ??? ????? ????? ????? ????????.' : 'Save words and phrases you encounter, in your own way. This is a personal notebook, not a quiz.'} action={<Button variant="primary" onClick={()=>setShowNoteModal(true)}>{t('Save note','')}</Button>} /> : (
              <div className="ll-notes-grid">
                {profileNotes.map(n => (
                  <article key={n.id} className={`ll-note-card ${n.status==='archived' ? 'is-archived':''}`}>
                    <div className="ll-list-top">
                      <h3 className="ll-note-term">{n.term}</h3>
                      {n.status==='archived' && <Pill>{t('Archived','')}</Pill>}
                    </div>
                    {n.meaning && <p className="ll-note-meaning">{n.meaning}</p>}
                    {n.example && <p className="ll-note-example">?{n.example}?</p>}
                    {n.notes && <p className="ll-item-note">{n.notes}</p>}
                    <div className="ll-card-foot">
                      <span className="ll-subtle">{new Date(n.updatedAt).toLocaleDateString(isAr?'ar':'en', { month:'short', day:'numeric' })}</span>
                      <div className="ll-inline-actions">
                        <button type="button" className="ll-text-btn" onClick={()=>startEditNote(n)}>{t('Edit','')}</button>
                        {n.status !== 'archived'
                          ? <button type="button" className="ll-text-btn" onClick={()=>save({ ...state, vocabNotes: state.vocabNotes.map(x=>x.id===n.id?{...x,status:'archived',updatedAt:nowIso()}:x) })}>{t('Archive','')}</button>
                          : <button type="button" className="ll-text-btn" onClick={()=>save({ ...state, vocabNotes: state.vocabNotes.map(x=>x.id===n.id?{...x,status:'active',updatedAt:nowIso()}:x) })}>{t('Restore','')}</button>}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
            <p className="ll-fine ll-mt">{t('Your personal notebook. NUQTA does not quiz or grade these notes.','')}</p>
          </StudioSection>
        </div>
      )}

      <Modal open={showProfileModal} onClose={()=>setShowProfileModal(false)} title={t('Add language profile','')}>
        <div className="ll-form">
          <Field label={t('Name (e.g. English journey)','')}>
            <Input value={pForm.displayName || ''} onChange={e=>setPForm({...pForm, displayName:e.target.value})} placeholder={isAr ? '????: ???? ??????????' : 'e.g. English journey'} />
          </Field>
          <div className="ll-form-grid">
            <Field label={t('Target language code','')}>
              <Input value={pForm.targetLanguage || ''} onChange={e=>setPForm({...pForm, targetLanguage:e.target.value})} placeholder="en" />
            </Field>
            <Field label={t('Native/reference code','')}>
              <Input value={pForm.nativeLanguage || ''} onChange={e=>setPForm({...pForm, nativeLanguage:e.target.value})} placeholder="ar" />
            </Field>
          </div>
          <div className="ll-form-grid">
            <Field label={t('Current level (self/external)','')}>
              <NuqtaSelect value={pForm.currentLevel || 'unknown'} onChange={(e:any)=>setPForm({...pForm, currentLevel:e.target.value})}>
                {LEVELS.map(l => <option key={l} value={l}>{levelLabel(l, isAr)}</option>)}
              </NuqtaSelect>
            </Field>
            <Field label={t('Target level','')}>
              <NuqtaSelect value={pForm.targetLevel || ''} onChange={(e:any)=>setPForm({...pForm, targetLevel:(e.target.value||undefined) as any})}>
                <option value="">{t('None','')}</option>
                {LEVELS.filter(l=>l!=='unknown').map(l => <option key={l} value={l}>{levelLabel(l, isAr)}</option>)}
              </NuqtaSelect>
            </Field>
          </div>
          <Field label={t('Purpose / motivation','')}>
            <Input value={pForm.purpose || ''} onChange={e=>setPForm({...pForm, purpose:e.target.value})} placeholder={isAr ? '???? ???? ?????...' : 'Work, travel, study...'} />
          </Field>
          <Field label={t('Start date','')}>
            <NuqtaDatePicker value={pForm.startDate || ''} onChange={(e:any)=>setPForm({...pForm, startDate:e.target.value || undefined})} />
          </Field>
          <div className="ll-form-actions">
            <Button variant="ghost" onClick={()=>setShowProfileModal(false)}>{t('Cancel','')}</Button>
            <Button variant="primary" onClick={addProfile}>{t('Add language','')}</Button>
          </div>
        </div>
      </Modal>

      <Modal open={showSourceModal} onClose={()=>setShowSourceModal(false)} title={t('Add source','')}>
        <div className="ll-form">
          <p className="ll-fine">{t('External resources only. NUQTA does not import lessons or content.','')}</p>
          <Field label={t('Source name','')}>
            <Input value={sForm.name || ''} onChange={e=>setSForm({...sForm, name:e.target.value})} placeholder={t('e.g. BBC Learning English','')} />
          </Field>
          <div className="ll-form-grid">
            <Field label={t('Type','')}>
              <NuqtaSelect value={sForm.type || 'other'} onChange={(e:any)=>setSForm({...sForm, type:e.target.value})}>
                {SOURCE_TYPES.map(st => <option key={st} value={st}>{sourceLabel(st, isAr)}</option>)}
              </NuqtaSelect>
            </Field>
            <Field label={t('Provider/author (optional)','')}>
              <Input value={sForm.provider || ''} onChange={e=>setSForm({...sForm, provider:e.target.value})} />
            </Field>
          </div>
          <Field label={t('URL (optional)','')}>
            <Input value={sForm.url || ''} onChange={e=>setSForm({...sForm, url:e.target.value})} placeholder="https://..." dir="ltr" />
          </Field>
          <Field label={isAr ? '??????? (???????)' : 'Notes (optional)'}>
            <Input value={sForm.notes || ''} onChange={e=>setSForm({...sForm, notes:e.target.value})} />
          </Field>
          <div className="ll-form-actions">
            <Button variant="ghost" onClick={()=>setShowSourceModal(false)}>{t('Cancel','')}</Button>
            <Button variant="primary" onClick={addSource}>{t('Add','')}</Button>
          </div>
        </div>
      </Modal>

      <Modal open={showGoalModal} onClose={()=>setShowGoalModal(false)} title={t('Add goal','')}>
        <div className="ll-form">
          <p className="ll-fine">{t('Goals are yours. NUQTA does not generate a curriculum.','')}</p>
          <Field label={t('Goal','')}>
            <Input value={gForm.title || ''} onChange={e=>setGForm({...gForm, title:e.target.value})} placeholder={t('e.g. Hold a 15-minute conversation','')} />
          </Field>
          <Field label={t('Description (optional)','')}>
            <Textarea value={gForm.description || ''} onChange={e=>setGForm({...gForm, description:e.target.value})} rows={3} />
          </Field>
          <Field label={t('Target date (optional)','')}>
            <NuqtaDatePicker value={gForm.targetDate || ''} onChange={(e:any)=>setGForm({...gForm, targetDate:e.target.value || undefined})} />
          </Field>
          <div className="ll-form-actions">
            <Button variant="ghost" onClick={()=>setShowGoalModal(false)}>{t('Cancel','')}</Button>
            <Button variant="primary" onClick={addGoal}>{t('Add','')}</Button>
          </div>
        </div>
      </Modal>

      <Modal open={showSessionModal} onClose={()=>{ setShowSessionModal(false); setEditingSessionId(null); }} title={editingSessionId ? t('Edit session','') : t('Record a session','')}>
        <div className="ll-form">
          <div className="ll-form-grid">
            <Field label={t('Date','')}>
              <NuqtaDatePicker value={sessForm.date || today()} onChange={(e:any)=>setSessForm({...sessForm, date:e.target.value})} />
            </Field>
            <Field label={t('Duration (minutes)','')}>
              <Input type="number" min={0} max={1440} value={String(sessForm.durationMinutes ?? 30)} onChange={e=>setSessForm({...sessForm, durationMinutes:Number(e.target.value)})} />
            </Field>
          </div>
          <Field label={t('Activity type (optional)','')}>
            <Input value={sessForm.activityType || ''} onChange={e=>setSessForm({...sessForm, activityType:e.target.value})} placeholder={t('conversation / exam prep / shadowing','')} />
          </Field>
          <div className="ll-form-grid">
            <Field label={t('Source (optional)','')}>
              <NuqtaSelect value={sessForm.sourceId || ''} onChange={(e:any)=>setSessForm({...sessForm, sourceId:e.target.value || undefined})}>
                <option value="">{t('None','')}</option>
                {profileSources.filter(s=>s.status!=='archived').map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </NuqtaSelect>
            </Field>
            <Field label={t('Linked goal (optional)','')}>
              <NuqtaSelect value={sessForm.goalId || ''} onChange={(e:any)=>setSessForm({...sessForm, goalId:e.target.value || undefined})}>
                <option value="">{t('None','')}</option>
                {profileGoals.filter(g=>g.status!=='archived').map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
              </NuqtaSelect>
            </Field>
          </div>
          <Field label={t('Skills practiced','')}>
            <div className="ll-skill-picks">
              {SKILLS.map(sk => {
                const on = (sessForm.skillSet || []).includes(sk);
                return (
                  <button key={sk} type="button" className={`ll-skill-pick ${on ? 'is-on':''}`} aria-pressed={on} onClick={() => {
                    const cur = new Set(sessForm.skillSet || []);
                    if (cur.has(sk)) cur.delete(sk); else cur.add(sk);
                    setSessForm({ ...sessForm, skillSet: Array.from(cur), skills: Array.from(cur) });
                  }}>{skillLabel(sk, isAr)}</button>
                );
              })}
            </div>
          </Field>
          <Field label={t('What did you do? (notes)','')}>
            <Textarea value={sessForm.notes || ''} onChange={e=>setSessForm({...sessForm, notes:e.target.value})} rows={4} />
          </Field>
          <p className="ll-fine">{t('A session is your own record. No score is calculated.','')}</p>
          <div className="ll-form-actions">
            <Button variant="ghost" onClick={()=>{ setShowSessionModal(false); setEditingSessionId(null); }}>{t('Cancel','')}</Button>
            <Button variant="primary" onClick={addSession}>{editingSessionId ? t('Update session','') : t('Save session','')}</Button>
          </div>
        </div>
      </Modal>

      <Modal open={showObsModal} onClose={()=>setShowObsModal(false)} title={t('Add observation','')}>
        <div className="ll-form">
          <p className="ll-fine">{t('Observations are self-reported or externally provided. NUQTA does not infer proficiency from hours.','')}</p>
          <div className="ll-form-grid">
            <Field label={t('Date','')}>
              <NuqtaDatePicker value={oForm.date || today()} onChange={(e:any)=>setOForm({...oForm, date:e.target.value})} />
            </Field>
            <Field label={t('Kind','')}>
              <NuqtaSelect value={oForm.kind || 'self_assessment'} onChange={(e:any)=>setOForm({...oForm, kind:e.target.value})}>
                {OBSERVATION_KINDS.map(k => <option key={k} value={k}>{kindLabel(k, isAr)}</option>)}
              </NuqtaSelect>
            </Field>
          </div>
          <div className="ll-form-grid">
            <Field label={t('Skill (optional)','')}>
              <NuqtaSelect value={oForm.skill || ''} onChange={(e:any)=>setOForm({...oForm, skill:(e.target.value||undefined) as any})}>
                <option value="">{t('General','')}</option>
                {SKILLS.map(sk => <option key={sk} value={sk}>{skillLabel(sk, isAr)}</option>)}
              </NuqtaSelect>
            </Field>
            <Field label={t('Level (reported)','')}>
              <NuqtaSelect value={oForm.level || 'unknown'} onChange={(e:any)=>setOForm({...oForm, level:e.target.value as any})}>
                {LEVELS.map(l => <option key={l} value={l}>{levelLabel(l, isAr)}</option>)}
              </NuqtaSelect>
            </Field>
          </div>
          <Field label={t('Title / reference','')}>
            <Input value={oForm.title || ''} onChange={e=>setOForm({...oForm, title:e.target.value})} placeholder={t('e.g. IELTS mock / teacher feedback','')} />
          </Field>
          <Field label={isAr ? '???????' : 'Notes'}>
            <Textarea value={oForm.notes || ''} onChange={e=>setOForm({...oForm, notes:e.target.value})} rows={3} />
          </Field>
          <Field label={t('Evidence (link/name)','')}>
            <Input value={oForm.evidence || ''} onChange={e=>setOForm({...oForm, evidence:e.target.value})} />
          </Field>
          <div className="ll-form-actions">
            <Button variant="ghost" onClick={()=>setShowObsModal(false)}>{t('Cancel','')}</Button>
            <Button variant="primary" onClick={addObservation}>{t('Save observation','')}</Button>
          </div>
        </div>
      </Modal>

      <Modal open={showNoteModal} onClose={()=>{ setShowNoteModal(false); setEditingNoteId(null); }} title={editingNoteId ? t('Edit personal note','') : t('Personal vocabulary / notes','')}>
        <div className="ll-form">
          <Field label={t('Term / phrase (as you encountered it)','')}>
            <Input value={nForm.term || ''} onChange={e=>setNForm({...nForm, term:e.target.value})} />
          </Field>
          <Field label={t('Meaning (your own)','')}>
            <Input value={nForm.meaning || ''} onChange={e=>setNForm({...nForm, meaning:e.target.value})} />
          </Field>
          <Field label={t('Example (optional)','')}>
            <Input value={nForm.example || ''} onChange={e=>setNForm({...nForm, example:e.target.value})} />
          </Field>
          <Field label={t('Notes','')}>
            <Textarea value={nForm.notes || ''} onChange={e=>setNForm({...nForm, notes:e.target.value})} rows={3} />
          </Field>
          <p className="ll-fine">{t('Your personal notebook. NUQTA does not quiz or grade these notes.','')}</p>
          <div className="ll-form-actions">
            <Button variant="ghost" onClick={()=>{ setShowNoteModal(false); setEditingNoteId(null); }}>{t('Cancel','')}</Button>
            <Button variant="primary" onClick={addNote}>{editingNoteId ? t('Update note','') : t('Save note','')}</Button>
          </div>
        </div>
      </Modal>
    </StudioFrame>
  );
};

const MilestoneAdder: React.FC<{ onAdd: (title: string) => void; isAr: boolean }> = ({ onAdd, isAr }) => {
  const [v, setV] = React.useState('');
  return (
    <div className="ll-ms-add">
      <input className="ll-ms-input" value={v} onChange={e=>setV(e.target.value)} placeholder={t('Add milestone...','')} onKeyDown={e=>{ if(e.key==='Enter'){ e.preventDefault(); if(v.trim()){ onAdd(v); setV(''); } } }} />
      <button type="button" className="ll-text-btn" onClick={()=>{ if(v.trim()){ onAdd(v); setV(''); } }}>{t('Add','')}</button>
    </div>
  );
};
