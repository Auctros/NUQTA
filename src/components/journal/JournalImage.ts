import Image from '@tiptap/extension-image';
import { mergeAttributes, type NodeViewRendererProps } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import {
  journalAssetIdFromSrc,
  resolveJournalImageSrc,
  subscribeJournalAssets
} from '../../lib/journal/assets';

const TRANSPARENT_SRC = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

function text(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * The image node keeps the document's `nuqta-asset://` reference as its source.
 * Only the node view paints the local data URL from IndexedDB, so the Markdown
 * source never contains binary data and a reload resolves the same attachment.
 */
export const JournalImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      assetId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-asset-id') || journalAssetIdFromSrc(element.getAttribute('src')),
        renderHTML: (attributes) => (attributes.assetId ? { 'data-asset-id': attributes.assetId } : {})
      },
      caption: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-caption') || null,
        renderHTML: (attributes) => (attributes.caption ? { 'data-caption': attributes.caption } : {})
      },
      align: {
        default: 'center',
        parseHTML: (element) => element.getAttribute('data-align') || 'center',
        renderHTML: (attributes) => ({ 'data-align': attributes.align || 'center' })
      },
      width: {
        default: null,
        parseHTML: (element) => element.getAttribute('width') || element.style.width || null,
        renderHTML: (attributes) =>
          attributes.width ? { width: String(attributes.width).replace(/px$/i, '') } : {}
      }
    };
  },

  parseHTML() {
    return [
      {
        tag: 'figure[data-type="journal-image"]',
        getAttrs: (element) => {
          const figure = element as HTMLElement;
          const img = figure.querySelector('img');
          if (!img) return false;
          return {
            src: img.getAttribute('src'),
            alt: img.getAttribute('alt'),
            title: img.getAttribute('title'),
            assetId: img.getAttribute('data-asset-id') || journalAssetIdFromSrc(img.getAttribute('src')),
            caption: figure.querySelector('figcaption')?.textContent?.trim() || img.getAttribute('title') || null,
            align: figure.getAttribute('data-align') || 'center',
            width: img.getAttribute('width') || img.style.width || null
          };
        }
      },
      { tag: 'img[src]' }
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const { caption, align, ...imgAttrs } = HTMLAttributes as Record<string, unknown>;
    const captionText = text(caption);
    const figureAttrs = mergeAttributes(this.options.HTMLAttributes, {
      'data-type': 'journal-image',
      'data-align': text(align) || 'center'
    });
    const stableSrc = text(imgAttrs.src);
    const assetId = text(imgAttrs.assetId ?? imgAttrs['data-asset-id']);
    const displaySrc = assetId ? TRANSPARENT_SRC : resolveJournalImageSrc(stableSrc);
    const renderedImg = { ...imgAttrs, loading: 'lazy' } as Record<string, unknown>;
    if (displaySrc) renderedImg.src = displaySrc;
    else delete renderedImg.src;
    return [
      'figure',
      figureAttrs,
      ['img', renderedImg],
      ...(captionText ? [['figcaption', {}, captionText]] : [])
    ];
  },

  parseMarkdown(token: any, helpers: any) {
    const src = token.href ?? '';
    return helpers.createNode('image', {
      src,
      assetId: journalAssetIdFromSrc(src),
      alt: token.text ?? '',
      title: token.title ?? null,
      caption: token.title ?? null
    });
  },

  renderMarkdown(node: any) {
    const src = text(node.attrs?.src);
    const alt = text(node.attrs?.alt);
    const caption = text(node.attrs?.caption || node.attrs?.title);
    const width = text(node.attrs?.width).replace(/px$/i, '').trim();
    const align = text(node.attrs?.align) || 'center';
    if (!caption && !width && align === 'center') {
      return `![${alt}](${src})`;
    }
    const attrs = [
      `data-type="journal-image"`,
      `data-align="${escapeAttr(align)}"`
    ];
    const imgAttrs = [
      `src="${escapeAttr(src)}"`,
      `alt="${escapeAttr(alt)}"`,
      ...(width ? [`width="${escapeAttr(width)}"`] : []),
      ...(node.attrs?.assetId ? [`data-asset-id="${escapeAttr(text(node.attrs.assetId))}"`] : [])
    ];
    return `<figure ${attrs.join(' ')}><img ${imgAttrs.join(' ')} />${
      caption ? `<figcaption>${escapeAttr(caption)}</figcaption>` : ''
    }</figure>`;
  },

  addNodeView() {
    return ({ node, editor, getPos }: NodeViewRendererProps) => {
      const figure = document.createElement('figure');
      figure.className = 'nqj-figure';
      figure.contentEditable = 'false';
      figure.draggable = true;

      const img = document.createElement('img');
      img.className = 'nqj-image';
      img.draggable = false;
      img.loading = 'lazy';

      const caption = document.createElement('figcaption');
      caption.className = 'nqj-image-caption';
      caption.contentEditable = 'false';

      const frame = document.createElement('div');
      frame.className = 'nqj-image-frame';

      const resize = document.createElement('span');
      resize.className = 'nqj-image-resize';
      resize.setAttribute('aria-hidden', 'true');

      const missing = document.createElement('button');
      missing.type = 'button';
      missing.className = 'nqj-image-missing';

      frame.append(img, missing, resize);
      figure.append(frame, caption);

      let currentNode = node;
      let selected = false;
      let externalLoaded = false;

      const readAttrs = () => (currentNode.attrs ?? {}) as Record<string, unknown>;
      const ar = () => editor.view.dom.closest('[dir="rtl"]') !== null;

      const commit = (patch: Record<string, unknown>) => {
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (typeof pos !== 'number') return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...readAttrs(), ...patch }));
      };

      const selectNode = () => {
        const pos = getPos();
        if (typeof pos !== 'number') return;
        const selection = NodeSelection.create(editor.view.state.doc, pos);
        editor.view.dispatch(editor.view.state.tr.setSelection(selection));
        editor.view.focus();
      };

      figure.addEventListener('click', (event) => {
        const target = event.target as HTMLElement;
        if (target.closest('.nqj-image-resize, .nqj-image-tool, button, input, textarea')) return;
        event.preventDefault();
        selectNode();
      });
      figure.tabIndex = 0;
      figure.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          selectNode();
        }
      });
      figure.setAttribute('role', 'group');

      const paint = () => {
        const attrs = readAttrs();
        const src = text(attrs.src);
        const local = journalAssetIdFromSrc(src) !== null;
        const resolved = local ? resolveJournalImageSrc(src) : externalLoaded ? src : null;
        const width = attrs.width;
        figure.dataset.align = text(attrs.align) || 'center';
        figure.classList.toggle('is-selected', selected);
        img.alt = text(attrs.alt);
        figure.setAttribute('aria-label', text(attrs.alt) || (ar() ? 'صورة' : 'Image'));
        if (typeof attrs.title === 'string') img.title = attrs.title;
        else img.removeAttribute('title');
        if (typeof attrs.assetId === 'string') img.dataset.assetId = attrs.assetId;
        else img.removeAttribute('data-asset-id');
        const widthText = String(width ?? '').trim();
        const widthPx = typeof width === 'number' ? width : Number.parseFloat(widthText);
        if (/^\d+(?:\.\d+)?%$/.test(widthText)) img.style.width = widthText;
        else if (Number.isFinite(widthPx) && widthPx > 0) img.style.width = `${Math.max(120, Math.round(widthPx))}px`;
        else img.style.removeProperty('width');

        const captionText = text(attrs.caption);
        if (caption.textContent !== captionText) caption.textContent = captionText;
        caption.hidden = captionText.length === 0;

        if (resolved) {
          if (img.getAttribute('src') !== resolved) img.src = resolved;
          figure.classList.remove('is-missing');
          missing.hidden = true;
          missing.textContent = '';
        } else {
          img.removeAttribute('src');
          figure.classList.add('is-missing');
          missing.hidden = false;
          if (local) {
            missing.textContent = text(attrs.alt) || (ar() ? 'صورة غير متاحة' : 'Image unavailable');
            missing.disabled = true;
          } else if (src.startsWith('data:')) {
            missing.textContent = ar() ? 'صورة مضمّنة محجوبة' : 'Inline image blocked';
            missing.disabled = true;
          } else {
            missing.textContent = text(attrs.alt) || (ar() ? 'تحميل الصورة الخارجية' : 'Load external image');
            missing.disabled = false;
          }
        }
      };

      missing.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const src = text(readAttrs().src);
        if (!src || journalAssetIdFromSrc(src) || src.startsWith('data:')) return;
        externalLoaded = true;
        paint();
      });

      resize.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const rect = img.getBoundingClientRect();
        if (rect.width <= 0) return;
        const startX = event.clientX;
        const startWidth = rect.width;
        const maxWidth = Math.max(220, figure.parentElement?.clientWidth ?? 760);
        const rtl = getComputedStyle(figure).direction === 'rtl';
        const move = (moveEvent: PointerEvent) => {
          const delta = rtl ? startX - moveEvent.clientX : moveEvent.clientX - startX;
          const next = Math.min(maxWidth, Math.max(120, startWidth + delta));
          img.style.width = `${Math.round(next)}px`;
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          commit({ width: Math.round(img.getBoundingClientRect().width) });
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up, { once: true });
      });

      const unsubscribe = subscribeJournalAssets(paint);
      paint();

      return {
        dom: figure,
        update(updatedNode: any) {
          if (updatedNode.type !== currentNode.type) return false;
          currentNode = updatedNode;
          paint();
          return true;
        },
        selectNode() {
          selected = true;
          paint();
        },
        deselectNode() {
          selected = false;
          paint();
        },
        stopEvent(event: Event) {
          return event.target === resize || event.target === caption;
        },
        destroy() {
          unsubscribe();
        }
      };
    };
  }
});
