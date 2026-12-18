# NUQTA Studio Marketplace — Implementation Status

Last updated: 2026-12-16

## Mission

Continue the existing modular Studio Marketplace implementation without replacing the local-first architecture.

## Recovered implementation

- Declarative studio package and catalog schema.
- Local studio installation storage plus IndexedDB mirror and backup integration.
- Marketplace and personal Studio Builder UI.
- Safe block runtime for tasks, habits, expenses, goals, and local notes.
- Cloudflare Worker and R2-oriented publishing flow.
- Package SHA-256 validation and same-origin package download enforcement.
- Update discovery and note-preserving updates.

## Completed in this continuation

- Added package runtime and minimum NUQTA compatibility metadata.
- Added semver compatibility checks before installation.
- Added catalog caching for previously loaded remote catalogs.
- Added cached/offline catalog state to the marketplace UI.
- Added package and catalog validation tests.
- Published compatibility metadata in the four curated package manifests.
- Preserved existing uncommitted work and did not reset or relocate it.

## Studio Extension Foundation — Phase 1

- Added `src/lib/studioRegistry.ts` with a separate contribution contract and deterministic registry.
- Registered the built-in Quran, Reading, Workout, Drawing, and Walking studio metadata without changing their routes, renderers, or data.
- Native renderer identities are restricted to the NUQTA-owned `NATIVE_RENDERER_ALLOWLIST`; Marketplace packages remain schema-v1 declarative JSON and cannot name renderers.
- The registry accepts current package definitions and separate enablement state, validates compatibility, dependencies, duplicate IDs, and built-in collisions, and does not receive installation notes or other user data.
- No existing Marketplace package schema, installation persistence, data model, uninstall behavior, navigation, Sidebar, Cloudflare configuration, or deployed artifact was changed.
- At the end of Phase 1, the registry was not yet wired into navigation and renderer resolution; Phase 2 below records that integration.

## Native Studio Host & Dynamic Navigation — Phase 2

- The application registry is derived from validated persisted installations. It excludes removed, disabled, incompatible, invalid, and built-in-ID-colliding packages; notes and other personal content are never passed to the registry.
- The five built-in contributions resolve through the NUQTA-owned renderer map to the existing Quran, Reading, Workout, Drawing, and Walking React views. No downloaded package can supply executable code or a renderer key.
- Built-in studio routes remain unchanged. Installed declarative packages use `#/studio/<stable-id>`, are added to the existing Habit Studios Sidebar group from contribution metadata, and render through the same safe block runtime used by Settings.
- Settings refreshes the registry after successful install, update, enable/disable, and removal writes. Storage events refresh other open tabs. Invalid and uninstalled studio routes are corrected without a new history entry.
- The registry starts with built-in studios only. Startup awaits IndexedDB mirror recovery, initializes the NUQTA store, refreshes Marketplace contributions from recovered installation records, and only then starts navigation synchronization. Studio-route validation also waits for this readiness boundary, so an installed deep link cannot be rejected against an incomplete registry. Unmounting before recovery completes prevents navigation listeners from being registered.
- `StudioInstallation` accepts optional `installed` and `enabled` flags; absent flags preserve the old behavior (installed and enabled). Removal marks an installation inactive instead of deleting its package and notes. This backward-compatible addition is required because the existing format stores private notes inside the installation record; it avoids losing notes without migrating data or changing the package schema. A later reinstall of the same ID can reuse those notes.
- This was the Phase 2 removal behavior at the time. The package/user-data separation below supersedes it: package records are now removed independently while notes remain in their separate local store.
- Package updates retain notes even if a newer package no longer declares the corresponding note block. Such notes remain local and become visible again if a later package version restores that block.
- No Quran, Workout, Reading, Drawing, Walking, Courses, or other personal data structures were changed. No Cloudflare Worker, R2 bucket, publishing configuration, or deployment was changed.

Phase 2 validation passed:

