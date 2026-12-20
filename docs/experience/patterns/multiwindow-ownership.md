# Multiwindow ownership and appearance admission

Signals: a new transparent window becomes the first automation target; opening quick chat rejects an existing approval; a re-created pet loses scale despite unchanged preferences.

Mechanism: renderer creation order is not readiness order. Reload policy copied onto initial navigation turns an observation surface into a cancellation trigger. Cached appearance is only valid for the window instance to which it was applied.

Handling: `desktop/electron/windows.ts` creates the pet after management navigation completes, authenticates each main frame against its exact surface URL, broadcasts one service's events, and only denies approvals on subsequent loads/close/crash. Clear applied preferences when replacing a pet window. Tests locate native windows by exact URL, never by `getAllWindows()[0]`.

Related asset boundary: validate animated images completely, then persist the same byte buffer (`ImageStore.import_bytes`); a second path read would create a validation/use race. Keep original animation bytes, bound total decoded pixels, and serve only the selected hash through a private image protocol. New image palette extraction must not call legacy `ThemeGenerator.extract_palette`, which globally enables truncated-image decoding.

Supporting checks: `desktop/tests/desktop-smoke.cjs` opens a second surface during live approval, rejects there, permits another real write, and rejects reloads; `desktop/tests/companion-smoke.cjs` exercises real model, focus, custom image, theme and restart; `tests/test_companion_service.py` checks GIF bytes, theme IDs and unchanged Pillow flags.

Validation: verified once on macOS arm64, 2026-10-16. Negative-coordinate/removal geometry is unit-tested in DIP; simultaneous physical monitors are not evidence supplied by this test. This does not qualify future microphone permissions or audio-window ownership.

## Native tests must isolate the Electron profile too

E0 learning smoke exited with code 0 before a window appeared while the manual preview was running. Separate LOBUDDY_DATA_DIR/LOBUDDY_WORKSPACE did not separate Electron's single-instance lock. Set a temporary `app.setPath('userData', ...)` before requiring main, and retain the actual app path via `app.setAppPath(...)`; isolate both service data and Chromium profile. Do not close the user's app to make tests pass. Verified once by `desktop/tests/learning-smoke.cjs` (settings, maintenance and restart) on 2026-10-16.

T9 reused this isolation in `desktop/tests/isolated-desktop.cjs`. The migrated image test first observed a detached composer and then a disabled send button; it had reused the default Chromium profile despite isolated business data. The same native image/model/settings assertions passed with a private profile; pet/focus/theme/restart and proactive companionship checks also passed. Profile interference is a supported hypothesis for that initial timeout, not proven as its sole cause. Keep synthetic tests out of the user's profile regardless; do not bypass the production permission or hide handlers.

## An open observation panel still needs reconciliation

N4's dialogue panel originally fetched only when session identity changed. A quick-chat utterance could update that same session while management continued showing the old intent/boundaries. Reconcile while mounted with at most one request in flight, clear stale session state on a switch, and ignore responses after unmount. The native `desktop/tests/dialogue-smoke.cjs` now leaves the panel open, changes intent and removes a boundary through the shared service, and verifies the displayed state follows. The pre-fix listening assertion timed out at seven seconds; post-fix passed on 2026-10-19. This verifies synchronization, not subjective conversational naturalness.


### Long-running voice tests and native hide events

On 2026-10-19 the voice soak observed off with no error even though `document.visibilityState` still said visible. Native event recording then showed quick-window hide followed by the main-process voice-stop event; the user confirmed manually hiding the windows. This was the intended privacy lifecycle, not a second capture-overload fault. The earlier uninstrumented 24-minute stop cannot independently be classified from its report.

Record native hide/show/close and power events alongside renderer control/storage events before diagnosing an unexplained stop. Resource tests may use transparent noninteractive windows, a hidden Dock entry and muted synthetic output to avoid interfering with desktop work; keep real hide/close handlers intact and report the test configuration. This does not validate physical microphone permissions, echo or audible playback. Evidence: `reports/2026-10-19_n6_voice_lifecycle_short_v2.json` and `reports/2026-10-19_n6_voice_isolated_short.json`; verified once with native events and direct user feedback.

## Clipboard drafts crossing Electron windows

An unopened quick-chat renderer can miss an event, and a mounted composer can share an origin with the management window. Chromium localStorage survives window closure. The existing image import handler also writes a temporary PNG and imports the attachment into storage. Removing a draft key after reading cannot make either path memory-only.

For presence offers, the pet authorizes the handoff before quick chat takes foreground ownership. Store only the expiring opaque token in the shared draft key. The quick-chat composer consumes it on mount or storage notification, previews the payload in memory, and invokes image import only after explicit submission. The management composer must never compete for the token.

