import React from 'react';
import { Modal, dialogs } from '../ui';
import { NuqtaIcon } from '../NuqtaIcon';
import type { CanvasDocument } from '../../lib/canvas/model';
import type { CanvasEditor } from './useCanvasEditor';

export interface CanvasLibraryProps {
  editor: CanvasEditor;
  open: boolean;
  onClose: () => void;
  onImportClick: () => void;
}

function modifiedLabel(
  iso: string,
  isAr: boolean,
  strings: CanvasEditor['strings']
): string {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return '';
  const diff = Math.max(0, Date.now() - timestamp);
  if (diff < 60_000) return strings.justNow;
  if (diff < 3_600_000) return strings.minutesAgo(Math.floor(diff / 60_000));
  if (diff < 86_400_000) return strings.hoursAgo(Math.floor(diff / 3_600_000));
  try {
    return new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    }).format(new Date(timestamp));
  } catch {
    const date = new Date(timestamp);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  }
}

const CanvasLibraryCard: React.FC<{
  doc: CanvasDocument;
  active: boolean;
  editor: CanvasEditor;
  onOpen: () => void;
}> = ({ doc, active, editor, onOpen }) => {
  const { strings, isAr } = editor;
  const requestRename = async () => {
    const next = await dialogs.prompt({
      title: strings.renameTitle,
      inputLabel: strings.renameLabel,
      initialValue: doc.title,
      placeholder: strings.renamePlaceholder,
      confirmLabel: strings.renameCanvas,
      cancelLabel: strings.close,
      icon: 'edit',
      validate: (value) => (value.trim().length === 0 ? strings.nameRequired : null)
    });
    if (next === null) return;
    editor.renameCanvas(doc.id, next);
  };

  return (
    <article className={`nq-canvas-doc-card${active ? ' is-active' : ''}`}>
      <button type="button" className="nq-canvas-doc-open" onClick={onOpen}>
        <span className="nq-canvas-doc-preview" aria-hidden="true">
          <span className="nq-canvas-doc-preview-grid" />
          <NuqtaIcon name="layers" className="w-5 h-5" />
          <span className="nq-canvas-doc-preview-count">{doc.elements.length}</span>
        </span>
        <span className="nq-canvas-doc-meta">
          <span className="nq-canvas-doc-title-row">
            <strong>{doc.title || strings.untitledCanvas}</strong>
            {active ? <span className="nq-canvas-doc-badge">{strings.activeCanvas}</span> : null}
          </span>
          <small>
            {strings.elementCount(doc.elements.length)} · {strings.modified} {modifiedLabel(doc.updatedAt, isAr, strings)}
          </small>
        </span>
      </button>
      <div className="nq-canvas-doc-actions">
        <button type="button" className="btn small" onClick={onOpen}>
          {strings.openCanvas}
        </button>
        <button
          type="button"
          className="nq-canvas-prop-icon"
          title={strings.renameCanvas}
          aria-label={`${strings.renameCanvas} — ${doc.title}`}
          onClick={() => void requestRename()}
        >
          <NuqtaIcon name="edit" className="w-4 h-4" />
        </button>
        <button
          type="button"
          className="nq-canvas-prop-icon is-danger"
          title={strings.deleteCanvas}
          aria-label={`${strings.deleteCanvas} — ${doc.title}`}
          onClick={() => void editor.deleteCanvas(doc.id)}
        >
          <NuqtaIcon name="trash" className="w-4 h-4" />
        </button>
      </div>
    </article>
  );
};

export const CanvasLibrary: React.FC<CanvasLibraryProps> = ({ editor, open, onClose, onImportClick }) => {
  const { strings, state, doc } = editor;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={strings.libraryTitle}
      description={strings.libraryDesc}
      size="lg"
      footer={
        <div className="nq-canvas-library-footer">
          <button type="button" className="btn small" onClick={onImportClick}>
            <NuqtaIcon name="upload" className="w-4 h-4" />
            <span>{strings.importCanvas}</span>
          </button>
          <button
            type="button"
            className="btn primary small"
            onClick={() => {
              editor.addCanvas();
              onClose();
            }}
          >
            <NuqtaIcon name="plusCircle" className="w-4 h-4" />
            <span>{strings.newCanvas}</span>
          </button>
        </div>
      }
    >
      {state.canvases.length === 0 ? (
        <div className="nq-canvas-library-empty">
          <span className="nq-canvas-empty-icon">
            <NuqtaIcon name="layers" className="w-7 h-7" />
          </span>
          <strong>{strings.libraryEmptyTitle}</strong>
          <p>{strings.libraryEmptyDesc}</p>
          <div className="nq-canvas-empty-actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                editor.addCanvas();
                onClose();
              }}
            >
              <NuqtaIcon name="plusCircle" className="w-4 h-4" />
              <span>{strings.createCanvas}</span>
            </button>
            <button type="button" className="btn" onClick={onImportClick}>
              <NuqtaIcon name="upload" className="w-4 h-4" />
              <span>{strings.importCanvas}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="nq-canvas-library-grid">
          {state.canvases.map((canvas) => (
            <CanvasLibraryCard
              key={canvas.id}
              doc={canvas}
              active={canvas.id === doc?.id}
              editor={editor}
              onOpen={() => {
                editor.openCanvas(canvas.id);
                onClose();
              }}
            />
          ))}
        </div>
      )}
    </Modal>
  );
};
