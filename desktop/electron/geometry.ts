import type { VisitLayout } from '../../shared/desktop-visit';
import type { QuickLayout } from '../../shared/desktop-api';

export interface Rect { x: number; y: number; width: number; height: number }
// First paint and later preference refreshes must agree on the bubble and label space.
export function petWindowSize(scale = 1) {
  return {
    width: Math.max(300, Math.round(192 * scale + 72)),
    height: Math.max(340, Math.round(180 * scale + 168)),
  };
}

export type PetDockEdge = 'left' | 'right' | null;
type Point = { x: number; y: number };
export interface PetDragOrigin { bounds: Rect; cursor: Point; edge: PetDockEdge }
const windowSnap = 28;
const cursorSnap = 64;

export interface PetDockResult {
  edge: PetDockEdge;
  bounds: Rect;
  displayIndex: number;
}

function pointDistanceSq(point: { x: number; y: number }, r: Rect): number {
  return (
    Math.max(r.x - point.x, 0, point.x - r.x - r.width) ** 2
    + Math.max(r.y - point.y, 0, point.y - r.y - r.height) ** 2
  );
}

function pickDisplayIndex(point: { x: number; y: number }, displays: Rect[]): number {
  let bestIdx = 0;
  let bestDist = pointDistanceSq(point, displays[0]!);
  for (let i = 1; i < displays.length; i++) {
    const d = pointDistanceSq(point, displays[i]!);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function clampWindow(bounds: Rect, displays: Rect[], anchor?: { x: number; y: number }): Rect {
  if (!displays.length) throw Error('No display');
  const point = anchor ?? { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const area = displays[pickDisplayIndex(point, displays)]!;
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    width,
    height,
    x: Math.round(Math.max(area.x, Math.min(bounds.x, area.x + area.width - width))),
    y: Math.round(Math.max(area.y, Math.min(bounds.y, area.y + area.height - height))),
  };
}

// Keep the single-pet rectangle as the durable drag anchor. Derive both
// the expanded panel and its CSS seat offsets in the same logical points.
export function visitBounds(anchor:Rect,areas:Rect[],count:number,scale=1,side?:1|-1) {
  if (!Number.isInteger(count) || count<0 || count>3) throw Error('Invalid seat count');
  const solo=clampWindow(anchor,areas);
  const center=solo.x+solo.width/2;
  const area=areas[pickDisplayIndex({x:center,y:solo.y+solo.height/2},areas)];
  const direction=side ?? (center>area.x+area.width/2?-1:1);
  const step=Math.max(1,Math.min(Math.round(scale*184),Math.floor((area.width-24)/(count+1))));
  const spread=count*step;
  const width=Math.min(area.width,solo.width+spread);
  const soloWidth=width-spread;
  const layout:VisitLayout={direction,step,soloWidth,scale:count?Math.min(scale,step/184):scale};
  const x=Math.round(center-soloWidth/2)-(direction===-1?spread:0);
  const target=clampWindow({...solo,x,width},[area]);
  return {solo,layout,target};
}

export function visitAnchor(panel:Rect,layout:VisitLayout):Rect {
  const x=panel.x+(layout.direction===1?0:panel.width-layout.soloWidth);
  return {...panel,x,width:layout.soloWidth};
}

/**
 * Resolve left/right screen-edge docking across ALL connected displays.
 * - Checks ONLY left and right edges of the active/nearest display (never top or bottom edges).
 * - Keeps the pet BrowserWindow strictly inside that display's workArea so peeking never bleeds onto an adjacent monitor.
 */
export function resolvePetEdgeDock(
  bounds: Rect,
  displays: Rect[],
  options: {
    cursor?: Point;
    cursorOnly?: boolean;
    windowThresholdPx?: number;
    cursorThresholdPx?: number;
    preserveEdge?: PetDockEdge;
  } = {},
): PetDockResult {
  if (!displays.length) throw Error('No display');
  const windowThreshold = options.windowThresholdPx ?? windowSnap;
  const cursorThreshold = options.cursorThresholdPx ?? cursorSnap;

  const anchor = options.cursor ?? { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const displayIndex = pickDisplayIndex(anchor, displays);
  const area = displays[displayIndex]!;
  const clamped = clampWindow(bounds, [area]);

  if (options.preserveEdge === 'left') {
    return { edge: 'left', bounds: { ...clamped, x: area.x }, displayIndex };
  }
  if (options.preserveEdge === 'right') {
    return { edge: 'right', bounds: { ...clamped, x: area.x + area.width - clamped.width }, displayIndex };
  }

  const winDistLeft = options.cursorOnly ? Infinity : clamped.x - area.x;
  const winDistRight = options.cursorOnly ? Infinity : (area.x + area.width) - (clamped.x + clamped.width);

  const cursorInsideX = options.cursor
    ? options.cursor.x >= area.x - 12 && options.cursor.x <= area.x + area.width + 12
    : false;
  const curDistLeft = options.cursor && cursorInsideX ? Math.max(0, options.cursor.x - area.x) : Number.POSITIVE_INFINITY;
  const curDistRight = options.cursor && cursorInsideX ? Math.max(0, (area.x + area.width) - options.cursor.x) : Number.POSITIVE_INFINITY;

  const nearLeft = winDistLeft <= windowThreshold || curDistLeft <= cursorThreshold;
  const nearRight = winDistRight <= windowThreshold || curDistRight <= cursorThreshold;

  let edge: PetDockEdge = null;
  if (nearLeft && nearRight) {
    const leftScore = Math.min(winDistLeft, curDistLeft);
    const rightScore = Math.min(winDistRight, curDistRight);
    edge = leftScore <= rightScore ? 'left' : 'right';
  } else if (nearLeft) {
    edge = 'left';
  } else if (nearRight) {
    edge = 'right';
  }

  if (edge === 'left') {
    return { edge: 'left', bounds: { ...clamped, x: area.x }, displayIndex };
  }
  if (edge === 'right') {
    return { edge: 'right', bounds: { ...clamped, x: area.x + area.width - clamped.width }, displayIndex };
  }
  return { edge: null, bounds: clamped, displayIndex };
}

export function dragPet(start: PetDragOrigin, cursor: Point, displays: Rect[], released = false): PetDockResult {
  const { bounds, edge } = start;
  const y = bounds.y + cursor.y - start.cursor.y;
  if (edge) {
    // The face starts at the window edge but returns to its centre on release.
    // Test the pointer here, since the transparent window can still be flush.
    const inset = edge === 'left' ? start.cursor.x - bounds.x : bounds.x + bounds.width - start.cursor.x;
    const x = cursor.x - bounds.width / 2;
    return resolvePetEdgeDock({ ...bounds, x, y }, displays, {
      cursor, cursorOnly: true, cursorThresholdPx: Math.max(cursorSnap, inset + windowSnap),
    });
  }
  const next = { ...bounds, x: bounds.x + cursor.x - start.cursor.x, y };
  if (released) return resolvePetEdgeDock(next, displays, { cursor });
  return { bounds: clampWindow(next, displays, cursor), edge: null, displayIndex: pickDisplayIndex(cursor, displays) };
}

export function chatBounds(pet: Rect, displays: Rect[]): Rect {
  const right = { x: pet.x + pet.width - 16, y: pet.y + pet.height - 490, width: 390, height: 490 };
  const fitted = clampWindow(right, displays);
  return fitted.x === right.x ? fitted : clampWindow({ ...right, x: pet.x - 390 + 16 }, displays);
}

/** The pet's transparent window is larger than its body. Anchor to the body,
 * keep the input baseline fixed as a reply appears, and stay on its display. */
export function quickBounds(pet: Rect, displays: Rect[], layout: QuickLayout, scale = 1, occupiedSide?:1|-1): Rect {
  const center = { x: pet.x + pet.width / 2, y: pet.y + pet.height / 2 };
  const display = displays[pickDisplayIndex(center, displays)]!;
  if (layout === 'reader') return chatBounds(pet, [display]);
  const width = 284, height = layout === 'line' ? 40 : 116;
  const gap = Math.round(64 * scale) + 10;
  const left = Math.round(center.x) - gap - width;
  const right = Math.round(center.x) + gap;
  if (occupiedSide) {
    const outside=occupiedSide===1?left:right;
    if (outside<display.x || outside+width>display.x+display.width) {
      // The other side is occupied by a friend. Keep the capsule close
      // to its owner without blocking the visitor's face or ring.
      const above=pet.y+pet.height-52-Math.round(156*scale)-height;
      const y=above>=display.y?above:pet.y+pet.height+4;
      return clampWindow({x:Math.round(center.x)-width/2,y,width,height},[display]);
    }
  }
  const x = occupiedSide ? (occupiedSide===1?left:right) : right + width <= display.x + display.width ||
    (left < display.x && center.x < display.x + display.width / 2) ? right : left;
  const y = pet.y + pet.height - 21 - Math.round(84 * scale) - height;
  return clampWindow({ x, y, width, height }, [display]);
}
