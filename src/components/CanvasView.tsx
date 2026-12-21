import React, { useRef, useState } from 'react';
import { Modal } from './ui';
import { NuqtaIcon } from './NuqtaIcon';
import { useNuqtaStore } from '../store/nuqtaStore';
import type { CanvasPoint } from '../lib/canvas/model';
import { CanvasLibrary } from './canvas/CanvasLibrary';
import { CanvasPropertiesPanel } from './canvas/CanvasPropertiesPanel';
import { CanvasSurface } from './canvas/CanvasSurface';
import { CanvasToolbar } from './canvas/CanvasToolbar';
import { CanvasToolRail } from './canvas/CanvasToolRail';
import { Minimap } from './canvas/Minimap';
import { useCanvasEditor } from './canvas/useCanvasEditor';

export interface CanvasViewProps {
  isAr: boolean;
}

const HELP_GROUPS = [
  {
    title: 'helpTools' as const,
    rows: [
      ['V', 'helpSelect'],
      ['H', 'helpHand'],
      ['P', 'helpFreedraw'],
      ['R', 'helpRect'],
      ['O', 'helpEllipse'],
      ['D', 'helpDiamond'],
      ['L', 'helpLine'],
      ['A', 'helpArrow'],
      ['T', 'helpText'],
      ['S', 'helpSticky'],
      ['I', 'helpImage'],
      ['E', 'helpEraser']
    ]
  },
  {
    title: 'helpEditing' as const,
    rows: [
      ['Ctrl + Z / Ctrl + Shift + Z', 'helpUndo'],
      ['Ctrl + C / X / V / D', 'helpCopyPaste'],
      ['Delete / Backspace', 'helpDelete'],
      ['Ctrl + A', 'helpSelectAll'],
      ['← ↑ → ↓', 'helpNudge'],
      ['Escape / Enter', 'helpFinishEdit'],
      ['Esc', 'helpSelectNone']
    ]
  },
  {
    title: 'helpView' as const,
    rows: [
      ['Space + drag / Middle drag', 'helpSpacePan'],
      ['Wheel / Trackpad', 'helpWheelPan'],
      ['Ctrl + wheel / Pinch', 'helpWheelZoom'],
      ['Shift + 1', 'helpZoomFit'],
      ['Shift + 2', 'helpZoomSel'],
      ['1', 'helpZoom100'],
      ['0', 'resetView']
    ]
  }
];

