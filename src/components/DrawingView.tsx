import { localDateKey, parseDateKey, addDaysToKey } from '../lib/dateKey';
import React, { useMemo, useState } from 'react';
import { useNuqtaStore } from '../store/nuqtaStore';
import { usePersistedViewTab } from '../lib/useNavigation';
import { ArtMedium, ArtProject, ProjectStage } from '../types';
import { Button, Field, Input, Modal, NuqtaSelect, Textarea } from './ui';
import { dialogs, feedback } from './ui/dialogController';
import { StudioFrame, StudioSection, StudioStat, StudioBars, StudioEmpty, StudioTab } from './studios/StudioKit';

type DTab = 'workspace' | 'projects' | 'practice' | 'gallery' | 'progress';

const MEDIUM_LABEL: Record<ArtMedium, [string, string]> = {
  sketch: ['Ø±ØµØ§Øµ / Ø³ÙƒØªØ´', 'Pencil / Sketch'],
  ink: ['Ø­Ø¨Ø±', 'Ink'],
  watercolor: ['Ø£Ù„ÙˆØ§Ù† Ù…Ø§Ø¦ÙŠØ©', 'Watercolour'],
  digital: ['Ø±Ù‚Ù…ÙŠ', 'Digital'],
  acrylic: ['Ø£ÙƒØ±ÙŠÙ„ÙŠÙƒ', 'Acrylic'],
  mixed: ['ÙˆØ³Ø§Ø¦Ø· Ù…Ø®ØªÙ„Ø·Ø©', 'Mixed media'],
  oil: ['Ø²ÙŠØªÙŠ', 'Oil']
};

const STAGE_LABEL: Record<ProjectStage, [string, string]> = {
  ideation: ['ÙÙƒØ±Ø©', 'Ideation'],
  sketching: ['ØªØ®Ø·ÙŠØ·', 'Sketching'],
  inking: ['ØªØ­Ø¨ÙŠØ±', 'Inking'],
  coloring: ['ØªÙ„ÙˆÙŠÙ†', 'Colouring'],
  polishing: ['Ù„Ù…Ø³Ø§Øª Ø£Ø®ÙŠØ±Ø©', 'Polishing'],
  completed: ['Ù…ÙƒØªÙ…Ù„', 'Completed'],
  archived: ['Ù…Ø¤Ø±Ø´Ù', 'Archived']
};

const PALETTE = ['#7c3aed', '#0f766e', '#b45309', '#be123c', '#1d4ed8', '#4d7c0f', '#a21caf', '#0e7490'];

const mediumLabel = (m: ArtMedium, isAr: boolean) => (isAr ? MEDIUM_LABEL[m][0] : MEDIUM_LABEL[m][1]);
const stageLabel = (s: ProjectStage, isAr: boolean) => (isAr ? STAGE_LABEL[s][0] : STAGE_LABEL[s][1]);

