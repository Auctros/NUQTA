# Journal & Writing — open-source review and build-vs-borrow decision

Date: 2026-12-29

## Scope

This note records how the NUQTA **Journal & Writing** workspace (Markdown editor,
file explorer, wiki-links, attachments, local-folder linking) was researched and
what was reused. The acceptance target is an offline-first, local-only Markdown
workspace: a file dropped from Windows Explorer becomes a note stored on the
device, remains editable/organisable/searchable after the original file is gone,
and never requires a server or account.

## Projects reviewed

| Project | Stack / licence (as reviewed) | Strengths | Why it was not embedded |
| --- | --- | --- | --- |
| **Moji** | React-based note app; open source | Clean Markdown editing, wiki-link feel, compact UI | Application-shaped rather than a library; pulling it in would import its storage/router/state assumptions and a large dependency tree into an offline PWA with its own store and backups. |
| **Noteriv** | Desktop note app; open source | Folder/vault model, linked notes, Markdown-first | Desktop/Electron orientation; its editor and file-system layer do not map onto a browser PWA with IndexedDB + File System Access fallbacks. |
| **MarkSpace** | Markdown notes app; open source | Explorer + editor + preview composition | Same integration cost as the above; no isolated headless modules that fit the existing React 19 / Zustand setup. |
| **Milkdown** | ProseMirror-based Markdown editor (MIT) | WYSIWYG Markdown, plugin ecosystem | Heaviest option: ProseMirror + Milkdown necessarily push a rich-text document model where Markdown text is no longer the stored source of truth. Reconciling that with import/export, wiki-link rewriting, recovery drafts and safe rendering would add a large surface for drift. Rejected for this pass. |
| **Joplin** | Electron + mobile app; AGPL-3.0 | Mature data model, Markdown rendering, sync, plugins | AGPL is incompatible with the project's licence posture, and the codebase is an application, not a reusable editor component. Concepts (folders, tags, external editing) were used as design references only. |

No source code was copied from any of these projects. All journal logic in
`src/lib/journal/`, the store actions and the UI components were written for
NUQTA. The review informed interaction patterns (explorer + tabs + preview,
property editing, wiki-link resolution) and the explicit decision to keep
**Markdown source as the canonical stored format** instead of adopting a
rich-text document tree.

## Dependencies added

Four focused, permissively licensed runtime dependencies were added; no UI kit,
editor framework or animation library was introduced.

| Package | Version | Licence | Role |
| --- | --- | --- | --- |
| `marked` | 18.4.5 | MIT | Markdown → HTML (GFM tables/task lists). Output is never trusted directly. |
| `dompurify` | 3.5.2 | MPL-2.0 OR Apache-2.0 | Strict allow-list sanitisation after `marked`; custom URI schemes and tags are explicitly allowed, everything else stripped. |
| `yaml` | 2.9.1 | ISC | Frontmatter parse/serialise with unknown-field preservation and safe error reporting. |
| `highlight.js` | 11.13.0 | BSD-3-Clause | Syntax highlighting for code fences and the source overlay, run only on sanitised/escaped text. |

`highlight.js` is imported from its core plus selected language modules to avoid
shipping every grammar.

## Deliberate engineering decisions from the review

- **Source of truth is Markdown text.** Modes (Live / Source / Reading) are
  views over the same string; the editor never mutates stored Markdown into a
  rich-text model. This keeps import/export lossless and backups simple.
- **Sanitise, then enhance.** `marked` output passes a strict DOMPurify
  allow-list, then a DOM post-pass adds heading ids/outline, highlights code,
  classifies wiki-links/attachments and replaces remote images with explicit
  click-to-load placeholders. Raw HTML from imported files is displayed as
  escaped text or stripped, never executed.
- **Wiki-links are a deterministic resolver**, not a database join: unique
  title → unique alias → ambiguous/missing. Links are encoded as
  `nuqta-wikilink:<hex>` in Markdown and rewritten when a target is renamed.
- **Attachments live in IndexedDB** (`journal_assets`), referenced from Markdown
  as `nuqta-asset://<id>`; files are never inlined as base64 inside note text.
  Orphan detection only reports/removes assets not referenced by any live note.
- **External folders are a session capability, not a synced permission.** File
  System Access handles are kept in memory for the session and only metadata
  (path, last-synced hash, last-known modified time) is persisted. Save-back to
  disk is always explicit and checks permission and content conflicts first.
- **No dependency was added for state, animation, drag-and-drop or search.**
  Existing Zustand store, CSS transitions, pointer/HTML5 drag events and the
  local search index cover those needs.
- **BlockNote XL was not installed or evaluated for reuse** (commercial licence
  for the XL packages; the community editor also uses a block-document model
  that conflicts with the Markdown-canonical requirement).

## Licence compliance

`THIRD_PARTY_NOTICES.md` at the repository root lists the direct dependencies
and the existing vendored exercise illustrations with their licences and
attribution requirements. `dompurify` is used under its Apache-2.0 option (the
package's `MPL-2.0 OR Apache-2.0` dual licence). No GPL/AGPL code is included.