export const CanvasView: React.FC<CanvasViewProps> = ({ isAr }) => {
  const profileTheme = useNuqtaStore((state) => state.profile.theme);
  const canvasTheme = profileTheme === 'light' ? 'light' : 'dark';
  const editor = useCanvasEditor({ isAr, canvasTheme });
  const { strings, doc } = editor;

  const [libraryOpen, setLibraryOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const pendingImageWorldRef = useRef<CanvasPoint | undefined>(undefined);

  const pickImage = (world?: CanvasPoint) => {
    if (!editor.doc) editor.addCanvas();
    pendingImageWorldRef.current = world;
    if (imageInputRef.current) {
      imageInputRef.current.value = '';
      imageInputRef.current.click();
    }
  };

  const pickImport = () => {
    if (importInputRef.current) {
      importInputRef.current.value = '';
      importInputRef.current.click();
    }
  };

  return (
    <div className="nq-canvas-page" data-canvas-theme={canvasTheme}>
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        className="nq-canvas-hidden-input"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void editor.addImageFile(file, pendingImageWorldRef.current);
          pendingImageWorldRef.current = undefined;
        }}
      />
      <input
        ref={importInputRef}
        type="file"
        accept=".json,application/json,.nuqta-canvas"
        className="nq-canvas-hidden-input"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void editor.importCanvasFile(file);
        }}
      />

      <div className="nq-canvas-shell">
        <CanvasToolbar
          editor={editor}
          onOpenLibrary={() => setLibraryOpen(true)}
          onImportClick={pickImport}
          onOpenHelp={() => setHelpOpen(true)}
        />

        {doc ? (
          <div className="nq-canvas-body">
            <CanvasToolRail editor={editor} onPickImage={() => pickImage()} />
            <div className="nq-canvas-stage">
              <CanvasSurface editor={editor} onPickImage={pickImage} />
              <div className="nq-canvas-zoom-dock" role="group" aria-label={strings.zoomLabel}>
                <button
                  type="button"
                  className="nq-canvas-dock-btn"
                  title={strings.zoomOut}
                  aria-label={strings.zoomOut}
                  onClick={() => editor.zoomBy(0.8)}
                >
                  <NuqtaIcon name="zoom-out" className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  className="nq-canvas-dock-zoom"
                  title={strings.zoomReset}
                  aria-label={`${strings.zoomLabel} — ${strings.zoomReset}`}
                  onClick={() => editor.zoomToPercent(100)}
                >
                  {Math.round(doc.viewport.zoom * 100)}%
                </button>
                <button
                  type="button"
                  className="nq-canvas-dock-btn"
                  title={strings.zoomIn}
                  aria-label={strings.zoomIn}
                  onClick={() => editor.zoomBy(1.25)}
                >
                  <NuqtaIcon name="zoom-in" className="w-4 h-4" />
                </button>
                <span className="nq-canvas-dock-sep" aria-hidden="true" />
                <button
                  type="button"
                  className="nq-canvas-dock-btn"
                  title={strings.fitContent}
                  aria-label={strings.fitContent}
                  onClick={() => editor.fitContent()}
                >
                  <NuqtaIcon name="fit" className="w-4 h-4" />
                </button>
              </div>
              <div
                className={`nq-canvas-save-pill${editor.saveStatus === 'failed' ? ' is-failed' : ''}`}
                role="status"
                aria-live="polite"
              >
                <span className="nq-canvas-save-dot" aria-hidden="true" />
                <span>
                  {editor.saveStatus === 'failed'
                    ? strings.saveFailed
                    : editor.saveStatus === 'saving'
                      ? strings.saving
                      : strings.saved}
                </span>
              </div>
              {editor.minimapOpen ? (
                <div className="nq-canvas-minimap-wrap">
                  <Minimap
                    doc={doc}
                    viewport={doc.viewport}
                    surfaceSize={editor.surfaceSize}
                    theme={canvasTheme}
                    ariaLabel={strings.minimapAria}
                    onCenterWorld={(point) => editor.centerOnWorld(point)}
                  />
                </div>
              ) : null}
            </div>
            <CanvasPropertiesPanel editor={editor} />
          </div>
        ) : (
          <div className="nq-canvas-empty-stage">
            <span className="nq-canvas-empty-icon">
              <NuqtaIcon name="layers" className="w-8 h-8" />
            </span>
            <h2>{strings.libraryEmptyTitle}</h2>
            <p>{strings.libraryEmptyDesc}</p>
            <div className="nq-canvas-empty-actions">
              <button type="button" className="btn primary" onClick={() => editor.addCanvas()}>
                <NuqtaIcon name="plusCircle" className="w-4 h-4" />
                <span>{strings.createCanvas}</span>
              </button>
              <button type="button" className="btn" onClick={pickImport}>
                <NuqtaIcon name="upload" className="w-4 h-4" />
                <span>{strings.importCanvas}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <CanvasLibrary
        editor={editor}
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        onImportClick={() => {
          setLibraryOpen(false);
          pickImport();
        }}
      />

      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title={strings.helpTitle}
        description={strings.helpIntro}
        size="lg"
        closeLabel={strings.close}
        footer={
          <div className="nq-canvas-help-footer">
            <button type="button" className="btn primary small" onClick={() => setHelpOpen(false)}>
              {strings.close}
            </button>
          </div>
        }
      >
        <div className="nq-canvas-help">
          {HELP_GROUPS.map((group) => (
            <section key={group.title} className="nq-canvas-help-group">
              <h3>{strings[group.title]}</h3>
              <dl>
                {group.rows.map(([key, labelKey]) => (
                  <div key={key} className="nq-canvas-help-row">
                    <dt>
                      <kbd>{key}</kbd>
                    </dt>
                    <dd>{String(strings[labelKey as keyof typeof strings])}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          <ul className="nq-canvas-help-notes">
            <li>{strings.helpDoubleClick}</li>
            <li>{strings.helpHandles}</li>
            <li>{strings.helpShift}</li>
            <li>{strings.helpTextDir}</li>
          </ul>
        </div>
      </Modal>
    </div>
  );
};
