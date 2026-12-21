import React, { useEffect, useRef, useState } from 'react';
import { NuqtaIcon } from '../NuqtaIcon';
import { NuqtaSelect } from '../ui';
import { useEscapeKey } from '../../lib/useEscapeKey';
import type { CanvasEditor } from './useCanvasEditor';

const GRID_SIZES = [8, 16, 24, 32, 48, 64];

export interface CanvasToolbarProps {
  editor: CanvasEditor;
  onOpenLibrary: () => void;
  onImportClick: () => void;
  onOpenHelp: () => void;
}

export const CanvasToolbar: React.FC<CanvasToolbarProps> = ({
  editor,
  onOpenLibrary,
  onImportClick,
  onOpenHelp
}) => {
  const { strings, doc } = editor;
  const [title, setTitle] = useState(doc?.title ?? '');
  const [menu, setMenu] = useState<'export' | 'view' | null>(null);
  const actionsRef = useRef<HTMLDivElement | null>(null);
  const skipTitleCommitRef = useRef(false);

  useEffect(() => {
    setTitle(doc?.title ?? '');
    setMenu(null);
  }, [doc?.id, doc?.title]);

  useEscapeKey(menu !== null, () => setMenu(null));

  useEffect(() => {
    if (!menu) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (actionsRef.current?.contains(target)) return;
      // A NuqtaSelect menu portals to <body>; picking an option inside the
      // view popover must not dismiss the popover before the click lands.
      if (target instanceof Element && target.closest('[role="listbox"]')) return;
      setMenu(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [menu]);

  const commitTitle = () => {
    if (!doc) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setTitle(doc.title);
      return;
    }
    if (trimmed !== doc.title) editor.updateTitle(trimmed);
  };

  const settings = doc?.settings;
  const zoomPercent = doc ? Math.round(doc.viewport.zoom * 100) : 100;

  return (
    <header className="nq-canvas-topbar">
      <div className="nq-canvas-title-block">
        <span className="nq-canvas-eyebrow">
          <NuqtaIcon name="layers" className="w-3.5 h-3.5" />
          <span>{strings.workspaceTitle}</span>
        </span>
        {doc ? (
          <input
            className="nq-canvas-title-input"
            value={title}
            aria-label={strings.canvasTitleLabel}
            placeholder={strings.untitledCanvas}
            spellCheck={false}
            maxLength={80}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => {
              if (skipTitleCommitRef.current) {
                skipTitleCommitRef.current = false;
                return;
              }
              commitTitle();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                event.currentTarget.blur();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                skipTitleCommitRef.current = true;
                setTitle(doc.title);
                event.currentTarget.blur();
              }
            }}
          />
        ) : (
          <span className="nq-canvas-title-fallback">{strings.workspaceTitle}</span>
        )}
      </div>

      <div className="nq-canvas-actions" ref={actionsRef}>
        <div className="nq-canvas-action-group">
          <button
            type="button"
            className="nq-canvas-icon-btn"
            title={strings.undo}
            aria-label={strings.undo}
            disabled={!editor.canUndo}
            onClick={() => editor.undo()}
          >
            <NuqtaIcon name="undo" className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="nq-canvas-icon-btn"
            title={strings.redo}
            aria-label={strings.redo}
            disabled={!editor.canRedo}
            onClick={() => editor.redo()}
          >
            <NuqtaIcon name="redo" className="w-4 h-4" />
          </button>
        </div>

        <span className="nq-canvas-action-sep" aria-hidden="true" />

        <div className="nq-canvas-menu-wrap">
          <button
            type="button"
            className={`nq-canvas-btn${menu === 'view' ? ' is-open' : ''}`}
            aria-haspopup="true"
            aria-expanded={menu === 'view'}
            aria-controls="nq-canvas-view-menu"
            disabled={!doc}
            onClick={() => setMenu((prev) => (prev === 'view' ? null : 'view'))}
          >
            <NuqtaIcon name="eye" className="w-4 h-4" />
            <span>{strings.viewMenu}</span>
          </button>
          {menu === 'view' && doc && settings ? (
            <div className="nq-canvas-popover" id="nq-canvas-view-menu" role="group" aria-label={strings.viewMenu}>
              <div className="nq-canvas-pop-section">
                <span className="nq-canvas-pop-label">{strings.gridLabel}</span>
                <div className="nq-canvas-seg" role="group" aria-label={strings.gridLabel}>
                  {(['none', 'dots', 'lines'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`nq-canvas-seg-btn${settings.grid === mode ? ' is-active' : ''}`}
                      aria-pressed={settings.grid === mode}
                      onClick={() => editor.patchSettings({ grid: mode })}
                    >
                      {mode === 'none' ? strings.gridNone : mode === 'dots' ? strings.gridDots : strings.gridLines}
                    </button>
                  ))}
                </div>
              </div>
              <div className="nq-canvas-pop-row">
                <span className="nq-canvas-pop-label">{strings.gridSizeLabel}</span>
                <NuqtaSelect
                  value={String(settings.gridSize)}
                  ariaLabel={strings.gridSizeLabel}
                  size="sm"
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (Number.isFinite(value)) {
                      editor.patchSettings({ gridSize: Math.min(96, Math.max(8, value)) });
                    }
                  }}
                >
                  {(GRID_SIZES.includes(settings.gridSize) ? GRID_SIZES : [...GRID_SIZES, settings.gridSize].sort((a, b) => a - b)).map(
                    (size) => (
                      <option key={size} value={String(size)}>
                        {size}px
                      </option>
                    )
                  )}
                </NuqtaSelect>
              </div>
              <button
                type="button"
                className={`nq-canvas-pop-toggle${settings.snapToGrid ? ' is-active' : ''}`}
                aria-pressed={settings.snapToGrid}
                onClick={() => editor.patchSettings({ snapToGrid: !settings.snapToGrid })}
              >
                <NuqtaIcon name="magnet" className="w-4 h-4" />
                <span>{strings.snapToGrid}</span>
                <span className="nq-canvas-toggle-dot" aria-hidden="true" />
              </button>
              <span className="nq-canvas-pop-divider" aria-hidden="true" />
              <button
                type="button"
                className={`nq-canvas-pop-toggle${editor.minimapOpen ? ' is-active' : ''}`}
                aria-pressed={editor.minimapOpen}
                onClick={() => editor.setMinimapOpen(!editor.minimapOpen)}
              >
                <NuqtaIcon name="map" className="w-4 h-4" />
                <span>{strings.minimapLabel}</span>
                <span className="nq-canvas-toggle-dot" aria-hidden="true" />
              </button>
              <span className="nq-canvas-pop-divider" aria-hidden="true" />
              <div className="nq-canvas-pop-actions">
                <button
                  type="button"
                  className="nq-canvas-pop-action"
                  onClick={() => {
                    editor.fitContent();
                    setMenu(null);
                  }}
                >
                  <NuqtaIcon name="fit" className="w-4 h-4" />
                  <span>{strings.fitContent}</span>
                </button>
                <button
                  type="button"
                  className="nq-canvas-pop-action"
                  disabled={editor.selectedIds.length === 0}
                  onClick={() => {
                    editor.zoomToSelection();
                    setMenu(null);
                  }}
                >
                  <NuqtaIcon name="zoom-in" className="w-4 h-4" />
                  <span>{strings.zoomToSelection}</span>
                </button>
                <button
                  type="button"
                  className="nq-canvas-pop-action"
                  onClick={() => {
                    editor.resetView();
                    setMenu(null);
                  }}
                >
                  <NuqtaIcon name="fit" className="w-4 h-4" />
                  <span>{strings.resetView}</span>
                </button>
              </div>
              <div className="nq-canvas-pop-zoom" aria-hidden="true">
                <span>{strings.zoomLabel}</span>
                <strong>{zoomPercent}%</strong>
              </div>
            </div>
          ) : null}
        </div>

        <div className="nq-canvas-menu-wrap">
          <button
            type="button"
            className={`nq-canvas-btn${menu === 'export' ? ' is-open' : ''}`}
            aria-haspopup="true"
            aria-expanded={menu === 'export'}
            aria-controls="nq-canvas-export-menu"
            disabled={!doc}
            onClick={() => setMenu((prev) => (prev === 'export' ? null : 'export'))}
          >
            <NuqtaIcon name="download" className="w-4 h-4" />
            <span>{strings.exportMenu}</span>
          </button>
          {menu === 'export' && doc ? (
            <div className="nq-canvas-popover" id="nq-canvas-export-menu" role="group" aria-label={strings.exportMenu}>
              <button
                type="button"
                className="nq-canvas-menu-item"
                onClick={() => {
                  setMenu(null);
                  void editor.exportPng();
                }}
              >
                <NuqtaIcon name="image" className="w-4 h-4" />
                <span>{strings.exportPng}</span>
              </button>
              <button
                type="button"
                className="nq-canvas-menu-item"
                onClick={() => {
                  setMenu(null);
                  editor.exportSvg();
                }}
              >
                <NuqtaIcon name="pen" className="w-4 h-4" />
                <span>{strings.exportSvg}</span>
              </button>
              <span className="nq-canvas-pop-divider" aria-hidden="true" />
              <button
                type="button"
                className="nq-canvas-menu-item nq-canvas-menu-item--stack"
                onClick={() => {
                  setMenu(null);
                  editor.exportJson();
                }}
              >
                <NuqtaIcon name="save" className="w-4 h-4" />
                <span>
                  <strong>{strings.exportJson}</strong>
                  <small>{strings.exportJsonHint}</small>
                </span>
              </button>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className="nq-canvas-btn"
          title={strings.importFile}
          aria-label={strings.importFile}
          onClick={onImportClick}
        >
          <NuqtaIcon name="upload" className="w-4 h-4" />
          <span className="nq-canvas-btn-label">{strings.importFile}</span>
        </button>

        <span className="nq-canvas-action-sep" aria-hidden="true" />

        <button
          type="button"
          className="nq-canvas-btn"
          title={strings.library}
          aria-label={`${strings.library} (${editor.state.canvases.length})`}
          onClick={onOpenLibrary}
        >
          <NuqtaIcon name="folder" className="w-4 h-4" />
          <span className="nq-canvas-btn-label">{strings.library}</span>
          <span className="nq-canvas-count">{editor.state.canvases.length}</span>
        </button>
        <button type="button" className="nq-canvas-btn nq-canvas-btn--primary" onClick={() => editor.addCanvas()}>
          <NuqtaIcon name="plusCircle" className="w-4 h-4" />
          <span className="nq-canvas-btn-label">{strings.newCanvas}</span>
        </button>
        <button
          type="button"
          className="nq-canvas-icon-btn"
          title={strings.help}
          aria-label={strings.help}
          onClick={onOpenHelp}
        >
          <NuqtaIcon name="help" className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
