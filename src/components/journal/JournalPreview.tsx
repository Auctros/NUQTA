import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  renderJournalMarkdown,
  replaceExternalImageNode,
  type JournalOutlineItem
} from '../../lib/journal/markdown';
import { getJournalAsset, useJournalAssetsVersion } from '../../lib/journal/assets';
import type { WikiResolution } from '../../lib/journal/model';

export interface JournalPreviewProps {
  content: string;
  idPrefix: string;
  className?: string;
  resolveWikiLink: (target: string) => WikiResolution;
  onWikiLinkClick?: (target: string, resolution: WikiResolution) => void;
  onToggleTask?: (index: number) => void;
  onOutlineChange?: (items: JournalOutlineItem[]) => void;
  onOpenAsset?: (assetId: string) => void;
  ariaLabel?: string;
}

export const JournalPreview: React.FC<JournalPreviewProps> = ({
  content,
  idPrefix,
  className = '',
  resolveWikiLink,
  onWikiLinkClick,
  onToggleTask,
  onOutlineChange,
  onOpenAsset,
  ariaLabel
}) => {
  // Re-render once attachments finish hydrating so `nuqta-asset://` images resolve.
  const assetsVersion = useJournalAssetsVersion();
  const rendered = useMemo(
    () =>
      renderJournalMarkdown(content, {
        idPrefix,
        resolveAssetUrl: (id) => getJournalAsset(id)?.dataUrl ?? null,
        resolveWikiLink
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [content, idPrefix, resolveWikiLink, assetsVersion]
  );

  const outlineRef = useRef<string>('');
  useEffect(() => {
    if (!onOutlineChange) return;
    const signature = JSON.stringify(rendered.outline);
    if (signature === outlineRef.current) return;
    outlineRef.current = signature;
    onOutlineChange(rendered.outline);
  }, [rendered.outline, onOutlineChange]);

  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const externalImage = target.closest('button[data-external-src]') as HTMLElement | null;
      if (externalImage) {
        event.preventDefault();
        replaceExternalImageNode(externalImage);
        return;
      }
      const wiki = target.closest('a[data-wikilink]') as HTMLAnchorElement | null;
      if (wiki) {
        event.preventDefault();
        const name = wiki.getAttribute('data-wikilink') || '';
        const status = (wiki.getAttribute('data-wikilink-status') || 'missing') as WikiResolution['status'];
        const resolution = resolveWikiLink(name);
        if (onWikiLinkClick) onWikiLinkClick(name, resolution);
        else if (status === 'resolved') {
          // No handler supplied: nothing to navigate to.
        }
        return;
      }
      const assetLink = target.closest('a[data-asset-id]') as HTMLAnchorElement | null;
      if (assetLink) {
        event.preventDefault();
        const id = assetLink.getAttribute('data-asset-id');
        if (id && onOpenAsset) onOpenAsset(id);
        return;
      }
      const anchor = target.closest('a[href]') as HTMLAnchorElement | null;
      if (anchor && anchor.getAttribute('href') === '#') {
        event.preventDefault();
      }
      const heading = target.closest('a[href^="#"]') as HTMLAnchorElement | null;
      if (heading) {
        event.preventDefault();
        const id = decodeURIComponent((heading.getAttribute('href') || '').slice(1));
        const root = heading.closest('.jv-preview');
        const el = root?.querySelector(`[id="${CSS.escape(id)}"]`) as HTMLElement | null;
        if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
    },
    [onOpenAsset, onWikiLinkClick, resolveWikiLink]
  );

  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLDivElement>) => {
      const input = event.target as HTMLInputElement;
      if (input.matches('input.j-task-checkbox[data-task-index]')) {
        const index = Number(input.getAttribute('data-task-index'));
        if (Number.isInteger(index) && onToggleTask) onToggleTask(index);
      }
    },
    [onToggleTask]
  );

  return (
    <div
      className={`jv-preview ${className}`}
      dir="auto"
      aria-label={ariaLabel}
      onClick={handleClick}
      onChange={handleChange}
      dangerouslySetInnerHTML={{ __html: rendered.html }}
    />
  );
};
