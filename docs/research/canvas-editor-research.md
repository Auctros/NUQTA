# Canvas editor — independent architecture study

Status: implemented foundation for the NUQTA Canvas workspace (schema v2).

This note records what was learned from studying two independent open whiteboards,
[tldraw](https://github.com/tldraw/tldraw) and [Excalidraw](https://github.com/excalidraw/excalidraw),
and how NUQTA's Canvas was designed from those ideas without embedding, copying or
adapting either project's code, assets or UI. It is an internal engineering note, not a
product claim of compatibility.

## 1. What was studied

### tldraw (study only — proprietary licence)

- **Editor + reactive store.** One `Editor` instance fronts a reactive record store.
  Records are normalized (`TLShape`, `TLPage`, `TLBinding`, `TLAsset`, …) and edited
  through transactions with explicit side effects (`registerAfterChangeHandler`,
  `history.ignore`/`mergeRemoteChanges`-style markers), so derived state (bindings,
  groups, arrow endpoints) is recomputed centrally rather than by each component.
- **ShapeUtil abstraction.** Each shape kind is a plugin object owning geometry,
  hit-testing, rendering, indicator/overlay previews, handle dragging, resize/rotate
  behaviour and its own JSON schema. Tools are a separate state machine which delegates
  drag work to the active shape util.
- **Bindings are first-class records.** An arrow stores two binding records pointing at
  shapes with local normalized anchors; when the bound shape moves or rotates, the
  arrow re-computes its terminals. Bindings are validated and cleaned up on delete.
- **History is snapshot/transaction based.** Marking a start/stop transaction commits one
  undo entry for the whole gesture, not one per pointer move.
- **Camera is pure view state.** Page coordinates are world coordinates; the camera
  (`x, y, z`) converts between world and screen. Screen-space handles/overlays are kept
  out of shape geometry.
- **Persistence** is record-store diffing to IndexedDB, with asset blobs stored apart
  from shape records (`assetId` only).
- **Licence:** tldraw's SDK is under its own proprietary licence; using it or deriving
  code from it would bring licence obligations that conflict with NUQTA's local-first,
  dependency-light policy. Only public documentation and high-level structure were
  read; no code, assets, strings or styling were copied.

### Excalidraw (MIT — reference only, not vendored)

- **Flat scene model.** A scene is an array of `ExcalidrawElement`s (rect, ellipse,
  diamond, line, arrow, text, freedraw, image, frame) with `x, y, width, height, angle,
  strokeColor, backgroundColor, fillStyle, strokeWidth, roughness, opacity, seed,
  version, groupIds`. Elements store local points relative to their own box.
- **Arrow binding is embedded on the element.** `startBinding`/`endBinding` hold the
  target element id plus a focus/gap value; bound endpoints are resolved against the
  target's geometry when rendering or moving, and cleared when targets disappear.
- **Mutable history snapshots.** The action manager captures immutable element snapshots
  before an action; drag/resize gestures are a single action; undo/redo swaps whole
  element arrays. Local storage persists element arrays; binary files live in
  IndexedDB (`files` with `dataURL`).
- **Two render layers.** A static scene is rasterised/cached (offscreen canvas for
  pan/zoom of unchanged content) while interactive elements and overlays render live;
  exports re-run the renderer into a canvas or SVG string.
- **Camera and RTL don't mix.** World coordinates are always physical left/top; labels
  and text inputs carry their own `direction`/`textAlign`. UI chrome mirrors in RTL,
  geometry never does.
- **Data formats.** Excalidraw owns its own `.excalidraw` JSON with a `type`, `version`,
  `source`, `elements`, `appState`, `files` envelope and validates migrations by schema
  version.
- **Licence:** Excalidraw is MIT. Ideas (not code) were used; if any code were ever
  adapted, the MIT notice would have to be carried. None was.

## 2. Comparison and what NUQTA adopts

| Concern | tldraw idea | Excalidraw idea | NUQTA Canvas decision |
| --- | --- | --- | --- |
| Scene | normalized store of records | flat element array | **flat `CanvasElement[]` per document**, normalized by element `id`; simpler to snapshot and export |
| Shapes | `ShapeUtil` plugins | element-type switches | one discriminated union + pure modules (`model`, `geometry`, `connectors`, `operations`); React views render from it |
| Connectors | first-class binding records | embedded `startBinding`/`endBinding` | embedded `startBinding`/`endBinding` on arrows; terminals are **re-derived** from current target geometry (`connectors.ts`) and frozen on delete |
| History | transaction markers | action snapshots | per-document immutable snapshot stack (`history.ts`), one entry per gesture, capped at 100 |
| Camera | pure view state | pure view state | `{x, y, zoom}` where `(x,y)` is world top-left; pure `camera.ts` (zoom at pointer, fit, zoom to selection) |
| Assets | blobs separate from records | `files` store keyed by id | `image.assetId` only in scene; data URLs in IndexedDB `canvas_assets` (DB v10) and in-memory cache |
| Persistence | store diffing | element arrays | existing `localStorage` source of truth under `nuqta_canvas_v1`; IndexedDB mirror row; legacy single-board migrated on read |
| Export | own format | own JSON + PNG/SVG | own versioned `nuqta-canvas` file format + PNG + SVG; **no claim** of reading `.tldr`/`.excalidraw` |
| UI | editor chrome | toolbar + panel | original NUQTA kit chrome: compact top bar, rail, contextual panel, minimap, token-only styling |

### Explicitly *not* done

- No `tldraw`, `@tldraw/*`, `@excalidraw/excalidraw` dependency. `@xyflow/react`, the old
  Canvas dependency, is removed because the workspace no longer uses it.
- No file-format compatibility layer for tldraw or Excalidraw. Only NUQTA's own
  `nuqta-canvas` v1 and the legacy `nuqta_canvas_v1` board are read.
- No real-time collaboration, cloud sync, telemetry or server calls; the editor is
  local-first like the rest of NUQTA and does not use any network primitive.
- Hand-drawn "roughness" is kept as a validated style field for forward compatibility
  but is intentionally not exposed in the UI; default is `0` (clean, calm lines).

## 3. NUQTA model

```
CanvasState            { schemaVersion: 2, canvases: CanvasDocument[], activeCanvasId, updatedAt }
CanvasDocument         { id, title, createdAt, updatedAt, elements[], viewport, settings }
CanvasViewport         { x, y, zoom }                       (zoom 0.05 … 20, camera clamps 0.05 … 8)
CanvasSettings         { grid: none|dots|lines, snapToGrid, gridSize 8…96 }
CanvasElement          rect | ellipse | diamond | text | sticky | image | freedraw | line | arrow
CanvasStyle            palette NAME (ink, muted, accent, blue, violet, amber, rose, green),
                       fill name or 'none', strokeWidth, strokeStyle, fontFamily, fontSize,
                       textAlign, roughness
```

- Elements are positioned by a world-space box `{x, y, width, height}` and a `rotation`
  in degrees around the box centre. Freedraw and linear elements store `points` local to
  the box top-left. Rotated hit-testing un-rotates the pointer first.
- Links and sticky colours are **palette names**, resolved to theme values by `palette.ts`.
  Scene records contain no hard-coded colours.
- Image elements carry `assetId` only. Asset records (`id, name, mime, size, width,
  height, dataUrl, createdAt`) are validated, size-capped (8 MB) and stored in IndexedDB
  `canvas_assets`; they are included in NUQTA backups and `nuqta-canvas` exports.
- Arrow bindings refer to bindable target elements in the same document. The schema
  rejects dangling bindings; runtime deletes freeze an attached end at its last resolved
  position before removing the target.

## 4. Module map

| Module | Responsibility |
| --- | --- |
| `src/lib/canvas/model.ts` | schema, validation, legacy migration, element factories, immutable doc helpers |
| `src/lib/canvas/camera.ts` | screen↔world transforms, zoom-at-point, fit, bounds helpers |
| `src/lib/canvas/geometry.ts` | rotated corners/bounds, hit-testing, marquee, handles, resize/rotate math |
| `src/lib/canvas/connectors.ts` | anchor projection onto rect/ellipse/diamond outlines, resolve/recompute arrows, binding lookup |
| `src/lib/canvas/operations.ts` | document-level edit ops combining model + connector healing (translate, resize, rotate, delete, duplicate, paste, align, distribute, style, reorder) |
| `src/lib/canvas/history.ts` | per-document snapshot undo/redo |
| `src/lib/canvas/palette.ts` | theme palette + tint derivation for render/export |
| `src/lib/canvas/assets.ts` | image decode/measure, asset cache, IndexedDB persistence, hydration |
| `src/lib/canvas/export.ts` | SVG serializer and canvas-2D rasterizer for PNG; one drawing model for both |
| `src/lib/canvas/io.ts` | versioned `nuqta-canvas` file format, clipboard payload, validation, download helpers |
| `src/components/canvas/*` | React editor: state hook, surface, rail, toolbar, panel, minimap, library |
| `src/components/CanvasView.tsx` | thin mount point for the Canvas tab |

Persistence integration touches only existing seams: `storage.ts` (`getCanvasState` /
`saveCanvasState`, legacy `getCanvasBoard` / `saveCanvasBoard` retained, backup/restore/
mirror recovery), `backupSchema.ts` (backup v8 adds optional `canvas` and `canvasAssets`,
still accepting legacy `canvasBoard`), `indexedDB.ts` (DB v10 adds `canvas_assets`), and
store boot (`hydrateCanvasAssets`).

## 5. RTL / Arabic

- World coordinates are physical left/top, `clientX`-based and independent of writing
  direction. Only UI chrome (`inset-inline`, flex order in an RTL shell) mirrors.
- Every label, tooltip, dialog and toast is localized; Arabic strings live in
  `src/components/canvas/strings.ts`.
- Text content uses `dir="auto"` with `unicode-bidi: plaintext` in DOM, and a
  first-strong-character heuristic for SVG/PNG export, so Arabic text inside objects stays
  right-to-left and embedded Latin remains left-to-right.
- Keyboard shortcuts are physical (Arrow keys nudge world x/y), not mirrored.

## 6. Minimap decision

Implemented. At this scale an SVG minimap is cheap: simplified rectangles/paths from the
same cached element bounds (capped at a few hundred shapes, with a bounds fallback), a
viewport rectangle derived from `visibleWorldBounds`, click-to-center and drag-to-pan.
It is memoized per element array and only the viewport rectangle re-renders on pan. It can
be toggled off from the View popover. Canvas 2D was rejected for the minimap because SVG
gives crisp theme-aware strokes, RTL-independent coordinates and trivial event handling
at this element count.

## 7. Known limits (deliberate)

- Freehand is a polyline with pointer sampling, not pressure-sensitive brush strokes.
- Roughness field is not rendered; there is no sketchy style UI.
- No PDF export; PNG is capped at 8192 px per side.
- Undo history is in memory per session; reload clears the stack (the scene itself is
  always persisted). This matches the "never restore transient editing state" rule.
- Imported `.nuqta-canvas.json` files are validated strictly and opened as a new canvas;
  invalid files are rejected with a localized message, never merged partially.