Verified once with synthetic cold-start text and mounted briefing-tab image handoffs in the built Chromium UI. The macOS Electron metadata probe separately returned a pasteboard revision and foreground identity without reading clipboard contents. See `desktop/src/components/Composer.tsx`, `desktop/electron/companion-presence.ts` and `desktop/tests/companion-presence.test.cjs`. These checks cover the preview path up to explicit submission. They do not qualify the privacy of other paste handlers or OS swap.

A screenshot tool can briefly become frontmost in the same sampling interval in which the pasteboard revision changes. Treating the foreground bundle as part of the copied item's identity discarded the new screenshot and also rejected clicks after switching to another editor. Use the revision for item identity and evaluate privacy against the current context before reading, after asynchronous reads, and at acceptance. Baseline the initial revision without materializing existing content. Seven added regression tests in `desktop/tests/companion-presence.test.cjs` cover this review, including public-page admission and headline fallback. The foreground-switch tests use synthetic observations; the separate macOS probe verified the native web-handler metadata path.

## Read-only guide ownership (2026-12-20)

A guide resolves one to three named controls locally. The existing approval authorizes only the named route. A guide job opens no model session, has no tool executor, and its private port carries no action coordinates. The native owner reads controls and draws a click-through marker. It re-reads the focused window after preparing the marker and checks the PID, window title, URL, role, normalized name and logical rectangle before display. This builds on the [Freefall guide restriction](https://github.com/walidboulanouar/freefall/blob/v0.3.0/app/Sources/FreefallClient/Executor.swift#L870-L889).

The final marker can outlive a settled chat job. Retire it by the owning turn ID on interruption. A stale cancel must leave a newer marker intact. In tests identify the marker by its exact title and the app surfaces by their exact URLs. The geometry is measured in macOS logical points even when a screenshot has twice the pixels.

| ID / priority | Problem and evidence | Before | Handling | Expected after | Risks | Status |
| --- | --- | --- | --- | --- | --- | --- |
| G1 / high | The desktop action tool can post keyboard or mouse input. | No dedicated path for a guide request, by inspection. | Route an explicit guide before the engine. Reject invalid targets locally. | Approval never grants control or model access. | A prompt-only restriction would still expose tools. Local matching can miss unlabeled controls. | Verified with an instrumented driver. |
| G2 / high | Window loading is async. A previously valid target may move. | Predicted stale ring or a false next step if matching only an element ID. | Re-resolve before showing, observe changes and abort on ambiguity or displacement. | A second already visible button requires a real transition. | An incorrect marker can mislead. Strict checks can also dismiss a moving target. | Verified with synthetic changes. |
| G3 / medium | A guide turn can finish before the user speaks again. | Code inspection showed cancellation of a finished task would have no pending job to stop. | Keep the last guide owner separately and abort only its ID. | An interruption dismisses the previous guide without affecting the next one. | A pointer could linger. Over-broad cancellation could hide a new one. | Verified using simulated voice input. |
| G4 / medium | Two consecutive journal changes reused one “已保存” notice in `DailyReportPanel`. | Observed a premature assertion after the guide and session-capacity scenario. | Clear the notice at request start and check both service state and rendered control. | A successful prior save cannot stand in for a pending save. | Misleading success otherwise. Clearing briefly hides old feedback. | Verified in a repeat of the same scenario. |

| ID | Test and steps | Expected before | Expected after | Observed | Status |
| --- | --- | --- | --- | --- | --- |
| G1 | Service test “a guide stays local” and `node desktop/tests/journal-smoke.cjs --guide`. Toggle, decline, approve, switch and dismiss. | Predicted regular agent route. | No tool, extra completion request, key posting or focus grab. | Zero guide requests to the loopback model. The real marker ignored mouse events and stayed unfocused. | Passed |
| G2 | `node --test desktop/tests/guide.test.cjs` with negative origins, edges, stale loads, ambiguous names and two steps. | Predicted wrongly scaled or displaced markers. | Keep the ring centered and withdraw when stale. | 36 geometry cases and all seven tests passed. | Passed, physical multi-display setup untested. |
| G3 | Service test “a new utterance retires” and the overlapping cancellation test. | Predicted a marker could survive cancellation. | Stop only the finished owner on next speech. | Correct turn ID retired, late cancellation of another ID ignored. | Passed, no microphone or paid TTS involved. |
| G4 | `node desktop/tests/journal-smoke.cjs --guide --capacity` with 35 changes of session evidence. | Observed a checked control after matching a stale success notice. | Wait for the current write, rendered checkbox and next question. | Passed with 43 requests to the local fixture, none for guide. | Passed once. |

## Pet input and reader (2026-12-20)

A single tap used to show and focus the same 390 × 490 window as a full conversation. Keep one quick renderer for microphone ownership, approval and clipboard handoff. The pet may request the input, and only the trusted quick renderer can select a fixed size. The initial event can precede React's subscription, so the preload retains only the opening mode. Keep the composer mounted when switching views to preserve drafts. Explicit handoffs still open the reader.

For hidden native windows a renderer animation frame may never run. A wait on `document.hidden` timed out after Escape during the first isolated run. Poll the actual window's `isVisible()` in the main process. `node desktop/tests/journal-smoke.cjs --pet-desk` then passed one local reply, 284 × 40 inactive open, 116-high preview, 490-high reader, tab switching, hiding, draft recovery, and rejected layout requests. `desktop/tests/geometry.test.cjs` checks simulated display seams and scaling. No physical dual-monitor claim.

## Articulated pet (2026-12-20)

The pet and its settings preview must resolve the same atlas and keyboard. A custom asset must never be replaced with the bundled character. Load the local scene lazily, treat GPU loss as a change back to the original atlas, and release the old context, materials and maps on every switch. See [Three.js resource disposal](https://threejs.org/manual/en/cleanup.html). The scaled preview turned up overlapping bangs, bent elbows and floating badges at key height which weren't obvious at desktop size.

Use `node desktop/tests/journal-smoke.cjs --pet-model` with an optional empty `LOBUDDY_JOURNAL_PREVIEW_DIR` for images. In one isolated before/after observation, grouping fixed pieces within each rigid joint reduced the maximum idle WebGL draws per frame from 136 to 24, with 16 and 15 complete frames in 1150 ms. This is not a power measurement. Five tier previews, two pressed keys, detail access withdrawn, typing switched off, context loss, and custom/2D/3D switching passed on synthetic signals. Physical key collection was disabled. `desktop/tests/pet-keyboard.test.cjs` covers the OS catalogue, including badge-only Escape, both layout paths, simultaneous input and no badge after revocation.

A front view can hide a sloping keyboard and a tipping cup. Keep the cap, travel, hand target, tray and saucer in the same coordinate system. Pitch the complete turntable after the yaw. Check the near corner of the tray and the higher fin at both diagonals. In `desktop/tests/model-checks.cjs`, read only the synthetic test window's instanced transforms. A badge alone did not prove which caps moved. The observed pair A/L returned to rest on revocation, with only the expected fallback W down. Both that check and the independent full-body and keyboard preview angles passed in isolated macOS Electron. The renderer uses the same input path for an inspection view, but the inspection pulse never goes to the desktop pet or its daily counter.

## Keeping an idle gesture (2026-12-20)

In an isolated macOS run the pet paused for the chat line but stayed paused after its hide action. Reading visibility in the native event alone was insufficient. Also, waiting for the quick renderer's `document.hidden` could time out. Emit the pet cue explicitly from the native show/hide paths, handle events for external changes, and assert `BrowserWindow.isVisible()` from the main process before checking the pet's gesture. Do not infer elapsed play from a sleeping wall clock.

`node desktop/tests/journal-smoke.cjs --pet-life` passed after the change. It checks the numeric cursor through synthetic typing, the chat line, isolated app restart, folding, release, reading, reduced motion and the off switch, with zero language model calls. `desktop/tests/pet-pastime.test.cjs` covers malformed checkpoints and long pauses. The real lock screen was not invoked.

## Appearance drafts and report bookmarks (2026-12-20)

- In the isolated room a 105% draft went back to 100% on selecting a landscape. The theme and companion colors have different owners, and saving the colors emits a companion refresh. Overlay explicit edits on the latest persisted companion, write only the intended change to that snapshot, and test both the control and stored value. Opening the palette alone must leave the theme alone. `desktop/tests/room-checks.cjs` covers six scenes, 900 × 620 and 1200 × 800 windows, and reload. Wait for the actual courtyard resident after navigation because the tab is visible before its lazy content.
- Three consecutive cold runs showed the quick panel bottom move from 945 to 953 DIP as the pet changed from 300 × 340 to 300 × 348 after reading the default scale. Reuse `petWindowSize` in the constructor and preference path. Re-anchor the quick panel on later scale changes. Three consecutive reruns of `node desktop/tests/journal-smoke.cjs --pet-desk` passed, including a live 150% resize. See also `desktop/tests/geometry.test.cjs` for simulated negative display origins and 50–200% scales.
- The pet presents one small bookmark for a scheduled report. Opening it must carry its day into an already running management renderer. A new scheduled report only refreshes the list while someone is reading. A focused, visible document or explicit dismissal consumes its day. Keep the shared seen set bounded and avoid titles or report text in local storage. `--pet-post` verified two different local fixture reports, focus, typing, snooze, dismissal and repeated delivery. The macOS notification center was disabled in the harness.
- The room and local courtyard seat use the same body. Preview rotation must move the keyboard, both arms and the book in one coordinate space. No preview supplies desktop keystrokes or advances the saved pastime. The original atlas, keys and theme IDs still work. The scenery files under `desktop/public/room` are generated local illustrations. The four seasonal views share a WebP sheet, and the keyboard uses the existing key layout in both renderers.