export const DrawingView: React.FC = () => {
  const {
    habits,
    createHabit,
    profile,
    logDrawingSession,
    deleteArtworkPiece,
    addOrUpdateArtProject,
    deleteArtProject,
    updateDrawingTargets,
    setActiveNavTab
  } = useNuqtaStore();

  const isAr = profile.language === 'ar';
  const todayStr = localDateKey();

  const drawingHabit = habits.find((h) => h.specializedType === 'drawing');
  const drawingData = drawingHabit?.drawingData || {
    pieces: [],
    projects: [],
    weeklyTargetHours: 3,
    totalDrawingMinutes: 0,
    totalSketches: 0,
    favoriteMedium: 'sketch'
  };

  const pieces = drawingData.pieces || [];
  const projects = drawingData.projects || [];

  const [activeTab, setActiveTab] = usePersistedViewTab<DTab>(
    'drawing',
    ['workspace', 'projects', 'practice', 'gallery', 'progress'],
    'workspace'
  );
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);
  const [galleryMedium, setGalleryMedium] = useState<'all' | ArtMedium>('all');

  // practice logger
  const [pieceTitle, setPieceTitle] = useState('');
  const [pieceMedium, setPieceMedium] = useState<ArtMedium>('sketch');
  const [pieceDuration, setPieceDuration] = useState(30);
  const [pieceProject, setPieceProject] = useState<string>('');
  const [pieceStage, setPieceStage] = useState<ProjectStage>('sketching');
  const [pieceNotes, setPieceNotes] = useState('');

  // project editor
  const [editingProject, setEditingProject] = useState<ArtProject | null>(null);
  const [isNewProject, setIsNewProject] = useState(false);
  const [projTitle, setProjTitle] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projMedium, setProjMedium] = useState<ArtMedium>('sketch');
  const [projStage, setProjStage] = useState<ProjectStage>('sketching');
  const [projColor, setProjColor] = useState(PALETTE[0]);
  const [projTags, setProjTags] = useState('');

  // targets
  const [targetHours, setTargetHours] = useState(drawingData.weeklyTargetHours || 3);
  const [targetsSaved, setTargetsSaved] = useState(false);

  const handleInitDrawingHabit = () =>
    createHabit({
      name: isAr ? 'Ø§Ø³ÙƒØªØ´ ÙˆØ±Ø³Ù… Ø¥Ø¨Ø¯Ø§Ø¹ÙŠ ÙŠÙˆÙ…ÙŠ' : 'Daily Creative Sketch',
      anchor: isAr ? 'ÙÙŠ Ø§Ù„Ù…Ø³Ø§Ø¡ -> Ø£Ø±Ø³Ù… Ù„Ù…Ø¯Ø© 20 Ø¯Ù‚ÙŠÙ‚Ø©' : 'In the evening -> draw 20 min sketch',
      category: 'mind',
      timeOfDay: 'evening',
      specializedType: 'drawing'
    });

  const openNewProject = () => {
    setIsNewProject(true);
    setEditingProject(null);
    setProjTitle('');
    setProjDesc('');
    setProjMedium('sketch');
    setProjStage('sketching');
    setProjColor(PALETTE[Math.floor(Math.random() * PALETTE.length)]);
    setProjTags('');
  };

  const openEditProject = (p: ArtProject) => {
    setIsNewProject(false);
    setEditingProject(p);
    setProjTitle(p.title);
    setProjDesc(p.description || '');
    setProjMedium(p.medium);
    setProjStage(p.stage);
    setProjColor(p.thumbnailColor || PALETTE[0]);
    setProjTags((p.tags || []).join(', '));
  };

  const saveProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!drawingHabit || !projTitle.trim()) return;
    addOrUpdateArtProject(drawingHabit.id, {
      id: editingProject?.id || 'proj-' + crypto.randomUUID().slice(0, 8),
      title: projTitle.trim(),
      description: projDesc.trim() || undefined,
      stage: projStage,
      medium: projMedium,
      startedDate: editingProject?.startedDate || todayStr,
      completedDate: projStage === 'completed' ? editingProject?.completedDate || todayStr : editingProject?.completedDate,
      thumbnailColor: projColor,
      totalMinutesSpent: editingProject?.totalMinutesSpent || 0,
      sessionsCount: editingProject?.sessionsCount || 0,
      tags: projTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    });
    setEditingProject(null);
    setIsNewProject(false);
    feedback.success(isAr ? 'ØªÙ… Ø­ÙØ¸ Ø§Ù„Ù…Ø´Ø±ÙˆØ¹.' : 'Project saved.');
  };

  const submitPiece = (e: React.FormEvent) => {
    e.preventDefault();
    if (!drawingHabit || !pieceTitle.trim()) return;
    const matched = projects.find((p) => p.id === pieceProject);
    logDrawingSession(drawingHabit.id, {
      title: pieceTitle.trim(),
      medium: pieceMedium,
      durationMinutes: Number(pieceDuration),
      projectId: pieceProject || undefined,
      projectTitle: matched?.title,
      stage: pieceStage,
      notes: pieceNotes.trim() || undefined
    });
    setPieceTitle('');
    setPieceNotes('');
    feedback.success(isAr ? 'ØªÙ… ØªØ³Ø¬ÙŠÙ„ Ø§Ù„Ø¹Ù…Ù„.' : 'Practice logged.');
  };

  const openProjectPractice = (project: ArtProject) => {
    setPieceProject(project.id);
    setPieceMedium(project.medium);
    setPieceStage(project.stage === 'archived' ? 'sketching' : project.stage);
    setActiveTab('practice');
  };

  const saveTargets = (e: React.FormEvent) => {
    e.preventDefault();
    if (!drawingHabit) return;
    updateDrawingTargets(drawingHabit.id, { weeklyTargetHours: Number(targetHours) });
    setTargetsSaved(true);
    window.setTimeout(() => setTargetsSaved(false), 2000);
  };

  const openProject = projects.find((p) => p.id === openProjectId) || null;
  const projectPieces = openProject ? pieces.filter((p) => p.projectId === openProject.id) : [];

  const weekBars = useMemo(() => {
    const out: { label: string; value: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const key = addDaysToKey(todayStr, -i);
      const mins = pieces.filter((p) => p.completedDate === key).reduce((a, p) => a + p.durationMinutes, 0);
      const d = parseDateKey(key);
      out.push({ label: d ? d.toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { weekday: 'narrow' }) : '', value: mins });
    }
    return out;
  }, [pieces, todayStr, isAr]);

  const totalMinutesToday = pieces.filter((p) => p.completedDate === todayStr).reduce((a, p) => a + p.durationMinutes, 0);
  const totalHours = Math.round((drawingData.totalDrawingMinutes || 0) / 60 * 10) / 10;
  const weekMinutes = weekBars.reduce((a, b) => a + b.value, 0);

  const mediumBreakdown = useMemo(() => {
    const dist: Record<string, number> = {};
    pieces.forEach((p) => {
      dist[p.medium] = (dist[p.medium] || 0) + p.durationMinutes;
    });
    return dist;
  }, [pieces]);

  const filteredGallery = pieces.filter((p) => galleryMedium === 'all' || p.medium === galleryMedium);

  if (!drawingHabit) {
    return (
      <div className="studio-root" data-studio="drawing" dir={isAr ? 'rtl' : 'ltr'}>
        <header className="studio-head">
          <div className="min-w-0">
            <span className="studio-eyebrow">NUQTA / CREATIVE WORKSPACE</span>
            <h1 className="studio-title mt-1">{isAr ? 'Ù…Ø±Ø³Ù… Ø§Ù„Ø¥Ø¨Ø¯Ø§Ø¹' : 'Creative Workspace'}</h1>
            <p className="studio-lede mt-1">
              {isAr ? 'Ù…Ø´Ø§Ø±ÙŠØ¹ ÙÙ†ÙŠØ©ØŒ Ø¬Ù„Ø³Ø§Øª ØªØ¯Ø±ÙŠØ¨ØŒ ÙˆÙ…Ø¹Ø±Ø¶ Ø£Ø¹Ù…Ø§Ù„.' : 'Art projects, practice sessions, and a gallery.'}
            </p>
          </div>
        </header>
        <StudioSection>
          <StudioEmpty
            icon="brush"
            title={isAr ? 'Ø§Ø¨Ø¯Ø£ Ù…Ø±Ø³Ù…Ùƒ Ø§Ù„Ø¥Ø¨Ø¯Ø§Ø¹ÙŠ' : 'Initialize your creative workspace'}
            description={isAr ? 'ÙˆØ«Ù‘Ù‚ Ù…Ø´Ø§Ø±ÙŠØ¹ÙƒØŒ Ø³Ø¬Ù‘Ù„ Ø¬Ù„Ø³Ø§Øª Ø§Ù„ØªØ¯Ø±ÙŠØ¨ØŒ ÙˆØ§Ø¹Ø±Ø¶ Ø£Ø¹Ù…Ø§Ù„Ùƒ.' : 'Track projects, log practice, and showcase your work.'}
            action={
              <Button variant="primary" onClick={handleInitDrawingHabit}>
                {isAr ? 'ØªÙØ¹ÙŠÙ„ Ù…Ø±Ø³Ù… Ø§Ù„ÙÙ†' : 'Enable Drawing Studio'}
              </Button>
            }
          />
        </StudioSection>
      </div>
    );
  }

  const tabs: StudioTab[] = [
    { id: 'workspace', label: isAr ? 'Ø§Ù„Ù…Ø±Ø³Ù…' : 'Workspace', icon: 'grid' },
    { id: 'projects', label: isAr ? 'Ø§Ù„Ù…Ø´Ø§Ø±ÙŠØ¹' : 'Projects', icon: 'layers', count: projects.filter((p) => p.stage !== 'completed' && p.stage !== 'archived').length },
    { id: 'practice', label: isAr ? 'Ø§Ù„ØªØ¯Ø±ÙŠØ¨' : 'Practice', icon: 'brush' },
    { id: 'gallery', label: isAr ? 'Ø§Ù„Ù…Ø¹Ø±Ø¶' : 'Gallery', icon: 'image', count: pieces.length },
    { id: 'progress', label: isAr ? 'Ø§Ù„ØªÙ‚Ø¯Ù…' : 'Progress', icon: 'chart' }
  ];

  return (
    <StudioFrame
      studio="drawing"
      eyebrow="NUQTA / CREATIVE WORKSPACE"
      title={isAr ? 'Ù…Ø±Ø³Ù… Ø§Ù„Ø¥Ø¨Ø¯Ø§Ø¹' : 'Creative Workspace'}
      description={
        isAr
          ? 'Ù…Ø³Ø§Ø­Ø© Ù„Ù„Ù…Ø´Ø§Ø±ÙŠØ¹ Ø§Ù„Ø¥Ø¨Ø¯Ø§Ø¹ÙŠØ©ØŒ Ø¬Ù„Ø³Ø§Øª Ø§Ù„ØªØ¯Ø±ÙŠØ¨ØŒ ÙˆÙ…Ø¹Ø±Ø¶ Ø§Ù„Ø£Ø¹Ù…Ø§Ù„.'
          : 'A workspace for creative projects, practice sessions, and finished work.'
      }
      actions={
        <>
          <Button variant="primary" size="sm" icon="plus" onClick={openNewProject}>
            {isAr ? 'Ù…Ø´Ø±ÙˆØ¹' : 'Project'}
          </Button>
          <Button variant="secondary" size="sm" icon="brush" onClick={() => setActiveTab('practice')}>
            {isAr ? 'ØªØ³Ø¬ÙŠÙ„ ØªØ¯Ø±ÙŠØ¨' : 'Log practice'}
          </Button>
          <Button variant="ghost" size="sm" icon="archive" onClick={() => setActiveNavTab('archive')}>
            {isAr ? 'Ø§Ù„Ø£Ø±Ø´ÙŠÙ' : 'Archive'}
          </Button>
        </>
      }
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={(id) => {
        setOpenProjectId(null);
        setActiveTab(id as DTab);
      }}
      navVariant="workspace"
      context={
        <span className="text-[var(--fs-micro)] font-mono text-[var(--text-secondary)]">
          {totalHours}h
        </span>
      }
    >
      {/* ============================ WORKSPACE ============================ */}
      {activeTab === 'workspace' && (
        <div className="space-y-[var(--sp-4)]">
          <div className="grid gap-[var(--sp-4)] sm:grid-cols-2 lg:grid-cols-4">
            <StudioStat label={isAr ? 'Ø§Ù„Ø£Ø¹Ù…Ø§Ù„' : 'Artworks'} value={pieces.length} icon="image" tone="accent" />
            <StudioStat label={isAr ? 'Ø§Ù„Ù…Ø´Ø§Ø±ÙŠØ¹ Ø§Ù„Ø¬Ø§Ø±ÙŠØ©' : 'Active projects'} value={projects.filter((p) => p.stage !== 'completed' && p.stage !== 'archived').length} icon="layers" />
            <StudioStat label={isAr ? 'Ø³Ø§Ø¹Ø§Øª Ø§Ù„ØªØ¯ÙÙ‚' : 'Flow hours'} value={`${totalHours}h`} hint={`/ ${drawingData.weeklyTargetHours || 3}h ${isAr ? 'Ø£Ø³Ø¨ÙˆØ¹ÙŠØ§Ù‹' : 'weekly'}`} />
            <StudioStat label={isAr ? 'ØªØ¯ÙÙ‚ Ø§Ù„ÙŠÙˆÙ…' : 'Today'} value={`${totalMinutesToday}m`} />
          </div>

          {/* continue working */}
          <StudioSection title={isAr ? 'Ù…ØªØ§Ø¨Ø¹Ø© Ø§Ù„Ø¹Ù…Ù„' : 'Continue working'}>
            {projects.filter((p) => p.stage !== 'completed' && p.stage !== 'archived').length === 0 ? (
              <StudioEmpty
                icon="brush"
                title={isAr ? 'Ù„Ø§ Ù…Ø´Ø§Ø±ÙŠØ¹ Ø¬Ø§Ø±ÙŠØ©' : 'No active projects'}
                description={isAr ? 'Ø§Ø¨Ø¯Ø£ Ù…Ø´Ø±ÙˆØ¹Ø§Ù‹ Ø¬Ø¯ÙŠØ¯Ø§Ù‹ Ø£Ùˆ Ø³Ø¬Ù‘Ù„ Ø¬Ù„Ø³Ø© ØªØ¯Ø±ÙŠØ¨ Ø­Ø±Ø©.' : 'Start a new project or log a free practice session.'}
                action={
                  <Button variant="primary" size="sm" icon="plus" onClick={openNewProject}>
                    {isAr ? 'Ù…Ø´Ø±ÙˆØ¹ Ø¬Ø¯ÙŠØ¯' : 'New project'}
                  </Button>
                }
              />
            ) : (
              <div className="art-grid">
                {projects
                  .filter((p) => p.stage !== 'completed' && p.stage !== 'archived')
                  .slice(0, 4)
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="art-tile"
                      style={{ background: `linear-gradient(140deg, ${p.thumbnailColor || PALETTE[0]}, color-mix(in srgb, ${p.thumbnailColor || PALETTE[0]} 55%, #000))` }}
                      onClick={() => {
                        setOpenProjectId(p.id);
                        setActiveTab('projects');
                      }}
                    >
                      <span className="art-stage-chip">{stageLabel(p.stage, isAr)}</span>
                      <span className="art-tile-caption">
                        <span className="block font-[var(--fw-semibold)] text-[var(--fs-sm)] truncate">{p.title}</span>
                        <span className="block text-[var(--fs-micro)] opacity-90 font-mono">
                          {mediumLabel(p.medium, isAr)} Â· {p.totalMinutesSpent || 0}m
                        </span>
                      </span>
                    </button>
                  ))}
              </div>
            )}
          </StudioSection>

          <div className="grid gap-[var(--sp-4)] lg:grid-cols-3">
            <StudioSection title={isAr ? 'Ù†Ø´Ø§Ø· Ø§Ù„Ø£Ø³Ø¨ÙˆØ¹' : 'This week'}>
              <StudioBars data={weekBars} unit={isAr ? 'Ø¯Ù‚ÙŠÙ‚Ø©' : 'min'} />
              <div className="grid grid-cols-2 gap-2 mt-3">
                <StudioStat label={isAr ? 'Ø¯Ù‚Ø§Ø¦Ù‚ Ø§Ù„Ø£Ø³Ø¨ÙˆØ¹' : 'Week minutes'} value={weekMinutes} tone="accent" />
                <StudioStat label={isAr ? 'Ø¬Ù„Ø³Ø§Øª Ø§Ù„Ø£Ø³Ø¨ÙˆØ¹' : 'Week sessions'} value={pieces.filter((p) => p.completedDate >= addDaysToKey(todayStr, -6)).length} />
              </div>
            </StudioSection>

            <StudioSection className="lg:col-span-2" title={isAr ? 'Ø¢Ø®Ø± Ø§Ù„Ø£Ø¹Ù…Ø§Ù„' : 'Recent work'}
              action={<Button variant="ghost" size="sm" onClick={() => setActiveTab('gallery')}>{isAr ? 'Ø§Ù„Ù…Ø¹Ø±Ø¶' : 'Gallery'}</Button>}>
              {pieces.length === 0 ? (
                <StudioEmpty icon="image" title={isAr ? 'Ù„Ø§ Ø£Ø¹Ù…Ø§Ù„ Ø¨Ø¹Ø¯' : 'No work yet'} />
              ) : (
                <div className="art-grid">
                  {pieces.slice(0, 3).map((p) => (
                    <div
                      key={p.id}
                      className="art-tile"
                      style={{ background: `linear-gradient(140deg, ${PALETTE[2]}, color-mix(in srgb, ${PALETTE[2]} 55%, #000))` }}
                    >
                      <span className="art-stage-chip">{mediumLabel(p.medium, isAr)}</span>
                      <span className="art-tile-caption">
                        <span className="block font-[var(--fw-semibold)] text-[var(--fs-sm)] truncate">{p.title}</span>
                        <span className="block text-[var(--fs-micro)] opacity-90 font-mono">
                          {p.completedDate} Â· {p.durationMinutes}m
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </StudioSection>
          </div>
        </div>
      )}

      {/* ============================ PROJECTS ============================ */}
      {activeTab === 'projects' && !openProject && (
        <div className="space-y-[var(--sp-4)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[var(--fs-xs)] text-[var(--text-secondary)]">
              {projects.length} {isAr ? 'Ù…Ø´Ø±ÙˆØ¹' : 'projects'}
            </span>
            <Button variant="primary" size="sm" icon="plus" onClick={openNewProject}>
              {isAr ? 'Ù…Ø´Ø±ÙˆØ¹ Ø¬Ø¯ÙŠØ¯' : 'New project'}
            </Button>
          </div>

          {projects.length === 0 ? (
            <StudioSection>
              <StudioEmpty
                icon="layers"
                title={isAr ? 'Ù„Ø§ Ù…Ø´Ø§Ø±ÙŠØ¹ Ø¨Ø¹Ø¯' : 'No projects yet'}
                description={isAr ? 'Ø£Ù†Ø´Ø¦ Ù…Ø´Ø±ÙˆØ¹Ø§Ù‹ Ù„ØªØ¬Ù…ÙŠØ¹ Ø£Ø¹Ù…Ø§Ù„Ùƒ Ø­ÙˆÙ„Ù‡.' : 'Create a project to group your work.'}
                action={
                  <Button variant="primary" size="sm" icon="plus" onClick={openNewProject}>
                    {isAr ? 'Ø¥Ù†Ø´Ø§Ø¡ Ù…Ø´Ø±ÙˆØ¹' : 'Create project'}
                  </Button>
                }
              />
            </StudioSection>
          ) : (
            <div className="grid gap-[var(--sp-4)] sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((p) => (
                <div key={p.id} className="studio-tile flex flex-col gap-2">
                  <button type="button" className="text-start" onClick={() => setOpenProjectId(p.id)}>
                    <span
                      className="block h-24 rounded-[var(--r-sm)] mb-2"
                      style={{ background: `linear-gradient(140deg, ${p.thumbnailColor || PALETTE[0]}, color-mix(in srgb, ${p.thumbnailColor || PALETTE[0]} 55%, #000))` }}
                      aria-hidden="true"
                    />
                    <span className="block text-[var(--fs-sm)] font-[var(--fw-semibold)] text-[var(--text-primary)] truncate">{p.title}</span>
                    <span className="block text-[var(--fs-micro)] text-[var(--text-secondary)] font-mono">
                      {stageLabel(p.stage, isAr)} Â· {mediumLabel(p.medium, isAr)}
                    </span>
                  </button>
                  {p.description && <p className="text-[var(--fs-xs)] text-[var(--text-secondary)] line-clamp-2">{p.description}</p>}
                  <div className="flex items-center justify-between text-[var(--fs-micro)] text-[var(--text-tertiary)] font-mono mt-auto pt-2 border-t border-[var(--studio-line)]">
                    <span>{p.sessionsCount || 0} {isAr ? 'Ø¬Ù„Ø³Ø§Øª' : 'sessions'} Â· {p.totalMinutesSpent || 0}m</span>
                    <span>{p.startedDate}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ============================ PROJECT DETAILS ============================ */}
      {activeTab === 'projects' && openProject && (
        <div className="space-y-[var(--sp-4)]">
          <Button variant="ghost" size="sm" icon="arrow" onClick={() => setOpenProjectId(null)}>
            {isAr ? 'ÙƒÙ„ Ø§Ù„Ù…Ø´Ø§Ø±ÙŠØ¹' : 'All projects'}
          </Button>

          <StudioSection
            title={openProject.title}
            action={
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" icon="edit" onClick={() => openEditProject(openProject)}>
                  {isAr ? 'ØªØ¹Ø¯ÙŠÙ„' : 'Edit'}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon="brush"
                  onClick={() => openProjectPractice(openProject)}
                >
                  {isAr ? 'ØªØ³Ø¬ÙŠÙ„ Ø¬Ù„Ø³Ø©' : 'Log session'}
                </Button>
              </div>
            }
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <StudioStat label={isAr ? 'Ø§Ù„Ù…Ø±Ø­Ù„Ø©' : 'Stage'} value={stageLabel(openProject.stage, isAr)} tone="accent" />
              <StudioStat label={isAr ? 'Ø§Ù„ÙˆØ³ÙŠØ·' : 'Medium'} value={mediumLabel(openProject.medium, isAr)} />
              <StudioStat label={isAr ? 'ÙˆÙ‚Øª Ø§Ù„Ø¹Ù…Ù„' : 'Time spent'} value={`${openProject.totalMinutesSpent || 0}m`} />
              <StudioStat label={isAr ? 'Ø§Ù„Ø¬Ù„Ø³Ø§Øª' : 'Sessions'} value={openProject.sessionsCount || 0} />
            </div>
            {openProject.description && (
              <p className="text-[var(--fs-sm)] text-[var(--text-secondary)] leading-relaxed mt-3">{openProject.description}</p>
            )}
            {openProject.tags && openProject.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {openProject.tags.map((t, index) => (
                  <span key={`${t}-${index}`} className="px-2 h-5 inline-flex items-center rounded-[var(--r-full)] border border-[var(--studio-line)] text-[var(--fs-micro)] text-[var(--text-secondary)]">
                    {t}
                  </span>
                ))}
              </div>
            )}
          </StudioSection>

          <StudioSection title={isAr ? 'Ø£Ø¹Ù…Ø§Ù„ Ù‡Ø°Ø§ Ø§Ù„Ù…Ø´Ø±ÙˆØ¹' : 'Work in this project'}>
            {projectPieces.length === 0 ? (
              <p className="text-[var(--fs-xs)] text-[var(--text-secondary)]">
                {isAr ? 'Ù„Ø§ Ø¬Ù„Ø³Ø§Øª Ù…Ø±ØªØ¨Ø·Ø© Ø¨Ø¹Ø¯.' : 'No linked sessions yet.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {projectPieces.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 text-[var(--fs-xs)] border-b border-[var(--studio-line)] last:border-0 pb-2 last:pb-0">
                    <span className="min-w-0">
                      <span className="block text-[var(--text-primary)] font-[var(--fw-semibold)] truncate">{p.title}</span>
                      <span className="block text-[var(--text-secondary)] font-mono">
                        {p.completedDate} Â· {p.durationMinutes}m Â· {mediumLabel(p.medium, isAr)}
                      </span>
                    </span>
                    <span className="text-[var(--fs-micro)] text-[var(--text-tertiary)]">{stageLabel(p.stage || 'sketching', isAr)}</span>
                  </li>
                ))}
              </ul>
            )}
          </StudioSection>

          <div className="flex justify-end">
            <Button
              variant="danger"
              size="sm"
              icon="trash"
              onClick={async () => {
                const ok = await dialogs.confirm({
                  tone: 'danger',
                  icon: 'trash',
                  title: isAr ? 'Ø­Ø°Ù Ù‡Ø°Ø§ Ø§Ù„Ù…Ø´Ø±ÙˆØ¹ØŸ' : 'Delete this project?',
                  description: isAr
                    ? 'Ø³ÙŠÙØ­Ø°Ù Ø§Ù„Ù…Ø´Ø±ÙˆØ¹ØŒ ÙˆØ³ØªØ¨Ù‚Ù‰ Ø§Ù„Ø£Ø¹Ù…Ø§Ù„ Ø§Ù„Ù…Ø±ØªØ¨Ø·Ø© Ø¨Ù‡ Ù…Ø­ÙÙˆØ¸Ø© ÙƒØ£Ø¹Ù…Ø§Ù„ Ù…Ø³ØªÙ‚Ù„Ø©.'
                    : 'The project is removed; its pieces stay in your gallery as standalone work.',
                  confirmLabel: isAr ? 'Ø­Ø°Ù' : 'Delete',
                  cancelLabel: isAr ? 'Ø¥Ù„ØºØ§Ø¡' : 'Cancel'
                });
                if (ok) {
                  deleteArtProject(drawingHabit.id, openProject.id);
                  setOpenProjectId(null);
                }
              }}
            >
              {isAr ? 'Ø­Ø°Ù Ø§Ù„Ù…Ø´Ø±ÙˆØ¹' : 'Delete project'}
            </Button>
          </div>
        </div>
      )}

      {/* ============================ PRACTICE ============================ */}
      {activeTab === 'practice' && (
        <div className="space-y-[var(--sp-4)]">
          <StudioSection title={isAr ? 'ØªØ³Ø¬ÙŠÙ„ Ø¬Ù„Ø³Ø© ØªØ¯Ø±ÙŠØ¨' : 'Log a practice session'}>
            <form onSubmit={submitPiece} className="grid gap-3 sm:grid-cols-2">
              <label className="field sm:col-span-2">
                <span className="text-[var(--fs-xs)] text-[var(--text-secondary)] block mb-1">{isAr ? 'Ø¹Ù†ÙˆØ§Ù† Ø§Ù„Ø¹Ù…Ù„ Ø£Ùˆ Ø§Ù„Ø³ÙƒØªØ´' : 'Title'}</span>
                <input value={pieceTitle} onChange={(e) => setPieceTitle(e.target.value)} className="input w-full text-[var(--fs-xs)]" placeholder={isAr ? 'Ø¯Ø±Ø§Ø³Ø© Ø¥Ø¶Ø§Ø¡Ø©ØŒ Ù…Ù†Ø¸ÙˆØ± Ù…Ø¹Ù…Ø§Ø±ÙŠâ€¦' : 'e.g. Anatomy study, landscape sketch'} required />
              </label>
              <label className="field">
                <span className="text-[var(--fs-xs)] text-[var(--text-secondary)] block mb-1">{isAr ? 'Ø§Ù„ÙˆØ³ÙŠØ·' : 'Medium'}</span>
                <NuqtaSelect value={pieceMedium} onChange={(e) => setPieceMedium(e.target.value as ArtMedium)} className="text-[var(--fs-xs)]">

                  {(Object.keys(MEDIUM_LABEL) as ArtMedium[]).map((m) => (
                    <option key={m} value={m}>
                      {mediumLabel(m, isAr)}
                    </option>
                  ))}
                </NuqtaSelect>
              </label>
              <label className="field">
                <span className="text-[var(--fs-xs)] text-[var(--text-secondary)] block mb-1">{isAr ? 'Ø§Ù„Ù…Ø¯Ø© (Ø¯Ù‚Ø§Ø¦Ù‚)' : 'Minutes'}</span>
                <input type="number" min={1} value={pieceDuration} onChange={(e) => setPieceDuration(Number(e.target.value))} className="input w-full font-mono tabular-nums" required />
              </label>
              <label className="field">
                <span className="text-[var(--fs-xs)] text-[var(--text-secondary)] block mb-1">{isAr ? 'Ø§Ù„Ù…Ø´Ø±ÙˆØ¹ Ø§Ù„Ù…Ø±ØªØ¨Ø·' : 'Linked project'}</span>
                <NuqtaSelect value={pieceProject} onChange={(e) => setPieceProject(e.target.value)} className="text-[var(--fs-xs)]">
                  <option value="">{isAr ? 'Ø¹Ù…Ù„ Ø­Ø± Ù…Ø³ØªÙ‚Ù„' : 'Standalone piece'}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </NuqtaSelect>
              </label>
              <label className="field">
                <span className="text-[var(--fs-xs)] text-[var(--text-secondary)] block mb-1">{isAr ? 'Ø§Ù„Ù…Ø±Ø­Ù„Ø©' : 'Stage'}</span>
                <NuqtaSelect value={pieceStage} onChange={(e) => setPieceStage(e.target.value as ProjectStage)} className="text-[var(--fs-xs)]">

                  {(['ideation', 'sketching', 'inking', 'coloring', 'polishing', 'completed'] as ProjectStage[]).map((s) => (
                    <option key={s} value={s}>
                      {stageLabel(s, isAr)}
                    </option>
                  ))}
                </NuqtaSelect>
              </label>
              <label className="field sm:col-span-2">
                <span className="text-[var(--fs-xs)] text-[var(--text-secondary)] block mb-1">{isAr ? 'Ù…Ù„Ø§Ø­Ø¸Ø§Øª ÙˆØªÙ‚Ù†ÙŠØ§Øª' : 'Notes / techniques'}</span>
                <textarea value={pieceNotes} onChange={(e) => setPieceNotes(e.target.value)} rows={2} className="textarea w-full text-[var(--fs-xs)]" />
              </label>
              <div className="sm:col-span-2 flex justify-end">
                <Button variant="primary" size="sm" type="submit" icon="check">
                  {isAr ? 'Ø­ÙØ¸ Ø§Ù„Ø¹Ù…Ù„' : 'Save piece'}
                </Button>
              </div>
            </form>
          </StudioSection>

          <StudioSection title={isAr ? 'Ø¬Ù„Ø³Ø§Øª Ø§Ù„ØªØ¯Ø±ÙŠØ¨ Ø§Ù„Ø£Ø®ÙŠØ±Ø©' : 'Recent practice'}>
            {pieces.length === 0 ? (
              <StudioEmpty icon="brush" title={isAr ? 'Ù„Ø§ Ø¬Ù„Ø³Ø§Øª Ø¨Ø¹Ø¯' : 'No sessions yet'} />
            ) : (
              <ul className="space-y-2">
                {pieces.slice(0, 8).map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 text-[var(--fs-xs)] border-b border-[var(--studio-line)] last:border-0 pb-2 last:pb-0">
                    <span className="min-w-0">
                      <span className="block text-[var(--text-primary)] font-[var(--fw-semibold)] truncate">{p.title}</span>
                      <span className="block text-[var(--text-secondary)] font-mono">
                        {p.completedDate} Â· {p.durationMinutes}m Â· {mediumLabel(p.medium, isAr)}
                        {p.projectTitle ? ` Â· ${p.projectTitle}` : ''}
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon="trash"
                      aria-label={isAr ? 'Ø­Ø°Ù Ø§Ù„Ø¹Ù…Ù„' : 'Delete piece'}
                      onClick={async () => {
                        const ok = await dialogs.confirm({
                          tone: 'danger',
                          icon: 'trash',
                          title: isAr ? 'Ø­Ø°Ù Ù‡Ø°Ø§ Ø§Ù„Ø¹Ù…Ù„ØŸ' : 'Delete this piece?',
                          description: isAr
                            ? 'Ø³ÙŠÙØ­Ø°Ù Ù‡Ø°Ø§ Ø§Ù„Ø¹Ù…Ù„ Ù…Ù† Ù…Ø¹Ø±Ø¶Ùƒ Ù†Ù‡Ø§Ø¦ÙŠØ§Ù‹.'
                            : 'This piece is permanently removed from your gallery.',
                          confirmLabel: isAr ? 'Ø­Ø°Ù' : 'Delete',
                          cancelLabel: isAr ? 'Ø¥Ù„ØºØ§Ø¡' : 'Cancel'
                        });
                        if (ok) deleteArtworkPiece(drawingHabit.id, p.id);
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </StudioSection>
        </div>
      )}

      {/* ============================ GALLERY ============================ */}
      {activeTab === 'gallery' && (
        <div className="space-y-[var(--sp-4)]">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', ...(Object.keys(MEDIUM_LABEL) as ArtMedium[])] as ('all' | ArtMedium)[]).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={galleryMedium === m}
                onClick={() => setGalleryMedium(m)}
                className="px-3 h-8 rounded-[var(--r-full)] border text-[var(--fs-xs)] transition-colors"
                style={
                  galleryMedium === m
                    ? { borderColor: 'var(--studio-accent-line)', background: 'var(--studio-accent-soft)', color: 'var(--studio-accent-ink)' }
                    : { borderColor: 'var(--studio-line)', color: 'var(--text-secondary)' }
                }
              >
                {m === 'all' ? (isAr ? 'Ø§Ù„ÙƒÙ„' : 'All') : mediumLabel(m, isAr)}
              </button>
            ))}
          </div>

          {filteredGallery.length === 0 ? (
            <StudioSection>
              <StudioEmpty
                icon="image"
                title={isAr ? 'Ø§Ù„Ù…Ø¹Ø±Ø¶ ÙØ§Ø±Øº' : 'Gallery is empty'}
                description={isAr ? 'Ø³Ø¬Ù‘Ù„ Ø¹Ù…Ù„Ø§Ù‹ Ù„ÙŠØ¸Ù‡Ø± ÙÙŠ Ø§Ù„Ù…Ø¹Ø±Ø¶.' : 'Log a piece to see it in the gallery.'}
                action={
                  <Button variant="primary" size="sm" icon="brush" onClick={() => setActiveTab('practice')}>
                    {isAr ? 'ØªØ³Ø¬ÙŠÙ„ Ø¹Ù…Ù„' : 'Log a piece'}
                  </Button>
                }
              />
            </StudioSection>
          ) : (
            <div className="art-grid">
              {filteredGallery.map((p, i) => {
                const color = PALETTE[i % PALETTE.length];
                return (
                  <figure
                    key={p.id}
                    className="art-tile"
                    style={{ background: `linear-gradient(140deg, ${color}, color-mix(in srgb, ${color} 55%, #000))` }}
                  >
                    <span className="art-stage-chip">{mediumLabel(p.medium, isAr)}</span>
                    <figcaption className="art-tile-caption">
                      <span className="block font-[var(--fw-semibold)] text-[var(--fs-sm)] truncate">{p.title}</span>
                      <span className="block text-[var(--fs-micro)] opacity-90 font-mono">
                        {p.completedDate} Â· {p.durationMinutes}m
                        {p.projectTitle ? ` Â· ${p.projectTitle}` : ''}
                      </span>
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ============================ PROGRESS ============================ */}
      {activeTab === 'progress' && (
        <div className="space-y-[var(--sp-4)]">
          <div className="grid gap-[var(--sp-4)] sm:grid-cols-2 lg:grid-cols-4">
            <StudioStat label={isAr ? 'Ø¥Ø¬Ù…Ø§Ù„ÙŠ Ø§Ù„Ø³Ø§Ø¹Ø§Øª' : 'Total hours'} value={`${totalHours}h`} icon="clock" tone="accent" />
            <StudioStat label={isAr ? 'Ø§Ù„Ø£Ø¹Ù…Ø§Ù„' : 'Pieces'} value={pieces.length} />
            <StudioStat label={isAr ? 'Ø§Ù„Ù…Ø´Ø§Ø±ÙŠØ¹' : 'Projects'} value={projects.length} />
            <StudioStat label={isAr ? 'Ø§Ù„ÙˆØ³ÙŠØ· Ø§Ù„Ù…ÙØ¶Ù„' : 'Favourite medium'} value={mediumLabel((drawingData.favoriteMedium as ArtMedium) || 'sketch', isAr)} />
          </div>

          <StudioSection title={isAr ? 'Ø§Ù„ØªØ¯ÙÙ‚ Ù‡Ø°Ø§ Ø§Ù„Ø£Ø³Ø¨ÙˆØ¹' : 'Flow this week'}>
            <StudioBars data={weekBars} unit={isAr ? 'Ø¯Ù‚ÙŠÙ‚Ø©' : 'min'} />
          </StudioSection>

          <div className="grid gap-[var(--sp-4)] lg:grid-cols-2">
            <StudioSection title={isAr ? 'Ø§Ù„ÙˆÙ‚Øª Ø­Ø³Ø¨ Ø§Ù„ÙˆØ³ÙŠØ·' : 'Time by medium'}>
              {Object.keys(mediumBreakdown).length === 0 ? (
                <p className="text-[var(--fs-xs)] text-[var(--text-secondary)]">{isAr ? 'Ù„Ø§ Ø¨ÙŠØ§Ù†Ø§Øª Ø¨Ø¹Ø¯.' : 'No data yet.'}</p>
              ) : (
                <ul className="space-y-2">
                  {Object.entries(mediumBreakdown)
                    .sort((a, b) => b[1] - a[1])
                    .map(([m, mins]) => {
                      const max = Math.max(...Object.values(mediumBreakdown));
                      return (
                        <li key={m} className="text-[var(--fs-xs)]">
                          <div className="flex justify-between mb-1">
                            <span className="text-[var(--text-primary)]">{mediumLabel(m as ArtMedium, isAr)}</span>
                            <span className="font-mono text-[var(--text-secondary)]">{mins}m</span>
                          </div>
                          <div className="h-1.5 rounded-[var(--r-full)] bg-[var(--surface-track)] overflow-hidden">
                            <div className="h-full rounded-[var(--r-full)]" style={{ width: `${(mins / max) * 100}%`, background: 'var(--studio-accent)' }} />
                          </div>
                        </li>
                      );
                    })}
                </ul>
              )}
            </StudioSection>

            <StudioSection title={isAr ? 'Ù‡Ø¯Ù Ø§Ù„ØªØ¯ÙÙ‚ Ø§Ù„Ø£Ø³Ø¨ÙˆØ¹ÙŠ' : 'Weekly flow target'}>
              <form onSubmit={saveTargets} className="flex items-end gap-3">
                <label className="field flex-1">
                  <span className="text-[var(--fs-xs)] text-[var(--text-secondary)] block mb-1">{isAr ? 'Ø³Ø§Ø¹Ø§Øª Ø£Ø³Ø¨ÙˆØ¹ÙŠØ©' : 'Hours / week'}</span>
                  <input type="number" min={1} max={40} value={targetHours} onChange={(e) => setTargetHours(Number(e.target.value))} className="input w-full font-mono tabular-nums" />
                </label>
                <Button variant="secondary" size="sm" type="submit">
                  {isAr ? 'Ø­ÙØ¸' : 'Save'}
                </Button>
              </form>
              <div className="mt-3">
                <div className="flex justify-between text-[var(--fs-micro)] text-[var(--text-secondary)] mb-1">
                  <span>{isAr ? 'Ù‡Ø°Ø§ Ø§Ù„Ø£Ø³Ø¨ÙˆØ¹' : 'This week'}</span>
                  <span className="font-mono">
                    {(weekMinutes / 60).toFixed(1)} / {targetHours}h
                  </span>
                </div>
                <div className="h-1.5 rounded-[var(--r-full)] bg-[var(--surface-track)] overflow-hidden">
                  <div
                    className="h-full rounded-[var(--r-full)]"
                    style={{ width: `${Math.min(100, (weekMinutes / 60 / Math.max(1, targetHours)) * 100)}%`, background: 'var(--studio-accent)' }}
                  />
                </div>
              </div>
              {targetsSaved && (
                <p role="status" className="text-[var(--fs-xs)] text-[var(--state-success)] mt-2">
                  {isAr ? 'ØªÙ… Ø§Ù„Ø­ÙØ¸.' : 'Saved.'}
                </p>
              )}
            </StudioSection>
          </div>
        </div>
      )}

      {/* project editor modal */}
      <Modal
        open={isNewProject || !!editingProject}
        onClose={() => {
          setIsNewProject(false);
          setEditingProject(null);
        }}
        title={isNewProject ? (isAr ? 'Ù…Ø´Ø±ÙˆØ¹ Ø¬Ø¯ÙŠØ¯' : 'New project') : isAr ? 'ØªØ¹Ø¯ÙŠÙ„ Ø§Ù„Ù…Ø´Ø±ÙˆØ¹' : 'Edit project'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => { setIsNewProject(false); setEditingProject(null); }}>
              {isAr ? 'Ø¥Ù„ØºØ§Ø¡' : 'Cancel'}
            </Button>
            <Button variant="primary" size="sm" onClick={(e) => saveProject(e as never)}>
              {isAr ? 'Ø­ÙØ¸' : 'Save'}
            </Button>
          </>
        }
      >
        <form onSubmit={saveProject} className="space-y-3">
          <Field label={isAr ? 'Ø¹Ù†ÙˆØ§Ù† Ø§Ù„Ù…Ø´Ø±ÙˆØ¹' : 'Title'} htmlFor="pr-title" required>
            <Input id="pr-title" value={projTitle} onChange={(e) => setProjTitle(e.target.value)} autoFocus />
          </Field>
          <Field label={isAr ? 'Ø§Ù„ÙˆØµÙ' : 'Description'} htmlFor="pr-desc">
            <Textarea id="pr-desc" rows={2} value={projDesc} onChange={(e) => setProjDesc(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={isAr ? 'Ø§Ù„ÙˆØ³ÙŠØ·' : 'Medium'} htmlFor="pr-medium">
              <NuqtaSelect id="pr-medium" value={projMedium} onChange={(e) => setProjMedium(e.target.value as ArtMedium)}>
                {(Object.keys(MEDIUM_LABEL) as ArtMedium[]).map((m) => (
                  <option key={m} value={m}>
                    {mediumLabel(m, isAr)}
                  </option>
                ))}
              </NuqtaSelect>
            </Field>
            <Field label={isAr ? 'Ø§Ù„Ù…Ø±Ø­Ù„Ø©' : 'Stage'} htmlFor="pr-stage">
              <NuqtaSelect id="pr-stage" value={projStage} onChange={(e) => setProjStage(e.target.value as ProjectStage)}>
                {(['ideation', 'sketching', 'inking', 'coloring', 'polishing', 'completed', 'archived'] as ProjectStage[]).map((s) => (
                  <option key={s} value={s}>
                    {stageLabel(s, isAr)}
                  </option>
                ))}
              </NuqtaSelect>
            </Field>
          </div>
          <Field label={isAr ? 'Ù„ÙˆÙ† Ø§Ù„Ù…Ø´Ø±ÙˆØ¹' : 'Project colour'} htmlFor="pr-color">
            <div className="flex flex-wrap gap-2">
              {PALETTE.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={c}
                  aria-pressed={projColor === c}
                  onClick={() => setProjColor(c)}
                  className="w-8 h-8 rounded-[var(--r-sm)] border-2"
                  style={{ background: c, borderColor: projColor === c ? 'var(--text-primary)' : 'transparent' }}
                />
              ))}
            </div>
          </Field>
          <Field label={isAr ? 'ÙˆØ³ÙˆÙ… (Ù…ÙØµÙˆÙ„Ø© Ø¨ÙØ§ØµÙ„Ø©)' : 'Tags (comma separated)'} htmlFor="pr-tags">
            <Input id="pr-tags" value={projTags} onChange={(e) => setProjTags(e.target.value)} />
          </Field>
        </form>
      </Modal>
    </StudioFrame>
  );
};
