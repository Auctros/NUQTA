/**
 * Horizontal placement inside a lane.
 *
 * Timeline bars must be honest about time, but a one-day task at year zoom is
 * only a few pixels wide. The layout therefore separates the *truthful* mark
 * (bar width or anchor point) from the *readable* label (an inline title or a
 * connected card). Items are packed into rows by their readable box, so labels
 * never silently overlap even when their dates are close.
 */
import { familyOf } from './presentation';
import type { TimelineItem } from './types';

export type TimelineItemShape = 'bar' | 'compact' | 'node';
export type TimelineCardSide = 'none' | 'right' | 'left';

export interface PlacedItem {
  item: TimelineItem;
  /** Visual bounding box in px from the window origin. */
  left: number;
  width: number;
  row: number;
  shape: TimelineItemShape;
  /** The truthful bar/marker offset inside the visual box. */
  barLeft: number;
  barWidth: number;
  /** Card offset inside the visual box; only meaningful for compact/node. */
  cardLeft: number;
  cardWidth: number;
  cardSide: TimelineCardSide;
  /** The range body continues past the visible window on that side. */
  clippedStart: boolean;
  clippedEnd: boolean;
}

export interface LaneLayout {
  placed: PlacedItem[];
  rows: number;
}

export const TIMELINE_ROW_H = 40;
const NODE_CARD_W = 168;
const COMPACT_CARD_W = 158;
const CARD_GAP = 9;
const INLINE_BAR_MIN = 118;
const MIN_MARK = 10;

function placeItem(
  item: TimelineItem,
  origin: Date,
  pxPerDay: number,
  windowWidth: number,
  cardWidth: number
): Omit<PlacedItem, 'row'> {
  const originMs = origin.getTime();
  const startMs = item.start.getTime();
  const endMs = item.end?.getTime() ?? startMs;
  const rawLeft = ((startMs - originMs) / 86_400_000) * pxPerDay;
  const rawWidth = Math.max(0, ((endMs - startMs) / 86_400_000) * pxPerDay);
  // A long goal can begin before the visible window. Clip its visual body to the
  // window so the label sits where the reader is looking, while the clipped edge
  // still reads as "continues beyond" thanks to the bar's open end styling.
  const clippedLeft = Math.max(0, Math.min(windowWidth, rawLeft));
  const clippedRight = Math.max(clippedLeft, Math.min(windowWidth, rawLeft + rawWidth));
  const visualWidth = Math.max(MIN_MARK, clippedRight - clippedLeft);
  const clippedStart = rawLeft < 0;
  const clippedEnd = rawLeft + rawWidth > windowWidth;
  const family = familyOf(item);

  if (item.kind === 'point' || item.kind === 'milestone' || family === 'milestone') {
    const anchorLeft = Math.max(0, Math.min(windowWidth - MIN_MARK, rawLeft));
    const side: TimelineCardSide =
      anchorLeft + cardWidth + CARD_GAP <= windowWidth - 6 || anchorLeft < cardWidth + CARD_GAP ? 'right' : 'left';
    const left = side === 'right' ? anchorLeft : Math.max(0, anchorLeft - cardWidth - CARD_GAP);
    const barLeft = side === 'right' ? 0 : Math.min(cardWidth + CARD_GAP, left + cardWidth + CARD_GAP - left);
    return {
      item,
      left,
      width: cardWidth + CARD_GAP,
      shape: 'node',
      barLeft,
      barWidth: MIN_MARK,
      cardLeft: side === 'right' ? CARD_GAP : 0,
      cardWidth,
      cardSide: side,
      clippedStart: false,
      clippedEnd: false
    };
  }

  if (rawWidth >= INLINE_BAR_MIN) {
    return {
      item,
      left: clippedLeft,
      width: visualWidth,
      shape: 'bar',
      barLeft: 0,
      barWidth: visualWidth,
      cardLeft: 0,
      cardWidth: 0,
      cardSide: 'none',
      clippedStart,
      clippedEnd
    };
  }

  const side: TimelineCardSide =
    clippedLeft + visualWidth + CARD_GAP + cardWidth <= windowWidth - 6 || clippedLeft < cardWidth
      ? 'right'
      : 'left';
  const barWidth = visualWidth;
  const left = side === 'right' ? clippedLeft : Math.max(0, clippedLeft - cardWidth - CARD_GAP);
  const barLeft = side === 'right' ? 0 : Math.min(cardWidth + CARD_GAP, left + cardWidth + CARD_GAP - left);
  return {
    item,
    left,
    width: barWidth + CARD_GAP + cardWidth,
    shape: 'compact',
    barLeft,
    barWidth,
    cardLeft: side === 'right' ? barWidth + CARD_GAP : 0,
    cardWidth,
    cardSide: side,
    clippedStart: false,
    clippedEnd: false
  };
}

export function layoutLane(
  items: TimelineItem[],
  origin: Date,
  pxPerDay: number,
  options: { minWidth?: number; maxRows?: number; windowWidth?: number; cardWidth?: number } = {}
): LaneLayout {
  const maxRows = options.maxRows ?? 5;
  const windowWidth = options.windowWidth ?? 4000;
  const cardWidth = options.cardWidth ?? (items.some((item) => item.kind === 'milestone') ? NODE_CARD_W - 18 : COMPACT_CARD_W);

  const measured = items
    .map((item) => ({ item, box: placeItem(item, origin, pxPerDay, windowWidth, cardWidth) }))
    .sort((a, b) => a.box.left - b.box.left || b.box.width - a.box.width);

  const rowEnds: number[] = [];
  const placed: PlacedItem[] = [];

  for (const { item, box } of measured) {
    let row = rowEnds.findIndex((end) => end <= box.left + 2);
    if (row === -1) {
      if (rowEnds.length < maxRows) {
        row = rowEnds.length;
        rowEnds.push(0);
      } else {
        row = maxRows - 1;
      }
    }
    rowEnds[row] = box.left + box.width;
    placed.push({ ...box, row });
  }

  return { placed, rows: Math.max(1, rowEnds.length) };
}
