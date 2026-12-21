import React from 'react';
import { NuqtaIcon, type IconName } from '../NuqtaIcon';
import type { CanvasTool } from '../../lib/canvas/model';
import type { CanvasEditor } from './useCanvasEditor';

interface RailTool {
  tool?: CanvasTool;
  action?: 'image';
  icon: IconName;
}

const GROUPS: RailTool[][] = [
  [{ tool: 'select', icon: 'cursor' }, { tool: 'hand', icon: 'hand' }],
  [
    { tool: 'freedraw', icon: 'pen' },
    { tool: 'rect', icon: 'square' },
    { tool: 'roundRect', icon: 'rounded-square' },
    { tool: 'ellipse', icon: 'circle' },
    { tool: 'diamond', icon: 'diamond' },
    { tool: 'line', icon: 'slash' },
    { tool: 'arrow', icon: 'arrow-line' }
  ],
  [
    { tool: 'text', icon: 'text' },
    { tool: 'sticky', icon: 'sticky' },
    { action: 'image', icon: 'image' },
    { tool: 'eraser', icon: 'eraser' }
  ]
];

function toolLabel(tool: CanvasTool | 'image', strings: CanvasEditor['strings']): string {
  switch (tool) {
    case 'select':
      return strings.toolSelect;
    case 'hand':
      return strings.toolHand;
    case 'freedraw':
      return strings.toolFreedraw;
    case 'rect':
      return strings.toolRect;
    case 'roundRect':
      return strings.toolRoundRect;
    case 'ellipse':
      return strings.toolEllipse;
    case 'diamond':
      return strings.toolDiamond;
    case 'line':
      return strings.toolLine;
    case 'arrow':
      return strings.toolArrow;
    case 'text':
      return strings.toolText;
    case 'sticky':
      return strings.toolSticky;
    case 'image':
      return strings.toolImage;
    case 'eraser':
      return strings.toolEraser;
  }
}

export interface CanvasToolRailProps {
  editor: CanvasEditor;
  onPickImage: () => void;
}

export const CanvasToolRail: React.FC<CanvasToolRailProps> = ({ editor, onPickImage }) => {
  const { strings, tool, doc } = editor;
  const disabled = !doc;
  return (
    <aside className="nq-canvas-rail" aria-label={strings.toolsLabel}>
      {GROUPS.map((group, groupIndex) => (
        <React.Fragment key={groupIndex}>
          {groupIndex > 0 ? <span className="nq-canvas-rail-sep" aria-hidden="true" /> : null}
          {group.map((item) => {
            if (item.action === 'image') {
              return (
                <button
                  key="image"
                  type="button"
                  className="nq-canvas-rail-btn"
                  title={toolLabel('image', strings)}
                  aria-label={toolLabel('image', strings)}
                  disabled={disabled}
                  onClick={onPickImage}
                >
                  <NuqtaIcon name={item.icon} className="w-5 h-5" />
                </button>
              );
            }
            const id = item.tool as CanvasTool;
            const active = tool === id;
            return (
              <button
                key={id}
                type="button"
                className={`nq-canvas-rail-btn${active ? ' is-active' : ''}`}
                title={toolLabel(id, strings)}
                aria-label={toolLabel(id, strings)}
                aria-pressed={active}
                disabled={disabled}
                data-canvas-tool={id}
                onClick={() => editor.setTool(id)}
              >
                <NuqtaIcon name={item.icon} className="w-5 h-5" />
              </button>
            );
          })}
        </React.Fragment>
      ))}
    </aside>
  );
};