- `npm run test -- tests/studioRegistry.test.ts tests/studioMarketplace.test.ts tests/navigation.test.ts tests/studioIntegration.test.tsx tests/sidebarTree.test.tsx` — 54 tests passed across 5 files.
- `npm run lint` — TypeScript check passed.
- `npm run build` — production build passed.
- `node scripts/check-invariants.mjs` — all 29 invariants passed.

The build still reports existing Vite `__dirname` compatibility, large-chunk, and React compiler-directive warnings. They did not fail the build and are outside this phase.

## Startup Recovery & Registry Race Remediation — 2026-12-16

- Cold startup now awaits mirror recovery and `initializeStore()`, refreshes the registry from recovered installation records, then starts navigation synchronization and its listeners.
- The dynamic studio-route guard waits for the same readiness boundary. Valid installed deep links survive recovery; unavailable or uninstalled routes still replace to the home route.
- Regression tests exercise actual IndexedDB recovery from an initially absent Local Storage installation key, a direct `#/studio/rituals` launch, safe rejection of an uninstalled route, a native `#/quran` deep link, and unmounting while recovery is pending.
- The removal confirmation remains explicit. At this remediation checkpoint removal was still a soft-uninstall; the package/user-data separation below supersedes that behavior.

Remediation validation:

- `npm run test -- --run tests/studioIntegration.test.tsx` — 10/10 passed.
- `npm run test` — 1506 passed across 100 files; 5 existing failures across 4 files: two dashboard quick-capture assertions, one dialog call-site assertion, one profile-settings assertion, and one backup-version assertion. These are unrelated to Studio startup and were also recorded in prior full validation.
- `npm run lint` — passed.
- `npm run build` — passed, with the existing Vite, chunk-size, and React compiler-directive warnings noted above.
- `node scripts/check-invariants.mjs` — passed, 29 rules.
- `git diff --check` — passed.

## Remaining Studio Extension Limitations

- Marketplace packages remain declarative schema-v1 blocks. They cannot introduce new React components; studios requiring new interactions must be implemented and allowlisted in NUQTA.
- Removal deletes the local package installation record, while notes remain in a separate local user-data record. This is not a secure-erasure guarantee; browser storage deletion does not promise physical erasure.
- No additional studio migrations or Phase 3 work have started.

## Package/User-Data Separation and Native Drawing Manifest

- Package installation metadata is stored separately from studio notes (`nuqta_studio_installs_v1` and `nuqta_studio_user_data_v1`). Legacy embedded notes and soft-uninstalled records are migrated without changing studio-specific tasks, goals, projects, artwork, or progress.
- Backups now carry package installations and studio user data separately (backup version 6); IndexedDB version 8 adds the user-data mirror while preserving existing installation records.
- `studio-marketplace/packages/drawing-1.0.0.json` is a data-only manifest for the existing bundled Drawing renderer. The shared schema and Worker source only permit the reviewed `drawing` → `drawing-view` identity; the package cannot supply React code.
- The Drawing project-session prefill uses the existing Drawing data model. No Quran, Workout, Reading, Drawing, Walking, or Courses data structures were changed.
- Focused migration, backup, IndexedDB-upgrade, registry, Worker-policy, Marketplace, and application integration tests passed. The package itself has not been published, and Drawing-specific remote install/update/offline behavior has not been verified.
- The existing live marketplace Worker was not redeployed in this continuation. A live GET of its catalog returned four entries: `creative-projects@1.0.0`, `language-lab@1.0.0`, `money-studio@1.0.0`, and `rituals@1.0.1`; Drawing is not yet listed.
- The local shell has no `STUDIO_MARKETPLACE_PUBLISH_TOKEN` configured. The remote secret was not read, changed, or exposed, and no direct R2 write was used as a workaround. Publishing and the Worker update remain blocked until the authorized publisher flow can be run with its credential.

## Latest Local Verification

