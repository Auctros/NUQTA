# Third-party notices

NUQTA is an offline-first application whose user data lives on the device. This
file lists third-party code and assets distributed with it, with their licences
and attribution. Full licence texts are available in each package's directory
under `node_modules/` and from the upstream repositories listed below.

## Runtime dependencies

### marked 18.4.5 — MIT

- Copyright: Christopher Jeffrey and marked contributors
- Licence: MIT (https://github.com/markedjs/marked/blob/master/LICENSE.md)
- Use: Markdown to HTML parsing for the Journal preview and import pipeline.
  Output is sanitised with DOMPurify before rendering.

### DOMPurify 3.5.2 — MPL-2.0 OR Apache-2.0

- Copyright: Dr.-Ing. Mario Heiderich, Cure53 and DOMPurify contributors
- Licence: dual-licensed under Mozilla Public License 2.0 or Apache License 2.0
  (https://github.com/cure53/DOMPurify/blob/main/LICENSE)
- Use: strict HTML/SVG allow-list sanitisation of rendered Markdown. NUQTA uses
  it under the Apache-2.0 option. No files of DOMPurify were modified.

### yaml 2.9.1 — ISC

- Copyright: Eemeli Aro
- Licence: ISC (https://github.com/eemeli/yaml/blob/main/LICENSE)
- Use: parsing and serialising Markdown frontmatter while preserving unknown
  fields.

### highlight.js 11.13.0 — BSD-3-Clause

- Copyright: Josh Goebel, Ivan Sagalaev and highlight.js contributors
- Licence: BSD-3-Clause (https://github.com/highlightjs/highlight.js/blob/main/LICENSE)
- Use: syntax highlighting of fenced code blocks in rendered notes and the
  Markdown source overlay.

## Vendored assets

### Open Exercise Art — CC BY-SA 4.0

- Author: Alex Mollard
- Licence: Creative Commons Attribution-ShareAlike 4.0 International
  (https://creativecommons.org/licenses/by-sa/4.0/)
- Location: `public/exercise-art/` (SVG exercise illustrations and manifest)
- Attribution is shown in the Workout Studio exercise library (`ART_SOURCE` in
  `src/components/workout/illustration/exerciseArt.ts`). The illustrations are
  vendored unmodified in geometry and tinted at runtime through CSS masking.
  Share-alike applies to the illustrations and any modifications to them.

## Out of scope

Development dependencies (Vite, TypeScript, Vitest, React, Tailwind, etc.) are
distributed only in the build toolchain and are not part of this notice.

## Reference-only projects

The Journal workspace was designed after reviewing Moji, Noteriv, MarkSpace,
Milkdown and Joplin. No code from those projects was copied or vendored. See
`docs/engineering/journal-open-source-review.md`.
