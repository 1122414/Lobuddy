# Proactive speech needs conversation handoff and distinct feedback

## Opt-in work rhythm (2026-12-16)

The new work offer has separate history from the break offer below. The split between activity and idle signals follows [ActivityWatch's watchers](https://docs.activitywatch.net/en/latest/watchers.html). Use the existing local category plus [Electron powerMonitor](https://www.electronjs.org/docs/latest/api/power-monitor) and existing aggregate typing signal. No second capture pipeline or global key listener. Only the work feature's bucketed record is cleared by its switch. Existing diary data is independent.

| ID / priority | Evidence and effect before | Handling and expected outcome | Regression risk / status |
| --- | --- | --- | --- |
| D1 / high | Observed the native click resetting idle time. A valid work offer could vanish on acceptance. | Require 24–89 idle seconds to offer, recheck the category, permissions and interrupt signals on acceptance while allowing the click itself. Use one short-lived, single-use draft. | A stale offer must not start a task or carry user text. Verified. |
| D2 / medium | Observed a transient checked value while saving a controlled toggle. A UI-only check could race revocation. | Refresh permission state and wait for the indicator to detach, check the service and its file as well. | Closing a permission must not revive a draft. Verified. |

| ID | Reproduction | Earlier result | Expected | Actual |
| --- | --- | --- | --- | --- |
| D1 | `desktop/tests/companion-presence.test.cjs` and `npm run test:growth` with isolated Electron signals over four dates | Observed missed handoff | No typing interruption, one editable draft, changed activity fails closed | Passed, repeated native click through the pet and quick window. No model call. |
| D2 | Same tests, dismiss, expire, lock, restart and switch off | Observed transient checked state | Snooze for 2/4/7 days only on repeated explicit dismissal, forget samples on switch-off | Passed, including persisted removal. |

The development fixture substitutes time, category and input signals. It does not verify macOS classification in a person's real workday. Packaged builds omit the fixture.

**D2 follow-up, 2026-12-20.** In two packaged runs, [growth-smoke.cjs](../../../desktop/tests/growth-smoke.cjs) observed an unchecked box immediately after enabling the setting. A third run traced a disabled, unchecked input while saving, a true presence event, then a checked, enabled input and a true persisted flag. In the pinned Playwright 1.64.1, the polling loop in `waitForFunctionExpression` treats a returned Promise as truthy before it resolves. An async predicate could stop on the first poll. Use a synchronous predicate for the enabled control and its value. Separately assert the service value, the saved flag in both directions and sample deletion on withdrawal. Verified with isolated development and packaged Electron. This only establishes the timing of this fixture.

## Desktop pause offers (2026-12-16)

At `b1824d5`, `desktop/electron/companion-presence.ts` records cooldown and counts when it offers a break. `dismissOffer` clears the current offer. The two-unanswered pause in `packages/service/src/companion/care.ts` applies separately to tracked follow-ups.

Verified with isolated clocks both in one process and by reopening the presence service daily. Using the signals from `desktop/tests/companion-presence.test.cjs`, simulate noon, 62 continuous minutes, three idle seconds, a visible pet and no typing, drag or focus mode. Dismiss the break offer on seven consecutive days. Immediate re-polls stayed quiet in the single-process run. Both runs offered a break on day eight. Check the owning service before interpreting dismissal as feedback. A temporary reduction in frequency and an explicit lasting preference need distinct evidence.

## Signals and mechanism

A companion shows a sourced topic in a pet bubble, but a short reply in the chat has no explicit link to that topic. A UI engagement event may also acknowledge the bubble without the user reading or responding to it.

Presentation state, conversational context and preference evidence are separate authorities. Clearing a notice and opening a window does not transfer the utterance into a session. Acknowledging navigation is not evidence of interest.

## Diagnosis and handling

Trace the complete path: displayed notice identity and source revision, click callback, window routing, selected session, submitted turn and context builder. Check where the actual character utterance and its valid source become available for follow-up. Keep background material distinguishable from user speech.

Design an idempotent handoff to the intended conversation, rechecking source scope, revision, expiry and forgetting barriers. Preserve enough topic context for short replies without reviving deleted source content. Validate multiple sessions and repeated clicks before judging real-model continuity.

Track display, navigation, actual topic continuation, explicit preference and silence separately. Use explicit preference as strong evidence; silence can justify temporary backoff but does not establish durable dislike. Do not infer a current learning bug merely because a field is named opened.

## Supporting case and validation status

Static inspection once on 2026-10-28, Lobuddy source at 6168928 (analysis-only HEAD 61c2be6):

- desktop/src/companion.tsx acknowledges opened and invokes the chat window action; desktop/electron/windows.ts shows quick chat without topic identity.
- desktop/src/useDesktop.ts sends the selected session and input. packages/service/src/companion/dialogue.ts supplies dialogue mode and boundaries, not the displayed invitation.
- packages/service/src/companion/policy.ts treats typing/conversation activity as opened when a notice exists. packages/service/src/companion/topics.ts does not learn a positive preference from opened; later/ignored apply cooldowns.

These established the missing explicit handoff in this inspected path and limited feedback semantics. They do not prove every old model follow-up failed: a prior conversation could independently contain enough context. At that scan no native/model reproduction or fix was performed.

See reports/2026-10-28_companion_projects_research.md, LS-10 and LS-12, for proposed acceptance cases. Recheck this conclusion after any session routing, context or invitation-contract change.

## A2 implementation and verification (2026-10-28)

`companionship.accept` now records a durable notice/session/message/source/revision association and saves the displayed text as assistant speech in one transaction. It reuses only an idle compatible session; project-scoped material never follows an unrelated selected project. The renderer selects the returned session before opening chat. RPC replay is transient; database identity owns idempotence and every replay rechecks source authority.

`CompanionHandoffs.context` revalidates before engine history opens and records each consuming turn. Revocation deletes the derived bubble, retires engine mappings, blocks source turns and clears derived summaries/memories; a `revoking` state resumes interrupted cleanup. Passive expiry also cancels active consuming turns. Keep mutation notification after the SQLite write and before derived-file refresh: a failed projection must not leave the old handoff valid. A pre-write epoch change alone cannot observe the replacement row.

Evidence: eight focused tests in `packages/service/src/companion-handoff.test.ts`, application composition/context and in-flight cancellation tests, and `desktop/tests/handoff-smoke.cjs`. The native isolated run clicked the real bubble, selected the correct project, completed three short follow-ups through governed DSH, restarted, and forgot the source without reactivating the notice. Full root check passed 277 tests. See `reports/2026-10-28_a2_proactive_handoff.md` and its JSON evidence. Verified once on macOS arm64; not a multi-day naturalness or preference-learning result.

The real-model replies still exposed a raw source ID and implementation-oriented explanations. Context continuity and conversational quality need distinct acceptance checks; keep these examples for stage B rather than describing successful handoff as natural companionship.

## B expression follow-up (2026-10-28)

The handoff context now asks for one or two sentences on short replies, uses human-readable source/project titles, preserves unfinished status and avoids unsolicited task proposals. Re-running the same native three-round scenario retained the offline-feature decision and the fact that its test had not happened, without raw source IDs or permission/budget explanations. See `reports/2026-10-28_b_native_followups.json`. This verifies this short sequence once, not every future conversation.

The original native companionship script relied on a generic fallback bubble after nickname conversations. With explicit pass/defer, a nickname is not enough to justify an invitation. The updated test supplies a real synthetic shared experience and lets the actual governed model select and review it. A separate offline pending-event fixture isolates generation/display from macOS foreground activation; it must not be described as proof that an actual OS return event fired. Model call failures and non-generation need distinct diagnostics rather than merely increasing the UI timeout.

The real long bubble exposed a separate UI cause: one flex row let text and the source button shrink into narrow columns and pushed the close control outside the viewport. The native click failed with an outside-viewport error, then the notice expired. Keep a bounded scrollable text row and a stable control row inside the existing window; reserve the close control above the source overlay. `desktop/tests/handoff-smoke.cjs` now checks every button's bounds, toggles the source preview and completes the handoff with a 60-codepoint quote. Both that test and actual generated-bubble dismissal passed once; before/after screenshots and JSON are linked from the B report. The newest three-round model output still contains paragraph breaks and more than two sentences, so this UI/continuity pass does not complete B2 expression quality.

B2 narrowed the reply instruction to the current question: answer the decision when asked which decision; give the recorded next step only when asked for it; say no new record without adding a follow-up question. The same native sequence changed from 3/3/2 sentences in two paragraphs each to 1/1/2 sentences in one paragraph each. `desktop/tests/handoff-smoke.cjs` now records and separately requires expression and continuity checks. Verified once in `reports/2026-10-28_b2_native_short_followups.json`; this is not a guarantee for long, ambiguous or multi-topic requests.

## S3 durable care delivery (2026-11-02, real-model gate open)

Managed delivery separates polling from actual display. Only the trusted visible pet can acknowledge presentation; its short polling lease expires, and native hide/suspend cancels prepared work. Persist the source revision, display receipt, global quota and care unanswered counter atomically. A failed persistence attempt rolls back both database and in-memory counters. Opening chat remains navigation evidence; only a linked, recognized user response changes the care state. Two unanswered presentations lead to pause, while a single unanswered presentation allows another only after 48 hours. Ordinary seven-day topic deduplication must not override that distinct schedule, and explicit care resume must clear only that item's topic block.

The ordinary four-character source-quote floor can accidentally preserve obsolete relative dates in a care question. Care uses a two-character exact subject plus independent review and original/current source timestamps; other topics retain the four-character floor. An exact fragment establishes identity, not semantic truth or naturalness.

`care.test.ts` covers fixed-clock due checks without return events, activity/visibility leases, late results after hiding/pausing/forgetting, display failure rollback, two unanswered presentations across restart, linked short responses and explicit resume. `desktop/tests/care-smoke.cjs` verifies real Electron/utilityProcess presentation, origin-session routing, restart and forgetting using a prepared synthetic utterance with zero model calls. Its first fixture expected management-window acknowledgment to throw; the actual public result is `accepted:false`. The corrected checks passed. These tests do not establish automatic real-model extraction, generation or conversational quality; the persistent shared evaluation budget blocked that separate run. See `reports/2026-11-02_s3_delivery_progress.md` for evidence and open gates. Root checks passed 334 tests in the mixed working tree, not an independent S3 commit tree.