- Focused Sidebar, integration, and navigation tests: 25 passed across 3 files.
- Focused Worker, data-boundary, IndexedDB, Marketplace, and registry tests: 24 passed across 5 files.
- `npm run test -- --maxWorkers=2` — 1516 passed and 6 failed across 106 files. The failures are outside the Marketplace change: two quick-capture selectors, three dialog/reflection call-site assertions or timeouts, and one stale temporary-dashboard heading assertion. The changed Studio integration, Sidebar, and Marketplace tests passed in this run.
- Live catalog retrieval succeeded with four entries as listed above. No Drawing package download or installation was claimed.
- `npm run lint` — passed; `npm run build` — passed with the existing Vite compatibility, chunk-size, and React directive warnings; `node scripts/check-invariants.mjs` — passed all 29 rules; `git diff --check` — passed.
- Remote Drawing lifecycle and offline verification remain outstanding.

## Cloudflare status

- Wrangler 4.173.1 is installed.
- Authentication is available for `a00.husseini@gmail.com`.
- Account ID: `7dc7bae808de48b61adb9959454b77e6`.
- R2 bucket `nuqta-studio-packages` exists and was created at `2026-12-16T00:50:12.394Z`.
- The existing app Worker is `nuqta`, deployed as static NUQTA assets through `wrangler.jsonc`.
- The app is live at `https://nuqta.a00-husseini.workers.dev`.
- The existing app Worker is not the Studio Marketplace API.
- A separate Studio Marketplace Worker is deployed:
  - Name: `nuqta-studio-marketplace`
  - URL: `https://nuqta-studio-marketplace.a00-husseini.workers.dev`
  - Entry: `studio-marketplace/src/worker.ts`
  - Account: `7dc7bae808de48b61adb9959454b77e6`
  - R2 binding: `STUDIO_PACKAGES`
  - R2 bucket: `nuqta-studio-packages`
- The publisher secret is configured for the marketplace Worker.
- The root static app has been rebuilt and redeployed with `VITE_STUDIO_MARKETPLACE_URL` set to the marketplace Worker.

The live app `/v1/catalog` path is not handled by the app Worker. Catalog and package routes are handled only by the separate marketplace Worker.

## Remote package state

Published latest catalog entries:

- `creative-projects@1.0.0`
- `language-lab@1.0.0`
- `money-studio@1.0.0`
- `rituals@1.0.1`

The Rituals Studio 1.0.1 package remains immutable in R2 and replaces 1.0.0 as the catalog's latest entry.

Remote verification:

- The catalog endpoint returned HTTP JSON with four valid latest entries.
- All four package URLs were downloaded.
- All package identities matched their catalog entries.
- All package SHA-256 values matched the catalog checksums.
- Catalog and package routes return CORS headers.
- The live NUQTA app renders all four remote catalog cards.
- A Rituals Studio package was installed successfully in a real browser.
- The installed package remained after reload and appeared in `My studios`.
- The app and installed studio opened while the browser was offline.
- Rituals Studio 1.0.1 was discovered as an update.
- The 1.0.1 update installed successfully.
- A local intention note was preserved across the update.

## Local validation

Passed:

- `npm run test -- tests/studioMarketplace.test.ts` — 4/4 tests passed.
- `npm run lint` — passed.
- `npm run build` — passed.
- `node scripts/check-invariants.mjs` — passed, 29 rules.

The full `npm run verify` reached 98 passing test files and 1486 passing tests, with 5 unrelated existing failures in:

- `tests/dashboardTodoCapture.test.tsx`
- `tests/dialogCallSites.test.tsx`
- `tests/profileSettings.test.tsx`
- `tests/storage.test.ts`

## Remaining limitations

- NUQTA sync to the separate Tailscale endpoint is not available from the Cloudflare app origin and is unrelated to Studio Marketplace connectivity.
- Publishing requires an externally managed `PUBLISH_TOKEN`; it is stored only as a Cloudflare Worker secret.
- The update test used the published 1.0.1 Rituals package; uninstall behavior was not exercised in this browser pass.
